/**
 * `suiyuan-casepack` — portable person-archive pack read by the Suiyuan Ce
 * host app. Version fields make the contract explicit so readers can refuse
 * packs produced by newer writers instead of silently mis-importing them.
 */

import {
  CASE_PACK_FORMAT,
  CASE_PACK_FORMAT_VERSION,
  CASE_PACK_SCHEMA,
  type Casepack,
  type Subject,
} from './types.js';
import { TOOL_NAME, TOOL_VERSION } from './version.js';

export { CASE_PACK_FORMAT, CASE_PACK_FORMAT_VERSION, CASE_PACK_SCHEMA };

export interface BuildCasepackOptions {
  toolName?: string;
  toolVersion?: string;
  sourceFileName?: string;
  parser?: string;
  /** ISO timestamp override (tests) */
  now?: string;
}

export function buildCasepack(
  subjects: Subject[],
  options: BuildCasepackOptions = {},
): Casepack {
  return {
    format: CASE_PACK_FORMAT,
    formatVersion: CASE_PACK_FORMAT_VERSION,
    schema: CASE_PACK_SCHEMA,
    exportedAt: options.now ?? new Date().toISOString(),
    producer: {
      name: options.toolName ?? TOOL_NAME,
      version: options.toolVersion ?? TOOL_VERSION,
    },
    ...(options.sourceFileName || options.parser
      ? {
          source: {
            ...(options.sourceFileName ? { fileName: options.sourceFileName } : {}),
            ...(options.parser ? { parser: options.parser } : {}),
          },
        }
      : {}),
    counts: {
      subjects: subjects.length,
      needsReview: subjects.filter((s) => s.needsReview).length,
    },
    subjects,
  };
}

export type CasepackValidation =
  | { ok: true; pack: Casepack }
  | { ok: false; code: string; message: string };

export function validateCasepack(data: unknown): CasepackValidation {
  if (typeof data !== 'object' || data === null || Array.isArray(data)) {
    return { ok: false, code: 'notCasepack', message: '不是随缘测命例包（缺少对象结构）。' };
  }
  const obj = data as Record<string, unknown>;
  if (obj.format !== CASE_PACK_FORMAT) {
    return {
      ok: false,
      code: 'notCasepack',
      message: `不是随缘测命例包（format=${String(obj.format ?? '缺失')}）。`,
    };
  }
  const version = obj.formatVersion;
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) {
    return { ok: false, code: 'invalidVersion', message: '命例包缺少合法的 formatVersion。' };
  }
  if (version > CASE_PACK_FORMAT_VERSION) {
    return {
      ok: false,
      code: 'newerFormatVersion',
      message: `命例包格式版本 ${version} 高于当前支持版本 ${CASE_PACK_FORMAT_VERSION}，请升级随缘测后再导入。`,
    };
  }
  if (obj.schema !== CASE_PACK_SCHEMA) {
    return {
      ok: false,
      code: 'unsupportedSchema',
      message: `命例包数据结构 ${String(obj.schema ?? '缺失')} 不受支持（当前支持 ${CASE_PACK_SCHEMA}）。`,
    };
  }
  if (!Array.isArray(obj.subjects)) {
    return { ok: false, code: 'invalidSubjects', message: '命例包缺少 subjects 列表。' };
  }
  for (let i = 0; i < obj.subjects.length; i++) {
    const s = obj.subjects[i] as Record<string, unknown> | null;
    if (
      !s ||
      typeof s !== 'object' ||
      typeof s.name !== 'string' ||
      typeof s.birth !== 'object' ||
      s.birth === null
    ) {
      return {
        ok: false,
        code: 'invalidSubject',
        message: `命例包第 ${i + 1} 条命主档案缺少 name 或 birth。`,
      };
    }
  }
  return { ok: true, pack: data as Casepack };
}

export function parseCasepackJson(text: string): CasepackValidation {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, code: 'invalidJson', message: '命例包不是合法的 JSON 文件。' };
  }
  return validateCasepack(parsed);
}
