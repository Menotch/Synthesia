import { runSynthesia30Search, type SearchOptions } from './engineCore';
import type { Side } from './rules';

export interface EngineWorkerRequest {
  id: number;
  board: number[];
  side: Side;
  options: SearchOptions;
}

self.onmessage = (e: MessageEvent<EngineWorkerRequest>) => {
  const { id, board, side, options } = e.data;
  const result = runSynthesia30Search(board, side, options);
  self.postMessage({ id, result });
};
