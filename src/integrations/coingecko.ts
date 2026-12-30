import type { PoolSnapshot, TokenSnapshot } from "../core/types.js";

/**
 * CoinGecko onchain data for one Solana token.
 * With COINGECKO_API_KEY: Pro API (Analyst plan) incl. top holders.
 * Without: GeckoTerminal public API (same payload shape, no holders, low rate limit).
 * If the Pro key is rejected (expired or revoked: 401/403), the client switches to the
 * public API for the rest of the process instead of failing, and reports source accordingly.
 */
const PRO = "https://pro-api.coingecko.com/api/v3/onchain/networks/solana";
const PUBLIC = "https://api.geckoterminal.com/api/v2/networks/solana";
const TIMEOUT_MS = Number(process.env.CG_TIMEOUT_MS) || 8000;

type Fetch = typeof fetch;

export interface CoinGeckoOptions {
  apiKey?: string;
  fetchImpl?: Fetch;
  now?: () => Date;
}

const num = (x: unknown) => {
  const n = typeof x === "string" ? Number(x) : typeof x === "number" ? x : NaN;
  return Number.isFinite(n) ? n : NaN;
};

const PUBLIC_HEADERS = { accept: "application/json" };

export class CoinGecko {
  base: string;
  source: TokenSnapshot["source"];
  private headers: Record<string, string>;
  private f: Fetch;
  private now: () => Date;

  constructor(opts: CoinGeckoOptions = {}) {
    const key = opts.apiKey ?? process.env.COINGECKO_API_KEY;
    this.base = key ? PRO : PUBLIC;
    this.source = key ? "coingecko-pro" : "geckoterminal-public";
    this.headers = { accept: "application/json", ...(key ? { "x-cg-pro-api-key": key } : {}) };
    this.f = opts.fetchImpl ?? fetch;
    this.now = opts.now ?? (() => new Date());
  }

  /** Pro key rejected (expired/revoked): use the public API from now on. */
  private dropToPublic() {
    this.base = PUBLIC;
    this.source = "geckoterminal-public";
    this.headers = { ...PUBLIC_HEADERS };
  }

  /** GET a path relative to the onchain root (no /networks/solana). Falls back to public on 401/403. */
  private async raw(rootPath: string, label: string): Promise<any> {
    const root = () => this.base.replace(/\/networks\/solana$/, "");
    const viaPro = this.source === "coingecko-pro";
    let res = await this.f(`${root()}${rootPath}`, { headers: this.headers, signal: AbortSignal.timeout(TIMEOUT_MS) });
    // viaPro is captured per request: parallel calls that all hit the dead key each retry on public.
    if ((res.status === 401 || res.status === 403) && viaPro) {
      if (this.source === "coingecko-pro") this.dropToPublic();
      res = await this.f(`${root()}${rootPath}`, { headers: this.headers, signal: AbortSignal.timeout(TIMEOUT_MS) });
    }
    if (!res.ok) throw new Error(`CoinGecko ${res.status} on ${label}`);
    return res.json();
  }

  private async get(path: string): Promise<any> {
    return this.raw(`/networks/solana${path}`, path.split("?")[0]);
  }

  async snapshot(mint: string): Promise<TokenSnapshot> {
    const errors: string[] = [];
    const fetchedAt = this.now().toISOString();

    const [tokenR, poolsR] = await Promise.allSettled([
      this.get(`/tokens/${mint}`),
      this.get(`/tokens/${mint}/pools?page=1`),
    ]);

    const t = tokenR.status === "fulfilled" ? tokenR.value?.data?.attributes : null;
    if (!t) errors.push(tokenR.status === "rejected" ? String(tokenR.reason?.message ?? tokenR.reason) : "token not found");

    const pools: PoolSnapshot[] = [];
    if (poolsR.status === "fulfilled") {
      for (const p of poolsR.value?.data ?? []) {
        const a = p.attributes ?? {};
        // Only pools where our token is the base token give a direct sell price.
        const baseId: string = p.relationships?.base_token?.data?.id ?? "";
        const isBase = baseId.endsWith(mint);
        const tx = a.transactions?.h24 ?? {};
        pools.push({
          address: a.address,
          dex: p.relationships?.dex?.data?.id ?? "unknown",
          name: a.name ?? "",
          reserveUsd: num(a.reserve_in_usd),
          priceUsd: isBase ? num(a.base_token_price_usd) : num(a.quote_token_price_usd),
          volume24hUsd: num(a.volume_usd?.h24),
          txns24h: (Number(tx.buys) || 0) + (Number(tx.sells) || 0),
          createdAt: a.pool_created_at ?? null,
        });
      }
    } else {
      errors.push(String(poolsR.reason?.message ?? poolsR.reason));
    }

    // Daily closes from the deepest pool (30 days) and holder concentration are independent: fetch in parallel.
    const deepest = [...pools].filter((p) => p.reserveUsd > 0).sort((a, b) => b.reserveUsd - a.reserveUsd)[0];
    const history = async (): Promise<number[]> => {
      if (!deepest) return [];
      try {
        const o = await this.get(`/pools/${deepest.address}/ohlcv/day?limit=30&currency=usd&token=${mint}`);
        const list: number[][] = o?.data?.attributes?.ohlcv_list ?? [];
        return list
          .slice()
          .sort((a, b) => a[0] - b[0])
          .map((c) => num(c[4]))
          .filter((x) => x > 0);
      } catch (e: any) {
        errors.push(`ohlcv: ${e.message ?? e}`);
        return [];
      }
    };
    // Holder concentration (Pro only; Beta at CoinGecko). Unknown is penalised, never ignored.
    const holders = async (): Promise<number | null> => {
      if (this.source !== "coingecko-pro") return null;
      try {
        const h = await this.get(`/tokens/${mint}/top_holders?holders=10`);
        const hs: any[] = h?.data?.attributes?.holders ?? [];
        return hs.length ? hs.slice(0, 10).reduce((s, x) => s + (num(x.percentage) || 0), 0) / 100 : null;
      } catch {
        return null; // non-blocking; engine applies the "unknown" penalty
      }
    };
    const [dailyCloses, top10] = await Promise.all([history(), holders()]);

    return {
      mint,
      symbol: t?.symbol ?? "?",
      name: t?.name ?? "Unknown",
      decimals: Number.isFinite(num(t?.decimals)) ? num(t?.decimals) : 0,
      imageUrl: typeof t?.image_url === "string" && t.image_url.startsWith("https://") ? t.image_url : null,
      priceUsd: num(t?.price_usd),
      marketCapUsd: Number.isFinite(num(t?.market_cap_usd)) ? num(t?.market_cap_usd) : null,
      fdvUsd: Number.isFinite(num(t?.fdv_usd)) ? num(t?.fdv_usd) : null,
      pools,
      dailyCloses,
      top10HolderPct: top10,
      fetchedAt,
      source: this.source, // read after the fetches: reflects a mid-request fallback
      sourceErrors: errors,
    };
  }

  /** Find Solana tokens by name or symbol: pools search, grouped by base token, deepest first. */
  async search(query: string): Promise<SearchHit[]> {
    const body = await this.raw(`/search/pools?query=${encodeURIComponent(query)}&network=solana&include=base_token`, "/search/pools");
    return parseSearch(body);
  }

  /** USD prices for up to 30 Solana mints per call (CoinGecko onchain simple token price). */
  async prices(mints: string[]): Promise<Record<string, number>> {
    const out: Record<string, number> = {};
    for (let i = 0; i < mints.length; i += 30) {
      const chunk = mints.slice(i, i + 30);
      const j: any = await this.raw(`/simple/networks/solana/token_price/${chunk.join(",")}`, "/simple/token_price");
      for (const [m, v] of Object.entries(j?.data?.attributes?.token_prices ?? {})) {
        const n = num(v);
        if (n > 0) out[m] = n;
      }
    }
    return out;
  }

  /** Base-token mints of Solana pools trending on CoinGecko right now. */
  async trendingMints(): Promise<string[]> {
    const r = await this.get(`/trending_pools?page=1`);
    const out: string[] = [];
    for (const p of r?.data ?? []) {
      const id: string = p.relationships?.base_token?.data?.id ?? "";
      const m = id.replace(/^solana_/, "");
      if (m && !out.includes(m)) out.push(m);
    }
    return out;
  }
}

export interface SearchHit {
  mint: string;
  symbol: string;
  name: string;
  imageUrl: string | null;
  liquidityUsd: number;
}

const QUOTES = new Set([
  "So11111111111111111111111111111111111111112",
  "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
  "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB",
]);

export function parseSearch(body: any, limit = 8): SearchHit[] {
  const meta = new Map<string, any>();
  for (const t of body?.included ?? []) if (t?.attributes?.address) meta.set(t.attributes.address, t.attributes);
  const hits = new Map<string, SearchHit>();
  for (const p of body?.data ?? []) {
    const mint = String(p.relationships?.base_token?.data?.id ?? "").replace(/^solana_/, "");
    if (!mint || QUOTES.has(mint)) continue;
    const m = meta.get(mint) ?? {};
    const liq = num(p.attributes?.reserve_in_usd) || 0;
    const h = hits.get(mint);
    if (h) h.liquidityUsd += liq;
    else
      hits.set(mint, {
        mint,
        symbol: m.symbol ?? String(p.attributes?.name ?? "?").split(" / ")[0],
        name: m.name ?? "",
        imageUrl: typeof m.image_url === "string" && m.image_url.startsWith("https://") ? m.image_url : null,
        liquidityUsd: liq,
      });
  }
  return [...hits.values()].sort((a, b) => b.liquidityUsd - a.liquidityUsd).slice(0, limit);
}
