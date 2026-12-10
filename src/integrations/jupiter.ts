import type { ExitQuote } from "../core/types.js";

/**
 * Independent exit check: ask Jupiter (Solana's DEX aggregator) what selling the
 * position into USDC would actually return right now. No transaction is sent.
 */
const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const JUP = process.env.JUPITER_QUOTE_URL ?? "https://lite-api.jup.ag/swap/v1/quote";

export async function exitQuote(
  mint: string,
  decimals: number,
  priceUsd: number,
  positionUsd: number,
  fetchImpl: typeof fetch = fetch,
): Promise<ExitQuote> {
  const base: ExitQuote = { ok: false, requestedUsd: positionUsd, outUsd: null, impact: null, route: null };
  if (!(priceUsd > 0) || !Number.isInteger(decimals) || decimals < 0) {
    return { ...base, error: "no reference price" };
  }
  if (mint === USDC) return { ...base, ok: true, outUsd: positionUsd, impact: 0, route: "identity" };

  const raw = BigInt(Math.floor((positionUsd / priceUsd) * 10 ** Math.min(decimals, 12))) *
    10n ** BigInt(Math.max(0, decimals - 12));
  if (raw <= 0n) return { ...base, error: "position too small" };

  const url = `${JUP}?inputMint=${mint}&outputMint=${USDC}&amount=${raw}&slippageBps=5000&swapMode=ExactIn`;
  try {
    const res = await fetchImpl(url, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) return { ...base, error: `Jupiter ${res.status}` };
    const q: any = await res.json();
    const out = Number(q.outAmount) / 1e6; // USDC has 6 decimals
    if (!Number.isFinite(out)) return { ...base, error: "no route" };
    const labels = (q.routePlan ?? []).map((r: any) => r.swapInfo?.label).filter(Boolean);
    return {
      ok: true,
      requestedUsd: positionUsd,
      outUsd: out,
      impact: Math.max(0, Math.min(1, 1 - out / positionUsd)),
      route: labels.join(" > ") || null,
    };
  } catch (e: any) {
    return { ...base, error: e?.name === "TimeoutError" ? "Jupiter timeout" : `Jupiter error: ${e?.message ?? e}` };
  }
}
