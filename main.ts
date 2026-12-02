import { BPS, runBars, type Bar, type BuyInput, type SellInput } from './vendor/makefun-bars.ts';

// Multi-horizon regime trend + ATR trailing stop strategy for cbBTC/USDC 1m bars.
// Designed for ~26 bps round-trip Orca Whirlpool friction: low turnover, strict drawdown cap.

const FAST_SPAN = 60;
const SLOW_SPAN = 180;
const ATR_SPAN = 60;
const SLOPE_LOOKBACK = 30;
const ENTRY_DEADBAND = 0.001;  // 10 bps above slow EMA
const EXIT_DEADBAND = 0.002;   // 20 bps below slow EMA
const MIN_HOLD_BARS = 60;
const COOLDOWN_BARS = 45;
const TRAIL_STOP_PCT = 0.018;  // 1.8% trailing stop from peak
const HARD_STOP_PCT = 0.025;   // 2.5% hard stop from entry
const ENTRY_SLIPPAGE_BPS = 80;
const EXIT_SLIPPAGE_BPS = 150;

interface Tracker {
  barsSeen: number;
  fast: number | null;
  slow: number | null;
  fastWarm: number[];
  slowWarm: number[];
  slowHist: number[];
  prevClose: number | null;
  atr: number | null;
  trWarm: number[];
  entryPrice: number;
  peakPrice: number;
  holdBars: number;
  cooldown: number;
  wantExit: boolean;
}

const trackers = new Map<string, Tracker>();

function updateEma(val: number | null, warm: number[], span: number, x: number): number | null {
  if (val !== null) return val + (2 / (span + 1)) * (x - val);
  warm.push(x);
  if (warm.length === span) return warm.reduce((a, b) => a + b, 0) / span;
  return null;
}

function getTracker(symbol: string): Tracker {
  let t = trackers.get(symbol);
  if (!t) {
    t = {
      barsSeen: 0,
      fast: null,
      slow: null,
      fastWarm: [],
      slowWarm: [],
      slowHist: [],
      prevClose: null,
      atr: null,
      trWarm: [],
      entryPrice: 0,
      peakPrice: 0,
      holdBars: 0,
      cooldown: 0,
      wantExit: false,
    };
    trackers.set(symbol, t);
  }
  return t;
}

function stepBar(bar: Bar): Tracker {
  const t = getTracker(bar.symbol);
  const c = Number(bar.c);
  const h = Number(bar.h);
  const l = Number(bar.l);

  t.barsSeen++;
  t.fast = updateEma(t.fast, t.fastWarm, FAST_SPAN, c);
  t.slow = updateEma(t.slow, t.slowWarm, SLOW_SPAN, c);
  if (t.slow !== null) {
    t.slowHist.push(t.slow);
    if (t.slowHist.length > SLOPE_LOOKBACK + 1) t.slowHist.shift();
  }

  const tr = t.prevClose === null
    ? Math.max(0, h - l)
    : Math.max(h - l, Math.abs(h - t.prevClose), Math.abs(l - t.prevClose));
  t.prevClose = c;
  t.atr = updateEma(t.atr, t.trWarm, ATR_SPAN, tr);

  if (t.cooldown > 0) t.cooldown--;
  return t;
}

await runBars({
  onBatch(state, batch) {
    const fresh = new Map<string, Bar>();
    for (const bar of batch.bars) {
      stepBar(bar);
      fresh.set(bar.symbol, bar);
    }
    if (state.warmingUp) return [];

    const { caps, fees } = state.hello;
    const sells: SellInput[] = [];
    const buys: string[] = [];

    for (const { symbol } of state.hello.symbols) {
      const bar = fresh.get(symbol);
      if (!bar) continue;
      const t = getTracker(symbol);
      const c = Number(bar.c);
      const held = state.positions.get(symbol);

      if (held !== undefined) {
        if (t.holdBars === 0) {
          t.entryPrice = c;
          t.peakPrice = c;
        }
        t.holdBars++;
        if (c > t.peakPrice) t.peakPrice = c;

        const pctTrailStop = t.peakPrice * (1 - TRAIL_STOP_PCT);
        const hardStop = t.entryPrice * (1 - HARD_STOP_PCT);
        const trendBreak =
          t.holdBars >= MIN_HOLD_BARS &&
          t.fast !== null &&
          t.slow !== null &&
          t.fast < t.slow * (1 - EXIT_DEADBAND);

        if (c <= hardStop || (t.holdBars >= 30 && c <= pctTrailStop) || trendBreak) {
          t.wantExit = true;
        }
        if (t.wantExit) {
          sells.push({
            side: 'sell',
            symbol,
            qty: held.qty,
            max_slippage_bps: EXIT_SLIPPAGE_BPS,
          });
        }
      } else {
        if (t.holdBars > 0) {
          t.holdBars = 0;
          t.wantExit = false;
          t.cooldown = COOLDOWN_BARS;
        }
        if (t.cooldown > 0 || t.fast === null || t.slow === null || t.slowHist.length <= SLOPE_LOOKBACK) {
          continue;
        }
        const slowSlope = t.slow - t.slowHist[0];
        const bullTrend = t.fast > t.slow * (1 + ENTRY_DEADBAND) && slowSlope > 0 && c > t.fast;
        if (bullTrend) buys.push(symbol);
      }
    }

    const orders: (SellInput | BuyInput)[] = sells.slice(0, caps.max_orders_per_bar);
    const slots = Math.min(state.hello.symbols.length, caps.max_open_positions);
    const stake = state.equity / BigInt(slots);
    const byWeight = (BigInt(caps.max_weight_bps) * state.equity) / BPS;
    let room = slots - state.positions.size;
    let cash = state.cash;

    for (const symbol of buys) {
      if (room <= 0 || orders.length >= caps.max_orders_per_bar) break;
      let slice = stake < byWeight ? stake : byWeight;
      if (cash < slice) slice = cash;
      if (slice === 0n || slice < BigInt(fees.min_notional_quote_units)) break;
      orders.push({
        side: 'buy',
        symbol,
        notional_quote_units: slice,
        max_slippage_bps: ENTRY_SLIPPAGE_BPS,
      });
      cash -= slice;
      room--;
    }
    return orders;
  },
});
