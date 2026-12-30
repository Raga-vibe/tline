import { describe, expect, it, vi } from "vitest";
import { InputError, makeService } from "../src/service.js";
import { CoinGecko } from "../src/integrations/coingecko.js";
import { exitQuote } from "../src/integrations/jupiter.js";
import { NOW, MINT, healthy, quote } from "./fixtures.js";

const fakeCg = (snap = healthy()) => ({ snapshot: vi.fn(async () => snap) }) as unknown as CoinGecko;

describe("service", () => {
  it("rejects a bad mint and a bad position", async () => {
    const assess = makeService({ cg: fakeCg(), quote: async () => quote(0.06), receipt: null, now: () => NOW, evidencePath: null });
    await expect(assess("not-a-mint", 1000)).rejects.toBeInstanceOf(InputError);
    await expect(assess(MINT, 5)).rejects.toBeInstanceOf(InputError);
    await expect(assess(MINT, NaN)).rejects.toBeInstanceOf(InputError);
  });

  it("duplicate concurrent requests hit upstream once", async () => {
    const cg = fakeCg();
    const q = vi.fn(async () => quote(0.06));
    const assess = makeService({ cg, quote: q, receipt: null, now: () => NOW, evidencePath: null });
    const [a, b] = await Promise.all([assess(MINT, 100_000), assess(MINT, 100_000)]);
    expect(a.verdict.hash).toBe(b.verdict.hash);
    expect((cg.snapshot as any).mock.calls.length).toBe(1);
    const c = await assess(MINT, 100_000);
    expect(c.cached).toBe(true);
    expect(q).toHaveBeenCalledTimes(1);
  });

  it("skips the Jupiter call when market data failed, and blocks", async () => {
    const q = vi.fn(async () => quote(0.01));
    const assess = makeService({ cg: fakeCg(healthy({ sourceErrors: ["CoinGecko 429"] })), quote: q, receipt: null, now: () => NOW, evidencePath: null });
    const r = await assess(MINT, 100_000);
    expect(q).not.toHaveBeenCalled();
    expect(r.verdict.status).toBe("UNPRICEABLE");
    expect(r.attribution).toBe("Data provided by CoinGecko");
  });

  it("writes a receipt once per verdict", async () => {
    const receipt = vi.fn(async () => ({ status: "written" as const, cluster: "devnet", memo: "{}", signature: "sig" }));
    const assess = makeService({ cg: fakeCg(), quote: async () => quote(0.06), receipt, now: () => NOW, evidencePath: null });
    await assess(MINT, 100_000);
    await assess(MINT, 100_000);
    expect(receipt).toHaveBeenCalledTimes(1);
  });
});

describe("CoinGecko adapter", () => {
  const tokenBody = {
    data: { attributes: { symbol: "JUP", name: "Jupiter", decimals: 6, price_usd: "0.2", market_cap_usd: "676000000", fdv_usd: "1397000000" } },
  };
  const poolsBody = {
    data: [
      {
        attributes: { address: "P1", name: "JUP / SOL", reserve_in_usd: "1391871.98", base_token_price_usd: "0.2037", quote_token_price_usd: "59.8", volume_usd: { h24: "1094187" }, transactions: { h24: { buys: 613, sells: 676 } }, pool_created_at: "2024-03-19T03:11:00Z" },
        relationships: { base_token: { data: { id: `solana_${MINT}` } }, dex: { data: { id: "orca" } } },
      },
      {
        attributes: { address: "P2", name: "USDC / JUP", reserve_in_usd: "50000", base_token_price_usd: "1", quote_token_price_usd: "0.2041", volume_usd: { h24: "1000" }, transactions: { h24: { buys: 1, sells: 2 } }, pool_created_at: "2024-05-01T00:00:00Z" },
        relationships: { base_token: { data: { id: "solana_EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v" } }, dex: { data: { id: "raydium" } } },
      },
    ],
  };
  const ohlcvBody = { data: { attributes: { ohlcv_list: [[3, 0, 0, 0, 0.21], [1, 0, 0, 0, 0.2], [2, 0, 0, 0, 0.19]] } } };

  const router = (fail?: string) =>
    (async (url: string) => {
      if (fail && url.includes(fail)) return new Response("x", { status: 503 });
      if (url.includes("/ohlcv/")) return Response.json(ohlcvBody);
      if (url.includes("/top_holders")) return Response.json({ data: { attributes: { holders: [{ percentage: "31" }, { percentage: "9" }] } } });
      if (url.includes("/pools")) return Response.json(poolsBody);
      return Response.json(tokenBody);
    }) as unknown as typeof fetch;

  it("parses token, pools (base and quote side), ohlcv and holders", async () => {
    const cg = new CoinGecko({ apiKey: "test", fetchImpl: router(), now: () => NOW });
    const s = await cg.snapshot(MINT);
    expect(s.source).toBe("coingecko-pro");
    expect(s.sourceErrors).toEqual([]);
    expect(s.pools).toHaveLength(2);
    expect(s.pools[0].priceUsd).toBeCloseTo(0.2037);
    expect(s.pools[1].priceUsd).toBeCloseTo(0.2041); // token is the quote side here
    expect(s.pools[0].txns24h).toBe(1289);
    expect(s.dailyCloses).toEqual([0.2, 0.19, 0.21]); // sorted by time
    expect(s.top10HolderPct).toBeCloseTo(0.4);
  });

  it("records an upstream outage as a source error instead of inventing data", async () => {
    const cg = new CoinGecko({ apiKey: "test", fetchImpl: router("/pools?"), now: () => NOW });
    const s = await cg.snapshot(MINT);
    expect(s.pools).toEqual([]);
    expect(s.sourceErrors.join()).toMatch(/503/);
  });

  it("public mode has no holder data (null, penalised later)", async () => {
    const cg = new CoinGecko({ apiKey: "", fetchImpl: router(), now: () => NOW });
    const s = await cg.snapshot(MINT);
    expect(s.source).toBe("geckoterminal-public");
    expect(s.top10HolderPct).toBeNull();
  });

  it("falls back to the public API when the Pro key is rejected (expired key)", async () => {
    const ok = router();
    const seen: string[] = [];
    const f = (async (url: string, init?: any) => {
      seen.push(url);
      if (url.startsWith("https://pro-api.coingecko.com")) return new Response("{}", { status: 401 });
      return ok(url, init);
    }) as unknown as typeof fetch;
    const cg = new CoinGecko({ apiKey: "expired", fetchImpl: f, now: () => NOW });
    const s = await cg.snapshot(MINT);
    expect(s.source).toBe("geckoterminal-public");
    expect(s.pools).toHaveLength(2);
    expect(s.top10HolderPct).toBeNull();
    expect(s.sourceErrors).toEqual([]);
    expect(seen.some((u) => u.startsWith("https://api.geckoterminal.com"))).toBe(true);
  });
});

describe("Jupiter adapter", () => {
  it("computes impact from the USDC out amount", async () => {
    const f = (async () => Response.json({ outAmount: String(95_000 * 1e6), routePlan: [{ swapInfo: { label: "Whirlpool" } }] })) as unknown as typeof fetch;
    const q = await exitQuote(MINT, 6, 0.2, 100_000, f);
    expect(q.ok).toBe(true);
    expect(q.impact).toBeCloseTo(0.05);
    expect(q.route).toBe("Whirlpool");
  });
  it("fails closed on HTTP error and on missing price", async () => {
    const f = (async () => new Response("no", { status: 400 })) as unknown as typeof fetch;
    expect((await exitQuote(MINT, 6, 0.2, 100_000, f)).ok).toBe(false);
    expect((await exitQuote(MINT, 6, 0, 100_000, f)).ok).toBe(false);
  });
});
