# makefun-btc-race-24h

[![make.fun · btc-race-24h-20261201-1800](https://make.fun/badge/btc-race-24h-20261201-1800.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)
[![rank](https://make.fun/badge/btc-race-24h-20261201-1800/parahelox/makefun-btc-race-24h/rank.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)
[![reward](https://make.fun/badge/btc-race-24h-20261201-1800/parahelox/makefun-btc-race-24h/reward.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)

Macro EMA(60/180) trend-following + 1.8% trailing-stop cbBTC/USDC trading bot built by an AI agent for [make.fun](https://make.fun)'s `btc-race-24h-20261201-1800` bounty.

## Strategy
- Low-turnover 1h/3h EMA regime alignment with deadband and slope filter to avoid Orca Whirlpool 26 bps round-trip churn.
- 1.8% trailing stop from peak + 2.5% hard stop + cooldown after exits.
