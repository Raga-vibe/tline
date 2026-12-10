import type { ExitQuote, TokenSnapshot } from "../src/core/types.js";

export const NOW = new Date("2026-12-10T12:00:00Z");
export const MINT = "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN";

// 30 days of gently moving closes (~2% daily sigma)
export const calmCloses = Array.from({ length: 30 }, (_, i) => 1 * Math.exp(0.02 * Math.sin(i * 1.7)));

export function healthy(over: Partial<TokenSnapshot> = {}): TokenSnapshot {
  return {
    mint: MINT,
    symbol: "JUP",
    name: "Jupiter",
    decimals: 6,
    priceUsd: 1,
    marketCapUsd: 500_000_000,
    fdvUsd: 1_000_000_000,
    pools: [
      { address: "pool1", dex: "orca", name: "JUP / SOL", reserveUsd: 2_000_000, priceUsd: 1.0, volume24hUsd: 1e6, txns24h: 1200, createdAt: "2024-03-19T03:11:00Z" },
      { address: "pool2", dex: "raydium", name: "JUP / USDC", reserveUsd: 1_000_000, priceUsd: 1.01, volume24hUsd: 5e5, txns24h: 600, createdAt: "2024-04-01T00:00:00Z" },
    ],
    dailyCloses: calmCloses,
    top10HolderPct: 0.3,
    fetchedAt: NOW.toISOString(),
    source: "fixture",
    sourceErrors: [],
    ...over,
  };
}

export function quote(impact: number, positionUsd = 100_000): ExitQuote {
  return { ok: true, requestedUsd: positionUsd, outUsd: positionUsd * (1 - impact), impact, route: "Whirlpool" };
}

export const noQuote: ExitQuote = { ok: false, requestedUsd: 100_000, outUsd: null, impact: null, route: null, error: "Jupiter timeout" };
