# TLine

**Not market cap. What you could actually sell it for.**

TLine tells a Solana lender, DAO treasury or risk desk how much a long-tail token is really worth as collateral, based on the liquidity the pools can absorb today. Each verdict is a deterministic haircut and max LTV, cross-checked against a live Jupiter exit quote and hashed onto Solana as a receipt.

![CI](https://github.com/Raga-vibe/tline/actions/workflows/ci.yml/badge.svg)

**Live demo: https://tline-nine.vercel.app** · [Demo video (1:44, captioned)](docs/demo/tline-demo.mp4) · [Pitch deck (PDF)](docs/TLine-deck.pdf) · [Build log on X](https://x.com/ragacrypt/status/2131074081827246157) · API: [/api/haircut/JUP](https://tline-nine.vercel.app/api/haircut/JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN?position=100000) · [/api/leaderboard](https://tline-nine.vercel.app/api/leaderboard)

![TLine: JUP market cap vs what is actually sellable, with a live verdict](docs/screenshots/hero.png)

> Built for **Long Tail**, the CoinGecko API x Superteam Solana hackathon (Analytics track), Dec 2026. Data provided by [CoinGecko](https://www.coingecko.com/en/api).

## Proof
| Sponsor | What runs | Proof |
|---|---|---|
| CoinGecko API (Pro, onchain) | token, pools, daily OHLCV, top holders per verdict; trending pools for the leaderboard; search by name | [live evidence log](docs/evidence/README.md) |
| Solana | verdict hash written via Memo program (devnet) | [JUP $100k receipt](https://explorer.solana.com/tx/2hmUMGqMar9cxQH4b9vmxAMBhACv1mPUhx2vVNuJN73xHo9qUNfj1e5hU5fKMJCafov8GJgWSLC5TfJ62tBQmwf1?cluster=devnet) · [unknown mint refusal](https://explorer.solana.com/tx/5NtP5J6DhNdHZVdKLM5jxEwsfLy51sR1tQxcgrRuRcpEochN7CDuYR7ozzVwwAKSkhh7NEtwj6axes2T3CPWEjDK?cluster=devnet) |
| Jupiter | live exit quote, worse of model and live is used | quote impact in each evidence file |
| Solana wallet reads | any wallet's SPL and Token-2022 balances from mainnet RPC, each position scored at its real size | [sample wallet check](https://tline-nine.vercel.app/?wallet=5dSArCafNYy3AhWYMAY7VT7greBYzsJ4TDfU7jyESBB8) |

Real example (live, Dec 10 2026): **JUP** shows a $661.7M market cap, but only **$171,502** can be sold at 10% slippage. A $100k position gets a 28.7% haircut (max LTV 71%); a $1M position gets 61.7% (max LTV 38%).

## Screenshots
Captured from the live deploy on Dec 10, 2026. Numbers move with the market.

| Success: BONK $100k, PRICED, all 10 rules pass | Failure: simulated CoinGecko outage, UNPRICEABLE |
|---|---|
| ![BONK priced verdict](docs/screenshots/priced.png) | ![Unpriceable under outage](docs/screenshots/fail.png) |

**Leaderboard:** 29 tokens scored by the same rules, green to amber to red by haircut.

![Leaderboard](docs/screenshots/board.png)

## The problem
When a protocol accepts a token as collateral, it usually values it at market cap or spot price. For long-tail tokens that number is fiction: a $600M market cap can sit on $3M of pool liquidity. When a liquidation happens, the lender sells into thin pools and eats the gap as bad debt.

## The solution
Paste a mint and a position size. TLine:
1. Pulls every pool, its reserves, 24h trades, 30 days of daily prices and the top holders from the **CoinGecko onchain API**.
2. Runs deterministic rules (liquidity floor, pool age, cross-pool price agreement, activity, history, holder concentration).
3. Estimates exit slippage from pool depth, then asks **Jupiter** for a real quote to sell that position into USDC, and uses whichever is worse.
4. Returns **PRICED** with a haircut = slippage + 2σ daily volatility buffer + concentration penalty, or **UNPRICEABLE** (100% haircut) with the reasons.
5. Writes the verdict hash to **Solana** (Memo program, devnet) so anyone can prove what TLine said and when.

**Failure rule:** missing, stale or contradictory data never produces a better number. It produces UNPRICEABLE.

## How CoinGecko API is used
CoinGecko data is the input to every verdict. Without it there is no number.

| Endpoint (onchain, network `solana`) | What TLine does with it |
|---|---|
| `/onchain/networks/solana/tokens/{mint}` | name, symbol, logo, market cap, price |
| `/onchain/networks/solana/tokens/{mint}/pools` | every pool, its reserves and 24h trades; idle pools are dropped |
| `/onchain/networks/solana/pools/{pool}/ohlcv/day` | 30 daily closes from the deepest pool for the volatility buffer |
| `/onchain/networks/solana/tokens/{mint}/top_holders` | top-10 holder share for the concentration penalty |
| `/onchain/search/pools` | search by name in the UI |
| `/onchain/networks/solana/trending_pools` | live part of the leaderboard basket |
| `/onchain/simple/networks/solana/token_price/{mints}` | prices every token in a wallet for the bag check, 30 per call |

The haircut is computed from this data by deterministic rules, and the data source is attributed next to every verdict and on the leaderboard.

## How Solana is used
- **Solana onchain data:** every pool, reserve, trade and holder TLine scores lives on Solana, read through CoinGecko's onchain API.
- **Jupiter (Solana's swap router):** a live quote to sell the exact position into USDC. TLine uses the worse of its model and the live quote.
- **Solana wallets:** paste any address or connect Phantom, Solflare or Backpack. TLine reads every SPL and Token-2022 balance with `getTokenAccountsByOwner` on mainnet (read-only, nothing to sign), then scores each position at its real size. Unpriced or UNPRICEABLE tokens count as $0, and an RPC failure returns no bag instead of an empty one.
- **Solana program (Memo):** each verdict's sha256 is written in a Memo transaction (devnet), signed by `BF1fE2KE2pmLqqCBAvhi7S44FxFtr6EjNJ2pYvg5Vixa`, so anyone can prove what TLine said and when. Refusals get a receipt too. See the [evidence log](docs/evidence/README.md).

## Why now, why this approach, why me
- **Why now:** Solana lending keeps adding long-tail collateral, and launchpads mint thousands of tokens whose market cap is far larger than any pool can absorb.
- **Why this approach:** a lender needs a number it can defend. Deterministic rules on live pool depth, checked against a real Jupiter quote and receipted onchain, are auditable. A model's opinion is not.
- **Why me:** I build verification tools (verdicts, receipts, fail-safe rules) and studied statistics, which is what a haircut is: a volatility and liquidity estimate with a safety margin.

## Verify in 2 minutes
1. Open **https://tline-nine.vercel.app**. The top of the page already compares JUP's market cap with what is sellable at 10% slippage. Search any token by name, or click **JUP** for a full check with a receipt.
2. Switch to a **$1M position**. The haircut rises: TLine sizes the exit, not the token.
3. Click **Jupiter down** (a labelled failure drill). Verdict flips to UNPRICEABLE, 100% haircut.
4. Click **Solana receipt** under the verdict and match the verdict sha256 to the memo on Solana Explorer.
5. Under **Check a whole wallet**, tap **Try a sample whale wallet**: about $1.23M on paper, about $575k as collateral (live numbers move).
6. Tap **Share on X** under any verdict: the link unfurls as a card with that token's paper vs real numbers.
7. Scroll to **Paper vs real**: 29 Solana tokens (a fixed basket plus what is trending on CoinGecko right now) ranked by haircut, with the reason for every UNPRICEABLE one.

## Live vs simulated
| Feature | State | Evidence / limitation |
|---|---|---|
| CoinGecko onchain data (token, pools, OHLCV, top holders) | Live | `src/integrations/coingecko.ts` |
| Deterministic haircut engine | Live | `src/core/haircut.ts`, unit tests |
| Jupiter exit quote cross-check | Live | quote only, no swap is sent |
| Solana receipt (Memo) | Live on devnet | not mainnet |
| Share on X card (1200x630 PNG per verdict or wallet, unfurls on X) | Live | `src/card.ts`, `/api/card`; not offered on failure drills |
| Wallet bag check (mainnet balances + per-position verdicts) | Live | `src/bag.ts`, `src/integrations/wallet.ts`; largest 8 positions scored, the rest count as $0 |
| Leaderboard (fixed basket + CoinGecko trending pools) | Live | `src/leaderboard.ts`, 10 min cache, no receipts per row |
| Failure drills in the UI | Simulated (labelled) | one dependency forced to fail, real code path |
| Lending integration (reading TLine onchain) | Not built | roadmap |

## How it works
```
mint + position ─► CoinGecko onchain API ─► snapshot ─► rules engine ─► verdict ─► sha256 ─► Solana memo
                                 Jupiter quote ───────────┘ (worse of model and live slippage)
```
- `src/core`: pure, deterministic engine and shared types
- `src/integrations`: CoinGecko, Jupiter, Solana receipt
- `src/service.ts`: validation, de-duplication, 60s cache, evidence log
- `src/leaderboard.ts`: same engine over a basket + trending tokens, ranked
- `src/app.ts`: HTTP handler shared by `src/server.ts` (local) and `api/index.ts` (Vercel)
- `web/index.html`: no-build UI

## Quick start
```bash
npm install
cp .env.example .env        # add COINGECKO_API_KEY (works without it on the public API, rate limited)
npm run receipt:keygen      # optional: devnet keypair for receipts, fund it at faucet.solana.com
npm start                   # http://localhost:8787
npm run check -- JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN 100000   # happy path, exit 0
npm run check -- So1aNaTokenThatDoesNotExist11111111111111111         # failure path, exit 2
npm test
```
API: `GET /api/haircut/:mint?position=100000` · `GET /api/bag/:wallet` · `GET /api/card?mint=&position=` or `?wallet=` (PNG) · `GET /api/leaderboard?position=100000` · `GET /api/rules`

Deploy: import the repo on Vercel and set `COINGECKO_API_KEY`, `SOLANA_CLUSTER=devnet`, `SOLANA_RECEIPT_SECRET`.

## Tests
Unit tests cover the math, the happy path, every blocking rule (thin liquidity, young pool, price disagreement, no trades, short history, stale data, CoinGecko failure, Jupiter failure), conservative adjustments, de-duplication, receipt idempotency, and the wallet bag check (sizing, zero for unpriced, RPC failure, both token programs) and the share card (UNPRICEABLE always shows 100%, escaping, PNG size).

## Limitations
- Slippage model is constant-product; concentrated-liquidity pools are deeper near spot, so the model is conservative. The live Jupiter quote is the check.
- Volatility buffer uses 30 daily closes from the deepest pool.
- Holder data is CoinGecko Beta and can include pool or exchange wallets.
- Receipts are on devnet.
- Bag check scores the 8 largest positions; smaller ones and SOL or stablecoins are not scored. Positions under $100 are scored as $100, which only makes them stricter.
- Only pools that traded in the last 24h count. Idle pools keep stale prices and reserves, so they are ignored rather than allowed to inflate liquidity.

## Roadmap
- Anchor program storing the latest haircut per mint for other programs to read
- Watchlist with alerts when a collateral token's haircut crosses a threshold

---
Data provided by [CoinGecko](https://www.coingecko.com/en/api). MIT licensed.
