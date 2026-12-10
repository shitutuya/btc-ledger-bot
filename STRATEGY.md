# STRATEGY.md — BTC Ledger bot

## One-line summary

Confirmed-trend rider: buy 33% of total holdings in an asset only after its fast EMA
crosses above its slow EMA **and** its 6-hour return is above +0.6%; hold to the end
unless a wide trailing stop (5%) or a portfolio drawdown stop (4%) fires.

## How it decides, line by line

The bot reads one 15-minute candle per line (ETH, SOL, RAY vs BTC, in that order) and
answers each line before the next arrives. It keeps its own shadow ledger — BTC balance,
quantity per asset, pending orders — mirroring the replay's accounting exactly, so its
sizing uses its own estimate of total holdings E (BTC balance + positions at latest
close). All signal math is in log-price space; all money math is exact `BigInt`.

Per asset, per line:

1. **Resolve the pending order.** An order decided on the previous line filled at this
   candle's open only if this is the very next step (`t == pending.t + 15 min`); otherwise
   it was rejected (gap / after end) and is dropped. A filled buy sets the entry price
   and the trailing peak to the fill open.
2. **Update indicators.** Fast EMA (4 steps = 1h) and slow EMA (48 steps = 12h) of the
   log close; the peak log close since entry.
3. **Exit (only when holding).** Sell 100% of the position if either fires:
   - trailing stop: log close more than 5% below the peak since entry;
   - portfolio stop: total holdings E more than 4% below its peak.
4. **Entry (only when flat).** After a 24-step (6h) warm-up, buy 33% of E when **all three**
   hold: the fast EMA crosses above the slow EMA on this candle, **and** the 24-step
   log return exceeds +0.6%, **and** the latest single step did not spike over +2%
   (a one-candle jump is not chased; the entry waits for the next line). The buy is capped by the BTC actually available (balance
   minus buys still waiting to fill) and never below the 20% minimum trade size.
5. **Fallback.** If no buy has been decided by step 200, buy 20% of the asset with the
   best 48-step momentum. This only guarantees the competition's one-trade bar in a
   dead market; it never fired on the practice data.

No randomness, no wall-clock time, no network: the same candle lines always give the
same answers.

## Why this shape — what the data said

Practice window (2026-12-01 00:15Z → 2026-12-04 00:00Z, 288 steps): two flat/choppy
days, then a one-day rally of +9–12% in all three assets vs BTC. Per-step volatility is
only ~0.3–0.46%, so timing on short horizons is mostly noise and the 0.3% fee per trade
punishes churn.

What was measured with the kit's own accounting rules (exact `BigInt` replay of the
practice candles; later confirmed byte-for-byte by the kit's `grade-local`):

| bot | score (BTC) | final BTC | worst drawdown | trades |
| --- | --- | --- | --- | --- |
| hold (never trades) | 1.0000 | 1.0000 | 0.00% | 0 |
| momentum baseline (kit) | 0.6209 | 0.7880 | 21.20% | 440 |
| buy-and-hold, equal split | 1.0544 | 1.0809 | 2.45% | 3 |
| **this bot** | **1.0624** | **1.0836** | **1.95%** | **3** |

Findings that shaped the design:

- The kit's momentum baseline is a whipsaw machine (440 trades, 21% drawdown): it buys
  every up candle and sells every down candle. Any per-candle trend rule loses to fees.
- Plain buy-and-hold is strong here (1.0544) because the window ends in a rally, but it
  is unprotected: on a mirror-image downtrend of the same data it scores 0.8231.
- EMA cross alone (no momentum filter) scores ~1.007: it enters chop bounces and exits
  on noise. Adding the +0.6% / 6h momentum confirmation, and dropping all exits except
  the two wide stops, lifts it to 1.0624 — better final **and** shallower drawdown than
  buy-and-hold, with the same 3 trades.
- Tight exits hurt: a 3% trailing stop or a 12h-EMA cross-down exit cuts the rally short
  (scores 0.99–1.02). The 5% trailing stop and 4% portfolio stop never fired on practice
  data, so they cost nothing there and only cap a genuinely bad final window.

Stress checks (same bot, same parameters, no retuning):

| dataset | this bot | buy-and-hold | momentum baseline |
| --- | --- | --- | --- |
| practice (real) | 1.0624 | 1.0544 | 0.6209 |
| sign-flipped (mirror downtrend) | 0.9742 | 0.8231 | 0.5568 |
| time-reversed (rally first, chop after) | 0.9682 | 0.8216 | 0.5571 |

Parameter sensitivity around the chosen values is flat: fast EMA 4–12, slow EMA 32–64,
momentum threshold +0.4%–+0.6% all score 1.060–1.065 on practice with worst-case
stress scores above 0.92. Nothing here is a knife-edge fit.

## Parameters

| parameter | value | meaning |
| --- | --- | --- |
| FAST / SLOW | 4 / 48 steps | EMA lengths (1h / 12h) |
| MOM_N / MOM_THR | 24 steps / +0.6% | 6h log return must exceed +0.6% |
| SPIKE | +2% | single-step jump over +2% is not chased |
| WARMUP | 24 steps | no entries before step 24 |
| TARGET_PCT | 33 | buy size, % of total holdings |
| TRAIL | 5% | trailing stop below peak since entry |
| GLOBAL_DD | 4% | portfolio drawdown stop |
| FALLBACK_STEP / FALLBACK_PCT | step 200 / 20% | one-trade insurance in a dead market |

## Determinism and limits

- Two runs of the official `grade-local` reproduce the score byte for byte
  (action log identical); wall time ≈ 0.24 s per run, far inside the 300 s budget.
- Malformed/unparseable lines are answered `hold`; missing candles are handled by the
  pending-order resolution (an order whose asset has no candle at the next step is
  dropped, never assumed filled). Verified on a gapped copy of the practice data
  (860 lines, 3 trades, no crash) and on a constant-price market (fallback fires once,
  1 trade, score 0.9972).
