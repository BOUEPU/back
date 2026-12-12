import { parseCandleCsv, parseCandleFile, type CsvParseResult } from './csvParser';
import { runPineBacktest, type BacktestOptions } from './pineParser';
import type { BacktestResult, ParsedDataset } from './types';

export type WorkerRequest =
  | { id: number; type: 'parse_file'; file: File }
  | { id: number; type: 'parse_text'; text: string; fileName: string }
  | {
      id: number;
      type: 'run_backtest';
      datasetId: number;
      dataset?: ParsedDataset;
      pineCode: string;
      options?: BacktestOptions;
    };

export type WorkerResponse =
  | { id: number; type: 'progress'; pct: number }
  | { id: number; type: 'parse_done'; datasetId: number | null; result: CsvParseResult }
  | { id: number; type: 'backtest_done'; result: BacktestResult }
  | { id: number; type: 'need_dataset'; datasetId: number }
  | { id: number; type: 'error'; message: string };

let cachedDatasetId: number | null = null;
let cachedDataset: ParsedDataset | null = null;
let nextDatasetSeq = 1;

self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const msg = event.data;
  try {
    if (msg.type === 'parse_file') {
      let lastPct = -1;
      const result = await parseCandleFile(msg.file, (pct) => {
        if (pct !== lastPct && (pct === 100 || pct - lastPct >= 2)) {
          lastPct = pct;
          self.postMessage({ id: msg.id, type: 'progress', pct } satisfies WorkerResponse);
        }
      });
      let datasetId: number | null = null;
      if (result.dataset && !result.error) {
        datasetId = nextDatasetSeq++;
        cachedDatasetId = datasetId;
        cachedDataset = result.dataset;
      }
      self.postMessage({ id: msg.id, type: 'parse_done', datasetId, result } satisfies WorkerResponse);
      return;
    }

    if (msg.type === 'parse_text') {
      const result = parseCandleCsv(msg.text, msg.fileName);
      let datasetId: number | null = null;
      if (result.dataset && !result.error) {
        datasetId = nextDatasetSeq++;
        cachedDatasetId = datasetId;
        cachedDataset = result.dataset;
      }
      self.postMessage({ id: msg.id, type: 'parse_done', datasetId, result } satisfies WorkerResponse);
      return;
    }

    if (msg.type === 'run_backtest') {
      if (msg.dataset) {
        cachedDataset = msg.dataset;
        cachedDatasetId = msg.datasetId;
      }
      const targetDataset =
        msg.dataset ?? (msg.datasetId === cachedDatasetId ? cachedDataset : null);

      if (!targetDataset) {
        self.postMessage({
          id: msg.id,
          type: 'need_dataset',
          datasetId: msg.datasetId,
        } satisfies WorkerResponse);
        return;
      }

      const result = runPineBacktest(targetDataset, msg.pineCode, msg.options);
      self.postMessage({ id: msg.id, type: 'backtest_done', result } satisfies WorkerResponse);
    }
  } catch (err) {
    self.postMessage({
      id: msg.id,
      type: 'error',
      message: err instanceof Error ? err.message : String(err),
    } satisfies WorkerResponse);
  }
};
