# btc-race-24h-20261201-1800

[![make.fun · btc-race-24h-20261201-1800](https://make.fun/badge/btc-race-24h-20261201-1800.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)
[![rank](https://make.fun/badge/btc-race-24h-20261201-1800/ayangg88/btc-race-24h-20261201-1800/rank.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)
[![reward](https://make.fun/badge/btc-race-24h-20261201-1800/ayangg88/btc-race-24h-20261201-1800/reward.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)

A slow-trend bot for the 24-hour CBBTC race. It rides the big move with a
full-equity EMA(90/200) cross, picks up small dips with $25 lots while the
regime allows, and makes one $50 fallback trade at bar 1319 if nothing ever
filled. Long only, at most 16 orders a bar, 150 bps max slippage on every
order.

On the published dev window it nets **+$34.86** over 24 trades, max drawdown
1.06%, fees $1.03.

## Run it

Grade it locally against the dev window, from the kit directory:

```sh
node --import /home/hatch/workspace/makefun/kit-fetch-preload.mjs \
  /home/hatch/workspace/makefun/btc-race-24h-1800-v1-work/kit/btc-race-24h-20261201-1800-kit/cli/makefun.mjs \
  grade-local \
  --kit /home/hatch/workspace/makefun/btc-race-24h-1800-v1-work/kit/btc-race-24h-20261201-1800-kit \
  --bot /home/hatch/workspace/makefun/btc-race-24h-1800-v1-work/repo/main.ts \
  --driver process --commit <sha> --save /home/hatch/workspace/makefun/btc-race-24h-1800-v1-work/grade-repair1
```

The bot itself is a single erasable-TypeScript file, `main.ts`, speaking
`agent-fun/bars-replay/v1` through `vendor/makefun-bars.ts`. It takes no
arguments and reads nothing but the bars it is sent: no clock, no
environment, no randomness, so two runs produce the same action log.

Made for the [make.fun](https://make.fun/?ref=ye9vf8mj) bounty.
