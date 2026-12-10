// CLI: npm run check -- <mint> [positionUsd]
// Prints the verdict a lender would see. Exit code 0 = PRICED, 2 = UNPRICEABLE, 1 = input error.
import "dotenv/config";
import { makeService, InputError } from "../src/service.js";

const [mint, pos = "100000"] = process.argv.slice(2);
const assess = makeService();
try {
  const r = await assess(mint ?? "", Number(pos));
  const v = r.verdict;
  console.log(`\n${r.token.name} (${r.token.symbol})  position $${v.positionUsd.toLocaleString()}`);
  console.log(`Status: ${v.status}   Haircut: ${(v.haircut * 100).toFixed(1)}%   Max LTV: ${(v.maxLtv * 100).toFixed(0)}%`);
  console.log(`Realizable: $${v.realizableUsd.toLocaleString()}   Market cap: ${v.marketCapUsd ? "$" + Math.round(v.marketCapUsd).toLocaleString() : "n/a"}`);
  console.log(`Sellable at 2/5/10% slippage: $${Math.round(v.sellableUsd.at2pct).toLocaleString()} / $${Math.round(v.sellableUsd.at5pct).toLocaleString()} / $${Math.round(v.sellableUsd.at10pct).toLocaleString()}`);
  for (const x of v.rules) console.log(`  ${x.pass ? "PASS" : x.blocking ? "BLOCK" : "WARN"}  ${x.label}: ${x.value}  (${x.threshold})`);
  if (v.reasons.length) console.log(`Reasons: ${v.reasons.join(" | ")}`);
  console.log(`Hash: ${v.hash}`);
  console.log(`Receipt: ${r.receipt?.explorer ?? r.receipt?.status ?? "none"}${r.receipt?.error ? " (" + r.receipt.error + ")" : ""}`);
  console.log(`Source: ${v.inputs.source}. ${r.attribution}\n`);
  process.exit(v.status === "PRICED" ? 0 : 2);
} catch (e: any) {
  console.error(e instanceof InputError ? e.message : e);
  process.exit(1);
}
