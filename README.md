# TLine

**Not market cap. What you could actually sell it for.**

TLine tells a Solana lender how much a long-tail token is really worth as collateral: a haircut and a max LTV, priced from the liquidity that exists today. Bad or missing data gives zero, never a guess.

[![CI](https://github.com/Raga-vibe/tline/actions/workflows/ci.yml/badge.svg)](https://github.com/Raga-vibe/tline/actions/workflows/ci.yml)

**Live demo: https://tline-nine.vercel.app** · [Demo video (1:53) + submission post on X](https://x.com/RagaCrypt/status/2131751771072598247) · [Pitch deck (PDF)](docs/TLine-deck.pdf) · [Build log on X](https://x.com/ragacrypt/status/2131074081827246157) · [Update: wallet check + share cards](https://x.com/RagaCrypt/status/2131394860230017146) · API: [/api/haircut/JUP](https://tline-nine.vercel.app/api/haircut/JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN?position=100000) · [/api/leaderboard](https://tline-nine.vercel.app/api/leaderboard)

![TLine: JUP market cap vs what is actually sellable, with a live verdict](docs/screenshots/hero.png)

Built for **Long Tail** (CoinGecko API x Superteam, Analytics track), from scratch during the hackathon. Data provided by [CoinGecko](https://www.coingecko.com/en/api).

## Proof
| Sponsor | What runs | Proof |
|---|---|---|
| CoinGecko API (Pro, onchain) | pools, reserves, trades, OHLCV, holders, search, trending, wallet prices | [live evidence log](docs/evidence/README.md) |
| Solana Memo program (devnet) | verdict sha256 receipt | [JUP $100k tx](https://explorer.solana.com/tx/2hmUMGqMar9cxQH4b9vmxAMBhACv1mPUhx2vVNuJN73xHo9qUNfj1e5hU5fKMJCafov8GJgWSLC5TfJ62tBQmwf1?cluster=devnet) · [refusal tx](https://explorer.solana.com/tx/5NtP5J6DhNdHZVdKLM5jxEwsfLy51sR1tQxcgrRuRcpEochN7CDuYR7ozzVwwAKSkhh7NEtwj6axes2T3CPWEjDK?cluster=devnet) |
| Solana wallets (mainnet RPC) | read any wallet's tokens, score each position | [sample wallet](https://tline-nine.vercel.app/?wallet=5dSArCafNYy3AhWYMAY7VT7greBYzsJ4TDfU7jyESBB8) |
| Jupiter | live exit quote, the worse of model and quote wins | quote impact in each [evidence file](docs/evidence/) |

Live example (Dec 11, 2026): **JUP** has a market cap of over $600M but only **about $165k** sellable at 10% slippage. A $100k position gets about a 29% haircut (max LTV 71%). At $1M the position is bigger than the exit that exists: when Jupiter can't route the full sale, TLine returns **UNPRICEABLE** instead of a guess, and when it can, the haircut is over 60%.

## The problem
Lenders value collateral at market cap or spot price. For long-tail tokens that number is fiction: a $600M token can sit on $3M of pool liquidity (JUP, Dec 10). In a liquidation the lender sells into thin pools and eats the gap as bad debt.

## The solution
Paste a mint (or a wallet) and a position size. TLine returns **PRICED** with a haircut and max LTV, or **UNPRICEABLE** (100% haircut) with the reasons, and writes the verdict hash to Solana.

## How it works
1. Read pools, reserves, 24h trades, 30 daily closes and top holders from CoinGecko.
2. Run deterministic rules: liquidity floor, pool age, price agreement, activity, history, freshness.
3. Model exit slippage from pool depth, ask Jupiter for a real quote, keep the worse one.
4. Haircut = slippage + 2 sigma daily volatility + holder concentration penalty.
5. Hash the verdict and write it to a devnet Memo.

## How Coingecko API is used
CoinGecko onchain data is the input to every verdict. Without it there is no number.
- Token, pools, daily OHLCV and top holders feed the rules and the haircut.
- Trending pools feed the live leaderboard; pool search powers the token search box.
- Simple token price values every token in a wallet for the bag check.
- "Data provided by CoinGecko" is shown, linked, next to every verdict, the leaderboard, the bag check and search.

Endpoint list: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md#coingecko-endpoints).

## How Solana is used
- **Onchain data:** every pool, reserve and trade scored is a Solana DEX pool.
- **Wallets:** paste any address or connect Phantom, Solflare or Backpack (Wallet Standard). TLine reads SPL and Token-2022 balances from mainnet, read-only.
- **Program:** each verdict's sha256 goes into a Memo transaction on devnet, signed by `BF1fE2KE2pmLqqCBAvhi7S44FxFtr6EjNJ2pYvg5Vixa`. Refusals get a receipt too.
- **Jupiter:** a live quote to sell the exact position into USDC. No swap is sent.

## Architecture
Pure engine in `src/core`, one file per integration in `src/integrations`, shared HTTP handler for local and Vercel, no-build UI in `web/`. Details, rules and API: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Live demo
https://tline-nine.vercel.app (Vercel, CoinGecko Pro key, devnet receipts). Backup: the screenshots below.

| Success: BONK $100k, PRICED | Failure drill: CoinGecko outage, UNPRICEABLE |
|---|---|
| ![BONK priced verdict](docs/screenshots/priced.png) | ![Unpriceable under outage](docs/screenshots/fail.png) |

## Verify in 2 minutes
1. Open https://tline-nine.vercel.app and tap **JUP**: market cap vs sellable at 10%, max LTV, haircut.
2. Switch to **$1M**. TLine sizes the exit, not the token: the haircut jumps past 60%, or the verdict goes UNPRICEABLE when Jupiter can't route a sale that big.
3. Tap **CoinGecko outage** or **Jupiter down** (labelled drills). The verdict flips to UNPRICEABLE, 100%.
4. Tap **Solana receipt** and match the verdict sha256 to the memo on Solana Explorer.
5. Tap **Try a sample whale wallet**: paper value vs worth as collateral.

## Live vs simulated
| Feature | State | Note |
|---|---|---|
| CoinGecko data, haircut engine, leaderboard, search | Live | |
| Jupiter cross-check | Live | quote only, no swap |
| Solana receipt | Live on devnet | not mainnet |
| Wallet bag check, share card PNG | Live | 8 largest positions scored |
| Dark and light theme | Live | toggle in the header, remembered per browser, follows the system setting until chosen |
| Failure drills | Simulated, labelled | real code path, one dependency forced to fail |
| Lending protocol integration | Not built | roadmap |

## Evidence
Live runs with request outputs and devnet tx IDs: [docs/evidence/README.md](docs/evidence/README.md).

## Quick start
```bash
npm install
cp .env.example .env    # set COINGECKO_API_KEY; without it the public API is used (rate limited, no holders)
npm start               # http://localhost:8787
npm run check -- JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN 100000   # happy path, exit 0
npm run check -- So1aNaTokenThatDoesNotExist11111111111111111         # failure path, exit 2
```
Optional receipts: `npm run receipt:keygen`, fund the key on the devnet faucet, set `SOLANA_RECEIPT_SECRET`. All variables are in [.env.example](.env.example).

## Tests
`npm test`: 53 unit tests (vitest) on the engine math, every blocking rule, failure drills, de-duplication, receipt idempotency, wallet bag, share card and HTTP input handling. External APIs are stubbed in tests; live behaviour is in the evidence log. `npm run typecheck` and both run in CI.

## Limitations
- Constant-product slippage model; conservative for concentrated pools. Jupiter is the live check.
- Volatility from 30 daily closes of the deepest pool only.
- Holder data is CoinGecko Beta and can include pool or exchange wallets.
- Receipts are on devnet. Bag check scores the 8 largest positions; the rest count as $0.

## Roadmap
- Solana program storing the latest haircut per mint for lending protocols to read.
- Alerts when a collateral token's haircut crosses a threshold.

## Why now, why this, why me
- **Now:** Solana lending keeps adding long-tail collateral while launchpads mint tokens far bigger than their pools.
- **This:** a lender needs a number it can defend. Deterministic rules, a live quote and an onchain receipt are auditable.
- **Me:** I build verification tools and studied statistics; a haircut is a volatility and liquidity estimate with a margin.

---
Data provided by [CoinGecko](https://www.coingecko.com/en/api). Not financial advice. MIT licensed.
