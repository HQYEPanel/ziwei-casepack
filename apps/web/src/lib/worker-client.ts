import type { TyzwParseResult, WenmoParseResult } from '@ziwei-casepack/core';
import type { ParseRequest, ParseResponse } from '../worker/parse.worker';

type Pending = {
  resolve: (data: ParseResponse) => void;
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
    entry.resolve(data);
  };
  worker.onerror = (event) => {
    for (const [, entry] of pending) entry.reject(new Error(event.message || '解析线程异常'));
    pending.clear();
    // A worker-level error leaves the thread unusable; drop it so the next
    // import recreates a clean worker instead of posting into the void.
    worker?.terminate();
    worker = null;
  };
  return worker;
}

function send(request: ParseRequest, transfer: Transferable[]): Promise<ParseResponse> {
  const w = ensureWorker();
  return new Promise((resolve, reject) => {
    pending.set(request.id, { resolve, reject });
    try {
      w.postMessage(request, transfer);
    } catch (err) {
      pending.delete(request.id);
      reject(err instanceof Error ? err : new Error(String(err)));
    }
  });
}

/** Parse a .mlk buffer in a Web Worker so the page stays responsive. */
export async function parseMlkInWorker(fileName: string, bytes: ArrayBuffer): Promise<WenmoParseResult> {
  const id = nextId++;
  const response = await send({ id, kind: 'mlk', fileName, bytes }, [bytes]);
  if (!response.ok) throw new Error(response.error);
  if (response.kind !== 'mlk') throw new Error('解析线程返回了意外的结果类型');
  return response.result;
}

/** Decrypt + parse a Taiyang .tyzw backup in a Web Worker (PBKDF2 600k runs off the UI thread). */
export async function parseTyzwInWorker(
  fileName: string,
  bytes: ArrayBuffer,
  password: string,
): Promise<TyzwParseResult> {
  const id = nextId++;
  const response = await send({ id, kind: 'tyzw', fileName, bytes, password }, [bytes]);
  if (!response.ok) throw new Error(response.error);
  if (response.kind !== 'tyzw') throw new Error('解析线程返回了意外的结果类型');
  return response.result;
}
