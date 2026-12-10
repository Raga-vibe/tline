import { describe, expect, it } from "vitest";
import { makeBag, MAX_SCORED } from "../src/bag.js";
import { walletHoldings } from "../src/integrations/wallet.js";

const OWNER = "5dSArCafNYy3AhWYMAY7VT7greBYzsJ4TDfU7jyESBB8";
const A = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";
const B = "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN";
const C = "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm";
const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";

const verdict = (status: string, haircut: number) => ({
  token: { name: "t", symbol: "T", imageUrl: null, priceUsd: 1, fdvUsd: null },
  verdict: { status, haircut, maxLtv: status === "PRICED" ? 1 - haircut - 0.05 : 0, reasons: status === "PRICED" ? [] : ["no pools"] },
}) as any;

describe("bag check", () => {
  it("values each position at its real size and counts UNPRICEABLE, errors and unpriced as zero", async () => {
    const seen: number[] = [];
    const bag = makeBag(
      async (m, pos) => {
        seen.push(pos);
        if (m === C) throw new Error("CoinGecko 503");
        return m === A ? verdict("PRICED", 0.3) : verdict("UNPRICEABLE", 1);
      },
      async () => [
        { mint: A, amount: 1000, decimals: 5 },
        { mint: B, amount: 10, decimals: 6 },
        { mint: C, amount: 5, decimals: 6 },
        { mint: USDC, amount: 50, decimals: 6 },
        { mint: "NoPrice1111111111111111111111111111111111111", amount: 9, decimals: 0 },
      ],
      async () => ({ [A]: 10, [B]: 20, [C]: 100 }),
    );
    const b = await bag(OWNER);
    expect(b.paperUsd).toBe(10000 + 200 + 500);
    expect(b.collateralUsd).toBeCloseTo(7000);
    expect(b.borrowUsd).toBeCloseTo(6500);
    expect(b.rows.map((r) => r.status)).toEqual(["PRICED", "UNPRICEABLE", "UNPRICEABLE"]);
    expect(b.rows[1].reason).toContain("503");
    expect(b.excluded).toEqual([{ symbol: "USDC", amount: 50 }]);
    expect(b.unpricedCount).toBe(1);
    expect(seen).toContain(10000);
    expect(Math.min(...seen)).toBeGreaterThanOrEqual(100); // small bags scored at $100 minimum, never below
  });

  it("scores only the largest positions and rejects bad addresses", async () => {
    const mints = Array.from({ length: MAX_SCORED + 3 }, (_, i) => `${"M".repeat(30)}${String(i).padStart(4, "1")}`.replace(/0/g, "1"));
    const bag = makeBag(async () => verdict("PRICED", 0.2), async () => mints.map((m) => ({ mint: m, amount: 1, decimals: 0 })),
      async (ms) => Object.fromEntries(ms.map((m, i) => [m, 1000 - i])));
    const b = await bag(OWNER);
    expect(b.rows.filter((r) => r.status === "NOT_SCORED").length).toBe(3);
    expect(b.rows.filter((r) => r.status === "NOT_SCORED").every((r) => r.collateralUsd === 0)).toBe(true);
    await expect(bag("not-a-wallet")).rejects.toThrow("valid Solana wallet");
    expect((await bag(OWNER)).cached).toBe(true);
  });

  it("propagates an RPC failure instead of returning an empty bag", async () => {
    const bag = makeBag(async () => verdict("PRICED", 0.2), async () => { throw new Error("Solana RPC 429"); }, async () => ({}));
    await expect(bag(OWNER)).rejects.toThrow("429");
  });

  it("parses and merges token accounts from both token programs", async () => {
    const acct = (mint: string, ui: string) => ({ account: { data: { parsed: { info: { mint, tokenAmount: { uiAmountString: ui, decimals: 6 } } } } } });
    const responses = [
      { result: { value: [acct(A, "1.5"), acct(A, "2.5"), acct(B, "0")] } },
      { result: { value: [acct(C, "3")] } },
    ];
    let i = 0;
    const f = (async () => ({ ok: true, json: async () => responses[i++] })) as any;
    const h = await walletHoldings(OWNER, f, "http://rpc");
    expect(h).toEqual([{ mint: A, amount: 4, decimals: 6 }, { mint: C, amount: 3, decimals: 6 }]);
  });
});

describe("bag check concurrency", () => {
  it("joins concurrent requests for the same wallet into one onchain read", async () => {
    let reads = 0;
    const bag = makeBag(async () => verdict("PRICED", 0.3), async () => (reads++, await new Promise((r) => setTimeout(r, 5)), [{ mint: A, amount: 10, decimals: 5 }]), async () => ({ [A]: 20 }));
    const [x, y] = await Promise.all([bag(OWNER), bag(OWNER)]);
    expect(reads).toBe(1);
    expect(x.paperUsd).toBe(200);
    expect(y.collateralUsd).toBe(x.collateralUsd);
  });
});
