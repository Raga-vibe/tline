# Evidence log

| Date | What | Proof |
|---|---|---|
| 2026-12-10 | First devnet receipt. Verdict was UNPRICEABLE because the public CoinGecko endpoint returned 429 on OHLCV; the engine refused to price instead of guessing | [tx](https://explorer.solana.com/tx/2ztBZ18UU6sspNMwEA8pVpLZvwm5hnW8qM8KTABvnakDmwfn9PT7je41dB6RN96QJrG3a8EXqARGRzYfQ3926k69?cluster=devnet), `2026-12-10-failure-path-rate-limit.txt` |

Receipt signer (devnet): `BF1fE2KE2pmLqqCBAvhi7S44FxFtr6EjNJ2pYvg5Vixa`
| 2026-12-10 | JUP, $100k, CoinGecko Pro: PRICED, 28.7% haircut, max LTV 71%. $675M market cap, $170,693 sellable at 10% slippage | [tx](https://explorer.solana.com/tx/3gHZatqTAP6m78oVxd3t5UYUD7ktLSxPZDnQ73SrhbLsH1MMLctUF61VrVBUojtSsxf1S9mGB1xU1Z7KpV7g3kE3?cluster=devnet), `2026-12-10-JUP-100k-priced.txt` |
| 2026-12-10 | Same token, $1M position: haircut rises to 62.0%, max LTV 37% (Jupiter live impact 20.3%) | [tx](https://explorer.solana.com/tx/25KFzoAFN6ov7vdLWXyr1vDpR55dKhL5k4UPv2S2nBxh9KV7B5UY3gcENe5G6wNRk6uarATQFxkBvysJzxay5wie?cluster=devnet), `2026-12-10-JUP-1M-priced.txt` |
| 2026-12-10 | BONK, $100k: PRICED, 34.8% haircut. $166M market cap, $36,657 sellable at 10% | [tx](https://explorer.solana.com/tx/5F7pPQKJiEc3KTDZMQQG7SkQY4vTMKDcNHUhLGMx3C3xTFi2QCYjDsN2SiCjfwsPoQPRHuGY1vfT2P15K17AZodL?cluster=devnet), `2026-12-10-BONK-100k-priced.txt` |
| 2026-12-10 | Unknown mint: CoinGecko 404, UNPRICEABLE, 100% haircut, exit code 2 | [tx](https://explorer.solana.com/tx/X1ArkSewQNh61m5ozP8aiNM1RcTqpuk6uA3RhBjF9CjBM4sPpwWcwmnjEu5qkdT6A1vFPxEs1rpR7hnu5sfocdZ?cluster=devnet), `2026-12-10-unknown-mint-unpriceable.txt` |
