// Share card: a 1200x630 PNG of one verdict or one wallet, for X link previews.
// Built as SVG from the same numbers the page shows, then rasterised with resvg.
import { existsSync } from "node:fs";
import { join } from "node:path";
import type { Assessment } from "./service.js";
import type { Bag } from "./bag.js";

const W = 1200, H = 630;
const BG = "#06070d", INK = "#eef1f8", MUTE = "#a3abc0", DIM = "#8b93ad", GREEN = "#19fb9b", VIOLET = "#9945ff", AMBER = "#fbbf24", RED = "#ff5d7a";

export const money = (n: number | null) =>
  n == null ? "n/a" : n >= 1e9 ? `$${(n / 1e9).toFixed(2)}B` : n >= 1e6 ? `$${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `$${(n / 1e3).toFixed(n >= 1e5 ? 0 : 1)}k` : `$${Math.round(n)}`;
const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + "…" : s);
const riskColor = (ltv: number) => (ltv >= 0.6 ? GREEN : ltv >= 0.3 ? AMBER : RED); // same bands as the page

function frame(body: string) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
<defs><linearGradient id="g" x1="0" x2="1"><stop offset="0" stop-color="${VIOLET}"/><stop offset="1" stop-color="${GREEN}"/></linearGradient>
<radialGradient id="glow" cx=".85" cy="0" r=".9"><stop offset="0" stop-color="${VIOLET}" stop-opacity=".28"/><stop offset="1" stop-color="${VIOLET}" stop-opacity="0"/></radialGradient></defs>
<rect width="${W}" height="${H}" fill="${BG}"/><rect width="${W}" height="${H}" fill="url(#glow)"/>
<rect x="0" y="0" width="${W}" height="8" fill="url(#g)"/>
<g font-family="Inter">
<rect x="64" y="54" width="44" height="44" rx="11" fill="url(#g)"/><rect x="75" y="73" width="22" height="6" rx="3" fill="${BG}"/>
<text x="124" y="87" font-size="30" font-weight="700" fill="${INK}">TLine</text>
<text x="1136" y="87" font-size="22" fill="${MUTE}" text-anchor="end">Not market cap. What you could actually sell it for.</text>
${body}
<line x1="64" y1="556" x2="1136" y2="556" stroke="#22263a" stroke-width="2"/>
<text x="64" y="594" font-size="22" font-weight="500" fill="${INK}">tline-nine.vercel.app</text>
<text x="1136" y="594" font-size="20" fill="${DIM}" text-anchor="end">Data provided by CoinGecko · Solana</text>
</g></svg>`;
}

function stat(x: number, label: string, value: string, color = INK) {
  return `<text x="${x}" y="470" font-size="20" font-weight="500" fill="${DIM}" letter-spacing="2">${label}</text>
<text x="${x}" y="516" font-size="40" font-weight="700" fill="${color}">${esc(value)}</text>`;
}

export function verdictSvg(a: Assessment): string {
  const v = a.verdict;
  const sym = esc(clip(v.symbol || a.token.symbol || "Unknown token", 14));
  const priced = v.status === "PRICED";
  const head = `<text x="64" y="176" font-size="64" font-weight="700" fill="${INK}">${sym}</text>
<text x="64" y="218" font-size="26" fill="${MUTE}">${esc(money(v.positionUsd))} position, priced at its real exit</text>`;
  const big = `<text x="64" y="306" font-size="22" font-weight="500" fill="${DIM}" letter-spacing="2">MARKET CAP</text>
<text x="64" y="370" font-size="62" font-weight="700" fill="${INK}">${esc(money(v.marketCapUsd))}</text>
<text x="560" y="306" font-size="22" font-weight="500" fill="${DIM}" letter-spacing="2">SELLABLE AT 10% SLIPPAGE</text>
<text x="560" y="370" font-size="62" font-weight="700" fill="${priced ? GREEN : MUTE}">${esc(money(v.sellableUsd.at10pct))}</text>
<line x1="64" y1="418" x2="1136" y2="418" stroke="#22263a" stroke-width="2"/>`;
  const stats = priced
    ? stat(64, "HAIRCUT", pct(v.haircut), riskColor(v.maxLtv)) + stat(360, "MAX LTV", `${Math.round(v.maxLtv * 100)}%`, riskColor(v.maxLtv)) + stat(640, "REALIZABLE", money(v.realizableUsd)) + stat(920, "VERDICT", "PRICED", GREEN)
    : stat(64, "HAIRCUT", "100%", RED) + stat(360, "VERDICT", "UNPRICEABLE", RED) +
      `<text x="760" y="470" font-size="20" font-weight="500" fill="${DIM}" letter-spacing="2">WHY</text><text x="760" y="508" font-size="20" fill="${MUTE}">${esc(clip(v.reasons[0] ?? "Data failed a rule", 32))}</text>`;
  return frame(head + big + stats);
}

export function bagSvg(b: Bag): string {
  const owner = `${b.owner.slice(0, 4)}…${b.owner.slice(-4)}`;
  const survive = b.paperUsd > 0 ? b.collateralUsd / b.paperUsd : 0;
  const top = b.rows.filter((r) => r.status !== "NOT_SCORED").slice(0, 3)
    .map((r) => `${clip(r.symbol, 10)} ${r.status === "PRICED" ? pct(r.haircut) + " cut" : "unpriceable"}`).join("   ·   ");
  const body = `<text x="64" y="176" font-size="56" font-weight="700" fill="${INK}">Wallet ${esc(owner)}</text>
<text x="64" y="218" font-size="26" fill="${MUTE}">${b.tokensHeld} tokens held, read from Solana mainnet</text>
<text x="64" y="306" font-size="22" font-weight="500" fill="${DIM}" letter-spacing="2">ON PAPER</text>
<text x="64" y="370" font-size="62" font-weight="700" fill="${INK}">${esc(money(b.paperUsd))}</text>
<text x="560" y="306" font-size="22" font-weight="500" fill="${DIM}" letter-spacing="2">WORTH AS COLLATERAL</text>
<text x="560" y="370" font-size="62" font-weight="700" fill="${GREEN}">${esc(money(b.collateralUsd))}</text>
<line x1="64" y1="418" x2="1136" y2="418" stroke="#22263a" stroke-width="2"/>
${stat(64, "SURVIVES", pct(survive), riskColor(survive))}${stat(360, "COULD BORROW", money(b.borrowUsd))}
<text x="640" y="470" font-size="20" font-weight="500" fill="${DIM}" letter-spacing="2">LARGEST POSITIONS</text>
<text x="640" y="508" font-size="22" fill="${MUTE}">${esc(clip(top || "none priced", 44))}</text>`;
  return frame(body);
}

let fontFiles: string[] | null = null;
function fonts(root: string) {
  if (fontFiles) return fontFiles;
  for (const base of [process.cwd(), root]) {
    const f = ["Inter-Bold.ttf", "Inter-Medium.ttf", "Inter-Regular.ttf"].map((n) => join(base, "web/fonts", n));
    if (f.every((p) => existsSync(p))) return (fontFiles = f);
  }
  throw new Error("web/fonts missing");
}

export async function renderPng(svg: string, root: string): Promise<Buffer> {
  const { Resvg } = await import("@resvg/resvg-js");
  const r = new Resvg(svg, { font: { fontFiles: fonts(root), loadSystemFonts: false, defaultFontFamily: "Inter" }, fitTo: { mode: "width", value: W } });
  return Buffer.from(r.render().asPng());
}
