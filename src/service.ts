import { appendFile, mkdir } from "node:fs/promises";
import { evaluate, isValidMint } from "./core/haircut.js";
import type { ExitQuote, TokenSnapshot, Verdict } from "./core/types.js";
import { CoinGecko } from "./integrations/coingecko.js";
import { exitQuote } from "./integrations/jupiter.js";
import { writeReceipt, type Receipt } from "./integrations/receipt.js";

export interface Assessment {
  verdict: Verdict;
  quote: ExitQuote | null;
  receipt: Receipt | null;
  token: { name: string; symbol: string; imageUrl: string | null; priceUsd: number; fdvUsd: number | null };
  pools: TokenSnapshot["pools"];
  attribution: "Data provided by CoinGecko";
  cached: boolean;
}

export class InputError extends Error {}

export interface Deps {
  cg?: CoinGecko;
  quote?: typeof exitQuote;
  receipt?: typeof writeReceipt | null;
  now?: () => Date;
  evidencePath?: string | null;
}

const CACHE_MS = 60_000;

export function makeService(deps: Deps = {}) {
  const cg = deps.cg ?? new CoinGecko();
  const quote = deps.quote ?? exitQuote;
  const receipt = deps.receipt === undefined ? writeReceipt : deps.receipt;
  const now = deps.now ?? (() => new Date());
  const evidencePath = deps.evidencePath === undefined ? (process.env.EVIDENCE_PATH ?? (process.env.VERCEL ? "/tmp/tline/evidence.jsonl" : "data/evidence.jsonl")) : deps.evidencePath;

  const cache = new Map<string, { at: number; value: Assessment }>();
  const inflight = new Map<string, Promise<Assessment>>();

  async function run(mint: string, positionUsd: number): Promise<Assessment> {
    const snap = await cg.snapshot(mint);
    const q = snap.sourceErrors.length || !(snap.priceUsd > 0)
      ? null
      : await quote(mint, snap.decimals, snap.priceUsd, positionUsd);
    const verdict = evaluate(snap, positionUsd, q, now());
    const r = receipt ? await receipt(verdict) : null;
    const out: Assessment = {
      verdict,
      quote: q,
      receipt: r,
      token: { name: snap.name, symbol: snap.symbol, imageUrl: snap.imageUrl ?? null, priceUsd: snap.priceUsd, fdvUsd: snap.fdvUsd },
      pools: snap.pools,
      attribution: "Data provided by CoinGecko",
      cached: false,
    };
    if (evidencePath) {
      await mkdir(evidencePath.split("/").slice(0, -1).join("/") || ".", { recursive: true });
      await appendFile(
        evidencePath,
        JSON.stringify({ at: now().toISOString(), mint, positionUsd, status: verdict.status, haircut: verdict.haircut, hash: verdict.hash, jupiter: q?.impact ?? null, receipt: r?.signature ?? r?.status ?? null, reasons: verdict.reasons }) + "\n",
      );
    }
    return out;
  }

  return async function assess(mint: string, positionUsd: number): Promise<Assessment> {
    mint = (mint ?? "").trim();
    if (!isValidMint(mint)) throw new InputError("Not a valid Solana mint address.");
    if (!Number.isFinite(positionUsd) || positionUsd < 100 || positionUsd > 1e9) {
      throw new InputError("Position must be between $100 and $1,000,000,000.");
    }
    const key = `${mint}:${Math.round(positionUsd)}`;
    const hit = cache.get(key);
    if (hit && now().getTime() - hit.at < CACHE_MS) return { ...hit.value, cached: true };
    const running = inflight.get(key);
    if (running) return running; // duplicate request joins the one already in flight

    const p = run(mint, Math.round(positionUsd))
      .then((v) => {
        if (cache.size > 1000) cache.clear(); // bound memory on a long-lived instance
        cache.set(key, { at: now().getTime(), value: v });
        return v;
      })
      .finally(() => inflight.delete(key));
    inflight.set(key, p);
    return p;
  };
}
