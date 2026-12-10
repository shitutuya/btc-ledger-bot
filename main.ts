// BTC Ledger bot: confirmed-trend rider, equal-split, insured exits.
//
// Strategy (full write-up in STRATEGY.md): per asset, buy 33% of total holdings when
// the fast EMA (4 steps, 1h) crosses above the slow EMA (48 steps, 12h) AND the 24-step
// (6h) log return is above +0.6% AND the latest single step did not spike over +2%;
// portfolio drawdown fires. If nothing has been bought by step 200, buy 20% of the
// asset with the best 48-step momentum, so the entry always clears the one-trade bar.
// One file, no import, erasable TypeScript (node 22 runs it as it is). Deterministic:
// no randomness, no time, no network; the same lines give the same answers.
//
// The protocol (agent-fun/btc-ledger/v1), one JSON object per line each way:
//   - In: {"asset":"ETH","t":<close ms>,"open":"…","high":"…","low":"…","close":"…","volume":"0"}
//     Prices are decimal integer strings in pBTC per whole unit; volume is always "0".
//     Each 15-minute step sends one line per asset in the order ETH, SOL, RAY.
//   - Out: {"action":"hold"} | {"action":"buy","pct":N} | {"action":"sell","pct":N} (N whole 20..100).
//     Any other answer counts as a hold. Read lines until end of input, then exit.

const STEP_MS = 15 * 60_000;
const QTY_PER_UNIT = 10n ** 12n;
const BPS = 10000n;
const FEE_BPS = 30n;
const afterFee = (x: bigint): bigint => (x * (BPS - FEE_BPS)) / BPS;
const value = (q: bigint, p: bigint): bigint => (q * p) / QTY_PER_UNIT;

// Tuned on the practice window (2026-12-01..04) and stress-checked on its sign-flipped
// (mirror downtrend) and time-reversed (rally first) copies; see STRATEGY.md.
const FAST = 4; // fast EMA length, steps (1h)
const SLOW = 48; // slow EMA length, steps (12h)
const MOM_N = 24; // momentum lookback, steps (6h)
const MOM_THR = 0.006; // 24-step log return must exceed +0.6% to enter
const SPIKE = 0.02; // skip the entry when the latest single step jumped over +2% (don't chase a spike)
const WARMUP = 24; // steps before the first entry is allowed
const TARGET_PCT = 33; // buy size, percent of total holdings
const TRAIL = 0.05; // trailing stop: sell when 5% below the peak since entry
const GLOBAL_DD = 0.04; // portfolio stop: sell when equity is 4% below its peak
const FALLBACK_STEP = 200; // if no buy yet by this step, buy the momentum leader
const FALLBACK_PCT = 20; // fallback buy size, percent of total holdings
const ASSETS = ['ETH', 'SOL', 'RAY'] as const;

interface AssetState {
  logCloses: number[];
  lastClose: bigint | undefined;
  emaF: number | null;
  emaS: number | null;
  qty: bigint;
  pending: { side: 'buy' | 'sell'; t: number; amount: bigint } | null;
  held: boolean;
  entryLog: number;
  peakLog: number;
}

const states = new Map<string, AssetState>();
for (const a of ASSETS) {
  states.set(a, { logCloses: [], lastClose: undefined, emaF: null, emaS: null, qty: 0n, pending: null, held: false, entryLog: 0, peakLog: -Infinity });
}

let balance = 10n ** 12n; // 1 BTC, in pBTC
let peakE = 10n ** 12n;
let t0: number | null = null;
let buysDecided = 0;

function stepOf(t: number): number {
  if (t0 === null) t0 = t;
  return Math.round((t - t0) / STEP_MS);
}

/** Total holdings: BTC balance plus every position at its latest close, no fee. */
function equity(): bigint {
  let e = balance;
  for (const s of states.values()) {
    if (s.qty > 0n && s.lastClose !== undefined) e += value(s.qty, s.lastClose);
  }
  return e;
}

/** 48-step log return of an asset from its closes so far (0 when too short). */
function mom48(s: AssetState): number {
  const n = Math.min(48, s.logCloses.length - 1);
  if (n <= 0) return 0;
  return s.logCloses[s.logCloses.length - 1]! - s.logCloses[s.logCloses.length - 1 - n]!;
}

function decide(line: string): object {
  let c: { asset?: unknown; t?: unknown; open?: unknown; close?: unknown };
  try {
    c = JSON.parse(line);
  } catch {
    return { action: 'hold' };
  }
  if (c === null || typeof c !== 'object') return { action: 'hold' };
  const { asset, t, open, close } = c;
  if (typeof asset !== 'string' || !states.has(asset) || !Number.isSafeInteger(t) || typeof open !== 'string' || typeof close !== 'string' || !/^[0-9]{1,20}$/.test(open) || !/^[0-9]{1,20}$/.test(close)) return { action: 'hold' };
  const s = states.get(asset)!;
  const k = stepOf(t as number);
  const o = BigInt(open);
  const cl = BigInt(close);
  const logp = Math.log(Number(cl));

  // Resolve this asset's pending order: it filled at this candle's open iff this is the very next step.
  if (s.pending !== null) {
    if ((t as number) === s.pending.t + STEP_MS) {
      if (s.pending.side === 'buy') {
        const q = (afterFee(s.pending.amount) * QTY_PER_UNIT) / o;
        if (q > 0n) {
          balance -= s.pending.amount;
          s.qty += q;
          s.held = true;
          s.entryLog = Math.log(Number(o));
          s.peakLog = Math.log(Number(o));
        }
      } else {
        balance += afterFee(value(s.pending.amount, o));
        s.qty -= s.pending.amount;
        if (s.qty === 0n) s.held = false;
      }
    }
    s.pending = null; // otherwise the order was rejected (gap / after end)
  }

  const prevF = s.emaF;
  const prevS = s.emaS;
  if (s.emaF === null) {
    s.emaF = logp;
    s.emaS = logp;
  } else {
    const aF = 2 / (FAST + 1);
    const aS = 2 / (SLOW + 1);
    s.emaF = logp * aF + s.emaF * (1 - aF);
    s.emaS = logp * aS + s.emaS * (1 - aS);
  }
  s.logCloses.push(logp);
  s.lastClose = cl;
  if (s.held && logp > s.peakLog) s.peakLog = logp;

  const E = equity();
  if (E > peakE) peakE = E;

  // Exits: trailing stop, or the portfolio drawdown stop. Both sell the whole position.
  if (s.held) {
    const trailHit = logp < s.peakLog - Math.log1p(TRAIL);
    const ddHit = E * 10000n < peakE * BigInt(Math.round((1 - GLOBAL_DD) * 10000));
    if (trailHit || ddHit) {
      s.pending = { side: 'sell', t: t as number, amount: s.qty };
      return { action: 'sell', pct: 100 };
    }
    return { action: 'hold' };
  }

  // Entries: EMA cross-up confirmed by 6h momentum; 33% of total holdings.
// A single-step jump over +2% is not chased: the entry waits for the next line.
  if (k >= WARMUP) {
    const crossUp = prevF !== null && prevS !== null && s.emaF > s.emaS && prevF <= prevS;
    const n = Math.min(MOM_N, s.logCloses.length - 1);
    const mom = n > 0 ? logp - s.logCloses[s.logCloses.length - 1 - n]! : 0;
    const stepRet = s.logCloses.length > 1 ? logp - s.logCloses[s.logCloses.length - 2]! : 0;
    if (crossUp && mom > MOM_THR && stepRet <= SPIKE) {
      const waiting = [...states.values()].reduce((sum, x) => sum + (x.pending !== null && x.pending.side === 'buy' ? x.pending.amount : 0n), 0n);
      const avail = balance - waiting;
      if (avail > 0n) {
        let pct = TARGET_PCT;
        const maxPct = Number((avail * 100n) / E);
        if (maxPct < pct) pct = Math.floor(maxPct);
        if (pct >= 20) {
          const spend = (E * BigInt(pct)) / 100n;
          s.pending = { side: 'buy', t: t as number, amount: spend };
          buysDecided += 1;
          return { action: 'buy', pct };
        }
      }
    }
  }

  // Fallback: no trade yet by step 200 — buy 20% of the 48-step momentum leader,
  // so the entry always clears the competition's one-trade bar.
  if (buysDecided === 0 && k >= FALLBACK_STEP) {
    let best: string | null = null;
    let bestMom = -Infinity;
    for (const a of ASSETS) {
      const m = mom48(states.get(a)!);
      if (m > bestMom) {
        bestMom = m;
        best = a;
      }
    }
    if (best === asset) {
      const spend = (E * BigInt(FALLBACK_PCT)) / 100n;
      if (spend <= balance) {
        s.pending = { side: 'buy', t: t as number, amount: spend };
        buysDecided += 1;
        return { action: 'buy', pct: FALLBACK_PCT };
      }
    }
  }

  return { action: 'hold' };
}

async function* stdinLines(): AsyncGenerator<string> {
  let rest: Buffer = Buffer.alloc(0);
  for await (const chunk of process.stdin as AsyncIterable<Buffer>) {
    rest = rest.length === 0 ? chunk : Buffer.concat([rest, chunk]);
    for (let nl = rest.indexOf(0x0a); nl !== -1; nl = rest.indexOf(0x0a)) {
      yield rest.subarray(0, nl).toString('utf8');
      rest = rest.subarray(nl + 1);
    }
  }
  if (rest.length > 0) yield rest.toString('utf8');
}

for await (const line of stdinLines()) {
  if (!process.stdout.write(`${JSON.stringify(decide(line))}\n`)) await new Promise<void>((resolve) => process.stdout.once('drain', resolve));
}
