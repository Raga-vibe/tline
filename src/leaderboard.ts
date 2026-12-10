import type { Assessment } from "./service.js";

/**
 * Leaderboard: the same deterministic verdict, run over a fixed basket of
 * established Solana tokens plus whatever is trending on CoinGecko right now.
 * No receipts here (one receipt per user-requested verdict, not per table row).
 */
export const BASKET: { symbol: string; mint: string }[] = [
  { symbol: "JUP", mint: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN" },
  { symbol: "BONK", mint: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263" },
  { symbol: "WIF", mint: "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm" },
  { symbol: "JTO", mint: "jtojtomepa8beP8AuQc6eXt5FriJwfFMwQx2v2f9mCL" },
  { symbol: "PYTH", mint: "HZ1JovNiVvGrGNiiYvEozEVgZ58xaU3RKwX8eACQBCt3" },
  { symbol: "RAY", mint: "4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R" },
  { symbol: "ORCA", mint: "orcaEKTdK7LKz57vaAYr9QeNsVEPfiu6QeMU1kektZE" },
  { symbol: "POPCAT", mint: "7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr" },
  { symbol: "MEW", mint: "MEW1gQWJ3nEXg2qgERiKu7FAFj79PHvQVREQUzScPP5" },
  { symbol: "W", mint: "85VBFQZC9TZkfaptBWjvUw7YbZjy52A6mjtPGjstQAmQ" },
  { symbol: "RENDER", mint: "rndrizKT3MK1iimdxRdWabcF7Zg7AR5T4nud4EkHBof" },
  { symbol: "HNT", mint: "hntyVP6YFm1Hg25TN9WGLqM12b8TQmcknKrdu1oxWux" },
  { symbol: "TNSR", mint: "TNSRxcUxoT9xBG3de7PiJyTDYu7kskLqcpddxnEJAS6" },
  { symbol: "KMNO", mint: "KMNo3nJsBXfcpJTVhZcXLW7RmTwTt4GVFE7suUBo9sS" },
  { symbol: "DRIFT", mint: "DriFtupJYLTosbwoN8koMbEYSx54aFAVLddWsbksjwg7" },
  { symbol: "FARTCOIN", mint: "9BB6NFEcjBCtnNLFko2FqVQBq8HHM13kCyYcdQbgpump" },
  { symbol: "PENGU", mint: "2zMMhcVQEXDtdE6vsFS7S7D5oUodfJHE8vd1gnBouauv" },
  { symbol: "GIGA", mint: "63LfDmNb3MQ8mw9MtZ2To9bEA2M71kZUUGq5tiJxcqj9" },
  { symbol: "MOODENG", mint: "ED5nyyWEzpPPiWimP8vYm7sD7TD3LAt3Q3gRTWHzPJBY" },
  { symbol: "BOME", mint: "ukHH6c7mMyiWCf1b9pnWe25TSpkDDt3H5pQZgZ74J82" },
  { symbol: "ZEUS", mint: "ZEUS1aR7aX8DFFJf5QjWj2ftDDdNTroMNGo8YoQm3Gq" },
  { symbol: "CLOUD", mint: "CLoUDKc4Ane7HeQcPpE3YHnznRxhMimJ4MyaUqyHFzAu" },
  { symbol: "SAMO", mint: "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU" },
];

const SKIP = new Set([
  "So11111111111111111111111111111111111111112",
  "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
  "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB",
]);

export interface Row {
  rank: number;
  mint: string;
  symbol: string;
  name: string;
  imageUrl: string | null;
  group: "basket" | "trending";
  status: "PRICED" | "UNPRICEABLE";
  haircut: number;
  maxLtv: number;
  marketCapUsd: number | null;
  sellable10Usd: number;
  paperToReal: number | null;
  reason: string | null;
}

export interface Board {
  positionUsd: number;
  generatedAt: string;
  rows: Row[];
  priced: number;
  unpriceable: number;
  attribution: "Data provided by CoinGecko";
}

type Assess = (mint: string, positionUsd: number) => Promise<Assessment>;
type Trending = () => Promise<string[]>;

async function pool<T, R>(items: T[], n: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(n, items.length) }, async () => {
      while (i < items.length) {
        const k = i++;
        out[k] = await fn(items[k]);
      }
    }),
  );
  return out;
}

export function makeLeaderboard(assess: Assess, trending: Trending, opts: { ttlMs?: number; trendingCount?: number; concurrency?: number } = {}) {
  const ttl = opts.ttlMs ?? 10 * 60_000;
  // One cache slot and one in-flight build per position size, so a $10k request never
  // receives a board that is still being built for $100k.
  const cached = new Map<number, { at: number; board: Board }>();
  const running = new Map<number, Promise<Board>>();

  async function build(positionUsd: number): Promise<Board> {
    let fresh: string[] = [];
    try {
      fresh = (await trending()).filter((m) => !SKIP.has(m) && !BASKET.some((b) => b.mint === m)).slice(0, opts.trendingCount ?? 6);
    } catch {
      fresh = []; // trending is a bonus; the basket still ranks
    }
    const targets = [
      ...BASKET.map((b) => ({ mint: b.mint, group: "basket" as const, symbol: b.symbol })),
      ...[...new Set(fresh)].map((m) => ({ mint: m, group: "trending" as const, symbol: "?" })),
    ];
    const rows = await pool(targets, opts.concurrency ?? 5, async (t): Promise<Row> => {
      try {
        const a = await assess(t.mint, positionUsd);
        const v = a.verdict;
        return {
          rank: 0, mint: t.mint, symbol: a.token.symbol !== "?" ? a.token.symbol : t.symbol, name: a.token.name, imageUrl: a.token.imageUrl ?? null, group: t.group,
          status: v.status, haircut: v.haircut, maxLtv: v.maxLtv, marketCapUsd: v.marketCapUsd,
          sellable10Usd: v.sellableUsd.at10pct, paperToReal: v.paperToReal, reason: v.reasons[0] ?? null,
        };
      } catch (e: any) {
        return {
          rank: 0, mint: t.mint, symbol: t.symbol, name: "", imageUrl: null, group: t.group, status: "UNPRICEABLE", haircut: 1, maxLtv: 0,
          marketCapUsd: null, sellable10Usd: 0, paperToReal: null, reason: String(e?.message ?? e),
        };
      }
    });
    // Best collateral first; UNPRICEABLE always last.
    rows.sort((a, b) => (a.status === b.status ? a.haircut - b.haircut : a.status === "PRICED" ? -1 : 1));
    rows.forEach((r, i) => (r.rank = i + 1));
    return {
      positionUsd,
      generatedAt: new Date().toISOString(),
      rows,
      priced: rows.filter((r) => r.status === "PRICED").length,
      unpriceable: rows.filter((r) => r.status === "UNPRICEABLE").length,
      attribution: "Data provided by CoinGecko",
    };
  }

  return async function leaderboard(positionUsd = 100_000): Promise<Board & { cached: boolean }> {
    const hit = cached.get(positionUsd);
    if (hit && Date.now() - hit.at < ttl) return { ...hit.board, cached: true };
    let p = running.get(positionUsd);
    if (!p) {
      p = build(positionUsd)
        .then((b) => (cached.set(positionUsd, { at: Date.now(), board: b }), b))
        .finally(() => running.delete(positionUsd));
      running.set(positionUsd, p);
    }
    return { ...(await p), cached: false };
  };
}
