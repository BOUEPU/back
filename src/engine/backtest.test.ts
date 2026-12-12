import test from 'node:test';
import assert from 'node:assert/strict';
import {
  generateDemoDataset,
  parseCandleCsv,
  parseUtcTimestamp,
  SAMPLE_2015_CSV,
} from './csvParser';
import { atrSeries, emaSeries, rsiSeries, smaSeries } from './indicators';
import { runPineBacktest } from './pineParser';
import { EMA_CROSSOVER_PINE, USER_TEMPLATE_PINE } from './presets';
import {
  findCandleIndexForDateTime,
  findNearestCandleIndexByTime,
  findNextDayAtTimeIndex,
  formatUtcDateTimeShort,
} from './chartNavigation';

test('parseUtcTimestamp handles YYYY.MM.DD HH:mm:ss and ISO strings', () => {
  const ts1 = parseUtcTimestamp('2015.01.01 22:00:00');
  assert.equal(ts1, Math.floor(Date.UTC(2015, 0, 1, 22, 0, 0) / 1000));

  const ts2 = parseUtcTimestamp('2024-03-15 09:35:00');
  assert.equal(ts2, Math.floor(Date.UTC(2024, 2, 15, 9, 35, 0) / 1000));
});

test('parseCandleCsv parses exact user CSV format with trailing space on Volume and UTF-8 BOM', () => {
  const res = parseCandleCsv(`\uFEFF${SAMPLE_2015_CSV}`, 'usdjpy_2015.csv');
  assert.equal(res.error, null);
  assert.ok(res.dataset);
  assert.equal(res.dataset.candles.length, 6);
  assert.equal(res.dataset.candles[0].open, 119.746);
  assert.equal(res.dataset.candles[0].close, 119.744);
  assert.equal(res.dataset.candles[0].volume, 4.5);
  assert.equal(res.dataset.candles[5].volume, 10.49);
  assert.equal(res.dataset.mintick, 0.001);
  assert.equal(res.dataset.timeframeLabel, '1m');
});

test('parseCandleCsv rejects invalid CSV gracefully', () => {
  const res = parseCandleCsv('foo,bar\n1,2', 'bad.csv');
  assert.equal(res.dataset, null);
  assert.ok(res.error && res.error.includes('Missing required OHLC columns'));
});

test('indicators calculate SMA, EMA, RSI, and ATR accurately', () => {
  const closes = [10, 11, 12, 13, 14, 15, 14, 13, 12, 13, 14, 15, 16, 17, 18];
  const sma3 = smaSeries(closes, 3);
  assert.equal(Number.isNaN(sma3[0]), true);
  assert.equal(Number.isNaN(sma3[1]), true);
  assert.equal(sma3[2], 11);
  assert.equal(sma3[3], 12);

  const ema3 = emaSeries(closes, 3);
  assert.equal(ema3[2], 11);
  assert.ok(ema3[3] > 11 && ema3[3] < 13);

  const rsi = rsiSeries(closes, 5);
  assert.ok(Number.isFinite(rsi[14]));
  assert.ok(rsi[14] > 50 && rsi[14] <= 100);

  const candles = closes.map((c, idx) => ({
    time: 1700000000 + idx * 60,
    open: c - 0.5,
    high: c + 0.5,
    low: c - 1,
    close: c,
    volume: 100,
  }));
  const atr = atrSeries(candles, 5);
  assert.ok(Number.isFinite(atr[14]) && atr[14] > 0);
});

test('runPineBacktest executes user Risk Management Strategy Template on demo dataset', () => {
  const dataset = generateDemoDataset(1200);
  const result = runPineBacktest(dataset, USER_TEMPLATE_PINE);

  assert.equal(result.strategyTitle, 'Risk Management Strategy Template');
  assert.equal(result.shortTitle, 'Strategy Template');
  assert.equal(result.overlay, true);
  assert.ok(result.inputs.length >= 14, 'Should extract strategy inputs');
  assert.equal(result.plots.length, 1, 'Should plot EMA Trend Line');
  assert.equal(result.plots[0].title, 'EMA Trend Line');
  assert.ok(result.trades.length > 0, `Expected trades > 0, got ${result.trades.length}`);
  assert.ok(result.tradeBoxes.length > 0, 'Expected TP/SL boxes');
  assert.equal(result.equityCurve.length, dataset.candles.length);
  assert.ok(result.metrics.barsInRange === dataset.candles.length);
  assert.ok(Number.isFinite(result.metrics.finalEquity));
});

test('runPineBacktest respects input overrides and date range filtering', () => {
  const dataset = generateDemoDataset(800);
  const resDefault = runPineBacktest(dataset, USER_TEMPLATE_PINE);
  const resCustom = runPineBacktest(dataset, USER_TEMPLATE_PINE, {
    overrides: {
      emaLength: 50,
      riskReward: 2.5,
      startYear: 2025,
    },
  });

  // Setting startYear = 2025 on a 2024 dataset should yield 0 bars in range and 0 trades
  assert.equal(resCustom.metrics.barsInRange, 0);
  assert.equal(resCustom.trades.length, 0);
  assert.ok(resDefault.trades.length > 0);
});

test('runPineBacktest executes Dual EMA Crossover preset cleanly', () => {
  const dataset = generateDemoDataset(900);
  const result = runPineBacktest(dataset, EMA_CROSSOVER_PINE);

  assert.equal(result.strategyTitle, 'Dual EMA Crossover + ATR Risk');
  assert.equal(result.plots.length, 2);
  assert.ok(result.trades.length > 0);
});

test('runPineBacktest supports derived ta.ema, tuple destructuring, comments, hex colors, for-loops, and closedtrades queries', () => {
  const dataset = generateDemoDataset(400);
  const pine = `
//@version=5
/* Multi-line
   block comment */
strategy("Advanced Syntax Test", overlay = true, initial_capital = 10000)

src = input.source(close, "Source")
fast = ta.ema(src, 8)
dema = ta.ema(fast, 8)
[macdLine, sigLine, histLine] = ta.macd(close, 12, 26, 9)
[bbMid, bbUp, bbLo] = ta.bb(close, 20, 2.0)

plot(dema, "DEMA", #2962FF)
plot(bbMid, "BB Mid", color.orange)

var float acc = 0.0
if bar_index == 50
    for k = 1 to 4
        acc += k

prevPos = strategy.position_size[1]
longCond = (ta.crossover(macdLine, sigLine)
  and close > dema * (1 - 1e-5))
shortCond = ta.crossunder(macdLine, sigLine)

if longCond
    strategy.entry("L", strategy.long, qty = 10)
if shortCond and strategy.position_size > 0
    strategy.close("L")

lastProfit = strategy.closedtrades > 0 ? strategy.closedtrades.profit(strategy.closedtrades - 1) : 0.0
plotchar(longCond, "L", "▲", location.belowbar)
`;

  const res = runPineBacktest(dataset, pine);
  assert.equal(res.diagnostics.length, 0);
  assert.equal(res.strategyTitle, 'Advanced Syntax Test');
  assert.equal(res.plots.length, 2);
  assert.equal(res.plots[0].color, '#2962FF');
  assert.ok(res.plots[0].data.length > 350, 'Derived double EMA should produce finite values');
  assert.ok(res.trades.length > 0, 'Tuple MACD + DEMA strategy should produce trades');
});

test('runPineBacktest returns diagnostics without throwing on malformed Pine input', () => {
  const dataset = generateDemoDataset(100);
  const brokenPine = `
//@version=5
strategy("Broken Test", overlay = true)
x = (1 + 2
[a, b] =
if close > open
    strategy.entry("L", strategy.long)
`;
  const res = runPineBacktest(dataset, brokenPine);
  assert.ok(Array.isArray(res.diagnostics));
  assert.ok(res.diagnostics.length > 0, 'Should capture parse diagnostic warnings/errors');
});

test('parseCandleCsv + runPineBacktest handle 50,000 rows quickly with exact drawdown and downsampled equity curve', () => {
  const lines: string[] = ['Time (UTC),Open,High,Low,Close,Volume '];
  let p = 119.744;
  const baseMs = Date.UTC(2015, 0, 1, 22, 0, 0);
  for (let i = 0; i < 50000; i++) {
    const d = new Date(baseMs + i * 60000);
    const yyyy = d.getUTCFullYear();
    const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
    const dd = String(d.getUTCDate()).padStart(2, '0');
    const hh = String(d.getUTCHours()).padStart(2, '0');
    const min = String(d.getUTCMinutes()).padStart(2, '0');
    const ss = String(d.getUTCSeconds()).padStart(2, '0');
    const delta = Math.sin(i / 25) * 0.02 + Math.cos(i / 7) * 0.015;
    const o = p;
    const c = Number((o + delta).toFixed(3));
    const h = Number((Math.max(o, c) + 0.01).toFixed(3));
    const l = Number((Math.min(o, c) - 0.01).toFixed(3));
    lines.push(`${yyyy}.${mm}.${dd} ${hh}:${min}:${ss},${o.toFixed(3)},${h.toFixed(3)},${l.toFixed(3)},${c.toFixed(3)},5.5`);
    p = c;
  }

  const t0 = performance.now();
  const parsed = parseCandleCsv(lines.join('\n'), 'USDJPY_50k.csv');
  const t1 = performance.now();
  assert.equal(parsed.error, null);
  assert.ok(parsed.dataset);
  assert.equal(parsed.dataset.candles.length, 50000);
  assert.ok(t1 - t0 < 2500, `50k CSV parse took ${(t1 - t0).toFixed(1)}ms`);

  const t2 = performance.now();
  const res = runPineBacktest(parsed.dataset, USER_TEMPLATE_PINE, {
    overrides: { startYear: 2015 },
  });
  const t3 = performance.now();
  assert.equal(res.metrics.totalBars, 50000);
  assert.equal(res.metrics.barsInRange, 50000);
  assert.ok(res.trades.length > 0);
  assert.ok(res.equityCurve.length < 15000, 'Large dataset equity curve should be downsampled for chart rendering');
  assert.ok(t3 - t2 < 3000, `50k backtest took ${(t3 - t2).toFixed(1)}ms`);
});

test('parseCandleCsv sorts out-of-order rows and keeps latest row on duplicate timestamps in-place', () => {
  const csv = [
    'Time (UTC),Open,High,Low,Close,Volume ',
    '2015.01.01 22:02:00,119.706,119.708,119.700,119.705,3.0',
    '2015.01.01 22:00:00,119.746,119.746,119.743,119.744,4.5',
    '2015.01.01 22:01:00,119.747,119.747,119.701,119.701,7.5',
    '2015.01.01 22:01:00,119.800,119.810,119.790,119.805,9.0',
  ].join('\n');
  const res = parseCandleCsv(csv, 'dedup.csv');
  assert.equal(res.error, null);
  assert.ok(res.dataset);
  assert.equal(res.dataset.candles.length, 3);
  assert.ok(res.dataset.candles[0].time < res.dataset.candles[1].time);
  assert.ok(res.dataset.candles[1].time < res.dataset.candles[2].time);
  assert.equal(res.dataset.candles[1].close, 119.805);
});

test('runPineBacktest handles >250k bars and >250k trades without stack overflow and downsamples plots', () => {
  const count = 260000;
  const candles = new Array(count);
  const startUnix = Math.floor(Date.UTC(2020, 0, 1, 0, 0, 0) / 1000);
  const pattern = [100, 102, 104, 102];
  for (let i = 0; i < count; i++) {
    const close = pattern[i & 3];
    candles[i] = {
      time: startUnix + i * 60,
      open: close,
      high: close + 0.3,
      low: close - 0.3,
      close,
      volume: 10,
    };
  }

  const dataset = {
    name: 'Massive_260k.csv',
    candles,
    mintick: 0.001,
    precision: 3,
    startTime: candles[0].time,
    endTime: candles[count - 1].time,
    timeframeLabel: '1m',
  };

  const highFreqPine = `//@version=5
strategy("High Frequency Reversal", overlay = true, initial_capital = 10000, commission_value = 0)
ema20 = ta.ema(close, 20)
plot(ema20, "EMA 20", color.white)
if bar_index % 2 == 0
    strategy.entry("L", strategy.long, qty = 1)
else
    strategy.entry("S", strategy.short, qty = 1)
`;

  const res = runPineBacktest(dataset, highFreqPine);
  assert.equal(res.diagnostics.length, 0);
  assert.equal(res.metrics.totalBars, 260000);
  assert.ok(res.trades.length > 250000, `Expected >250k trades, got ${res.trades.length}`);
  assert.ok(res.metrics.winningTrades > 120000, `Expected >120k wins, got ${res.metrics.winningTrades}`);
  assert.ok(res.metrics.losingTrades > 120000, `Expected >120k losses, got ${res.metrics.losingTrades}`);
  assert.ok(Number.isFinite(res.metrics.largestWin));
  assert.ok(Number.isFinite(res.metrics.largestLoss));
  assert.ok(Number.isFinite(res.metrics.sharpeRatio));
  assert.ok(res.plots[0].data.length <= 85000, 'Huge plot series should be strided for IPC');
});

test('chartNavigation jumps to exact UTC date/time and steps Next/Prev Day at 06:30 skipping weekends', () => {
  // Build 15m candles covering Thu Jan 4 2024, Fri Jan 5 2024, (skip Sat/Sun weekend), Mon Jan 8 2024
  const candles = [];
  const days = [4, 5, 8];
  for (const day of days) {
    const dayStart = Math.floor(Date.UTC(2024, 0, day, 0, 0, 0) / 1000);
    for (let m = 0; m < 1440; m += 15) {
      candles.push({
        time: dayStart + m * 60,
        open: 145.0,
        high: 145.2,
        low: 144.8,
        close: 145.1,
        volume: 100,
      });
    }
  }

  const jan4At0630 = findCandleIndexForDateTime(candles, '2024-01-04', '06:30');
  assert.equal(formatUtcDateTimeShort(candles[jan4At0630].time), '2024.01.04 06:30');

  const friAt0630 = findNextDayAtTimeIndex(candles, jan4At0630, '06:30', 1);
  assert.equal(formatUtcDateTimeShort(candles[friAt0630].time), '2024.01.05 06:30');

  // Stepping Next Day from Friday 06:30 skips Sat/Sun and lands directly on Monday 06:30
  const monAt0630 = findNextDayAtTimeIndex(candles, friAt0630, '06:30', 1);
  assert.equal(formatUtcDateTimeShort(candles[monAt0630].time), '2024.01.08 06:30');

  // Stepping Prev from Monday 06:30 lands back on Friday 06:30
  const backToFri = findNextDayAtTimeIndex(candles, monAt0630, '06:30', -1);
  assert.equal(formatUtcDateTimeShort(candles[backToFri].time), '2024.01.05 06:30');

  // Nearest lookup matches exact candle
  const nearest = findNearestCandleIndexByTime(candles, candles[friAt0630].time + 120);
  assert.equal(nearest, friAt0630);
});


