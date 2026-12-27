import type { WenmoParseResult } from '@ziwei-casepack/core';
import type { ParseRequest, ParseResponse } from '../worker/parse.worker';

type Pending = {
  resolve: (result: WenmoParseResult) => void;
  reject: (error: Error) => void;
};

let worker: Worker | null = null;
let nextId = 1;
const pending = new Map<number, Pending>();

function ensureWorker(): Worker {
  if (worker) return worker;
  worker = new Worker(new URL('../worker/parse.worker.ts', import.meta.url), {
    type: 'module',
  });
  worker.onmessage = (event: MessageEvent<ParseResponse>) => {
    const data = event.data;
    const entry = pending.get(data.id);
    if (!entry) return;
    pending.delete(data.id);
    if (data.ok) entry.resolve(data.result);
    else entry.reject(new Error(data.error));
  };
  worker.onerror = (event) => {
    for (const [, entry] of pending) entry.reject(new Error(event.message || '解析线程异常'));
    pending.clear();
  };
  return worker;
}

/** Parse a .mlk buffer in a Web Worker so the page stays responsive. */
export function parseMlkInWorker(fileName: string, bytes: ArrayBuffer): Promise<WenmoParseResult> {
  const w = ensureWorker();
  const id = nextId++;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    const request: ParseRequest = { id, fileName, bytes };
    try {
      w.postMessage(request, [bytes]);
    } catch (err) {
      pending.delete(id);
      reject(err instanceof Error ? err : new Error(String(err)));
    }
  });
}
