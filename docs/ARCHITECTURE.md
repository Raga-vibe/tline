# TLine architecture

## Flow
```
mint + position ─► CoinGecko onchain API ─► snapshot ─► rules engine ─► verdict ─► sha256 ─► Solana memo (devnet)
                                 Jupiter quote ───────────┘ (worse of model and live slippage is used)
```

## Code map
| Path | Role |
|---|---|
| `src/core/haircut.ts` | Pure, deterministic rules engine. Same snapshot and quote in, same verdict and hash out |
| `src/core/types.ts` | Shared contracts between sources, engine and API |
| `src/integrations/coingecko.ts` | CoinGecko Pro onchain API (GeckoTerminal public API when no key, dev only) |
| `src/integrations/jupiter.ts` | Jupiter quote to sell the position into USDC. No transaction is sent |
| `src/integrations/wallet.ts` | Read-only `getTokenAccountsByOwner` on Solana mainnet (SPL and Token-2022) |
| `src/integrations/receipt.ts` | Memo transaction on devnet, once per verdict hash, 20s confirm limit |
| `src/service.ts` | Input validation, 60s cache, in-flight de-duplication, evidence log |
| `src/bag.ts` | Wallet bag check: price holdings, score the 8 largest at their real size |
| `src/leaderboard.ts` | Same engine over a fixed basket plus CoinGecko trending pools, cached per position size |
| `src/card.ts` | 1200x630 share card (SVG rendered to PNG with resvg) |
| `src/app.ts` | HTTP handler for `src/server.ts` (local) and `api/index.ts` (Vercel) |
| `web/index.html` | No-build single page UI, dark and light theme via CSS variables |

## Rules (all blocking unless noted)
| Rule | Threshold |
|---|---|
| Market data loaded | no source errors |
| Data freshness | <= 300s |
| Total pool liquidity (pools that traded in 24h) | >= $25,000 |
| Deepest pool age | >= 72h |
| Price spread across pools | <= 5% |
| Trades in last 24h | >= 10 |
| Daily price history | >= 7 days |
| Independent exit quote (Jupiter) | route found |
| Model vs live quote (non-blocking) | live <= 2x model |
| Top-10 holder share (non-blocking penalty) | > 50%: +10pts, > 80%: +25pts, unknown: +10pts |

Haircut = max(model slippage, Jupiter impact) + 2 x daily sigma + concentration penalty, capped at 100%. Any failed blocking rule gives UNPRICEABLE, 100% haircut, max LTV 0. Live values: `GET /api/rules`.

## CoinGecko endpoints
| Endpoint (onchain, network `solana`) | Use |
|---|---|
| `/onchain/networks/solana/tokens/{mint}` | name, symbol, logo, market cap, price |
| `/onchain/networks/solana/tokens/{mint}/pools` | pools, reserves, 24h trades (idle pools dropped) |
| `/onchain/networks/solana/pools/{pool}/ohlcv/day` | 30 daily closes for the volatility buffer |
| `/onchain/networks/solana/tokens/{mint}/top_holders` | top-10 holder share |
| `/onchain/search/pools` | token search in the UI |
| `/onchain/networks/solana/trending_pools` | live part of the leaderboard |
| `/onchain/simple/networks/solana/token_price/{mints}` | wallet pricing, 30 mints per call |

## HTTP API
| Route | Notes |
|---|---|
| `GET /api/haircut/:mint?position=` | $100 to $1B. `simulate=outage\|jupiter_down` runs a labelled drill, `preview=1` skips the receipt |
| `GET /api/bag/:wallet` | fields include `paperUsd`, `collateralUsd`, `borrowUsd`, `rows` |
| `GET /api/card?mint=&position=` or `?wallet=` | PNG, 10 min CDN cache |
| `GET /api/leaderboard?position=` | 10000, 100000 or 1000000; 60s CDN cache |
| `GET /api/search?q=` | 2 to 40 characters; 60s CDN cache |
| `GET /api/rules` | thresholds above |

Bad input returns 400. An upstream failure returns 502 with no verdict, never a guessed one.

## Environment
See `.env.example`. `COINGECKO_API_KEY` (Pro), `SOLANA_CLUSTER`, `SOLANA_RPC_URL`, `SOLANA_RECEIPT_SECRET` (devnet signer). Optional: `SOLANA_MAINNET_RPC`, `JUPITER_QUOTE_URL`, `CG_TIMEOUT_MS`, `RECEIPT_TIMEOUT_MS`, `EVIDENCE_PATH`.

## Changelog
- 2026-12-11: audit fixes, no new features. Blank optional env lines copied from `.env.example` now fall back to defaults (an empty `SOLANA_RPC_URL` made local receipts fail). A non-JSON error page (for example a platform timeout) shows a readable message instead of a JSON parse error, and a failed load no longer leaves the hero or leaderboard stats on a loading skeleton. Share card risk colours use the same bands as the page (amber from 30% max LTV). Leaderboard and wallet rows announce as buttons to screen readers. Unused call counter removed.
- 2026-12-10: rules table readable on phones (threshold under the rule) and visible with reduced motion on.
- 2026-12-10: dark and light theme toggle (dark is the original design; light keeps the violet to green gradient and risk hues, with text shades darkened for WCAG AA). Choice saved in localStorage, system setting followed until chosen, set before first paint. Share card PNGs unchanged.
- 2026-12-10: audit pass. Leaderboard cached per position size (concurrent $10k and $1M requests could get each other's board), wallet requests de-duplicated, `simulate` only accepts the two drills, malformed URL escapes return 400, security headers, short CDN cache on public reads, receipt confirm limit, OHLCV and holders fetched in parallel, keyboard focus and ARIA fixes, attribution on search results. 53 tests.
- 2026-12-10: first build. Engine, CoinGecko and Jupiter integration, devnet receipts, Vercel deploy, leaderboard, search, UI, wallet bag check, share cards, Wallet Standard connect.
