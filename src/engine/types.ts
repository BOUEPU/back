export interface Candle {
  /** Unix timestamp in seconds (UTC) */
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface ParsedDataset {
  name: string;
  candles: Candle[];
  mintick: number;
  precision: number;
  startTime: number;
  endTime: number;
  timeframeLabel: string;
}

export type PineInputType = 'int' | 'float' | 'bool' | 'string';

export interface PineInputDef {
  id: string;
  name: string;
  type: PineInputType;
  defaultValue: number | boolean | string;
  title: string;
  group?: string;
  minval?: number;
  maxval?: number;
  step?: number;
  options?: Array<string | number>;
  tooltip?: string;
}

export type InputOverrides = Record<string, number | boolean | string>;

export interface TradeBox {
  id: string;
  side: 'long' | 'short';
  entryBar: number;
  exitBar: number;
  entryTime: number;
  exitTime: number;
  entryPrice: number;
  slPrice: number;
  tpPrice: number;
  slHit: boolean;
  tpHit: boolean;
  isOpen: boolean;
}

export interface Trade {
  id: number;
  side: 'long' | 'short';
  entryBar: number;
  exitBar: number;
  entryTime: number;
  exitTime: number;
  entryPrice: number;
  exitPrice: number;
  slPrice: number;
  tpPrice: number;
  qty: number;
  pnl: number;
  pnlPercent: number;
  commission: number;
  cumulativeEquity: number;
  exitReason: 'TP Hit' | 'SL Hit' | 'Reverse' | 'Close' | 'Open';
}

export interface PlotPoint {
  time: number;
  value: number;
}

export interface PlotSeriesData {
  id: string;
  title: string;
  color: string;
  overlay: boolean;
  data: PlotPoint[];
}

export interface HLineDef {
  title: string;
  price: number;
  color: string;
}

export interface EquityPoint {
  time: number;
  equity: number;
  drawdownPercent: number;
  drawdownAmount: number;
}

export interface BacktestMetrics {
  initialCapital: number;
  finalEquity: number;
  netProfit: number;
  netProfitPercent: number;
  grossProfit: number;
  grossLoss: number;
  profitFactor: number;
  totalTrades: number;
  closedTrades: number;
  winningTrades: number;
  losingTrades: number;
  winRate: number;
  maxDrawdownAmount: number;
  maxDrawdownPercent: number;
  sharpeRatio: number;
  sortinoRatio: number;
  avgWin: number;
  avgLoss: number;
  largestWin: number;
  largestLoss: number;
  expectancy: number;
  maxConsecutiveWins: number;
  maxConsecutiveLosses: number;
  totalCommission: number;
  barsInRange: number;
  totalBars: number;
}

export interface ParseDiagnostic {
  line: number;
  message: string;
  severity: 'error' | 'warning';
}

export interface BacktestResult {
  strategyTitle: string;
  shortTitle: string;
  overlay: boolean;
  inputs: PineInputDef[];
  trades: Trade[];
  tradeBoxes: TradeBox[];
  plots: PlotSeriesData[];
  hlines: HLineDef[];
  equityCurve: EquityPoint[];
  metrics: BacktestMetrics;
  diagnostics: ParseDiagnostic[];
  showTpSlBoxes: boolean;
  showLabels: boolean;
  dateRangeBounds: {
    startMs: number | null;
    endMs: number | null;
  };
}
