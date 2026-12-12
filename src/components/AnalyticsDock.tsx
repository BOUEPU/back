import { useEffect, useState } from 'react';
import {
  BarChart2,
  LineChart,
  ListOrdered,
  ArrowUpRight,
  ArrowDownRight,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
} from 'lucide-react';
import type { BacktestResult, Trade } from '../engine/types';
import { EquityChart } from './EquityChart';

interface AnalyticsDockProps {
  result: BacktestResult;
  precision: number;
  onSelectTrade: (trade: Trade) => void;
}

type DockTab = 'overview' | 'equity' | 'trades';

const TRADE_PAGE_SIZE = 200;

function formatShortUtc(unixSec: number): string {
  const d = new Date(unixSec * 1000);
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const min = String(d.getUTCMinutes()).padStart(2, '0');
  return `${d.getUTCFullYear()}.${mm}.${dd} ${hh}:${min}`;
}

export function AnalyticsDock({ result, precision, onSelectTrade }: AnalyticsDockProps) {
  const [activeTab, setActiveTab] = useState<DockTab>('trades');
  const [page, setPage] = useState<number>(0);
  const { metrics, trades, equityCurve } = result;

  useEffect(() => {
    setPage(0);
  }, [trades]);

  const totalPages = Math.max(1, Math.ceil(trades.length / TRADE_PAGE_SIZE));
  const safePage = Math.min(page, totalPages - 1);
  const startIdx = safePage * TRADE_PAGE_SIZE;
  const endIdx = Math.min(trades.length, startIdx + TRADE_PAGE_SIZE);
  const visibleTrades = trades.slice(startIdx, endIdx);

  return (
    <section
      className="h-[235px] shrink-0 bg-[#131722] border border-[#2b2b43] rounded-xl flex flex-col overflow-hidden"
      aria-label="Strategy Backtest Analytics"
      data-testid="analytics-dock"
    >
      {/* Tab Header */}
      <div className="h-9 shrink-0 px-2 sm:px-3 border-b border-[#2b2b43] flex items-center justify-between gap-4">
        <div
          className="flex items-center gap-1 overflow-x-auto"
          role="tablist"
          aria-label="Analytics Views"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'trades'}
            onClick={() => setActiveTab('trades')}
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'trades'
                ? 'bg-[#2962FF] text-white'
                : 'text-[#d1d4dc] hover:text-white hover:bg-[#0E1015]'
            }`}
          >
            <ListOrdered className="w-3.5 h-3.5" />
            <span>Trade Ledger ({trades.length.toLocaleString()})</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'equity'}
            onClick={() => setActiveTab('equity')}
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'equity'
                ? 'bg-[#2962FF] text-white'
                : 'text-[#d1d4dc] hover:text-white hover:bg-[#0E1015]'
            }`}
          >
            <LineChart className="w-3.5 h-3.5" />
            <span>Equity Curve</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'overview'}
            onClick={() => setActiveTab('overview')}
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'overview'
                ? 'bg-[#2962FF] text-white'
                : 'text-[#d1d4dc] hover:text-white hover:bg-[#0E1015]'
            }`}
          >
            <BarChart2 className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Performance Summary</span>
            <span className="sm:hidden">Summary</span>
          </button>
        </div>

        <div className="hidden sm:flex items-center gap-2 text-[11px] text-[#758696] font-mono-tabular whitespace-nowrap shrink-0">
          <span>{result.strategyTitle}</span>
          <span aria-hidden="true">·</span>
          <span>Initial {metrics.initialCapital.toFixed(0)}</span>
          <span aria-hidden="true">·</span>
          <span className={metrics.netProfit >= 0 ? 'text-[#26a69a]' : 'text-[#ef5350]'}>
            Final {metrics.finalEquity.toFixed(2)}
          </span>
        </div>
      </div>

      {/* Tab Content */}
      <div className="flex-1 min-h-0 overflow-hidden">
        {activeTab === 'trades' && (
          <div className="w-full h-full flex flex-col overflow-hidden">
            {trades.length === 0 ? (
              <div className="flex-1 flex items-center justify-center text-xs text-[#758696]">
                No trades executed under current date range and strategy parameters.
              </div>
            ) : (
              <>
                <div className="flex-1 min-h-0 overflow-auto">
                  <table className="w-full text-left border-collapse text-[11px] font-mono-tabular">
                    <thead className="sticky top-0 bg-[#131722] border-b border-[#2b2b43] text-[10px] text-[#758696] z-10">
                      <tr>
                        <th className="py-2 px-3 font-medium">#</th>
                        <th className="py-2 px-2 font-medium">Side</th>
                        <th className="py-2 px-2 font-medium">Entry UTC</th>
                        <th className="py-2 px-2 font-medium">Exit UTC</th>
                        <th className="py-2 px-2 font-medium text-right">Entry</th>
                        <th className="py-2 px-2 font-medium text-right">Exit</th>
                        <th className="py-2 px-2 font-medium text-right">SL</th>
                        <th className="py-2 px-2 font-medium text-right">TP</th>
                        <th className="py-2 px-2 font-medium text-right">Qty</th>
                        <th className="py-2 px-2 font-medium text-right">PnL</th>
                        <th className="py-2 px-2 font-medium text-right">Equity</th>
                        <th className="py-2 px-3 font-medium text-right">Reason</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#2b2b43]/60">
                      {visibleTrades.map((t) => {
                        const isWin = t.pnl >= 0;
                        const isLong = t.side === 'long';
                        return (
                          <tr
                            key={t.id}
                            onClick={() => onSelectTrade(t)}
                            className="h-9 hover:bg-[#0E1015]/80 transition-colors cursor-pointer"
                            title="Click to zoom chart to this trade"
                          >
                            <td className="px-3 text-[#758696]">{t.id}</td>
                            <td className="px-2">
                              <span
                                className={`inline-flex items-center gap-0.5 font-medium ${
                                  isLong ? 'text-[#26a69a]' : 'text-[#ef5350]'
                                }`}
                              >
                                {isLong ? (
                                  <ArrowUpRight className="w-3 h-3" />
                                ) : (
                                  <ArrowDownRight className="w-3 h-3" />
                                )}
                                {isLong ? 'Long' : 'Short'}
                              </span>
                            </td>
                            <td className="px-2 text-[#d1d4dc] whitespace-nowrap">
                              {formatShortUtc(t.entryTime)}
                            </td>
                            <td className="px-2 text-[#d1d4dc] whitespace-nowrap">
                              {formatShortUtc(t.exitTime)}
                            </td>
                            <td className="px-2 text-right text-[#d1d4dc]">
                              {t.entryPrice.toFixed(precision)}
                            </td>
                            <td className="px-2 text-right text-[#d1d4dc]">
                              {t.exitPrice.toFixed(precision)}
                            </td>
                            <td className="px-2 text-right text-[#ef5350]">
                              {t.slPrice.toFixed(precision)}
                            </td>
                            <td className="px-2 text-right text-[#26a69a]">
                              {t.tpPrice.toFixed(precision)}
                            </td>
                            <td className="px-2 text-right text-[#758696]">
                              {t.qty.toFixed(2)}
                            </td>
                            <td
                              className={`px-2 text-right font-medium ${
                                isWin ? 'text-[#26a69a]' : 'text-[#ef5350]'
                              }`}
                            >
                              {isWin ? '+' : ''}
                              {t.pnl.toFixed(2)}
                            </td>
                            <td className="px-2 text-right text-white">
                              {t.cumulativeEquity.toFixed(2)}
                            </td>
                            <td
                              className={`px-3 text-right whitespace-nowrap ${
                                t.exitReason === 'TP Hit'
                                  ? 'text-[#26a69a]'
                                  : t.exitReason === 'SL Hit'
                                    ? 'text-[#ef5350]'
                                    : 'text-[#758696]'
                              }`}
                            >
                              {t.exitReason}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {trades.length > TRADE_PAGE_SIZE && (
                  <div
                    className="h-8 shrink-0 px-3 border-t border-[#2b2b43] bg-[#0E1015]/80 flex items-center justify-between gap-3 text-[11px] font-mono-tabular"
                    data-testid="trade-ledger-pagination"
                  >
                    <span className="text-[#758696] whitespace-nowrap">
                      Showing {(startIdx + 1).toLocaleString()}–{endIdx.toLocaleString()} of{' '}
                      {trades.length.toLocaleString()} trades
                    </span>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => setPage(0)}
                        disabled={safePage === 0}
                        aria-label="First trade page"
                        className="p-1 rounded border border-[#2b2b43] bg-[#131722] text-[#d1d4dc] hover:text-white hover:border-[#758696] disabled:opacity-40 cursor-pointer"
                      >
                        <ChevronsLeft className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setPage((p) => Math.max(0, p - 1))}
                        disabled={safePage === 0}
                        aria-label="Previous trade page"
                        className="p-1 rounded border border-[#2b2b43] bg-[#131722] text-[#d1d4dc] hover:text-white hover:border-[#758696] disabled:opacity-40 cursor-pointer"
                      >
                        <ChevronLeft className="w-3.5 h-3.5" />
                      </button>
                      <span className="px-2 text-[#d1d4dc] whitespace-nowrap">
                        Page {(safePage + 1).toLocaleString()} / {totalPages.toLocaleString()}
                      </span>
                      <button
                        type="button"
                        onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
                        disabled={safePage >= totalPages - 1}
                        aria-label="Next trade page"
                        className="p-1 rounded border border-[#2b2b43] bg-[#131722] text-[#d1d4dc] hover:text-white hover:border-[#758696] disabled:opacity-40 cursor-pointer"
                      >
                        <ChevronRight className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setPage(totalPages - 1)}
                        disabled={safePage >= totalPages - 1}
                        aria-label="Last trade page"
                        className="p-1 rounded border border-[#2b2b43] bg-[#131722] text-[#d1d4dc] hover:text-white hover:border-[#758696] disabled:opacity-40 cursor-pointer"
                      >
                        <ChevronsRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {activeTab === 'equity' && (
          <EquityChart
            equityCurve={equityCurve}
            initialCapital={metrics.initialCapital}
          />
        )}

        {activeTab === 'overview' && (
          <div className="h-full overflow-auto p-3 grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
            <div className="border border-[#2b2b43] rounded-lg p-3 bg-[#0E1015]/50">
              <div className="text-[11px] font-semibold text-white mb-2">
                Returns & Profitability
              </div>
              <dl className="space-y-1.5 font-mono-tabular text-[11px]">
                <div className="flex justify-between">
                  <dt className="text-[#758696]">Initial Capital</dt>
                  <dd className="text-[#d1d4dc]">{metrics.initialCapital.toFixed(2)}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-[#758696]">Final Equity</dt>
                  <dd className="text-white font-semibold">{metrics.finalEquity.toFixed(2)}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-[#758696]">Gross Profit</dt>
                  <dd className="text-[#26a69a]">+{metrics.grossProfit.toFixed(2)}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-[#758696]">Gross Loss</dt>
                  <dd className="text-[#ef5350]">-{metrics.grossLoss.toFixed(2)}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-[#758696]">Commission Paid</dt>
                  <dd className="text-[#d1d4dc]">{metrics.totalCommission.toFixed(2)}</dd>
                </div>
              </dl>
            </div>

            <div className="border border-[#2b2b43] rounded-lg p-3 bg-[#0E1015]/50">
              <div className="text-[11px] font-semibold text-white mb-2">
                Risk & Drawdown
              </div>
              <dl className="space-y-1.5 font-mono-tabular text-[11px]">
                <div className="flex justify-between">
                  <dt className="text-[#758696]">Max Drawdown ($)</dt>
                  <dd className="text-[#ef5350]">-{metrics.maxDrawdownAmount.toFixed(2)}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-[#758696]">Max Drawdown (%)</dt>
                  <dd className="text-[#ef5350]">-{metrics.maxDrawdownPercent.toFixed(2)}%</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-[#758696]">Sharpe Ratio</dt>
                  <dd className="text-[#d1d4dc]">{metrics.sharpeRatio.toFixed(2)}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-[#758696]">Sortino Ratio</dt>
                  <dd className="text-[#d1d4dc]">{metrics.sortinoRatio.toFixed(2)}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-[#758696]">Expectancy / Trade</dt>
                  <dd className={metrics.expectancy >= 0 ? 'text-[#26a69a]' : 'text-[#ef5350]'}>
                    {metrics.expectancy >= 0 ? '+' : ''}
                    {metrics.expectancy.toFixed(2)}
                  </dd>
                </div>
              </dl>
            </div>

            <div className="border border-[#2b2b43] rounded-lg p-3 bg-[#0E1015]/50">
              <div className="text-[11px] font-semibold text-white mb-2">
                Trade Distribution
              </div>
              <dl className="space-y-1.5 font-mono-tabular text-[11px]">
                <div className="flex justify-between">
                  <dt className="text-[#758696]">Average Win</dt>
                  <dd className="text-[#26a69a]">+{metrics.avgWin.toFixed(2)}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-[#758696]">Average Loss</dt>
                  <dd className="text-[#ef5350]">{metrics.avgLoss.toFixed(2)}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-[#758696]">Largest Win</dt>
                  <dd className="text-[#26a69a]">+{metrics.largestWin.toFixed(2)}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-[#758696]">Largest Loss</dt>
                  <dd className="text-[#ef5350]">{metrics.largestLoss.toFixed(2)}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-[#758696]">Max Streak (W / L)</dt>
                  <dd className="text-[#d1d4dc]">
                    {metrics.maxConsecutiveWins} / {metrics.maxConsecutiveLosses}
                  </dd>
                </div>
              </dl>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
