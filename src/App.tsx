import { Component, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  AlertTriangle,
  CalendarClock,
  CandlestickChart as ChartIcon,
  Eye,
  EyeOff,
  PanelRightClose,
  PanelRightOpen,
  Play,
  Upload,
} from 'lucide-react';
import { generateDemoDataset, parseCandleCsv, parseCandleFile } from './engine/csvParser';
import { emptyErrorResult, runPineBacktest } from './engine/pineParser';
import { USER_TEMPLATE_PINE } from './engine/presets';
import type { BacktestResult, InputOverrides, ParsedDataset, Trade } from './engine/types';
import type { WorkerRequest, WorkerResponse } from './engine/backtestWorker';
import { AnalyticsDock } from './components/AnalyticsDock';
import { CandlestickChart, type ReplaySpeed } from './components/CandlestickChart';
import { KpiStrip } from './components/KpiStrip';
import { StrategyPanel, type StrategyPanelTab } from './components/StrategyPanel';
import {
  findCandleIndexForDateTime,
  findNearestCandleIndexByTime,
  findNextDayAtTimeIndex,
  formatUtcDateInput,
} from './engine/chartNavigation';

interface ErrorBoundaryState {
  errorMessage: string | null;
}

class TerminalErrorBoundary extends Component<
  { children: ReactNode; onReset: () => void },
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { errorMessage: null };

  static getDerivedStateFromError(err: Error): ErrorBoundaryState {
    return { errorMessage: err.message || 'An unexpected rendering error occurred.' };
  }

  render() {
    if (this.state.errorMessage) {
      return (
        <div className="min-h-screen w-screen bg-[#0E1015] text-white flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-[#131722] border border-[#ef5350]/60 rounded-xl p-5 space-y-3">
            <div className="flex items-center gap-2 text-[#ef5350] text-sm font-semibold">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>Workspace Recovery</span>
            </div>
            <p className="text-xs text-[#d1d4dc] leading-relaxed">{this.state.errorMessage}</p>
            <button
              type="button"
              onClick={() => {
                this.setState({ errorMessage: null });
                this.props.onReset();
              }}
              className="px-3.5 py-1.5 rounded-lg bg-[#2962FF] hover:bg-[#1e53e5] text-xs font-semibold text-white cursor-pointer"
            >
              Restore Sample Workspace
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export default function App() {
  const [initialPair] = useState(() => {
    const ds = generateDemoDataset(1200);
    const res = runPineBacktest(ds, USER_TEMPLATE_PINE);
    return { ds, res };
  });

  const [datasetState, setDatasetState] = useState<{ dataset: ParsedDataset; datasetId: number }>(() => ({
    dataset: initialPair.ds,
    datasetId: -1,
  }));
  const dataset = datasetState.dataset;
  const datasetId = datasetState.datasetId;

  const [backtestResult, setBacktestResult] = useState<BacktestResult>(initialPair.res);
  const [pineCode, setPineCode] = useState<string>(USER_TEMPLATE_PINE);
  const [appliedPineCode, setAppliedPineCode] = useState<string>(USER_TEMPLATE_PINE);
  const [overrides, setOverrides] = useState<InputOverrides>({});
  const [showBoxesOverride, setShowBoxesOverride] = useState<boolean | null>(null);
  const [panelOpen, setPanelOpen] = useState<boolean>(true);
  const [panelTab, setPanelTab] = useState<StrategyPanelTab>('pine');
  const [csvError, setCsvError] = useState<string | null>(null);
  const [csvWarnings, setCsvWarnings] = useState<string[]>([]);
  const [isParsingCsv, setIsParsingCsv] = useState<boolean>(false);
  const [parseProgress, setParseProgress] = useState<number | null>(null);
  const [isRunningBacktest, setIsRunningBacktest] = useState<boolean>(false);
  const [focusRange, setFocusRange] = useState<{ from: number; to: number; seq: number } | null>(
    null
  );
  const [navTarget, setNavTarget] = useState<{ index: number; seq: number } | null>(null);
  const [replayEnabled, setReplayEnabled] = useState<boolean>(false);
  const [replayIndex, setReplayIndex] = useState<number | null>(null);
  const [isReplayPlaying, setIsReplayPlaying] = useState<boolean>(false);
  const [replaySpeed, setReplaySpeed] = useState<ReplaySpeed>(2);
  const [isPickingReplayBar, setIsPickingReplayBar] = useState<boolean>(false);
  const [jumpDate, setJumpDate] = useState<string>(() =>
    initialPair.ds.candles.length > 0 ? formatUtcDateInput(initialPair.ds.candles[0].time) : ''
  );
  const [dailyTime, setDailyTime] = useState<string>('06:30');
  const [isChartFullscreen, setIsChartFullscreen] = useState<boolean>(false);

  const quickUploadRef = useRef<HTMLInputElement | null>(null);
  const workerRef = useRef<Worker | null>(null);
  const workerCachedDatasetIdRef = useRef<number | null>(null);
  const nextReqIdRef = useRef<number>(1);
  const nextLocalDatasetIdRef = useRef<number>(-2);
  const activeParseReqRef = useRef<number>(0);
  const activeBacktestReqRef = useRef<number>(0);
  const isFirstBacktestEffectRef = useRef<boolean>(true);

  const latestDatasetStateRef = useRef(datasetState);
  latestDatasetStateRef.current = datasetState;
  const latestAppliedPineRef = useRef(appliedPineCode);
  latestAppliedPineRef.current = appliedPineCode;
  const latestOverridesRef = useRef(overrides);
  latestOverridesRef.current = overrides;

  const spawnWorkerRef = useRef<() => Worker | null>(() => null);

  useEffect(() => {
    const createWorker = (): Worker | null => {
      try {
        const w = new Worker(new URL('./engine/backtestWorker.ts', import.meta.url), {
          type: 'module',
        });
        workerCachedDatasetIdRef.current = null;

        w.onmessage = (event: MessageEvent<WorkerResponse>) => {
          const msg = event.data;
          if (msg.type === 'progress') {
            if (msg.id === activeParseReqRef.current) {
              setParseProgress(msg.pct);
            }
            return;
          }
          if (msg.type === 'parse_done') {
            if (msg.id !== activeParseReqRef.current) return;
            setIsParsingCsv(false);
            setParseProgress(null);
            const parsed = msg.result;
            if (parsed.error || !parsed.dataset || msg.datasetId === null) {
              setCsvError(parsed.error ?? 'Failed to parse CSV file.');
              setCsvWarnings(parsed.warnings);
              return;
            }
            workerCachedDatasetIdRef.current = msg.datasetId;
            setCsvError(null);
            setCsvWarnings(parsed.warnings);
            setDatasetState({ dataset: parsed.dataset, datasetId: msg.datasetId });
            setFocusRange(null);
            setNavTarget(null);
            setReplayEnabled(false);
            setReplayIndex(null);
            setIsReplayPlaying(false);
            setIsPickingReplayBar(false);
            if (parsed.dataset.candles.length > 0) {
              setJumpDate(formatUtcDateInput(parsed.dataset.candles[0].time));
            }
            return;
          }
          if (msg.type === 'need_dataset') {
            if (msg.id !== activeBacktestReqRef.current) return;
            const cur = latestDatasetStateRef.current;
            workerCachedDatasetIdRef.current = cur.datasetId;
            w.postMessage({
              id: msg.id,
              type: 'run_backtest',
              datasetId: cur.datasetId,
              dataset: cur.dataset,
              pineCode: latestAppliedPineRef.current,
              options: { overrides: latestOverridesRef.current },
            } satisfies WorkerRequest);
            return;
          }
          if (msg.type === 'backtest_done') {
            if (msg.id !== activeBacktestReqRef.current) return;
            setIsRunningBacktest(false);
            setBacktestResult(msg.result);
            return;
          }
          if (msg.type === 'error') {
            const errMsg = msg.message || 'Background execution failed.';
            if (msg.id === activeParseReqRef.current) {
              setIsParsingCsv(false);
              setParseProgress(null);
              setCsvError(errMsg);
            }
            if (msg.id === activeBacktestReqRef.current) {
              setIsRunningBacktest(false);
              setCsvError(errMsg);
              setBacktestResult(
                emptyErrorResult(latestDatasetStateRef.current.dataset, [
                  { line: 1, message: errMsg, severity: 'error' },
                ])
              );
            }
          }
        };

        w.onerror = (err) => {
          const errMsg =
            err.message || 'Background worker stopped unexpectedly on this dataset.';
          const hadPendingBacktest = activeBacktestReqRef.current > 0;
          setIsParsingCsv(false);
          setParseProgress(null);
          setIsRunningBacktest(false);
          setCsvError(errMsg);
          if (hadPendingBacktest) {
            setBacktestResult(
              emptyErrorResult(latestDatasetStateRef.current.dataset, [
                { line: 1, message: errMsg, severity: 'error' },
              ])
            );
          }
          w.terminate();
          workerRef.current = null;
          workerCachedDatasetIdRef.current = null;
          // Auto-respawn a fresh worker so subsequent uploads and backtests continue working
          const respawned = createWorker();
          workerRef.current = respawned;
        };

        return w;
      } catch {
        return null;
      }
    };

    spawnWorkerRef.current = createWorker;
    const initialWorker = createWorker();
    workerRef.current = initialWorker;

    return () => {
      workerRef.current?.terminate();
      workerRef.current = null;
      workerCachedDatasetIdRef.current = null;
    };
  }, []);

  // Re-run backtest off-thread whenever dataset, applied Pine code, or input overrides change
  useEffect(() => {
    if (isFirstBacktestEffectRef.current) {
      isFirstBacktestEffectRef.current = false;
      return;
    }

    const reqId = nextReqIdRef.current++;
    activeBacktestReqRef.current = reqId;
    const worker = workerRef.current ?? spawnWorkerRef.current();
    if (worker && !workerRef.current) {
      workerRef.current = worker;
    }

    if (worker) {
      setIsRunningBacktest(true);
      const isCached = workerCachedDatasetIdRef.current === datasetId;
      if (!isCached) {
        workerCachedDatasetIdRef.current = datasetId;
      }
      worker.postMessage({
        id: reqId,
        type: 'run_backtest',
        datasetId,
        dataset: isCached ? undefined : dataset,
        pineCode: appliedPineCode,
        options: { overrides },
      } satisfies WorkerRequest);
    } else {
      try {
        const res = runPineBacktest(dataset, appliedPineCode, { overrides });
        setBacktestResult(res);
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : String(err);
        setCsvError(errMsg);
        setBacktestResult(
          emptyErrorResult(dataset, [{ line: 1, message: errMsg, severity: 'error' }])
        );
      }
    }
  }, [dataset, datasetId, appliedPineCode, overrides]);

  // Replay playback timer
  useEffect(() => {
    const total = dataset.candles.length;
    if (!replayEnabled || !isReplayPlaying || total === 0) return;

    const intervalMs = Math.max(50, Math.round(1000 / replaySpeed));
    const timer = window.setInterval(() => {
      setReplayIndex((prev) => {
        const cur = prev ?? 0;
        const next = cur + 1;
        if (next >= total - 1) {
          setIsReplayPlaying(false);
          return Math.max(0, total - 1);
        }
        return next;
      });
    }, intervalMs);

    return () => window.clearInterval(timer);
  }, [replayEnabled, isReplayPlaying, replaySpeed, dataset.candles.length]);

  // Sync jumpDate when replay crosses into a new UTC date
  useEffect(() => {
    if (!replayEnabled || replayIndex === null) return;
    const c = dataset.candles[replayIndex];
    if (!c) return;
    const nextDate = formatUtcDateInput(c.time);
    setJumpDate((prev) => (prev === nextDate ? prev : nextDate));
  }, [replayEnabled, replayIndex, dataset.candles]);

  const effectiveShowBoxes =
    showBoxesOverride !== null ? showBoxesOverride : backtestResult.showTpSlBoxes;

  const handleUploadCsvFile = async (file: File) => {
    const reqId = nextReqIdRef.current++;
    activeParseReqRef.current = reqId;
    setCsvError(null);
    setCsvWarnings([]);
    setIsParsingCsv(true);
    setParseProgress(0);

    const worker = workerRef.current ?? spawnWorkerRef.current();
    if (worker) {
      workerRef.current = worker;
      worker.postMessage({
        id: reqId,
        type: 'parse_file',
        file,
      } satisfies WorkerRequest);
      return;
    }

    try {
      const parsed = await parseCandleFile(file, (pct) => setParseProgress(pct));
      setIsParsingCsv(false);
      setParseProgress(null);
      if (parsed.error || !parsed.dataset) {
        setCsvError(parsed.error ?? 'Failed to parse CSV file.');
        setCsvWarnings(parsed.warnings);
        return;
      }
      setCsvWarnings(parsed.warnings);
      setDatasetState({
        dataset: parsed.dataset,
        datasetId: nextLocalDatasetIdRef.current--,
      });
      setFocusRange(null);
      setNavTarget(null);
      setReplayEnabled(false);
      setReplayIndex(null);
      setIsReplayPlaying(false);
      setIsPickingReplayBar(false);
      if (parsed.dataset.candles.length > 0) {
        setJumpDate(formatUtcDateInput(parsed.dataset.candles[0].time));
      }
    } catch (err) {
      setIsParsingCsv(false);
      setParseProgress(null);
      setCsvError(err instanceof Error ? err.message : 'Failed to read CSV file.');
    }
  };

  const handleUploadCsvText = (text: string, fileName: string) => {
    const reqId = nextReqIdRef.current++;
    activeParseReqRef.current = reqId;
    setCsvError(null);
    setCsvWarnings([]);

    const worker = workerRef.current ?? spawnWorkerRef.current();
    if (worker) {
      workerRef.current = worker;
      setIsParsingCsv(true);
      setParseProgress(null);
      worker.postMessage({
        id: reqId,
        type: 'parse_text',
        text,
        fileName,
      } satisfies WorkerRequest);
      return;
    }

    const parsed = parseCandleCsv(text, fileName);
    if (parsed.error || !parsed.dataset) {
      setCsvError(parsed.error ?? 'Failed to parse CSV file.');
      setCsvWarnings(parsed.warnings);
      return;
    }
    setCsvWarnings(parsed.warnings);
    setDatasetState({
      dataset: parsed.dataset,
      datasetId: nextLocalDatasetIdRef.current--,
    });
    setFocusRange(null);
    setNavTarget(null);
    setReplayEnabled(false);
    setReplayIndex(null);
    setIsReplayPlaying(false);
    setIsPickingReplayBar(false);
    if (parsed.dataset.candles.length > 0) {
      setJumpDate(formatUtcDateInput(parsed.dataset.candles[0].time));
    }
  };

  const handleLoadDemoData = () => {
    const demo = generateDemoDataset(1200);
    setCsvError(null);
    setCsvWarnings([]);
    setIsParsingCsv(false);
    setParseProgress(null);
    setDatasetState({
      dataset: demo,
      datasetId: nextLocalDatasetIdRef.current--,
    });
    setFocusRange(null);
    setNavTarget(null);
    setReplayEnabled(false);
    setReplayIndex(null);
    setIsReplayPlaying(false);
    setIsPickingReplayBar(false);
    if (demo.candles.length > 0) {
      setJumpDate(formatUtcDateInput(demo.candles[0].time));
    }
  };

  const handleResetWorkspace = () => {
    const demo = generateDemoDataset(1200);
    setCsvError(null);
    setCsvWarnings([]);
    setOverrides({});
    setShowBoxesOverride(null);
    setPineCode(USER_TEMPLATE_PINE);
    setAppliedPineCode(USER_TEMPLATE_PINE);
    setDatasetState({
      dataset: demo,
      datasetId: nextLocalDatasetIdRef.current--,
    });
    setFocusRange(null);
    setNavTarget(null);
    setReplayEnabled(false);
    setReplayIndex(null);
    setIsReplayPlaying(false);
    setIsPickingReplayBar(false);
    setIsChartFullscreen(false);
    if (demo.candles.length > 0) {
      setJumpDate(formatUtcDateInput(demo.candles[0].time));
    }
  };

  const handleOverrideChange = (name: string, val: number | boolean | string) => {
    setOverrides((prev) => ({ ...prev, [name]: val }));
    if (name === 'showTpSlBoxes' && typeof val === 'boolean') {
      setShowBoxesOverride(val);
    }
  };

  const handleResetOverrides = () => {
    setOverrides({});
    setShowBoxesOverride(null);
  };

  const handleFitDateRangeToCsv = () => {
    const startD = new Date(dataset.startTime * 1000);
    const endD = new Date((dataset.endTime + 86400) * 1000);
    setOverrides((prev) => ({
      ...prev,
      startYear: startD.getUTCFullYear(),
      startMonth: startD.getUTCMonth() + 1,
      startDate: startD.getUTCDate(),
      endYear: endD.getUTCFullYear(),
      endMonth: endD.getUTCMonth() + 1,
      endDate: endD.getUTCDate(),
    }));
  };

  const handleRunBacktest = () => {
    setAppliedPineCode(pineCode);
  };

  const handleSelectPreset = (code: string) => {
    setPineCode(code);
    setAppliedPineCode(code);
    setOverrides({});
    setShowBoxesOverride(null);
  };

  const handleSelectTrade = (trade: Trade) => {
    if (replayEnabled) {
      const idx = findNearestCandleIndexByTime(dataset.candles, trade.entryTime);
      if (idx >= 0) {
        setIsReplayPlaying(false);
        setReplayIndex(idx);
        setJumpDate(formatUtcDateInput(dataset.candles[idx].time));
      }
    }
    setFocusRange((prev) => ({
      from: trade.entryTime,
      to: trade.exitTime,
      seq: (prev?.seq ?? 0) + 1,
    }));
  };

  const handleToggleReplay = () => {
    const candles = dataset.candles;
    if (candles.length === 0) return;

    if (replayEnabled) {
      setReplayEnabled(false);
      setIsReplayPlaying(false);
      setIsPickingReplayBar(false);
      setReplayIndex(null);
      return;
    }

    const fallbackStart =
      candles.length > 60
        ? Math.min(candles.length - 2, Math.floor(candles.length * 0.4))
        : Math.max(0, candles.length - 1);
    const startIdx =
      navTarget && navTarget.index >= 0 && navTarget.index < candles.length
        ? navTarget.index
        : fallbackStart;

    setReplayEnabled(true);
    setReplayIndex(startIdx);
    setIsReplayPlaying(false);
    setIsPickingReplayBar(false);
    setJumpDate(formatUtcDateInput(candles[startIdx].time));
    setNavTarget((prev) => ({ index: startIdx, seq: (prev?.seq ?? 0) + 1 }));
  };

  const handleTogglePlay = () => {
    if (!replayEnabled || dataset.candles.length === 0) return;
    if (!isReplayPlaying && (replayIndex ?? 0) >= dataset.candles.length - 1) {
      return;
    }
    setIsReplayPlaying((v) => !v);
  };

  const handleStepReplay = (delta: number) => {
    const total = dataset.candles.length;
    if (!replayEnabled || total === 0) return;
    setIsReplayPlaying(false);
    setReplayIndex((prev) => {
      const cur = prev ?? 0;
      return Math.max(0, Math.min(total - 1, cur + delta));
    });
  };

  const handleTogglePickReplayBar = () => {
    if (dataset.candles.length === 0) return;
    setIsReplayPlaying(false);
    setIsPickingReplayBar((v) => !v);
  };

  const handlePickReplayTime = (unixTime: number) => {
    const candles = dataset.candles;
    const idx = findNearestCandleIndexByTime(candles, unixTime);
    if (idx < 0) return;
    setReplayEnabled(true);
    setIsReplayPlaying(false);
    setIsPickingReplayBar(false);
    setReplayIndex(idx);
    setJumpDate(formatUtcDateInput(candles[idx].time));
    setNavTarget((prev) => ({ index: idx, seq: (prev?.seq ?? 0) + 1 }));
  };

  const handleJumpToDate = (dateStr?: string) => {
    const candles = dataset.candles;
    if (candles.length === 0) return;
    const targetDate = (dateStr ?? jumpDate).trim();
    if (!targetDate) return;

    const idx = findCandleIndexForDateTime(candles, targetDate, dailyTime);
    if (idx < 0) return;

    setIsReplayPlaying(false);
    setJumpDate(formatUtcDateInput(candles[idx].time));
    setNavTarget((prev) => ({ index: idx, seq: (prev?.seq ?? 0) + 1 }));
    if (replayEnabled) {
      setReplayIndex(idx);
    }
  };

  const handleStepDailyTime = (direction: 1 | -1) => {
    const candles = dataset.candles;
    if (candles.length === 0) return;

    let baseIdx: number;
    if (replayEnabled && replayIndex !== null) {
      baseIdx = replayIndex;
    } else if (navTarget && navTarget.index >= 0 && navTarget.index < candles.length) {
      baseIdx = navTarget.index;
    } else {
      baseIdx = direction === 1 ? 0 : candles.length - 1;
    }

    const nextIdx = findNextDayAtTimeIndex(candles, baseIdx, dailyTime, direction);
    if (nextIdx < 0) return;

    setIsReplayPlaying(false);
    setJumpDate(formatUtcDateInput(candles[nextIdx].time));
    setNavTarget((prev) => ({ index: nextIdx, seq: (prev?.seq ?? 0) + 1 }));
    if (replayEnabled) {
      setReplayIndex(nextIdx);
    }
  };

  // Global keyboard shortcuts for Fullscreen Exit, Pick Bar Cancel, Play/Pause, Step +/-1
  const shortcutHandlersRef = useRef({
    replayEnabled,
    isPickingReplayBar,
    isChartFullscreen,
    handleTogglePlay,
    handleStepReplay,
  });
  shortcutHandlersRef.current = {
    replayEnabled,
    isPickingReplayBar,
    isChartFullscreen,
    handleTogglePlay,
    handleStepReplay,
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const state = shortcutHandlersRef.current;
      if (e.key === 'Escape') {
        if (state.isPickingReplayBar) {
          setIsPickingReplayBar(false);
          return;
        }
        if (state.isChartFullscreen) {
          setIsChartFullscreen(false);
          return;
        }
      }

      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      if (!state.replayEnabled) return;
      if (e.key === ' ') {
        e.preventDefault();
        state.handleTogglePlay();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        state.handleStepReplay(-1);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        state.handleStepReplay(1);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const minDate =
    dataset.candles.length > 0 ? formatUtcDateInput(dataset.candles[0].time) : '';
  const maxDate =
    dataset.candles.length > 0
      ? formatUtcDateInput(dataset.candles[dataset.candles.length - 1].time)
      : '';

  const dateMismatch =
    dataset.candles.length > 0 && backtestResult.metrics.barsInRange === 0;

  return (
    <TerminalErrorBoundary onReset={handleResetWorkspace}>
      <div
        className={`w-screen bg-[#0E1015] text-white flex flex-col p-2 gap-2 ${
          isChartFullscreen
            ? 'h-screen overflow-hidden'
            : 'min-h-screen lg:h-screen overflow-y-auto lg:overflow-hidden'
        }`}
      >
        {/* Hidden quick CSV upload input */}
        <input
          ref={quickUploadRef}
          type="file"
          accept=".csv,.txt"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) {
              void handleUploadCsvFile(file);
              setPanelTab('data');
              setPanelOpen(true);
            }
            e.target.value = '';
          }}
        />

        {/* Institutional Terminal Top Bar */}
        {!isChartFullscreen && (
          <header className="h-11 shrink-0 bg-[#131722] border border-[#2b2b43] rounded-xl px-3 sm:px-4 flex items-center justify-between gap-2 sm:gap-4">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="flex items-center gap-2 shrink-0">
                <ChartIcon className="w-4 h-4 text-[#2962FF]" />
                <h1 className="text-sm font-semibold tracking-tight text-white whitespace-nowrap">
                  QuantForge<span className="hidden sm:inline"> Terminal</span>
                </h1>
              </div>
              <span className="hidden md:inline text-[#2b2b43]" aria-hidden="true">
                |
              </span>
              <div className="hidden md:flex items-center gap-2 text-xs text-[#758696] truncate">
                <span className="text-[#d1d4dc] font-mono-tabular truncate">{dataset.name}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono-tabular">{dataset.timeframeLabel}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono-tabular">
                  {dataset.candles.length.toLocaleString()} bars
                </span>
              </div>
            </div>

            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              <button
                type="button"
                onClick={() => quickUploadRef.current?.click()}
                disabled={isParsingCsv}
                aria-label="Upload CSV"
                className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg bg-[#0E1015] border border-[#2b2b43] hover:border-[#758696] disabled:opacity-60 text-xs font-medium text-[#d1d4dc] hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5 text-[#2962FF]" />
                <span className="hidden sm:inline">
                  {isParsingCsv
                    ? `Parsing${parseProgress !== null ? ` ${parseProgress}%` : '...'}`
                    : 'Upload CSV'}
                </span>
                <span className="sm:hidden">{isParsingCsv ? `${parseProgress ?? '...'}%` : 'CSV'}</span>
              </button>

              <button
                type="button"
                onClick={() => setShowBoxesOverride(!effectiveShowBoxes)}
                aria-pressed={effectiveShowBoxes}
                className="hidden sm:flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0E1015] border border-[#2b2b43] hover:border-[#758696] text-xs font-medium text-[#d1d4dc] hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {effectiveShowBoxes ? (
                  <Eye className="w-3.5 h-3.5 text-[#26a69a]" />
                ) : (
                  <EyeOff className="w-3.5 h-3.5 text-[#758696]" />
                )}
                <span>TP/SL Boxes</span>
              </button>

              <button
                type="button"
                onClick={() => setPanelOpen((v) => !v)}
                aria-label={panelOpen ? 'Collapse Strategy Panel' : 'Expand Strategy Panel'}
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#0E1015] border border-[#2b2b43] hover:border-[#758696] text-xs font-medium text-[#d1d4dc] hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {panelOpen ? (
                  <PanelRightClose className="w-3.5 h-3.5" />
                ) : (
                  <PanelRightOpen className="w-3.5 h-3.5" />
                )}
                <span className="hidden sm:inline">{panelOpen ? 'Hide Panel' : 'Strategy'}</span>
              </button>

              <button
                type="button"
                onClick={handleRunBacktest}
                disabled={isRunningBacktest || isParsingCsv}
                className="flex items-center gap-1.5 px-3 sm:px-3.5 py-1.5 rounded-lg bg-[#2962FF] hover:bg-[#1e53e5] disabled:opacity-60 text-xs font-semibold text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                <span className="hidden sm:inline">
                  {isRunningBacktest ? 'Running...' : 'Run Backtest'}
                </span>
                <span className="sm:hidden">{isRunningBacktest ? '...' : 'Run'}</span>
              </button>
            </div>
          </header>
        )}

        {/* Main Workspace */}
        <main
          className={`flex-1 flex flex-col lg:flex-row gap-2 ${
            isChartFullscreen ? 'min-h-0 overflow-hidden' : 'lg:min-h-0 lg:overflow-hidden'
          }`}
        >
          {/* Left Chart & Analytics Column */}
          <div className="flex-1 min-w-0 min-h-0 flex flex-col gap-2">
            {!isChartFullscreen && <KpiStrip metrics={backtestResult.metrics} />}

            {!isChartFullscreen && csvError && (
              <div
                className="shrink-0 bg-[#131722] border border-[#ef5350]/70 rounded-lg px-3 py-2 flex items-center justify-between gap-3 text-xs text-[#ef5350]"
                role="alert"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span className="truncate">{csvError}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setCsvError(null)}
                  className="text-[11px] text-[#d1d4dc] hover:text-white whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Dismiss
                </button>
              </div>
            )}

            {!isChartFullscreen && dateMismatch && !isRunningBacktest && (
              <div
                className="shrink-0 bg-[#131722] border border-[#2962FF]/70 rounded-lg px-3 py-2 flex items-center justify-between gap-3 text-xs"
                role="status"
              >
                <div className="flex items-center gap-2 text-[#d1d4dc] min-w-0">
                  <CalendarClock className="w-4 h-4 text-[#2962FF] shrink-0" />
                  <span className="truncate">
                    0 bars fall inside the script&apos;s Start/End Date inputs. Fit the date range to
                    match your uploaded CSV ({new Date(dataset.startTime * 1000).toISOString().slice(0, 10)}{' '}
                    to {new Date(dataset.endTime * 1000).toISOString().slice(0, 10)}).
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleFitDateRangeToCsv}
                  className="px-3 py-1 rounded-md bg-[#2962FF] hover:bg-[#1e53e5] text-white text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Fit Date Range to CSV
                </button>
              </div>
            )}

            <CandlestickChart
              candles={dataset.candles}
              precision={dataset.precision}
              mintick={dataset.mintick}
              plots={backtestResult.plots}
              trades={backtestResult.trades}
              tradeBoxes={backtestResult.tradeBoxes}
              showTpSlBoxes={effectiveShowBoxes}
              onToggleTpSlBoxes={() => setShowBoxesOverride(!effectiveShowBoxes)}
              datasetName={dataset.name}
              timeframeLabel={dataset.timeframeLabel}
              focusRange={focusRange}
              navTarget={navTarget}
              replayEnabled={replayEnabled}
              replayIndex={replayIndex}
              isReplayPlaying={isReplayPlaying}
              replaySpeed={replaySpeed}
              isPickingReplayBar={isPickingReplayBar}
              onToggleReplay={handleToggleReplay}
              onTogglePlay={handleTogglePlay}
              onStepReplay={handleStepReplay}
              onChangeReplaySpeed={setReplaySpeed}
              onTogglePickReplayBar={handleTogglePickReplayBar}
              onPickReplayTime={handlePickReplayTime}
              jumpDate={jumpDate}
              minDate={minDate}
              maxDate={maxDate}
              onJumpDateChange={setJumpDate}
              onJumpToDate={handleJumpToDate}
              dailyTime={dailyTime}
              onDailyTimeChange={setDailyTime}
              onStepDailyTime={handleStepDailyTime}
              isFullscreen={isChartFullscreen}
              onToggleFullscreen={() => setIsChartFullscreen((v) => !v)}
            />

            {!isChartFullscreen && (
              <AnalyticsDock
                result={backtestResult}
                precision={dataset.precision}
                onSelectTrade={handleSelectTrade}
              />
            )}
          </div>

          {/* Right Strategy / Inputs / CSV Data Panel */}
          {!isChartFullscreen && panelOpen && (
            <StrategyPanel
              activeTab={panelTab}
              onTabChange={setPanelTab}
              pineCode={pineCode}
              onPineCodeChange={setPineCode}
              inputs={backtestResult.inputs}
              overrides={overrides}
              onOverrideChange={handleOverrideChange}
              onResetOverrides={handleResetOverrides}
              onFitDateRangeToCsv={handleFitDateRangeToCsv}
              onRunBacktest={handleRunBacktest}
              onSelectPreset={handleSelectPreset}
              dataset={dataset}
              csvError={csvError}
              csvWarnings={csvWarnings}
              onUploadCsvFile={(file) => void handleUploadCsvFile(file)}
              onUploadCsvText={handleUploadCsvText}
              onLoadDemoData={handleLoadDemoData}
              diagnostics={backtestResult.diagnostics}
              isParsingCsv={isParsingCsv}
              parseProgress={parseProgress}
              isRunningBacktest={isRunningBacktest}
            />
          )}
        </main>
      </div>
    </TerminalErrorBoundary>
  );
}
