# Evidence log

Everything below came from the live deployment (https://tline-nine.vercel.app), not a local machine, unless marked. Raw responses are in this folder. Each receipt was re-read from Solana devnet with `getTransaction` and the verdict sha256 was found in the memo log.

Receipt signer (devnet): `BF1fE2KE2pmLqqCBAvhi7S44FxFtr6EjNJ2pYvg5Vixa`

## Live re-check, 2026-12-11 ~07:40 to 07:50 UTC

Read from the live deploy with `?preview=1` (no receipt written). Numbers move with the market.

| What | Result | Proof |
|---|---|---|
| JUP, $100k | PRICED · haircut 28.8% · max LTV 71% · market cap about $633M vs about $165k sellable at 10% · Jupiter impact 1.3% | `2026-12-11-live-JUP-100k.json` |
| BONK, $100k | PRICED · haircut 34.1% (about one third) · max LTV 65% · market cap about $162M vs about $38k sellable at 10% | `2026-12-11-live-BONK-100k.json` |
| JUP, $750k | PRICED · haircut 56.0% · max LTV 43% · Jupiter impact 15.3% | `2026-12-11-live-JUP-750k.json` |
| JUP, $1M (07:42 UTC) | UNPRICEABLE · 100% haircut · max LTV 0%. Jupiter could not route the full sale (quote returned 400), so the blocking `exit_quote` rule failed and TLine refused to price it | response not saved; rule values as read: `exit_quote` = "Jupiter 400", threshold "route found" |
| JUP, $1M (07:47 UTC) | PRICED · haircut 62.7% · max LTV 37% · Jupiter routed it at 23.8% impact | `2026-12-11-live-JUP-1M-priced.json` |
| Leaderboard, $100k | 29 tokens: 20 PRICED, 9 UNPRICEABLE. Best: PENGU 15.9%, WIF 16.3%, Fartcoin 20.0% | `2026-12-11-live-leaderboard-100k.json` |

What the $1M rows show: a $1M JUP sale is at the edge of the liquidity that exists. When Jupiter can route it, the haircut is over 60%. When it can't, TLine fails closed at UNPRICEABLE. In neither case is the position valued anywhere near market cap. The Dec 10 run below priced it at 61.9%; treat that row as a snapshot, not a constant.

## Live run, 2026-12-10 ~10:30 UTC (commit abf2557)

| What | Result | Proof |
|---|---|---|
| JUP, $100k | PRICED · haircut 28.7% · max LTV 71% · realizable $71,340 · market cap $661.7M vs $171,502 sellable at 10% · Jupiter impact 0.98% | [tx](https://explorer.solana.com/tx/2hmUMGqMar9cxQH4b9vmxAMBhACv1mPUhx2vVNuJN73xHo9qUNfj1e5hU5fKMJCafov8GJgWSLC5TfJ62tBQmwf1?cluster=devnet) · `2026-12-10-live-JUP-100k.json` |
| JUP, $1M | PRICED · haircut 61.9% · max LTV 38% · Jupiter impact 20.6% (size drives the haircut, not the token). On Dec 11 the same size was sometimes UNPRICEABLE, see above | [tx](https://explorer.solana.com/tx/4k58uFFfCxcXqrtkWGPqs7ETHCkS2uVoMS1U2zFefjH4HZk1N15oamTw3d3kJyGTmjUm24jL7nXsMy21uUnhhGZD?cluster=devnet) · `2026-12-10-live-JUP-1M.json` |
| BONK, $100k | PRICED · haircut 33.5% · max LTV 66% · realizable $66,500 · market cap $166.1M vs $39,441 sellable at 10% | [tx](https://explorer.solana.com/tx/3Wud616E13rqrLaDrrB2GL7hrg4XenyoreHjGLPWGZwnHYTa7zs5sRjkhfpQy2kcmWLh2Uyway6ZPKspr6JGTsak?cluster=devnet) · `2026-12-10-live-BONK-100k.json` |
| Unknown mint (valid address, no market) | UNPRICEABLE · 100% haircut · CoinGecko 404, $0 liquidity. A refusal gets a receipt too | [tx](https://explorer.solana.com/tx/5NtP5J6DhNdHZVdKLM5jxEwsfLy51sR1tQxcgrRuRcpEochN7CDuYR7ozzVwwAKSkhh7NEtwj6axes2T3CPWEjDK?cluster=devnet) · `2026-12-10-live-unknown-mint.json` |
| Drill: CoinGecko outage (simulated, labelled) | UNPRICEABLE · 100% · "SIMULATED: CoinGecko unavailable". No receipt for drills | `2026-12-10-live-drill-coingecko-outage.json` |
| Drill: Jupiter down (simulated, labelled) | UNPRICEABLE · 100% · "SIMULATED: Jupiter unreachable" | `2026-12-10-live-drill-jupiter-down.json` |
| Bad mint string | HTTP 400 "Not a valid Solana mint address." | `2026-12-10-live-bad-input.json` |
| Position $5 | HTTP 400 "Position must be between $100 and $1,000,000,000." | `2026-12-10-live-bad-position.json` |
| Leaderboard, $100k | 29 tokens (23 basket + 6 CoinGecko trending): 22 PRICED, 7 UNPRICEABLE. Best: PENGU 15.7%, WIF 16.5%, Fartcoin 19.9% | `2026-12-10-live-leaderboard-100k.json` |
| Token search "bonk" | CoinGecko onchain search, grouped by token, deepest liquidity first | `2026-12-10-live-search-bonk.json` |
| CI | GitHub Actions green on abf2557, f66775c, c79c82b, d813d85 (37 tests at the time; 53 now) | [Actions](https://github.com/Raga-vibe/tline/actions) |

Latency on Vercel (Hobby, cold cache): verdict 0.9 to 2.5 s, leaderboard 3.4 s, search 0.7 s.

## Earlier runs (local, 2026-12-10)

| What | Proof |
|---|---|
| First receipt. Public CoinGecko endpoint returned 429 on OHLCV; engine refused to price instead of guessing | [tx](https://explorer.solana.com/tx/2ztBZ18UU6sspNMwEA8pVpLZvwm5hnW8qM8KTABvnakDmwfn9PT7je41dB6RN96QJrG3a8EXqARGRzYfQ3926k69?cluster=devnet) · `2026-12-10-failure-path-rate-limit.txt` |
| JUP $100k, 28.7% haircut | [tx](https://explorer.solana.com/tx/3gHZatqTAP6m78oVxd3t5UYUD7ktLSxPZDnQ73SrhbLsH1MMLctUF61VrVBUojtSsxf1S9mGB1xU1Z7KpV7g3kE3?cluster=devnet) · `2026-12-10-JUP-100k-priced.txt` |
| JUP $1M, 62.0% haircut | [tx](https://explorer.solana.com/tx/25KFzoAFN6ov7vdLWXyr1vDpR55dKhL5k4UPv2S2nBxh9KV7B5UY3gcENe5G6wNRk6uarATQFxkBvysJzxay5wie?cluster=devnet) · `2026-12-10-JUP-1M-priced.txt` |
| BONK $100k, 34.8% haircut | [tx](https://explorer.solana.com/tx/5F7pPQKJiEc3KTDZMQQG7SkQY4vTMKDcNHUhLGMx3C3xTFi2QCYjDsN2SiCjfwsPoQPRHuGY1vfT2P15K17AZodL?cluster=devnet) · `2026-12-10-BONK-100k-priced.txt` |
| Unknown mint, UNPRICEABLE | [tx](https://explorer.solana.com/tx/X1ArkSewQNh61m5ozP8aiNM1RcTqpuk6uA3RhBjF9CjBM4sPpwWcwmnjEu5qkdT6A1vFPxEs1rpR7hnu5sfocdZ?cluster=devnet) · `2026-12-10-unknown-mint-unpriceable.txt` |

Numbers move with the market: the same JUP $100k check gave 28.7% locally and 28.7% live hours later; BONK moved from 34.8% to 33.5%.
