/// <reference lib="webworker" />
import {
  parseTyzwWithDeps,
  parseWenmoMlkWithDeps,
  type TyzwParseResult,
  type WenmoParseResult,
} from '@ziwei-casepack/core';
import { browserCryptoDeps, browserTyzwCryptoDeps } from '../lib/browser-crypto';

export type ParseRequest =
  | { id: number; kind: 'mlk'; fileName: string; bytes: ArrayBuffer }
  | { id: number; kind: 'tyzw'; fileName: string; bytes: ArrayBuffer; password: string };

export type ParseResponse =
  | { id: number; ok: true; kind: 'mlk'; result: WenmoParseResult }
  | { id: number; ok: true; kind: 'tyzw'; result: TyzwParseResult }
  | { id: number; ok: false; error: string };

self.onmessage = async (event: MessageEvent<ParseRequest>) => {
  const req = event.data;
  try {
    let response: ParseResponse;
    if (req.kind === 'tyzw') {
      const result = await parseTyzwWithDeps(new Uint8Array(req.bytes), req.password, browserTyzwCryptoDeps, {
        fileName: req.fileName,
      });
      response = { id: req.id, ok: true, kind: 'tyzw', result };
    } else {
      const result = await parseWenmoMlkWithDeps(new Uint8Array(req.bytes), browserCryptoDeps, {
        fileName: req.fileName,
      });
      response = { id: req.id, ok: true, kind: 'mlk', result };
    }
    self.postMessage(response);
  } catch (err) {
    const response: ParseResponse = {
      id: req.id,
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
    self.postMessage(response);
  }
};
