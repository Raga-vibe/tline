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
const board = makeLeaderboard(makeService({ cg: realCg, receipt: null, evidencePath: null }), () => realCg.trendingMints());

function send(res: any, code: number, body: unknown, type = "application/json") {
  res.writeHead(code, { "content-type": type, "access-control-allow-origin": "*", "cache-control": "no-store" });
  res.end(typeof body === "string" ? body : JSON.stringify(body, null, 2));
}

async function readIndex() {
  for (const base of [process.cwd(), root]) {
    try { return await readFile(join(base, "web/index.html"), "utf8"); } catch {}
  }
  throw new Error("web/index.html missing");
}

export async function handle(req: IncomingMessage, res: ServerResponse) {
  const url = new URL(req.url ?? "/", "http://x");
  // Vercel rewrite passes the original path as __p.
  const p = url.searchParams.get("__p");
  if (p !== null) {
    url.pathname = p.startsWith("/") ? p : `/${p}`;
    url.searchParams.delete("__p");
  }
  try {
    if (url.pathname === "/api/health") return send(res, 200, { ok: true });
    if (url.pathname === "/api/rules") return send(res, 200, RULES);
    if (url.pathname === "/api/leaderboard") {
      const position = Number(url.searchParams.get("position") ?? 100000);
      if (![10000, 100000, 1000000].includes(position)) return send(res, 400, { error: "position must be 10000, 100000 or 1000000" });
      return send(res, 200, await board(position));
    }
    const m = url.pathname.match(/^\/api\/haircut\/([^/]+)$/);
    if (m) {
      const position = Number(url.searchParams.get("position") ?? 100000);
      const sim = url.searchParams.get("simulate") as keyof typeof drills | null;
      const fn = sim && drills[sim] ? drills[sim] : assess;
      return send(res, 200, { ...(await fn(decodeURIComponent(m[1]), position)), simulated: sim && drills[sim] ? sim : null });
    }
    if (url.pathname === "/" || url.pathname === "/index.html") {
      return send(res, 200, await readIndex(), "text/html; charset=utf-8");
    }
    return send(res, 404, { error: "not found" });
  } catch (e: any) {
    if (e instanceof InputError) return send(res, 400, { error: e.message });
    console.error(e);
    return send(res, 502, { error: "Upstream failure. TLine returns no verdict rather than a guessed one." });
  }
}
