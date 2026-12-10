import { describe, expect, it } from "vitest";
import { dailySigma, evaluate, exitDepthUsd, isValidMint, modelImpact, sellableAt } from "../src/core/haircut.js";
import { NOW, calmCloses, healthy, noQuote, quote } from "./fixtures.js";

const P = 100_000;

describe("math", () => {
  it("depth is half of each pool's reserve", () => {
    expect(exitDepthUsd(healthy().pools)).toBe(1_500_000);
  });
  it("sellable at s follows the constant-product curve", () => {
    expect(sellableAt(1_000_000, 0.1)).toBeCloseTo(111_111.11, 1);
  });
  it("impact is P/(D+P), and 100% with no depth", () => {
    expect(modelImpact(900_000, 100_000)).toBeCloseTo(0.1);
    expect(modelImpact(0, 100)).toBe(1);
  });
  it("sigma needs at least two closes", () => {
    expect(dailySigma([1])).toBeNull();
    expect(dailySigma(calmCloses)).toBeGreaterThan(0);
  });
  it("validates Solana mints", () => {
    expect(isValidMint("JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN")).toBe(true);
    expect(isValidMint("0xdeadbeef")).toBe(false);
    expect(isValidMint("")).toBe(false);
  });
});

describe("happy path", () => {
  it("prices a healthy token and sums the components", () => {
    const v = evaluate(healthy(), P, quote(0.06), NOW);
    expect(v.status).toBe("PRICED");
    expect(v.reasons).toEqual([]);
    const { slippage, volatilityBuffer, concentration } = v.components;
    expect(v.haircut).toBeCloseTo(slippage + volatilityBuffer + concentration, 3);
    expect(v.maxLtv).toBeLessThanOrEqual(1 - v.haircut + 1e-9);
    expect(v.realizableUsd).toBeCloseTo(P * (1 - v.haircut), 0);
    expect(v.paperToReal).toBeGreaterThan(0);
  });
  it("is deterministic: same inputs, same hash", () => {
    const a = evaluate(healthy(), P, quote(0.06), NOW);
    const b = evaluate(healthy(), P, quote(0.06), NOW);
    expect(a.hash).toBe(b.hash);
    expect(a.hash).toMatch(/^[0-9a-f]{64}$/);
  });
  it("a bigger position never gets a smaller haircut", () => {
    const small = evaluate(healthy(), 10_000, quote(0.006, 10_000), NOW);
    const big = evaluate(healthy(), 1_000_000, quote(0.4, 1_000_000), NOW);
    expect(big.haircut).toBeGreaterThan(small.haircut);
  });
});

describe("failure path: never the favorable outcome", () => {
  const blocked = (v: ReturnType<typeof evaluate>) => {
    expect(v.status).toBe("UNPRICEABLE");
    expect(v.haircut).toBe(1);
    expect(v.maxLtv).toBe(0);
    expect(v.realizableUsd).toBe(0);
    expect(v.reasons.length).toBeGreaterThan(0);
  };

  it("source error", () => blocked(evaluate(healthy({ sourceErrors: ["CoinGecko 503"] }), P, quote(0.06), NOW)));
  it("thin liquidity", () =>
    blocked(evaluate(healthy({ pools: [{ ...healthy().pools[0], reserveUsd: 8_000 }] }), P, quote(0.5), NOW)));
  it("no pools at all", () => blocked(evaluate(healthy({ pools: [] }), P, quote(0.06), NOW)));
  it("pool younger than 72h", () =>
    blocked(evaluate(healthy({ pools: [{ ...healthy().pools[0], createdAt: "2026-12-09T12:00:00Z" }] }), P, quote(0.06), NOW)));
  it("unknown pool age", () =>
    blocked(evaluate(healthy({ pools: [{ ...healthy().pools[0], createdAt: null }] }), P, quote(0.06), NOW)));
  it("pools disagree on price by > 5%", () => {
    const pools = healthy().pools.map((p, i) => ({ ...p, priceUsd: i ? 1.2 : 1 }));
    blocked(evaluate(healthy({ pools }), P, quote(0.06), NOW));
  });
  it("no trades in 24h", () => {
    const pools = healthy().pools.map((p) => ({ ...p, txns24h: 0 }));
    blocked(evaluate(healthy({ pools }), P, quote(0.06), NOW));
  });
  it("too little price history", () => blocked(evaluate(healthy({ dailyCloses: calmCloses.slice(0, 3) }), P, quote(0.06), NOW)));
  it("stale data", () => blocked(evaluate(healthy({ fetchedAt: "2026-12-10T11:00:00Z" }), P, quote(0.06), NOW)));
  it("Jupiter unavailable", () => blocked(evaluate(healthy(), P, noQuote, NOW)));
  it("no quote at all", () => blocked(evaluate(healthy(), P, null, NOW)));
});

describe("conservative adjustments", () => {
  it("takes the worse of model and live quote", () => {
    const v = evaluate(healthy(), P, quote(0.3), NOW);
    expect(v.components.slippage).toBeCloseTo(0.3);
    expect(v.rules.find((r) => r.id === "model_agreement")!.pass).toBe(false);
  });
  it("a better live quote does not lower the model's slippage", () => {
    const v = evaluate(healthy(), P, quote(0.0), NOW);
    expect(v.components.slippage).toBeCloseTo(v.modelImpact);
  });
  it("unknown holders cost more than known-dispersed holders", () => {
    const known = evaluate(healthy({ top10HolderPct: 0.2 }), P, quote(0.06), NOW);
    const unknown = evaluate(healthy({ top10HolderPct: null }), P, quote(0.06), NOW);
    expect(unknown.haircut).toBeGreaterThan(known.haircut);
  });
  it("extreme concentration costs the most", () => {
    const high = evaluate(healthy({ top10HolderPct: 0.6 }), P, quote(0.06), NOW);
    const extreme = evaluate(healthy({ top10HolderPct: 0.9 }), P, quote(0.06), NOW);
    expect(extreme.components.concentration).toBeGreaterThan(high.components.concentration);
  });
  it("haircut is capped at 100%", () => {
    const wild = Array.from({ length: 30 }, (_, i) => (i % 2 ? 1 : 3));
    const v = evaluate(healthy({ dailyCloses: wild, top10HolderPct: 0.95 }), P, quote(0.5), NOW);
    expect(v.haircut).toBeLessThanOrEqual(1);
    expect(v.maxLtv).toBeGreaterThanOrEqual(0);
  });
});

describe("stale pools", () => {
  it("ignores idle pools: a stale price and reserve cannot inflate liquidity or block on spread", () => {
    const base = healthy();
    const stale = { address: "old", dex: "raydium", name: "JUP / SOL (idle)", reserveUsd: 50_000_000, priceUsd: 25, volume24hUsd: 0, txns24h: 0, createdAt: "2023-01-01T00:00:00Z" };
    const withStale = evaluate({ ...base, pools: [...base.pools, stale] }, 100_000, quote(0.02), NOW);
    const clean = evaluate(base, 100_000, quote(0.02), NOW);
    expect(withStale.haircut).toBe(clean.haircut);
    expect(withStale.realizableUsd).toBe(clean.realizableUsd);
    expect(withStale.status).toBe("PRICED");
  });
});
