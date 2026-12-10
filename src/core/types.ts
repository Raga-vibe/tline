// Shared contracts between data sources, the rules engine, and the API.

export interface PoolSnapshot {
  address: string;
  dex: string;
  name: string;
  reserveUsd: number;
  priceUsd: number;
  volume24hUsd: number;
  txns24h: number;
  createdAt: string | null; // ISO
}

export interface TokenSnapshot {
  mint: string;
  symbol: string;
  name: string;
  decimals: number;
  imageUrl?: string | null; // CoinGecko token logo
  priceUsd: number;
  marketCapUsd: number | null;
  fdvUsd: number | null;
  pools: PoolSnapshot[];
  dailyCloses: number[]; // oldest -> newest, from the deepest pool
  top10HolderPct: number | null; // 0..1, null when the source could not say
  fetchedAt: string; // ISO
  source: "coingecko-pro" | "geckoterminal-public" | "fixture";
  sourceErrors: string[];
}

export interface ExitQuote {
  ok: boolean;
  requestedUsd: number;
  outUsd: number | null;
  impact: number | null; // 0..1, 1 - out/requested
  route: string | null;
  error?: string;
}

export interface RuleResult {
  id: string;
  label: string;
  value: string;
  threshold: string;
  pass: boolean;
  blocking: boolean; // a failed blocking rule makes the token UNPRICEABLE
}

export type Status = "PRICED" | "UNPRICEABLE";

export interface Verdict {
  version: 1;
  mint: string;
  symbol: string;
  positionUsd: number;
  status: Status;
  haircut: number; // 0..1, 1 = worthless as collateral
  maxLtv: number; // 0..1
  realizableUsd: number; // what the position would fetch after haircut
  marketCapUsd: number | null;
  sellableUsd: { at2pct: number; at5pct: number; at10pct: number };
  paperToReal: number | null; // sellable@10% / market cap
  components: {
    slippage: number;
    volatilityBuffer: number;
    concentration: number;
  };
  modelImpact: number;
  jupiterImpact: number | null;
  rules: RuleResult[];
  reasons: string[]; // why UNPRICEABLE, empty when PRICED
  inputs: {
    fetchedAt: string;
    source: TokenSnapshot["source"];
    poolCount: number;
    totalReserveUsd: number;
  };
  hash: string; // sha256 over the canonical verdict body
}
