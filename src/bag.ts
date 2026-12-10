import { isValidMint } from "./core/haircut.js";
import type { Assessment } from "./service.js";
import { InputError } from "./service.js";
import type { Holding } from "./integrations/wallet.js";

/**
 * Bag check: read a wallet's tokens onchain, price them with CoinGecko, and run
 * the same verdict on each position at its real size. The bag's collateral value
 * is the sum of what each position could actually be sold for after its haircut.
 * Fail-safe: anything unpriced or UNPRICEABLE counts as zero.
 */
export const STABLE_OR_SOL: Record<string, string> = {
  So11111111111111111111111111111111111111112: "wSOL",
  EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v: "USDC",
  Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB: "USDT",
};
export const MAX_SCORED = 8;
const MIN_VALUE_USD = 1;

export interface BagRow {
  mint: string;
  symbol: string;
  name: string;
  imageUrl: string | null;
  amount: number;
  priceUsd: number;
  valueUsd: number;
  status: "PRICED" | "UNPRICEABLE" | "NOT_SCORED";
  haircut: number;
  maxLtv: number;
  collateralUsd: number;
  borrowUsd: number;
  reason: string | null;
}

export interface Bag {
  owner: string;
  generatedAt: string;
  tokensHeld: number;
  rows: BagRow[];
  paperUsd: number; // market value of every priced token
  collateralUsd: number; // realizable after haircuts
  borrowUsd: number; // sum of value x max LTV
  excluded: { symbol: string; amount: number }[];
  unpricedCount: number;
  attribution: "Data provided by CoinGecko";
  cached?: boolean;
}

type Assess = (mint: string, positionUsd: number) => Promise<Assessment>;
type Holdings = (owner: string) => Promise<Holding[]>;
type Prices = (mints: string[]) => Promise<Record<string, number>>;

export function makeBag(assess: Assess, holdings: Holdings, prices: Prices, opts: { ttlMs?: number; now?: () => Date } = {}) {
  const ttl = opts.ttlMs ?? 2 * 60_000;
  const now = opts.now ?? (() => new Date());
  const cache = new Map<string, { at: number; bag: Bag }>();
  const inflight = new Map<string, Promise<Bag>>(); // the share card and the JSON for one wallet share a build

  async function build(owner: string): Promise<Bag> {
    const held = await holdings(owner); // throws on RPC failure: no bag rather than a wrong one
    const excluded = held.filter((h) => STABLE_OR_SOL[h.mint]).map((h) => ({ symbol: STABLE_OR_SOL[h.mint], amount: h.amount }));
    const candidates = held.filter((h) => !STABLE_OR_SOL[h.mint]).slice(0, 150);
    const px = candidates.length ? await prices(candidates.map((h) => h.mint)) : {};
    const valued = candidates
      .map((h) => ({ ...h, priceUsd: px[h.mint] ?? 0, valueUsd: (px[h.mint] ?? 0) * h.amount }))
      .filter((h) => h.valueUsd >= MIN_VALUE_USD)
      .sort((a, b) => b.valueUsd - a.valueUsd);
    const unpricedCount = candidates.length - valued.length;

    const rows: BagRow[] = [];
    const scored = valued.slice(0, MAX_SCORED);
    await Promise.all(
      scored.map(async (h, i) => {
        const base = { mint: h.mint, amount: h.amount, priceUsd: h.priceUsd, valueUsd: h.valueUsd };
        try {
          // Engine needs >= $100; small positions are scored as $100, which only makes them stricter.
          const a = await assess(h.mint, Math.min(1e9, Math.max(100, Math.round(h.valueUsd))));
          const v = a.verdict;
          const ok = v.status === "PRICED";
          rows[i] = {
            ...base, symbol: a.token.symbol, name: a.token.name, imageUrl: a.token.imageUrl, status: v.status,
            haircut: v.haircut, maxLtv: v.maxLtv,
            collateralUsd: ok ? h.valueUsd * (1 - v.haircut) : 0,
            borrowUsd: ok ? h.valueUsd * v.maxLtv : 0,
            reason: v.reasons[0] ?? null,
          };
        } catch (e: any) {
          rows[i] = { ...base, symbol: "?", name: "", imageUrl: null, status: "UNPRICEABLE", haircut: 1, maxLtv: 0, collateralUsd: 0, borrowUsd: 0, reason: String(e?.message ?? e) };
        }
      }),
    );
    for (const h of valued.slice(MAX_SCORED)) {
      rows.push({ mint: h.mint, symbol: "?", name: "", imageUrl: null, amount: h.amount, priceUsd: h.priceUsd, valueUsd: h.valueUsd, status: "NOT_SCORED", haircut: 1, maxLtv: 0, collateralUsd: 0, borrowUsd: 0, reason: `Only the ${MAX_SCORED} largest positions are scored; counted as zero.` });
    }
    const sum = (k: "valueUsd" | "collateralUsd" | "borrowUsd") => rows.reduce((s, r) => s + r[k], 0);
    return {
      owner, generatedAt: now().toISOString(), tokensHeld: held.length, rows,
      paperUsd: sum("valueUsd"), collateralUsd: sum("collateralUsd"), borrowUsd: sum("borrowUsd"),
      excluded, unpricedCount, attribution: "Data provided by CoinGecko",
    };
  }

  return async function bag(owner: string): Promise<Bag> {
    owner = (owner ?? "").trim();
    if (!isValidMint(owner)) throw new InputError("Not a valid Solana wallet address.");
    const hit = cache.get(owner);
    if (hit && now().getTime() - hit.at < ttl) return { ...hit.bag, cached: true };
    let p = inflight.get(owner);
    if (!p) {
      p = build(owner)
        .then((b) => {
          if (cache.size > 200) cache.clear();
          cache.set(owner, { at: now().getTime(), bag: b });
          return b;
        })
        .finally(() => inflight.delete(owner));
      inflight.set(owner, p);
    }
    return { ...(await p), cached: false };
  };
}
