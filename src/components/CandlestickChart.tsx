import { useEffect, useMemo, useRef, useState } from 'react';
import {
  CandlestickSeries,
  ColorType,
  createChart,
  createSeriesMarkers,
  LineSeries,
  type IChartApi,
  type ISeriesApi,
  type ISeriesMarkersPluginApi,
  type MouseEventParams,
  type SeriesMarker,
  type Time,
} from 'lightweight-charts';
import {
  Calendar,
  ChevronLeft,
  ChevronRight,
  Clock,
  Crosshair,
  Eye,
  EyeOff,
  Maximize2,
  Minimize2,
  MousePointerClick,
  Pause,
  Play,
  RotateCcw,
  SkipBack,
  SkipForward,
} from 'lucide-react';
import type { Candle, PlotPoint, PlotSeriesData, Trade, TradeBox } from '../engine/types';
import { TpSlBoxesPrimitive } from './tpSlPrimitive';

const MAX_CHART_BARS = 80_000;

export type ReplaySpeed = 1 | 2 | 5 | 10;

interface CandlestickChartProps {
  candles: Candle[];
  precision: number;
  mintick: number;
  plots: PlotSeriesData[];
  trades: Trade[];
  tradeBoxes: TradeBox[];
  showTpSlBoxes: boolean;
  onToggleTpSlBoxes: () => void;
  datasetName: string;
  timeframeLabel: string;
  focusRange: { from: number; to: number; seq: number } | null;
  navTarget: { index: number; seq: number } | null;
  replayEnabled: boolean;
  replayIndex: number | null;
  isReplayPlaying: boolean;
  replaySpeed: ReplaySpeed;
  isPickingReplayBar: boolean;
  onToggleReplay: () => void;
  onTogglePlay: () => void;
  onStepReplay: (delta: number) => void;
  onChangeReplaySpeed: (speed: ReplaySpeed) => void;
  onTogglePickReplayBar: () => void;
  onPickReplayTime: (unixTime: number) => void;
  jumpDate: string;
  minDate: string;
  maxDate: string;
  onJumpDateChange: (dateStr: string) => void;
  onJumpToDate: (dateStr?: string) => void;
  dailyTime: string;
  onDailyTimeChange: (timeStr: string) => void;
  onStepDailyTime: (direction: 1 | -1) => void;
  isFullscreen: boolean;
  onToggleFullscreen: () => void;
}

interface HoverReadout {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  plots: Array<{ title: string; value: number; color: string }>;
}

interface PrevSyncSnapshot {
  candles: Candle[];
  effectiveTotal: number;
  startIdx: number;
  endIdx: number;
  precision: number;
  mintick: number;
  plots: PlotSeriesData[];
  trades: Trade[];
  tradeBoxes: TradeBox[];
  showTpSlBoxes: boolean;
  replayEnabled: boolean;
}

function formatUtcTime(unixSec: number): string {
  const d = new Date(unixSec * 1000);
  const yyyy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const min = String(d.getUTCMinutes()).padStart(2, '0');
  return `${yyyy}.${mm}.${dd} ${hh}:${min}`;
}

function findCandleIndexByTime(candles: Candle[], targetTime: number): number {
  let lo = 0;
  let hi = candles.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    const t = candles[mid].time;
    if (t === targetTime) return mid;
    if (t < targetTime) lo = mid + 1;
    else hi = mid - 1;
  }
  return -1;
}

function findNearestCandleIndex(candles: Candle[], targetTime: number): number {
  if (candles.length === 0) return 0;
  let lo = 0;
  let hi = candles.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (candles[mid].time < targetTime) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

function findPlotValueByTime(points: PlotPoint[], targetTime: number): number | undefined {
  if (points.length === 0) return undefined;
  let lo = 0;
  let hi = points.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    const t = points[mid].time;
    if (t === targetTime) return points[mid].value;
    if (t < targetTime) lo = mid + 1;
    else hi = mid - 1;
  }
  // Nearest neighbor fallback when plot series was strided for >100k-bar datasets
  const right = lo < points.length ? points[lo] : null;
  const left = lo - 1 >= 0 ? points[lo - 1] : null;
  if (left && right) {
    return Math.abs(targetTime - left.time) <= Math.abs(right.time - targetTime)
      ? left.value
      : right.value;
  }
  return left?.value ?? right?.value;
}

function findExactPlotPoint(points: PlotPoint[], targetTime: number): PlotPoint | null {
  if (points.length === 0) return null;
  let lo = 0;
  let hi = points.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    const t = points[mid].time;
    if (t === targetTime) return points[mid];
    if (t < targetTime) lo = mid + 1;
    else hi = mid - 1;
  }
  return null;
}

function buildVisibleMarkers(
  trades: Trade[],
  isWindowed: boolean,
  startTime: number,
  endTime: number,
  replayCutoffTime: number | null,
  focusMidTime: number | null
): SeriesMarker<Time>[] {
  const markers: SeriesMarker<Time>[] = [];
  for (let i = 0; i < trades.length; i++) {
    const t = trades[i];
    if (replayCutoffTime !== null && t.entryTime > replayCutoffTime) {
      continue;
    }
    if (!isWindowed || (t.entryTime >= startTime && t.entryTime <= endTime)) {
      markers.push({
        time: t.entryTime as Time,
        position: t.side === 'long' ? 'belowBar' : 'aboveBar',
        color: t.side === 'long' ? '#26a69a' : '#ef5350',
        shape: t.side === 'long' ? 'arrowUp' : 'arrowDown',
        text: `${t.side === 'long' ? 'L' : 'S'} #${t.id}`,
      });
    }
    if (
      t.exitReason !== 'Open' &&
      (replayCutoffTime === null || t.exitTime <= replayCutoffTime) &&
      (!isWindowed || (t.exitTime >= startTime && t.exitTime <= endTime))
    ) {
      markers.push({
        time: t.exitTime as Time,
        position: t.side === 'long' ? 'aboveBar' : 'belowBar',
        color: t.pnl >= 0 ? '#26a69a' : '#ef5350',
        shape: 'circle',
        text: t.exitReason === 'TP Hit' ? 'TP' : t.exitReason === 'SL Hit' ? 'SL' : 'X',
      });
    }
  }
  markers.sort((a, b) => Number(a.time) - Number(b.time));
  const MAX_VISIBLE_MARKERS = 3000;
  if (markers.length > MAX_VISIBLE_MARKERS) {
    if (focusMidTime !== null) {
      let lo = 0;
      let hi = markers.length - 1;
      while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        if (Number(markers[mid].time) < focusMidTime) lo = mid + 1;
        else hi = mid;
      }
      const sliceStart = Math.max(
        0,
        Math.min(markers.length - MAX_VISIBLE_MARKERS, lo - Math.floor(MAX_VISIBLE_MARKERS / 2))
      );
      return markers.slice(sliceStart, sliceStart + MAX_VISIBLE_MARKERS);
    }
    return markers.slice(markers.length - MAX_VISIBLE_MARKERS);
  }
  return markers;
}

function buildVisibleBoxes(
  tradeBoxes: TradeBox[],
  isWindowed: boolean,
  startTime: number,
  endTime: number,
  replayCutoffTime: number | null
): TradeBox[] {
  if (replayCutoffTime === null) {
    return isWindowed
      ? tradeBoxes.filter((b) => b.exitTime >= startTime && b.entryTime <= endTime)
      : tradeBoxes;
  }
  const out: TradeBox[] = [];
  for (let i = 0; i < tradeBoxes.length; i++) {
    const b = tradeBoxes[i];
    if (b.entryTime > replayCutoffTime) continue;
    if (isWindowed && (b.exitTime < startTime || b.entryTime > endTime)) continue;
    if (b.exitTime <= replayCutoffTime) {
      out.push(b);
    } else {
      out.push({
        ...b,
        exitTime: replayCutoffTime,
        slHit: false,
        tpHit: false,
        isOpen: true,
      });
    }
  }
  return out;
}

export function CandlestickChart({
  candles,
  precision,
  mintick,
  plots,
  trades,
  tradeBoxes,
  showTpSlBoxes,
  onToggleTpSlBoxes,
  datasetName,
  timeframeLabel,
  focusRange,
  navTarget,
  replayEnabled,
  replayIndex,
  isReplayPlaying,
  replaySpeed,
  isPickingReplayBar,
  onToggleReplay,
  onTogglePlay,
  onStepReplay,
  onChangeReplaySpeed,
  onTogglePickReplayBar,
  onPickReplayTime,
  jumpDate,
  minDate,
  maxDate,
  onJumpDateChange,
  onJumpToDate,
  dailyTime,
  onDailyTimeChange,
  onStepDailyTime,
  isFullscreen,
  onToggleFullscreen,
}: CandlestickChartProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const candleSeriesRef = useRef<ISeriesApi<'Candlestick'> | null>(null);
  const markersPluginRef = useRef<ISeriesMarkersPluginApi<Time> | null>(null);
  const lineSeriesMapRef = useRef<Map<string, ISeriesApi<'Line'>>>(new Map());
  const boxPrimitiveRef = useRef<TpSlBoxesPrimitive | null>(null);
  const [hoverData, setHoverData] = useState<HoverReadout | null>(null);

  const visibleCandlesRef = useRef<Candle[]>([]);
  const plotsLookupRef = useRef<Array<{ title: string; color: string; data: PlotPoint[] }>>([]);
  const prevSyncRef = useRef<PrevSyncSnapshot | null>(null);
  const handledNavSeqRef = useRef<number>(0);

  const onPickClickRef = useRef<(param: MouseEventParams<Time>) => void>(() => {});
  onPickClickRef.current = (param) => {
    if (!isPickingReplayBar) return;
    let pickedTime: number | null = typeof param.time === 'number' ? param.time : null;
    if (pickedTime === null && param.point && chartRef.current) {
      const coordTime = chartRef.current.timeScale().coordinateToTime(param.point.x);
      if (typeof coordTime === 'number') {
        pickedTime = coordTime;
      }
    }
    if (pickedTime !== null) {
      onPickReplayTime(pickedTime);
    }
  };

  const effectiveTotal = useMemo(() => {
    if (candles.length === 0) return 0;
    if (replayEnabled && replayIndex !== null) {
      return Math.max(1, Math.min(candles.length, replayIndex + 1));
    }
    return candles.length;
  }, [candles.length, replayEnabled, replayIndex]);

  const replayCutoffTime =
    replayEnabled && effectiveTotal > 0 ? candles[effectiveTotal - 1].time : null;

  // Slice to MAX_CHART_BARS when effectiveTotal exceeds chart rendering limit
  const isWindowedDataset = effectiveTotal > MAX_CHART_BARS;
  const focusMidTime = focusRange
    ? Math.floor((focusRange.from + focusRange.to) * 0.5)
    : navTarget && navTarget.index >= 0 && navTarget.index < effectiveTotal
      ? candles[navTarget.index].time
      : null;
  const activeFocusMid = isWindowedDataset ? focusMidTime : null;

  const displayWindow = useMemo(() => {
    if (effectiveTotal === 0) {
      return {
        windowCandles: [] as Candle[],
        isWindowed: false,
        startIdx: 0,
        endIdx: 0,
        startTime: 0,
        endTime: 0,
      };
    }
    if (!isWindowedDataset) {
      const sliced =
        effectiveTotal === candles.length ? candles : candles.slice(0, effectiveTotal);
      return {
        windowCandles: sliced,
        isWindowed: false,
        startIdx: 0,
        endIdx: effectiveTotal,
        startTime: sliced[0].time,
        endTime: sliced[sliced.length - 1].time,
      };
    }

    let startIdx = effectiveTotal - MAX_CHART_BARS;
    let endIdx = effectiveTotal;

    if (activeFocusMid !== null) {
      const centerIdx = Math.min(
        effectiveTotal - 1,
        findNearestCandleIndex(candles.slice(0, effectiveTotal), activeFocusMid)
      );
      const half = Math.floor(MAX_CHART_BARS * 0.5);
      startIdx = Math.max(0, centerIdx - half);
      endIdx = Math.min(effectiveTotal, startIdx + MAX_CHART_BARS);
      if (endIdx - startIdx < MAX_CHART_BARS) {
        startIdx = Math.max(0, endIdx - MAX_CHART_BARS);
      }
    }

    const sliced = candles.slice(startIdx, endIdx);
    return {
      windowCandles: sliced,
      isWindowed: true,
      startIdx,
      endIdx,
      startTime: sliced[0].time,
      endTime: sliced[sliced.length - 1].time,
    };
  }, [candles, effectiveTotal, isWindowedDataset, activeFocusMid]);

  // Initialize chart instance once with institutional configuration
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const chart = createChart(container, {
      width: container.clientWidth,
      height: container.clientHeight,
      layout: {
        background: { type: ColorType.Solid, color: '#131722' },
        textColor: '#d1d4dc',
        fontFamily: "'JetBrains Mono', monospace",
        fontSize: 11,
      },
      grid: {
        vertLines: { color: '#2b2b43' },
        horzLines: { color: '#2b2b43' },
      },
      crosshair: {
        mode: 1,
        vertLine: { color: '#758696', style: 1 },
        horzLine: { color: '#758696', style: 1 },
      },
      timeScale: {
        borderColor: '#2b2b43',
        timeVisible: true,
        secondsVisible: false,
        rightOffset: 2,
      },
      rightPriceScale: {
        borderColor: '#2b2b43',
      },
    });

    const candleSeries = chart.addSeries(CandlestickSeries, {
      upColor: '#131722',
      downColor: '#2962FF',
      borderVisible: true,
      wickUpColor: '#d1d4dc',
      wickDownColor: '#2962FF',
      borderUpColor: '#d1d4dc',
      borderDownColor: '#2962FF',
    });

    const boxPrimitive = new TpSlBoxesPrimitive();
    candleSeries.attachPrimitive(boxPrimitive);
    const markersPlugin = createSeriesMarkers(candleSeries, []);

    chartRef.current = chart;
    candleSeriesRef.current = candleSeries;
    boxPrimitiveRef.current = boxPrimitive;
    markersPluginRef.current = markersPlugin;

    const lineSeriesMap = lineSeriesMapRef.current;

    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const { width, height } = entry.contentRect;
        if (width > 0 && height > 0) {
          chart.applyOptions({
            width: Math.floor(width),
            height: Math.floor(height),
          });
        }
      }
    });
    ro.observe(container);

    chart.subscribeCrosshairMove((param) => {
      if (!param.time || typeof param.time !== 'number') {
        setHoverData(null);
        return;
      }
      const idx = findCandleIndexByTime(visibleCandlesRef.current, param.time);
      if (idx === -1) {
        setHoverData(null);
        return;
      }
      const c = visibleCandlesRef.current[idx];
      const pVals: Array<{ title: string; value: number; color: string }> = [];
      for (const p of plotsLookupRef.current) {
        const v = findPlotValueByTime(p.data, param.time);
        if (v !== undefined) {
          pVals.push({ title: p.title, value: v, color: p.color });
        }
      }

      setHoverData({
        time: c.time,
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
        volume: c.volume,
        plots: pVals,
      });
    });

    const handleChartClick = (param: MouseEventParams<Time>) => {
      onPickClickRef.current(param);
    };
    chart.subscribeClick(handleChartClick);

    return () => {
      ro.disconnect();
      chart.unsubscribeClick(handleChartClick);
      markersPlugin.detach();
      lineSeriesMap.clear();
      chart.remove();
      chartRef.current = null;
      candleSeriesRef.current = null;
      boxPrimitiveRef.current = null;
      markersPluginRef.current = null;
      prevSyncRef.current = null;
    };
  }, []);

  // Adjust rightOffset when entering/exiting Replay Mode so forward whitespace stays clear
  useEffect(() => {
    chartRef.current?.timeScale().applyOptions({
      rightOffset: replayEnabled ? 12 : 2,
    });
  }, [replayEnabled]);

  // Update candle series, price format, overlay plots, markers, and TP/SL boxes
  useEffect(() => {
    const chart = chartRef.current;
    const candleSeries = candleSeriesRef.current;
    const markersPlugin = markersPluginRef.current;
    const boxPrimitive = boxPrimitiveRef.current;
    if (!chart || !candleSeries || !markersPlugin || !boxPrimitive) return;

    const { windowCandles, isWindowed, startIdx, endIdx, startTime, endTime } = displayWindow;
    const prev = prevSyncRef.current;

    const isIncrementalReplayStep =
      prev !== null &&
      replayEnabled &&
      prev.replayEnabled &&
      prev.candles === candles &&
      prev.effectiveTotal + 1 === effectiveTotal &&
      prev.startIdx === startIdx &&
      prev.precision === precision &&
      prev.mintick === mintick &&
      prev.plots === plots &&
      prev.trades === trades &&
      prev.tradeBoxes === tradeBoxes &&
      prev.showTpSlBoxes === showTpSlBoxes &&
      windowCandles.length > 0;

    if (isIncrementalReplayStep) {
      const bar = windowCandles[windowCandles.length - 1];
      visibleCandlesRef.current = windowCandles;

      if (
        Number.isFinite(bar.time) &&
        Number.isFinite(bar.open) &&
        Number.isFinite(bar.high) &&
        Number.isFinite(bar.low) &&
        Number.isFinite(bar.close)
      ) {
        candleSeries.update({
          time: bar.time as Time,
          open: bar.open,
          high: bar.high,
          low: bar.low,
          close: bar.close,
        });
      }

      const overlayPlots = plots.filter((p) => p.overlay);
      for (let i = 0; i < overlayPlots.length; i++) {
        const p = overlayPlots[i];
        const lineSeries = lineSeriesMapRef.current.get(p.id);
        const pt = findExactPlotPoint(p.data, bar.time);
        if (lineSeries && pt && Number.isFinite(pt.value)) {
          lineSeries.update({ time: pt.time as Time, value: pt.value });
          if (plotsLookupRef.current[i]) {
            plotsLookupRef.current[i].data.push(pt);
          }
        }
      }

      markersPlugin.setMarkers(
        buildVisibleMarkers(trades, isWindowed, startTime, endTime, bar.time, focusMidTime)
      );
      boxPrimitive.setBoxes(
        buildVisibleBoxes(tradeBoxes, isWindowed, startTime, endTime, bar.time),
        showTpSlBoxes
      );

      // Keep active replay bar inside viewport with right-side breathing room
      const vr = chart.timeScale().getVisibleRange();
      if (vr && typeof vr.to === 'number' && bar.time > vr.to) {
        chart.timeScale().scrollToPosition(12, false);
      }

      prevSyncRef.current = {
        candles,
        effectiveTotal,
        startIdx,
        endIdx,
        precision,
        mintick,
        plots,
        trades,
        tradeBoxes,
        showTpSlBoxes,
        replayEnabled,
      };
      return;
    }

    candleSeries.applyOptions({
      priceFormat: {
        type: 'price',
        precision,
        minMove: mintick,
      },
    });

    const lwCandles: Array<{
      time: Time;
      open: number;
      high: number;
      low: number;
      close: number;
    }> = [];
    for (let i = 0; i < windowCandles.length; i++) {
      const c = windowCandles[i];
      if (
        Number.isFinite(c.time) &&
        Number.isFinite(c.open) &&
        Number.isFinite(c.high) &&
        Number.isFinite(c.low) &&
        Number.isFinite(c.close)
      ) {
        lwCandles.push({
          time: c.time as Time,
          open: c.open,
          high: c.high,
          low: c.low,
          close: c.close,
        });
      }
    }
    visibleCandlesRef.current = windowCandles;
    candleSeries.setData(lwCandles);

    // Synchronize overlay plot LineSeries (respecting replayCutoffTime)
    const overlayPlots = plots.filter((p) => p.overlay);
    const activeIds = new Set(overlayPlots.map((p) => p.id));

    for (const [id, series] of lineSeriesMapRef.current.entries()) {
      if (!activeIds.has(id)) {
        chart.removeSeries(series);
        lineSeriesMapRef.current.delete(id);
      }
    }

    const lookups: Array<{ title: string; color: string; data: PlotPoint[] }> = [];
    for (const p of overlayPlots) {
      let lineSeries = lineSeriesMapRef.current.get(p.id);
      if (!lineSeries) {
        lineSeries = chart.addSeries(LineSeries, {
          color: p.color,
          lineWidth: 2,
          priceLineVisible: false,
          lastValueVisible: true,
        });
        lineSeriesMapRef.current.set(p.id, lineSeries);
      } else {
        lineSeries.applyOptions({ color: p.color });
      }

      const filteredPoints: PlotPoint[] = [];
      const lineData: Array<{ time: Time; value: number }> = [];
      for (let i = 0; i < p.data.length; i++) {
        const pt = p.data[i];
        if (!Number.isFinite(pt.value) || !Number.isFinite(pt.time)) continue;
        if (replayCutoffTime !== null && pt.time > replayCutoffTime) break;
        if (isWindowed && (pt.time < startTime || pt.time > endTime)) continue;
        filteredPoints.push(pt);
        lineData.push({ time: pt.time as Time, value: pt.value });
      }

      lineSeries.setData(lineData);
      lookups.push({ title: p.title, color: p.color, data: filteredPoints });
    }
    plotsLookupRef.current = lookups;

    markersPlugin.setMarkers(
      buildVisibleMarkers(trades, isWindowed, startTime, endTime, replayCutoffTime, focusMidTime)
    );
    boxPrimitive.setBoxes(
      buildVisibleBoxes(tradeBoxes, isWindowed, startTime, endTime, replayCutoffTime),
      showTpSlBoxes
    );

    const sameDatasetAndMode =
      prev !== null && prev.candles === candles && prev.replayEnabled === replayEnabled;

    // Frame viewport nicely when switching datasets, entering/exiting replay, or jumping
    if (!sameDatasetAndMode || (navTarget && navTarget.seq !== handledNavSeqRef.current)) {
      if (navTarget && navTarget.seq !== handledNavSeqRef.current && lwCandles.length >= 2) {
        handledNavSeqRef.current = navTarget.seq;
        const targetCandle = candles[Math.max(0, Math.min(candles.length - 1, navTarget.index))];
        const localIdx = findCandleIndexByTime(windowCandles, targetCandle.time);
        const idx = localIdx !== -1 ? localIdx : lwCandles.length - 1;
        const fromIdx = replayEnabled ? Math.max(0, idx - 120) : Math.max(0, idx - 80);
        const toIdx = replayEnabled
          ? idx + 12
          : Math.min(lwCandles.length - 1 + 2, idx + 45);
        try {
          chart.timeScale().setVisibleLogicalRange({ from: fromIdx, to: toIdx });
        } catch {
          chart.timeScale().fitContent();
        }
      } else if (lwCandles.length >= 2) {
        const visibleCount = Math.min(lwCandles.length, replayEnabled ? 150 : 280);
        const fromIdx = Math.max(0, lwCandles.length - visibleCount);
        const toIdx = lwCandles.length - 1 + (replayEnabled ? 12 : 2);
        try {
          chart.timeScale().setVisibleLogicalRange({ from: fromIdx, to: toIdx });
        } catch {
          chart.timeScale().fitContent();
        }
      } else if (lwCandles.length === 1) {
        chart.timeScale().fitContent();
      }
    }

    prevSyncRef.current = {
      candles,
      effectiveTotal,
      startIdx,
      endIdx,
      precision,
      mintick,
      plots,
      trades,
      tradeBoxes,
      showTpSlBoxes,
      replayEnabled,
    };
  }, [
    candles,
    displayWindow,
    effectiveTotal,
    replayCutoffTime,
    replayEnabled,
    precision,
    mintick,
    plots,
    trades,
    tradeBoxes,
    showTpSlBoxes,
    focusMidTime,
    navTarget,
  ]);

  // Center chart viewport when Go to Date / Daily Session Time is triggered without rebuilding candles
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart || !navTarget || navTarget.seq === handledNavSeqRef.current) return;
    const windowCandles = displayWindow.windowCandles;
    if (windowCandles.length === 0) return;

    handledNavSeqRef.current = navTarget.seq;
    const targetCandle = candles[Math.max(0, Math.min(candles.length - 1, navTarget.index))];
    const localIdx = findCandleIndexByTime(windowCandles, targetCandle.time);
    if (localIdx === -1) return;

    if (windowCandles.length === 1) {
      chart.timeScale().fitContent();
      return;
    }

    const fromIdx = replayEnabled ? Math.max(0, localIdx - 120) : Math.max(0, localIdx - 80);
    const toIdx = replayEnabled
      ? localIdx + 12
      : Math.min(windowCandles.length - 1 + 2, localIdx + 45);
    try {
      chart.timeScale().setVisibleLogicalRange({ from: fromIdx, to: toIdx });
    } catch {
      chart.timeScale().fitContent();
    }
  }, [navTarget, candles, displayWindow, replayEnabled]);

  // Scroll/zoom to specific trade when clicked in Trade Ledger
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart || !focusRange || displayWindow.windowCandles.length < 2) return;
    const padSeconds = Math.max(300, Math.floor((focusRange.to - focusRange.from) * 1.4));
    const fromVal = Math.max(displayWindow.startTime, focusRange.from - padSeconds);
    const toVal = Math.min(displayWindow.endTime, focusRange.to + padSeconds);
    if (fromVal < toVal) {
      try {
        chart.timeScale().setVisibleRange({
          from: fromVal as Time,
          to: toVal as Time,
        });
      } catch {
        chart.timeScale().fitContent();
      }
    }
  }, [focusRange, displayWindow]);

  const activeCandle =
    replayEnabled && effectiveTotal > 0
      ? candles[effectiveTotal - 1]
      : navTarget && navTarget.index >= 0 && navTarget.index < candles.length
        ? candles[navTarget.index]
        : candles[candles.length - 1];

  const displayCandle =
    hoverData ??
    (activeCandle
      ? {
          ...activeCandle,
          plots: plotsLookupRef.current
            .map((p) => {
              const v = findPlotValueByTime(p.data, activeCandle.time);
              return v !== undefined ? { title: p.title, value: v, color: p.color } : null;
            })
            .filter((x): x is { title: string; value: number; color: string } => x !== null),
        }
      : null);

  const handleFitContent = () => {
    chartRef.current?.timeScale().fitContent();
  };

  const hasCandles = candles.length > 0;
  const atReplayStart = replayEnabled && (replayIndex ?? 0) <= 0;
  const atReplayEnd = replayEnabled && (replayIndex ?? 0) >= candles.length - 1;

  return (
    <div
      className="flex flex-col flex-1 min-h-[360px] lg:min-h-0 bg-[#131722] border border-[#2b2b43] rounded-xl shadow-2xl overflow-hidden"
      data-testid="main-candlestick-chart"
    >
      {/* Integrated Replay, Date Jump, Daily Session Time & Focus Toolbar */}
      <div
        data-testid="chart-toolbar"
        className="shrink-0 border-b border-[#2b2b43] bg-[#0E1015]/80 px-2.5 py-1.5 flex items-center justify-between gap-3 overflow-x-auto"
      >
        {/* Left: Bar Replay Controls */}
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onToggleReplay}
            disabled={!hasCandles}
            aria-pressed={replayEnabled}
            data-testid="replay-toggle-btn"
            title={replayEnabled ? 'Exit Bar Replay' : 'Start Bar Replay'}
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 ${
              replayEnabled
                ? 'bg-[#2962FF] border-[#2962FF] text-white'
                : 'bg-[#131722] border-[#2b2b43] text-[#d1d4dc] hover:text-white hover:border-[#758696]'
            }`}
          >
            {replayEnabled ? (
              <RotateCcw className="w-3 h-3" />
            ) : (
              <Play className="w-3 h-3 text-[#2962FF]" />
            )}
            <span>{replayEnabled ? 'Exit Replay' : 'Replay'}</span>
          </button>

          <button
            type="button"
            onClick={onTogglePickReplayBar}
            disabled={!hasCandles}
            aria-pressed={isPickingReplayBar}
            data-testid="replay-pick-btn"
            title="Click a candle on the chart to jump Replay to that bar"
            className={`flex items-center gap-1 px-2 py-1 rounded-md border text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 ${
              isPickingReplayBar
                ? 'bg-[#26a69a]/20 border-[#26a69a] text-[#26a69a]'
                : 'bg-[#131722] border-[#2b2b43] text-[#d1d4dc] hover:text-white hover:border-[#758696]'
            }`}
          >
            <MousePointerClick className="w-3 h-3" />
            <span>{isPickingReplayBar ? 'Click Bar...' : 'Select Bar'}</span>
          </button>

          {replayEnabled && (
            <>
              <span className="text-[#2b2b43]" aria-hidden="true">
                |
              </span>
              <button
                type="button"
                onClick={() => onStepReplay(-1)}
                disabled={atReplayStart}
                aria-label="Step back one bar"
                title="Step back 1 bar (Left Arrow)"
                data-testid="replay-step-back-btn"
                className="flex items-center gap-0.5 px-2 py-1 rounded-md bg-[#131722] border border-[#2b2b43] text-[11px] font-mono-tabular text-[#d1d4dc] hover:text-white hover:border-[#758696] disabled:opacity-40 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <SkipBack className="w-3 h-3" />
                <span>-1</span>
              </button>

              <button
                type="button"
                onClick={onTogglePlay}
                disabled={atReplayEnd && !isReplayPlaying}
                aria-label={isReplayPlaying ? 'Pause Replay' : 'Play Replay'}
                title={isReplayPlaying ? 'Pause (Space)' : 'Play (Space)'}
                data-testid="replay-play-btn"
                className={`flex items-center gap-1 px-2.5 py-1 rounded-md border text-[11px] font-medium whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40 ${
                  isReplayPlaying
                    ? 'bg-[#26a69a]/20 border-[#26a69a] text-[#26a69a]'
                    : 'bg-[#131722] border-[#2b2b43] text-white hover:border-[#2962FF]'
                }`}
              >
                {isReplayPlaying ? (
                  <Pause className="w-3 h-3 fill-current" />
                ) : (
                  <Play className="w-3 h-3 fill-current" />
                )}
                <span>{isReplayPlaying ? 'Pause' : 'Play'}</span>
              </button>

              <button
                type="button"
                onClick={() => onStepReplay(1)}
                disabled={atReplayEnd}
                aria-label="Step forward one bar"
                title="Step forward 1 bar (Right Arrow)"
                data-testid="replay-step-fwd-btn"
                className="flex items-center gap-0.5 px-2 py-1 rounded-md bg-[#131722] border border-[#2b2b43] text-[11px] font-mono-tabular text-[#d1d4dc] hover:text-white hover:border-[#758696] disabled:opacity-40 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span>+1</span>
                <SkipForward className="w-3 h-3" />
              </button>

              <select
                value={replaySpeed}
                onChange={(e) => onChangeReplaySpeed(Number(e.target.value) as ReplaySpeed)}
                aria-label="Replay speed"
                data-testid="replay-speed-select"
                className="px-1.5 py-1 rounded-md bg-[#131722] border border-[#2b2b43] text-[11px] font-mono-tabular text-[#d1d4dc] focus:outline-none focus:border-[#2962FF] cursor-pointer"
              >
                <option value={1}>1x</option>
                <option value={2}>2x</option>
                <option value={5}>5x</option>
                <option value={10}>10x</option>
              </select>

              {replayCutoffTime !== null && (
                <span
                  data-testid="replay-bar-readout"
                  className="text-[11px] font-mono-tabular text-[#d1d4dc] whitespace-nowrap pl-1"
                >
                  {formatUtcTime(replayCutoffTime)}{' '}
                  <span className="text-[#758696]">
                    · {effectiveTotal.toLocaleString()}/{candles.length.toLocaleString()}
                  </span>
                </span>
              )}
            </>
          )}
        </div>

        {/* Center: Go to Any Date & Daily Session Time Jump (e.g. 06:30 UTC) */}
        <div className="flex items-center gap-2 shrink-0">
          <div className="flex items-center gap-1 shrink-0">
            <Calendar className="w-3.5 h-3.5 text-[#758696] shrink-0" />
            <input
              type="date"
              value={jumpDate}
              min={minDate}
              max={maxDate}
              disabled={!hasCandles}
              aria-label="Go to UTC date"
              data-testid="goto-date-input"
              onChange={(e) => onJumpDateChange(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  onJumpToDate(jumpDate);
                }
              }}
              className="px-2 py-0.5 rounded-md bg-[#131722] border border-[#2b2b43] text-[11px] font-mono-tabular text-[#d1d4dc] focus:outline-none focus:border-[#2962FF] disabled:opacity-50"
            />
            <button
              type="button"
              disabled={!hasCandles || !jumpDate}
              onClick={() => onJumpToDate(jumpDate)}
              data-testid="goto-date-btn"
              title="Jump chart to selected date at the daily session time"
              className="px-2 py-1 rounded-md bg-[#131722] border border-[#2b2b43] text-[11px] font-medium text-[#d1d4dc] hover:text-white hover:border-[#758696] disabled:opacity-40 whitespace-nowrap shrink-0 cursor-pointer"
            >
              Go
            </button>
          </div>

          <span className="text-[#2b2b43]" aria-hidden="true">
            |
          </span>

          <div className="flex items-center gap-1 shrink-0">
            <Clock className="w-3.5 h-3.5 text-[#2962FF] shrink-0" />
            <span className="text-[11px] text-[#758696] whitespace-nowrap">Daily</span>
            <input
              type="time"
              value={dailyTime}
              disabled={!hasCandles}
              aria-label="Daily session time UTC"
              data-testid="daily-time-input"
              onChange={(e) => onDailyTimeChange(e.target.value)}
              className="px-1.5 py-0.5 rounded-md bg-[#131722] border border-[#2b2b43] text-[11px] font-mono-tabular text-[#d1d4dc] focus:outline-none focus:border-[#2962FF] disabled:opacity-50"
            />
            <button
              type="button"
              disabled={!hasCandles}
              onClick={() => onStepDailyTime(-1)}
              data-testid="prev-day-time-btn"
              title={`Jump to previous trading day at ${dailyTime} UTC`}
              aria-label={`Previous day at ${dailyTime} UTC`}
              className="flex items-center gap-0.5 px-2 py-1 rounded-md bg-[#131722] border border-[#2b2b43] text-[11px] font-medium text-[#d1d4dc] hover:text-white hover:border-[#758696] disabled:opacity-40 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ChevronLeft className="w-3 h-3" />
              <span>Prev</span>
            </button>
            <button
              type="button"
              disabled={!hasCandles}
              onClick={() => onStepDailyTime(1)}
              data-testid="next-day-time-btn"
              title={`Jump to next trading day at ${dailyTime} UTC`}
              aria-label={`Next day at ${dailyTime} UTC`}
              className="flex items-center gap-0.5 px-2 py-1 rounded-md bg-[#131722] border border-[#2b2b43] text-[11px] font-medium text-[#d1d4dc] hover:text-white hover:border-[#2962FF] disabled:opacity-40 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span>Next Day</span>
              <ChevronRight className="w-3 h-3" />
            </button>
          </div>
        </div>

        {/* Right: Boxes, Fit, Fullscreen Focus Mode */}
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onToggleTpSlBoxes}
            aria-pressed={showTpSlBoxes}
            data-testid="chart-boxes-btn"
            title={showTpSlBoxes ? 'Hide TP/SL Boxes' : 'Show TP/SL Boxes'}
            className="flex items-center gap-1 px-2 py-1 rounded-md bg-[#131722] border border-[#2b2b43] text-[11px] text-[#d1d4dc] hover:text-white hover:border-[#758696] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {showTpSlBoxes ? (
              <Eye className="w-3 h-3 text-[#26a69a]" />
            ) : (
              <EyeOff className="w-3 h-3 text-[#758696]" />
            )}
            <span>Boxes</span>
          </button>

          <button
            type="button"
            onClick={handleFitContent}
            title="Fit all bars in view"
            aria-label="Fit all bars in view"
            data-testid="chart-fit-btn"
            className="flex items-center gap-1 px-2 py-1 rounded-md bg-[#131722] border border-[#2b2b43] text-[11px] text-[#d1d4dc] hover:text-white hover:border-[#758696] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <span>Fit</span>
          </button>

          <button
            type="button"
            onClick={onToggleFullscreen}
            aria-pressed={isFullscreen}
            aria-label={isFullscreen ? 'Exit Fullscreen' : 'Fullscreen Chart'}
            title={isFullscreen ? 'Exit Fullscreen (Esc)' : 'Expand Chart Fullscreen'}
            data-testid="chart-fullscreen-btn"
            className={`flex items-center gap-1 px-2.5 py-1 rounded-md border text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              isFullscreen
                ? 'bg-[#2962FF] border-[#2962FF] text-white'
                : 'bg-[#131722] border-[#2b2b43] text-[#d1d4dc] hover:text-white hover:border-[#758696]'
            }`}
          >
            {isFullscreen ? (
              <Minimize2 className="w-3 h-3" />
            ) : (
              <Maximize2 className="w-3 h-3 text-[#2962FF]" />
            )}
            <span>{isFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}</span>
          </button>
        </div>
      </div>

      {/* Chart Canvas Area */}
      <div className="relative flex-1 min-h-0">
        {/* Top-left OHLCV & Indicator Legend Overlay */}
        <div className="pointer-events-none absolute top-2 left-2.5 right-[84px] z-10 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 bg-[#131722]/85 px-2 py-1 rounded-md border border-[#2b2b43]/60">
            <span className="font-semibold text-white tracking-tight">{datasetName}</span>
            <span className="text-[#758696]" aria-hidden="true">
              ·
            </span>
            <span className="text-[#d1d4dc] font-mono-tabular">{timeframeLabel}</span>

            {displayWindow.isWindowed && (
              <>
                <span className="text-[#758696]" aria-hidden="true">
                  ·
                </span>
                <span className="text-[#758696] text-[11px] font-mono-tabular">
                  Showing {displayWindow.windowCandles.length.toLocaleString()} of{' '}
                  {candles.length.toLocaleString()} bars
                </span>
              </>
            )}

            {displayCandle && (
              <div
                data-testid="chart-ohlcv-legend"
                className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 font-mono-tabular text-[11px]"
              >
                <span className="text-[#758696]">{formatUtcTime(displayCandle.time)}</span>
                <span>
                  <span className="text-[#758696] mr-1">O</span>
                  <span className="text-[#d1d4dc]">{displayCandle.open.toFixed(precision)}</span>
                </span>
                <span>
                  <span className="text-[#758696] mr-1">H</span>
                  <span className="text-[#d1d4dc]">{displayCandle.high.toFixed(precision)}</span>
                </span>
                <span>
                  <span className="text-[#758696] mr-1">L</span>
                  <span className="text-[#d1d4dc]">{displayCandle.low.toFixed(precision)}</span>
                </span>
                <span>
                  <span className="text-[#758696] mr-1">C</span>
                  <span
                    className={
                      displayCandle.close >= displayCandle.open
                        ? 'text-[#26a69a]'
                        : 'text-[#2962FF]'
                    }
                  >
                    {displayCandle.close.toFixed(precision)}
                  </span>
                </span>
                <span>
                  <span className="text-[#758696] mr-1">V</span>
                  <span className="text-[#d1d4dc]">{displayCandle.volume.toFixed(2)}</span>
                </span>
              </div>
            )}

            {displayCandle?.plots.map((p) => (
              <div key={p.title} className="flex items-center gap-1 font-mono-tabular text-[11px]">
                <span className="text-[#758696]">{p.title}:</span>
                <span style={{ color: p.color }}>{p.value.toFixed(precision)}</span>
              </div>
            ))}
          </div>
        </div>

        {/* Pick-bar guidance banner */}
        {isPickingReplayBar && (
          <div className="pointer-events-none absolute bottom-9 left-1/2 -translate-x-1/2 z-20 bg-[#0E1015]/95 border border-[#26a69a]/70 rounded-md px-3 py-1 text-[11px] text-[#d1d4dc] shadow-lg whitespace-nowrap">
            Click any candle on the chart to set Replay start bar · Esc to cancel
          </div>
        )}

        {/* Lightweight Charts Canvas Mount */}
        <div
          ref={containerRef}
          className={`w-full h-full ${isPickingReplayBar ? 'cursor-crosshair' : ''}`}
        />

        {candles.length === 0 && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-[#131722] text-[#758696] text-xs">
            <Crosshair className="w-5 h-5" />
            <span>Upload a candle CSV file to render chart data.</span>
          </div>
        )}
      </div>
    </div>
  );
}
