import { useEffect, useRef } from 'react';
import {
  AreaSeries,
  ColorType,
  createChart,
  HistogramSeries,
  type IChartApi,
  type ISeriesApi,
  type Time,
} from 'lightweight-charts';
import type { EquityPoint } from '../engine/types';

interface EquityChartProps {
  equityCurve: EquityPoint[];
  initialCapital: number;
}

export function EquityChart({ equityCurve, initialCapital }: EquityChartProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const equitySeriesRef = useRef<ISeriesApi<'Area'> | null>(null);
  const ddSeriesRef = useRef<ISeriesApi<'Histogram'> | null>(null);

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
        fontSize: 10,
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
      },
      rightPriceScale: {
        borderColor: '#2b2b43',
      },
    });

    const equitySeries = chart.addSeries(AreaSeries, {
      lineColor: '#2962FF',
      topColor: 'rgba(41, 98, 255, 0.28)',
      bottomColor: 'rgba(41, 98, 255, 0.02)',
      lineWidth: 2,
      title: 'Equity',
    });

    const ddSeries = chart.addSeries(HistogramSeries, {
      color: 'rgba(239, 83, 80, 0.45)',
      priceScaleId: 'dd',
      title: 'Drawdown %',
      priceFormat: {
        type: 'custom',
        formatter: (v: number) => `${v.toFixed(1)}%`,
      },
    });

    chart.priceScale('dd').applyOptions({
      scaleMargins: {
        top: 0.78,
        bottom: 0,
      },
    });

    chartRef.current = chart;
    equitySeriesRef.current = equitySeries;
    ddSeriesRef.current = ddSeries;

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

    return () => {
      ro.disconnect();
      chart.remove();
      chartRef.current = null;
      equitySeriesRef.current = null;
      ddSeriesRef.current = null;
    };
  }, []);

  useEffect(() => {
    const chart = chartRef.current;
    const equitySeries = equitySeriesRef.current;
    const ddSeries = ddSeriesRef.current;
    if (!chart || !equitySeries || !ddSeries) return;

    const eqData: Array<{ time: Time; value: number }> = [];
    const ddData: Array<{ time: Time; value: number }> = [];
    for (let i = 0; i < equityCurve.length; i++) {
      const pt = equityCurve[i];
      if (!Number.isFinite(pt.time) || !Number.isFinite(pt.equity) || !Number.isFinite(pt.drawdownPercent)) {
        continue;
      }
      eqData.push({
        time: pt.time as Time,
        value: Number(pt.equity.toFixed(2)),
      });
      ddData.push({
        time: pt.time as Time,
        value: Number((-pt.drawdownPercent).toFixed(2)),
      });
    }

    equitySeries.setData(eqData);
    ddSeries.setData(ddData);

    if (eqData.length >= 2) {
      try {
        chart.timeScale().fitContent();
      } catch {
        // Ignore transient resize race
      }
    }
    void initialCapital;
  }, [equityCurve, initialCapital]);

  return (
    <div className="relative w-full h-full" data-testid="equity-curve-chart">
      <div ref={containerRef} className="w-full h-full" />
    </div>
  );
}
