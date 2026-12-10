import { describe, expect, it } from "vitest";
import { bagSvg, money, renderPng, verdictSvg } from "../src/card.js";

const verdict = (over: Record<string, unknown> = {}) => ({
  verdict: {
    mint: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN", symbol: "JUP", positionUsd: 100000, status: "PRICED",
    haircut: 0.287, maxLtv: 0.71, realizableUsd: 71340, marketCapUsd: 661_700_000,
    sellableUsd: { at2pct: 20000, at5pct: 80000, at10pct: 171502 }, reasons: [], ...over,
  },
  token: { symbol: "JUP" },
}) as any;

describe("share card", () => {
  it("formats money the way the page does", () => {
    expect(money(661_700_000)).toBe("$661.7M");
    expect(money(171502)).toBe("$172k");
    expect(money(71340)).toBe("$71.3k");
    expect(money(null)).toBe("n/a");
  });

  it("shows paper vs real for a priced verdict", () => {
    const svg = verdictSvg(verdict());
    expect(svg).toContain("$661.7M");
    expect(svg).toContain("$172k");
    expect(svg).toContain("28.7%");
    expect(svg).toContain("PRICED");
    expect(svg).toContain("Data provided by CoinGecko");
  });

  it("never shows a haircut below 100% for an unpriceable verdict", () => {
    const svg = verdictSvg(verdict({ status: "UNPRICEABLE", haircut: 1, maxLtv: 0, reasons: ["Total pool liquidity: $0"] }));
    expect(svg).toContain("UNPRICEABLE");
    expect(svg).toContain("100%");
    expect(svg).not.toContain("28.7%");
  });

  it("escapes token names", () => {
    const svg = verdictSvg(verdict({ symbol: "<x&y>" }));
    expect(svg).toContain("&lt;x&amp;y&gt;");
    expect(svg).not.toContain("<x&y>");
  });

  it("summarises a wallet", () => {
    const svg = bagSvg({ owner: "5dSArCafNYy3AhWYMAY7VT7greBYzsJ4TDfU7jyESBB8", tokensHeld: 66, paperUsd: 1_227_988, collateralUsd: 575_037, borrowUsd: 564_845,
      rows: [{ symbol: "$WIF", status: "PRICED", haircut: 0.532 }, { symbol: "CCC", status: "UNPRICEABLE", haircut: 1 }] } as any);
    expect(svg).toContain("5dSA…SBB8");
    expect(svg).toContain("$1.2M");
    expect(svg).toContain("$575k");
    expect(svg).toContain("$WIF 53.2% cut");
  });

  it("renders a 1200x630 PNG", async () => {
    const png = await renderPng(verdictSvg(verdict()), process.cwd());
    expect(png.subarray(1, 4).toString()).toBe("PNG");
    expect(png.readUInt32BE(16)).toBe(1200);
    expect(png.readUInt32BE(20)).toBe(630);
  });
});
