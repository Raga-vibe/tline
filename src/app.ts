import "dotenv/config";
import type { IncomingMessage, ServerResponse } from "node:http";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { InputError, makeService } from "./service.js";
import { RULES } from "./core/haircut.js";
import { CoinGecko } from "./integrations/coingecko.js";
import type { ExitQuote } from "./core/types.js";
import { makeLeaderboard } from "./leaderboard.js";
import { makeBag } from "./bag.js";
import { walletHoldings } from "./integrations/wallet.js";
import { bagSvg, renderPng, verdictSvg } from "./card.js";

// Labelled failure drills for the demo. Real code path, one dependency forced to fail.
const realCg = new CoinGecko();
const drills = {
  outage: makeService({
    cg: { snapshot: async (m: string) => ({ ...(await realCg.snapshot(m)), sourceErrors: ["SIMULATED: CoinGecko unavailable"] }) } as unknown as CoinGecko,
    receipt: null,
    evidencePath: null,
  }),
  jupiter_down: makeService({
    cg: realCg,
    quote: async (_m, _d, _p, pos): Promise<ExitQuote> => ({ ok: false, requestedUsd: pos, outUsd: null, impact: null, route: null, error: "SIMULATED: Jupiter unreachable" }),
    receipt: null,
    evidencePath: null,
  }),
};

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const assess = makeService();
// Leaderboard rows reuse the verdict engine but write no receipts or evidence lines.
// Preview verdicts (page-load example) skip the Solana receipt; a user's own check writes one.
const preview = makeService({ cg: realCg, receipt: null, evidencePath: null });
const searchCache = new Map<string, { at: number; hits: unknown }>();
const board = makeLeaderboard(makeService({ cg: realCg, receipt: null, evidencePath: null }), () => realCg.trendingMints());

// Bag rows reuse the verdict engine without receipts (one receipt per user-requested single verdict).
const bag = makeBag(preview, (o) => walletHoldings(o), (m) => realCg.prices(m));

const SECURITY_HEADERS = {
  "x-content-type-options": "nosniff",
  "referrer-policy": "strict-origin-when-cross-origin",
  "x-frame-options": "DENY",
};
// Inline script and styles are part of the no-build page; this policy blocks framing, plugins and base-tag hijacks.
const HTML_CSP = "frame-ancestors 'none'; base-uri 'self'; object-src 'none'; form-action 'self'";

function send(res: ServerResponse, code: number, body: unknown, type = "application/json", cache = "no-store") {
  const headers: Record<string, string> = { "content-type": type, "access-control-allow-origin": "*", "cache-control": code === 200 ? cache : "no-store", ...SECURITY_HEADERS };
  if (type.startsWith("text/html")) headers["content-security-policy"] = HTML_CSP;
  res.writeHead(code, headers);
  res.end(typeof body === "string" ? body : JSON.stringify(body, null, 2));
}

// Public, read-only answers that are identical for every visitor can sit in Vercel's CDN briefly.
const CDN_SHORT = "public, max-age=0, s-maxage=60, stale-while-revalidate=300";

/** Decode one path segment; a malformed escape is the caller's input error, not an upstream failure. */
function segment(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    throw new InputError("Malformed address in the URL.");
  }
}

const JUP = "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN";
const attr = (v: string) => v.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

// Link previews: a shared ?mint= or ?wallet= link unfurls on X as that verdict's card.
function shareMeta(url: URL, origin: string) {
  const q = new URLSearchParams();
  const wallet = url.searchParams.get("wallet");
  if (wallet) q.set("wallet", wallet);
  else {
    q.set("mint", url.searchParams.get("mint") ?? JUP);
    q.set("position", url.searchParams.get("position") ?? "100000");
  }
  const img = attr(`${origin}/api/card?${q}`);
  const page = attr(`${origin}${url.pathname}${url.search}`);
  return [
    `<meta property="og:image" content="${img}" />`,
    `<meta property="og:image:width" content="1200" /><meta property="og:image:height" content="630" />`,
    `<meta property="og:url" content="${page}" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<meta name="twitter:title" content="TLine · Not market cap. What you could actually sell it for." />`,
    `<meta name="twitter:image" content="${img}" />`,
  ].join("\n");
}

async function readIndex() {
  for (const base of [process.cwd(), root]) {
    try { return await readFile(join(base, "web/index.html"), "utf8"); } catch {}
  }
  throw new Error("web/index.html missing");
}

export async function handle(req: IncomingMessage, res: ServerResponse) {
  try {
    const url = new URL(req.url ?? "/", "http://x");
    // Vercel rewrite passes the original path as __p.
    const p = url.searchParams.get("__p");
    if (p !== null) {
      url.pathname = p.startsWith("/") ? p : `/${p}`;
      url.searchParams.delete("__p");
    }
    if (url.pathname === "/api/health") return send(res, 200, { ok: true });
    if (url.pathname === "/api/rules") return send(res, 200, RULES, "application/json", CDN_SHORT);
    if (url.pathname === "/api/leaderboard") {
      const position = Number(url.searchParams.get("position") ?? 100000);
      if (![10000, 100000, 1000000].includes(position)) return send(res, 400, { error: "position must be 10000, 100000 or 1000000" });
      return send(res, 200, await board(position), "application/json", CDN_SHORT);
    }
    if (url.pathname === "/api/search") {
      const q = (url.searchParams.get("q") ?? "").trim().toLowerCase();
      if (q.length < 2 || q.length > 40) return send(res, 400, { error: "q must be 2 to 40 characters" });
      const hit = searchCache.get(q);
      if (hit && Date.now() - hit.at < 5 * 60_000) return send(res, 200, hit.hits, "application/json", CDN_SHORT);
      const hits = { query: q, results: await realCg.search(q), attribution: "Data provided by CoinGecko" };
      if (searchCache.size > 500) searchCache.clear();
      searchCache.set(q, { at: Date.now(), hits });
      return send(res, 200, hits, "application/json", CDN_SHORT);
    }
    const w = url.pathname.match(/^\/api\/bag\/([^/]+)$/);
    if (w) return send(res, 200, await bag(segment(w[1])));
    const m = url.pathname.match(/^\/api\/haircut\/([^/]+)$/);
    if (m) {
      const position = Number(url.searchParams.get("position") ?? 100000);
      const sim = url.searchParams.get("simulate");
      // Own keys only: "constructor" or "toString" must not reach Object.prototype.
      if (sim !== null && !Object.hasOwn(drills, sim)) return send(res, 400, { error: "simulate must be outage or jupiter_down" });
      const drill = sim !== null ? drills[sim as keyof typeof drills] : null;
      const fn = drill ?? (url.searchParams.get("preview") === "1" ? preview : assess);
      return send(res, 200, { ...(await fn(segment(m[1]), position)), simulated: drill ? sim : null });
    }
    if (url.pathname === "/api/card") {
      const wallet = url.searchParams.get("wallet");
      const svg = wallet
        ? bagSvg(await bag(wallet))
        : verdictSvg(await preview(url.searchParams.get("mint") ?? JUP, Number(url.searchParams.get("position") ?? 100000)));
      const png = await renderPng(svg, root);
      res.writeHead(200, { "content-type": "image/png", "cache-control": "public, max-age=600, s-maxage=600", "access-control-allow-origin": "*", ...SECURITY_HEADERS });
      return res.end(png);
    }
    if (url.pathname === "/" || url.pathname === "/index.html") {
      const host = (req.headers["x-forwarded-host"] as string) ?? req.headers.host ?? "tline-nine.vercel.app";
      const proto = (req.headers["x-forwarded-proto"] as string) ?? (host.startsWith("localhost") ? "http" : "https");
      const html = (await readIndex()).replace('<meta name="theme-color"', shareMeta(url, `${proto}://${host}`) + '\n<meta name="theme-color"');
      return send(res, 200, html, "text/html; charset=utf-8");
    }
    return send(res, 404, { error: "not found" });
  } catch (e: any) {
    if (e instanceof InputError || e instanceof URIError) return send(res, 400, { error: e instanceof InputError ? e.message : "Malformed URL." });
    console.error(e);
    return send(res, 502, { error: "Upstream failure. TLine returns no verdict rather than a guessed one." });
  }
}
