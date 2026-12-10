import { describe, expect, it } from "vitest";
import { BASKET, makeLeaderboard } from "../src/leaderboard.js";

const fake = (hc: Record<string, number | "X">) => async (mint: string) => {
  const h = hc[mint];
  if (h === "X") throw new Error("CoinGecko 404");
  const priced = typeof h === "number";
  return {
    token: { name: mint, symbol: mint.slice(0, 3), priceUsd: 1, fdvUsd: null },
    verdict: {
      status: priced ? "PRICED" : "UNPRICEABLE", haircut: priced ? h : 1, maxLtv: priced ? 1 - (h as number) : 0,
      marketCapUsd: 1e6, sellableUsd: { at2pct: 0, at5pct: 0, at10pct: 1000 }, paperToReal: 0.001,
      reasons: priced ? [] : ["Total pool liquidity: $0"],
    },
  } as any;
};

describe("leaderboard", () => {
  it("ranks PRICED by lowest haircut and puts UNPRICEABLE and errors last", async () => {
    const hc: Record<string, number | "X"> = {};
    BASKET.forEach((b, i) => (hc[b.mint] = 0.2 + i * 0.01));
    hc[BASKET[0].mint] = "X";
    const lb = makeLeaderboard(fake(hc), async () => ["NEWmint111", BASKET[1].mint, "So11111111111111111111111111111111111111112"]);
    const b = await lb(100000);
    expect(b.rows.length).toBe(BASKET.length + 1); // trending dedupes basket + SOL
    expect(b.rows[0].mint).toBe(BASKET[1].mint);
    const last = b.rows.slice(-2).map((r) => r.status);
    expect(last).toEqual(["UNPRICEABLE", "UNPRICEABLE"]);
    expect(b.rows.find((r) => r.mint === BASKET[0].mint)?.reason).toContain("404");
    expect(b.attribution).toBe("Data provided by CoinGecko");
  });

  it("still ranks the basket when trending fails, and caches", async () => {
    let calls = 0;
    const lb = makeLeaderboard(async (m, p) => (calls++, fake({ [m]: 0.3 })(m)), async () => { throw new Error("down"); });
    const a = await lb(100000);
    const b = await lb(100000);
    expect(a.rows.length).toBe(BASKET.length);
    expect(b.cached).toBe(true);
    expect(calls).toBe(BASKET.length);
  });
});

import { parseSearch } from "../src/integrations/coingecko.js";
describe("search parsing", () => {
  it("groups pools by base token, drops quote tokens, ranks by liquidity", () => {
    const body = {
      data: [
        { attributes: { name: "Bonk / USDC", reserve_in_usd: "100" }, relationships: { base_token: { data: { id: "solana_BONK1" } } } },
        { attributes: { name: "Bonk / SOL", reserve_in_usd: "50" }, relationships: { base_token: { data: { id: "solana_BONK1" } } } },
        { attributes: { name: "FAKE / SOL", reserve_in_usd: "120" }, relationships: { base_token: { data: { id: "solana_FAKE" } } } },
        { attributes: { name: "SOL / USDC", reserve_in_usd: "999" }, relationships: { base_token: { data: { id: "solana_So11111111111111111111111111111111111111112" } } } },
      ],
      included: [{ attributes: { address: "BONK1", name: "Bonk", symbol: "Bonk", image_url: "https://x/b.png" } }],
    };
    const r = parseSearch(body);
    expect(r.map((h) => h.mint)).toEqual(["BONK1", "FAKE"]);
    expect(r[0]).toMatchObject({ symbol: "Bonk", liquidityUsd: 150, imageUrl: "https://x/b.png" });
    expect(r[1].symbol).toBe("FAKE");
  });
});

describe("leaderboard per position", () => {
  it("never answers one position size with a board built for another (concurrent requests)", async () => {
    const lb = makeLeaderboard(async (m, p) => {
      await new Promise((r) => setTimeout(r, 5));
      return fake({ [m]: p / 1e7 })(m);
    }, async () => []);
    const [a, b] = await Promise.all([lb(100000), lb(1000000)]);
    expect(a.positionUsd).toBe(100000);
    expect(b.positionUsd).toBe(1000000);
    expect(a.rows[0].haircut).toBeCloseTo(0.01);
    expect(b.rows[0].haircut).toBeCloseTo(0.1);
    expect((await lb(100000)).cached).toBe(true);
    expect((await lb(1000000)).cached).toBe(true);
  });
});
