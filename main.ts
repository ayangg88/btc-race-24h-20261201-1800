// CBBTC 24-hour race bot.
//
// Shape: a slow EMA(90/200) trend core that buys the full equity on a
// cross-up and exits on a cross-down (with 200 bps trailing and hard stops
// as disaster cover), a small gated dip sleeve that buys $25 lots under
// EMA(6) and sells them at +50 bps, and one $50 fallback buy at bar 1319
// in case nothing ever traded. No new buys from bar 1320 on; exits keep
// running; the last bar sends nothing.
//
// Everything is fill-driven: tracked quantities only ever move when a fill
// arrives in a batch. Decide time never invents or zeroes a quantity, so a
// position can never go phantom-negative and re-buy while flat.
//
// Protocol agent-fun/bars-replay/v1. Deterministic: no clock, no
// environment, no randomness. One batch per 1-minute CBBTC bar, 1440 bars.

import { runBars } from "./vendor/makefun-bars.ts";
import type { BarsState, Batch, OrderInput } from "./vendor/makefun-bars.ts";

const SYMBOL = "CBBTC";
const SLIPPAGE_BPS = 150;
const MIN_NOTIONAL = 1_000_000n;

// EMA spans tracked from the float closes (close USD = raw / 1e5).
const EMA_SPANS = [6, 12, 24, 48, 90, 96, 200];

// Trend core: EMA(90) vs EMA(200), cross at 0 bps, full equity in.
const TREND_FAST = 90;
const TREND_SLOW = 200;
const TREND_THRESHOLD_BPS = 0;
const TRAIL_BPS = 200;
const STOP_BPS = 200;
const TREND_HOLD_BARS = 1440;

// Dip sleeve: $25 lots, 12 bps under EMA(6) plus 5 bps per open lot.
const DIP_SPAN = 6;
const DIP_THRESHOLD_BPS = 12;
const DIP_STEP_BPS = 5;
const DIP_MAX_LOTS = 4;
const DIP_LOT_QUOTE = 25_000_000n;
const DIP_TP_BPS = 50;
const DIP_STOP_BPS = 80;
const DIP_HOLD_BARS = 90;
const GATE_FAST = 24;
const GATE_SLOW = 96;
const GATE_MIN_BPS = -200;

// Fallback and tail guard.
const FALLBACK_BAR = 1319;
const FALLBACK_QUOTE = 50_000_000n;
const TAIL_START_BAR = 1320;
const LAST_BAR = 1439;
const MIN_TREND_BUY_USD = 25;

interface Lot {
  qty: bigint;
  ref: bigint;
  bar: number;
}

interface Pending {
  tag: "dip" | "trend";
  side: "buy" | "sell";
  ref: bigint;
}

// Value of qty units at a raw close, in quote units (micro-USDC):
// qty * price * 1e6 / 10^(qty_scale + price_scale) = qty * price / 1e7.
function valueAt(qty: bigint, price: bigint): bigint {
  return (qty * price * 1_000_000n) / 10n ** 13n;
}

const emas = new Map<number, number>();
const lots: Lot[] = [];
const pending = new Map<string, Pending>();
let trendQty = 0n;
let trendRef = 0n;
let trendPeak = 0n;
let trendBar = 0;
let everTraded = false;
let orderNo = 1;

function updateEmas(closeF: number): void {
  for (const span of EMA_SPANS) {
    const alpha = 2 / (span + 1);
    const prev = emas.get(span);
    emas.set(span, prev === undefined ? closeF : alpha * closeF + (1 - alpha) * prev);
  }
}

function nextId(prefix: string): string {
  return `${prefix}${orderNo++}`;
}

function buyOrder(tag: "dip" | "trend", amount: bigint, ref: bigint): OrderInput {
  const id = nextId(tag === "dip" ? "d" : "t");
  pending.set(id, { tag, side: "buy", ref });
  return { side: "buy", symbol: SYMBOL, notional_quote_units: amount, max_slippage_bps: SLIPPAGE_BPS, client_id: id };
}

function sellOrder(tag: "dip" | "trend", qty: bigint): OrderInput {
  const id = nextId(tag === "dip" ? "ds" : "ts");
  pending.set(id, { tag, side: "sell", ref: 0n });
  return { side: "sell", symbol: SYMBOL, qty, max_slippage_bps: SLIPPAGE_BPS, client_id: id };
}

function totalQty(): bigint {
  let q = trendQty;
  for (const lot of lots) q += lot.qty;
  return q;
}

// Fold this batch's fills into the tracked books. Returns true when at
// least one order filled (rejected fills change nothing).
function applyFills(batch: Batch): boolean {
  let saw = false;
  for (const fill of batch.fills) {
    if (fill.status !== "filled") continue;
    saw = true;
    const p = pending.get(fill.client_id);
    if (p === undefined) continue;
    pending.delete(fill.client_id);
    const qty = BigInt(fill.qty);
    if (p.side === "buy") {
      if (p.tag === "dip") {
        lots.push({ qty, ref: p.ref, bar: batch.seq });
      } else {
        trendQty += qty;
        trendRef = p.ref;
        trendPeak = p.ref;
        trendBar = batch.seq;
      }
    } else if (p.tag === "dip") {
      let rem = qty;
      while (rem > 0n && lots.length > 0) {
        const first = lots[0]!;
        const take = rem < first.qty ? rem : first.qty;
        first.qty -= take;
        rem -= take;
        if (first.qty <= 0n) lots.shift();
      }
    } else {
      trendQty -= qty;
    }
  }
  return saw;
}

// The simulator's validation, applied to this reply before it goes out:
// a buy needs the cash and must not push the held value over the equity; a
// sell needs the quantity on hand (and a partial sell must clear $1).
function validate(state: BarsState, orders: OrderInput[], close: bigint): OrderInput[] {
  const kept: OrderInput[] = [];
  const heldQty = totalQty();
  const held = valueAt(heldQty, close);
  const equity = state.cash + held;
  let buysSum = 0n;
  let sold = 0n;
  for (const o of orders) {
    if (o.side === "buy") {
      const amt = BigInt(o.notional_quote_units);
      if (amt < MIN_NOTIONAL) continue;
      if (amt > state.cash - buysSum) continue;
      if (held + buysSum + amt > equity) continue;
      buysSum += amt;
      kept.push(o);
    } else {
      const qty = BigInt(o.qty);
      const avail = heldQty - sold;
      if (qty <= 0n || qty > avail) continue;
      if (qty !== avail && valueAt(qty, close) < MIN_NOTIONAL) continue;
      sold += qty;
      kept.push(o);
    }
  }
  return kept;
}

function decide(state: BarsState, i: number, close: bigint, closeF: number): OrderInput[] {
  const orders: OrderInput[] = [];
  const tail = i >= TAIL_START_BAR;
  // Integer bps thresholds, shared by the dip and trend exits below.
  const upBy = (ref: bigint, bps: number): bigint => (ref * BigInt(10000 + bps)) / 10000n;
  const downBy = (ref: bigint, bps: number): bigint => (ref * BigInt(10000 - bps)) / 10000n;

  // --- dip sleeve: exits first, then at most one new lot ---
  const dipBps = ((emas.get(DIP_SPAN)! - closeF) / closeF) * 1e4;
  const gateBps = ((emas.get(GATE_FAST)! - emas.get(GATE_SLOW)!) / emas.get(GATE_SLOW)!) * 1e4;
  const due: Lot[] = [];
  for (const lot of lots) {
    if (close >= upBy(lot.ref, DIP_TP_BPS)) {
      orders.push(sellOrder("dip", lot.qty));
    } else if (close <= downBy(lot.ref, DIP_STOP_BPS) || i - lot.bar >= DIP_HOLD_BARS) {
      due.push(lot);
    }
  }
  if (due.length > 0) {
    let qty = 0n;
    for (const lot of due) qty += lot.qty;
    orders.push(sellOrder("dip", qty));
  }
  const openLots = lots.filter((l) => l.qty > 0n).length;
  if (!tail && gateBps > GATE_MIN_BPS && dipBps >= DIP_THRESHOLD_BPS + DIP_STEP_BPS * openLots && openLots < DIP_MAX_LOTS && state.cash >= DIP_LOT_QUOTE) {
    orders.push(buyOrder("dip", DIP_LOT_QUOTE, close));
  }

  // --- trend core: one position, full equity ---
  const up = emas.get(TREND_FAST)! > emas.get(TREND_SLOW)! * (1 + TREND_THRESHOLD_BPS / 1e4);
  const dn = emas.get(TREND_FAST)! < emas.get(TREND_SLOW)! * (1 - TREND_THRESHOLD_BPS / 1e4);
  if (trendQty > 0n) {
    if (close > trendPeak) trendPeak = close;
    if (dn || close <= downBy(trendPeak, TRAIL_BPS) || close <= downBy(trendRef, STOP_BPS) || i - trendBar >= TREND_HOLD_BARS) {
      orders.push(sellOrder("trend", trendQty));
    }
  } else if (up && !tail) {
    const equity = state.cash + valueAt(totalQty(), close);
    const amountUsd = Math.min(Number(state.cash) / 1e6, 1.0 * (Number(equity) / 1e6));
    if (amountUsd >= MIN_TREND_BUY_USD) {
      orders.push(buyOrder("trend", BigInt(Math.trunc(amountUsd * 1e6)), close));
    }
  }

  // --- fallback: one $50 buy at bar 1319 if nothing ever filled ---
  if (!tail && i >= FALLBACK_BAR && !everTraded && state.cash >= FALLBACK_QUOTE) {
    orders.push(buyOrder("dip", FALLBACK_QUOTE, close));
  }

  return validate(state, orders, close);
}

async function onBatch(state: BarsState, batch: Batch): Promise<OrderInput[]> {
  const bar = batch.bars.find((b) => b.symbol === SYMBOL);
  if (bar === undefined) return [];
  const i = state.seq - state.warmupBars;
  const close = BigInt(bar.c);
  const closeF = Number(close) / 1e5;
  updateEmas(closeF);
  const sawFill = applyFills(batch);
  let orders: OrderInput[] = [];
  if (i >= 2 && i < LAST_BAR) orders = decide(state, i, close, closeF);
  if (sawFill) everTraded = true;
  return orders;
}

await runBars({ onBatch });
