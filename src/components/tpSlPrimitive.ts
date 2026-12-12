import type {
  IPrimitivePaneRenderer,
  IPrimitivePaneView,
  ISeriesPrimitive,
  PrimitivePaneViewZOrder,
  SeriesAttachedParameter,
  SeriesType,
  Time,
} from 'lightweight-charts';
import type { TradeBox } from '../engine/types';

interface BoxRenderRect {
  x1: number;
  x2: number;
  yEntry: number;
  ySl: number;
  yTp: number;
  slHit: boolean;
  tpHit: boolean;
  isOpen: boolean;
}

class TpSlPaneRenderer implements IPrimitivePaneRenderer {
  private rects: BoxRenderRect[];

  constructor(rects: BoxRenderRect[]) {
    this.rects = rects;
  }

  draw(target: Parameters<IPrimitivePaneRenderer['draw']>[0]): void {
    if (this.rects.length === 0) return;

    target.useMediaCoordinateSpace(({ context }) => {
      context.save();

      for (const r of this.rects) {
        const left = Math.min(r.x1, r.x2);
        const width = Math.max(4, Math.abs(r.x2 - r.x1));

        // Stop Loss Box
        const slTop = Math.min(r.yEntry, r.ySl);
        const slHeight = Math.abs(r.ySl - r.yEntry);
        if (slHeight > 0.5) {
          context.fillStyle = r.slHit
            ? 'rgba(239, 83, 80, 0.28)'
            : 'rgba(239, 83, 80, 0.10)';
          context.fillRect(left, slTop, width, slHeight);
        }

        // Take Profit Box
        const tpTop = Math.min(r.yEntry, r.yTp);
        const tpHeight = Math.abs(r.yTp - r.yEntry);
        if (tpHeight > 0.5) {
          context.fillStyle = r.tpHit
            ? 'rgba(38, 166, 154, 0.28)'
            : 'rgba(38, 166, 154, 0.10)';
          context.fillRect(left, tpTop, width, tpHeight);
        }

        // Entry Line (muted gold/amber)
        context.strokeStyle = 'rgba(245, 158, 11, 0.80)';
        context.lineWidth = 1;
        context.beginPath();
        context.moveTo(left, r.yEntry);
        context.lineTo(left + width, r.yEntry);
        context.stroke();

        // SL Line (#ef5350)
        context.strokeStyle = 'rgba(239, 83, 80, 0.85)';
        context.beginPath();
        context.moveTo(left, r.ySl);
        context.lineTo(left + width, r.ySl);
        context.stroke();

        // TP Line (#26a69a)
        context.strokeStyle = 'rgba(38, 166, 154, 0.85)';
        context.beginPath();
        context.moveTo(left, r.yTp);
        context.lineTo(left + width, r.yTp);
        context.stroke();
      }

      context.restore();
    });
  }
}

class TpSlPaneView implements IPrimitivePaneView {
  private rects: BoxRenderRect[] = [];

  setRects(rects: BoxRenderRect[]): void {
    this.rects = rects;
  }

  zOrder(): PrimitivePaneViewZOrder {
    return 'bottom';
  }

  renderer(): IPrimitivePaneRenderer | null {
    if (this.rects.length === 0) return null;
    return new TpSlPaneRenderer(this.rects);
  }
}

export class TpSlBoxesPrimitive implements ISeriesPrimitive<Time> {
  private boxes: TradeBox[] = [];
  private visible = true;
  private attachedParam: SeriesAttachedParameter<Time, SeriesType> | null = null;
  private paneView = new TpSlPaneView();
  private paneViewsCache: readonly IPrimitivePaneView[] = [this.paneView];

  setBoxes(boxes: TradeBox[], visible: boolean): void {
    // Limit rendered boxes to latest 500 matching Pine MAX_DRAWINGS
    this.boxes = boxes.length > 500 ? boxes.slice(-500) : boxes;
    this.visible = visible;
    this.updateAllViews();
    this.attachedParam?.requestUpdate();
  }

  attached(param: SeriesAttachedParameter<Time, SeriesType>): void {
    this.attachedParam = param;
    this.updateAllViews();
  }

  detached(): void {
    this.attachedParam = null;
  }

  updateAllViews(): void {
    if (!this.attachedParam || !this.visible || this.boxes.length === 0) {
      this.paneView.setRects([]);
      return;
    }

    const { chart, series } = this.attachedParam;
    const timeScale = chart.timeScale();
    const rects: BoxRenderRect[] = [];

    for (const b of this.boxes) {
      const x1 = timeScale.timeToCoordinate(b.entryTime as Time);
      const x2 = timeScale.timeToCoordinate(b.exitTime as Time);
      const yEntry = series.priceToCoordinate(b.entryPrice);
      const ySl = series.priceToCoordinate(b.slPrice);
      const yTp = series.priceToCoordinate(b.tpPrice);

      if (
        x1 === null ||
        x2 === null ||
        yEntry === null ||
        ySl === null ||
        yTp === null
      ) {
        continue;
      }

      rects.push({
        x1,
        x2,
        yEntry,
        ySl,
        yTp,
        slHit: b.slHit,
        tpHit: b.tpHit,
        isOpen: b.isOpen,
      });
    }

    this.paneView.setRects(rects);
  }

  paneViews(): readonly IPrimitivePaneView[] {
    return this.paneViewsCache;
  }
}
