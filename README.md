[![make.fun · u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![rank](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/shitutuya/btc-ledger-bot/rank.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![reward](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/shitutuya/btc-ledger-bot/reward.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)

# BTC Ledger bot

A bot for the make.fun bounty **BTC Ledger: Trade 14 Assets, Keep the Most BTC**
($50 prize pool; 1st $30 / 2nd $14 / 3rd $6; entries close 2026-12-11 20:00 CST).
Bounty page: https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4
Referral code: 1qwprxvn.

It trades ETH, SOL and RAY against BTC on 15-minute candles, starting from 1 BTC of
paper money, and is scored on final BTC × (1 − worst drawdown).

## Strategy

Confirmed-trend rider: buy 33% of total holdings when the 1h EMA crosses above the
12h EMA **and** the 6-hour return is above +0.6%; hold to the end unless a 5% trailing
stop or a 4% portfolio drawdown stop fires. Full reasoning, parameters and backtest
numbers in [STRATEGY.md](STRATEGY.md).

## Practice result (kit `grade-local`, `--driver process`)

- **Score 1,062,418,445,525 pBTC (1.0624 BTC)** — final 1.0836 BTC, worst drawdown 1.95%, 3 trades, 0 rejected decisions
- Kit momentum baseline on the same data: 0.6209 BTC, 440 trades
- Buy-and-hold equal split: 1.0544 BTC; hold (no trades): 1.0000 BTC
- Two runs reproduce byte for byte; wall time ≈ 0.24 s per run

## Files

- `main.ts` — the bot (Node 22, runs as `node main.ts`, reads JSON candle lines on stdin, writes one JSON decision per line)
- `STRATEGY.md` — how it decides, why, and the measured numbers
- `LICENSE` — MIT

## Run it

```sh
node main.ts < candles.jsonl
```
