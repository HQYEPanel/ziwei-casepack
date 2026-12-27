/// <reference lib="webworker" />
import { parseWenmoMlkWithDeps, type WenmoParseResult } from '@ziwei-casepack/core';
import { browserCryptoDeps } from '../lib/browser-crypto';

export interface ParseRequest {
  id: number;
  fileName: string;
  bytes: ArrayBuffer;
}

export type ParseResponse =
  | { id: number; ok: true; result: WenmoParseResult }
  | { id: number; ok: false; error: string };

self.onmessage = async (event: MessageEvent<ParseRequest>) => {
  const { id, fileName, bytes } = event.data;
  try {
    const result = await parseWenmoMlkWithDeps(new Uint8Array(bytes), browserCryptoDeps, {
      fileName,
    });
    const response: ParseResponse = { id, ok: true, result };
    self.postMessage(response);
  } catch (err) {
    const response: ParseResponse = {
      id,
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
    self.postMessage(response);
  }
};
