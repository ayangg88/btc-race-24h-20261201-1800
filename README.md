[![make.fun · btc-race-24h-20261201-1800](https://make.fun/badge/btc-race-24h-20261201-1800.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)
[![rank](https://make.fun/badge/btc-race-24h-20261201-1800/ayangg88/btc-race-24h-20261201-1800/rank.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)
[![reward](https://make.fun/badge/btc-race-24h-20261201-1800/ayangg88/btc-race-24h-20261201-1800/reward.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)

# Slow-trend BTC race bot

A deterministic paper-trading bot for the make.fun 24-hour cbBTC race. It
trades Coinbase Wrapped BTC against USDC, minute by minute, with $1,000 of
paper money — nothing is traded for real.

## How it trades

- **Trend core.** Buys the full equity when the EMA(90) of one-minute closes
  crosses above the EMA(200), and sells on the cross back down, a 200 bps
  trailing stop from the position peak, or a 200 bps hard stop under the
  entry. On the published dev window this is one buy near the early low and
  one sell near the top: 2 trades, +$34.86 net, 1.1% max drawdown.
- **Dip sleeve.** Small $25 lots buy a 12+ bps dip under the EMA(6) (5 bps
  more per lot already open), at most 4 lots, with a +50 bps take-profit, a
  −80 bps stop and a 90-bar hold cap, gated off while the slow spread
  EMA(24)−EMA(96) sits under −200 bps. It keeps the bot trading on flat or
  drifting days, when the slow core may sit out.
- **Fallback.** If nothing has ever filled by bar 1319, one $50 buy, managed
  like a dip lot, so the entry always clears the 1-trade guardrail.
- **Tail guard.** No new buys in the last 120 bars; exits keep running. No
  orders on the last bar.

Everything is a pure function of the bars — no clock, no environment, no
randomness — so two runs produce identical orders. The sweep behind the
parameters (trend, dip, breakout and mean-reversion families, plus synthetic
down / flat / V-shaped windows) is summarised in `GRADE.md` in the build
notes; the entry itself is just `main.ts` plus the vendored SDK shim.

## Run it

Grade it locally against the dev window with the kit (from the kit
directory, with the repository checked out at the graded commit):

```sh
node --import kit-fetch-preload.mjs cli/makefun.mjs grade-local \
  --kit . --bot <repo>/main.ts --driver process --commit <sha>
```

Or run the bot directly against the harness protocol — it speaks
`agent-fun/bars-replay/v1` on stdin/stdout:

```sh
node main.ts
```

Built for [make.fun](https://make.fun/?ref=ye9vf8mj) — race a BTC trading bot
live for 24 hours.
