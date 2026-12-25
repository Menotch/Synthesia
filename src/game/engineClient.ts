import type { SearchOptions, SearchResult } from './engineCore';
import type { Side } from './rules';

export class SynthesiaEngineClient {
  private worker: Worker | null = null;
  private reqId = 0;
  private pending = new Map<number, { resolve: (r: SearchResult) => void; reject: (e: unknown) => void }>();

  private ensureWorker(): Worker {
    if (!this.worker) {
      this.worker = new Worker(new URL('./engine.worker.ts', import.meta.url), {
        type: 'module',
      });
      this.worker.onmessage = (e: MessageEvent<{ id: number; result: SearchResult }>) => {
        const entry = this.pending.get(e.data.id);
        if (entry) {
          this.pending.delete(e.data.id);
          entry.resolve(e.data.result);
        }
      };
      this.worker.onerror = (err) => {
        for (const [, entry] of this.pending) {
          entry.reject(err);
        }
        this.pending.clear();
        this.worker?.terminate();
        this.worker = null;
      };
    }
    return this.worker;
  }

  search(board: ArrayLike<number>, side: Side, options: SearchOptions): Promise<SearchResult> {
    const w = this.ensureWorker();
    const id = ++this.reqId;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      w.postMessage({
        id,
        board: Array.from(board),
        side,
        options,
      });
    });
  }

  cancelAll(): void {
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
    }
    this.pending.clear();
  }

  dispose(): void {
    this.cancelAll();
  }
}
