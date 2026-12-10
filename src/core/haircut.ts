import { createHash } from "node:crypto";
import type { ExitQuote, RuleResult, TokenSnapshot, Verdict } from "./types.js";

/**
 * TLine rules engine. Pure and deterministic: same snapshot + quote in, same verdict out.
 * Design rule: missing, stale, or contradictory data never produces a better haircut.
 * It either makes the token UNPRICEABLE (100% haircut) or adds a conservative penalty.
 */
export const RULES = {
  minTotalReserveUsd: 25_000,
  minPoolAgeHours: 72,
  maxPriceDispersion: 0.05, // 5% spread between pools
  minTxns24h: 10,
  minDailyCloses: 7,
  maxDataAgeSeconds: 300,
  volSigmas: 2, // liquidation horizon buffer = 2 x daily sigma
  concentrationUnknown: 0.1,
  concentrationHigh: { above: 0.5, penalty: 0.1 },
  concentrationExtreme: { above: 0.8, penalty: 0.25 },
  jupiterDisagreement: 2, // jupiter impact > 2x model impact (+1pt) is flagged
} as const;

const MINT_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
export const isValidMint = (m: string) => MINT_RE.test(m);

/** Constant-product depth: token-side USD of each pool. Conservative for CLMM pools. */
export function exitDepthUsd(pools: TokenSnapshot["pools"]): number {
  return pools.reduce((s, p) => s + Math.max(0, p.reserveUsd) / 2, 0);
}

/** Max USD you can sell before average execution slips by s (x*k AMM approximation). */
export function sellableAt(depthUsd: number, s: number): number {
  return depthUsd * (s / (1 - s));
}

/** Price impact of selling `positionUsd` into aggregated depth D: P / (D + P). */
export function modelImpact(depthUsd: number, positionUsd: number): number {
  if (depthUsd <= 0) return 1;
  return positionUsd / (depthUsd + positionUsd);
}

export function dailySigma(closes: number[]): number | null {
  const c = closes.filter((x) => Number.isFinite(x) && x > 0);
  if (c.length < 2) return null;
  const r: number[] = [];
  for (let i = 1; i < c.length; i++) r.push(Math.log(c[i] / c[i - 1]));
  const mean = r.reduce((a, b) => a + b, 0) / r.length;
  const v = r.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(1, r.length - 1);
  return Math.sqrt(v);
}

const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
const usd = (x: number) => `$${Math.round(x).toLocaleString("en-US")}`;
const round = (x: number, d = 6) => Math.round(x * 10 ** d) / 10 ** d;

function canonical(o: unknown): string {
  if (Array.isArray(o)) return `[${o.map(canonical).join(",")}]`;
  if (o && typeof o === "object") {
    return `{${Object.keys(o as object)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonical((o as any)[k])}`)
      .join(",")}}`;
  }
  return JSON.stringify(o);
}

export function evaluate(
  snap: TokenSnapshot,
  positionUsd: number,
  quote: ExitQuote | null,
  now: Date = new Date(),
): Verdict {
  const rules: RuleResult[] = [];
  const add = (r: RuleResult) => rules.push(r);

  // Only pools that traded in the last 24h count. An idle pool keeps a stale price and a
  // reserve valued at that stale price, which would inflate liquidity (never the favorable number).
  const pools = snap.pools.filter((p) => Number.isFinite(p.reserveUsd) && p.reserveUsd > 0 && (p.txns24h || 0) > 0);
  const totalReserve = pools.reduce((s, p) => s + p.reserveUsd, 0);
  const depth = exitDepthUsd(pools);

  // 1. Source health
  add({
    id: "source_ok",
    label: "Market data loaded",
    value: snap.sourceErrors.length ? snap.sourceErrors.join("; ") : "ok",
    threshold: "no errors",
    pass: snap.sourceErrors.length === 0,
    blocking: true,
  });

  const ageSec = (now.getTime() - new Date(snap.fetchedAt).getTime()) / 1000;
  add({
    id: "fresh",
    label: "Data freshness",
    value: `${Math.max(0, Math.round(ageSec))}s old`,
    threshold: `<= ${RULES.maxDataAgeSeconds}s`,
    pass: Number.isFinite(ageSec) && ageSec <= RULES.maxDataAgeSeconds,
    blocking: true,
  });

  // 2. Liquidity exists
  add({
    id: "min_liquidity",
    label: "Total pool liquidity",
    value: usd(totalReserve),
    threshold: `>= ${usd(RULES.minTotalReserveUsd)}`,
    pass: totalReserve >= RULES.minTotalReserveUsd,
    blocking: true,
  });

  // 3. Pool age (deepest pool)
  const deepest = [...pools].sort((a, b) => b.reserveUsd - a.reserveUsd)[0];
  const ageH = deepest?.createdAt ? (now.getTime() - new Date(deepest.createdAt).getTime()) / 3.6e6 : NaN;
  add({
    id: "pool_age",
    label: "Deepest pool age",
    value: Number.isFinite(ageH) ? `${Math.floor(ageH)}h` : "unknown",
    threshold: `>= ${RULES.minPoolAgeHours}h`,
    pass: Number.isFinite(ageH) && ageH >= RULES.minPoolAgeHours,
    blocking: true,
  });

  // 4. Price agreement across pools with meaningful liquidity
  const priced = pools.filter((p) => p.priceUsd > 0 && p.reserveUsd >= totalReserve * 0.05);
  let dispersion = 0;
  if (priced.length >= 2) {
    const ps = priced.map((p) => p.priceUsd);
    dispersion = (Math.max(...ps) - Math.min(...ps)) / Math.min(...ps);
  }
  add({
    id: "price_agreement",
    label: "Price spread across pools",
    value: priced.length >= 2 ? pct(dispersion) : "single pool",
    threshold: `<= ${pct(RULES.maxPriceDispersion)}`,
    pass: dispersion <= RULES.maxPriceDispersion,
    blocking: true,
  });

  // 5. Activity
  const txns = pools.reduce((s, p) => s + (p.txns24h || 0), 0);
  add({
    id: "activity",
    label: "Trades in last 24h",
    value: String(txns),
    threshold: `>= ${RULES.minTxns24h}`,
    pass: txns >= RULES.minTxns24h,
    blocking: true,
  });

  // 6. Volatility history
  const sigma = snap.dailyCloses.length >= RULES.minDailyCloses ? dailySigma(snap.dailyCloses) : null;
  add({
    id: "history",
    label: "Daily price history",
    value: `${snap.dailyCloses.length} days`,
    threshold: `>= ${RULES.minDailyCloses} days`,
    pass: sigma !== null,
    blocking: true,
  });

  // 7. Independent exit check (Jupiter)
  const mImpact = modelImpact(depth, positionUsd);
  const jImpact = quote?.ok && quote.impact !== null ? quote.impact : null;
  add({
    id: "exit_quote",
    label: "Independent exit quote (Jupiter)",
    value: jImpact !== null ? `${pct(jImpact)} impact` : quote?.error ?? "unavailable",
    threshold: "route found",
    pass: jImpact !== null,
    blocking: true,
  });
  const disagree = jImpact !== null && jImpact > mImpact * RULES.jupiterDisagreement + 0.01;
  add({
    id: "model_agreement",
    label: "Model vs live quote",
    value: jImpact !== null ? `model ${pct(mImpact)} vs live ${pct(jImpact)}` : "n/a",
    threshold: `live <= ${RULES.jupiterDisagreement}x model`,
    pass: !disagree,
    blocking: false, // non-blocking: we already take the worse of the two
  });

  // Haircut components (computed even when blocked, for transparency)
  const slippage = Math.max(mImpact, jImpact ?? 0);
  const volBuf = sigma !== null ? Math.min(1, RULES.volSigmas * sigma) : 1;
  let conc: number = RULES.concentrationUnknown;
  if (snap.top10HolderPct !== null) {
    conc =
      snap.top10HolderPct > RULES.concentrationExtreme.above
        ? RULES.concentrationExtreme.penalty
        : snap.top10HolderPct > RULES.concentrationHigh.above
          ? RULES.concentrationHigh.penalty
          : 0;
  }
  add({
    id: "concentration",
    label: "Top-10 holder share",
    value: snap.top10HolderPct === null ? "unknown (penalised)" : pct(snap.top10HolderPct),
    threshold: `<= ${pct(RULES.concentrationHigh.above)} for no penalty`,
    pass: conc === 0,
    blocking: false,
  });

  const blockers = rules.filter((r) => r.blocking && !r.pass);
  const status = blockers.length ? "UNPRICEABLE" : "PRICED";
  const haircut = round(status === "UNPRICEABLE" ? 1 : Math.min(1, slippage + volBuf + conc), 4);
  const maxLtv = Math.max(0, Math.floor((1 - haircut) * 100) / 100);

  const body = {
    version: 1 as const,
    mint: snap.mint,
    symbol: snap.symbol,
    positionUsd,
    status: status as Verdict["status"],
    haircut,
    maxLtv,
    realizableUsd: round(positionUsd * (1 - haircut), 2),
    marketCapUsd: snap.marketCapUsd,
    sellableUsd: {
      at2pct: round(sellableAt(depth, 0.02), 2),
      at5pct: round(sellableAt(depth, 0.05), 2),
      at10pct: round(sellableAt(depth, 0.1), 2),
    },
    paperToReal: snap.marketCapUsd ? round(sellableAt(depth, 0.1) / snap.marketCapUsd, 8) : null,
    components: { slippage: round(slippage, 4), volatilityBuffer: round(volBuf, 4), concentration: conc },
    modelImpact: round(mImpact, 4),
    jupiterImpact: jImpact === null ? null : round(jImpact, 4),
    rules,
    reasons: blockers.map((b) => `${b.label}: ${b.value} (needs ${b.threshold})`),
    inputs: {
      fetchedAt: snap.fetchedAt,
      source: snap.source,
      poolCount: pools.length,
      totalReserveUsd: round(totalReserve, 2),
    },
  };
  const hash = createHash("sha256").update(canonical(body)).digest("hex");
  return { ...body, hash };
}
