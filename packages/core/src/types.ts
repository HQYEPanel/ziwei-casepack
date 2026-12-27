/**
 * Shared data contracts for ziwei-casepack.
 *
 * `Subject` is the canonical "person archive" (命主档案) shared by all
 * divination systems: one birth profile, one shared note, optional
 * per-system notes, plus source metadata from the original .mlk row.
 */

export type Gender = 'male' | 'female';
export type CalendarMode = 'solar' | 'lunar' | 'bazi';
export type LunarYearMode = 'ad' | 'ganzhi';

export type ChartCategory =
  | 'family'
  | 'friend'
  | 'classmate'
  | 'colleague'
  | 'client'
  | 'celebrity'
  | 'other'
  | 'ziwei-divination';

export interface ChartCategoryDef {
  id: ChartCategory;
  label: string;
}

export const CHART_CATEGORIES: ChartCategoryDef[] = [
  { id: 'family', label: '家人' },
  { id: 'friend', label: '朋友' },
  { id: 'classmate', label: '同学' },
  { id: 'colleague', label: '同事' },
  { id: 'client', label: '客户' },
  { id: 'celebrity', label: '名人' },
  { id: 'other', label: '其他' },
  { id: 'ziwei-divination', label: '紫占' },
];

export function categoryLabel(id: ChartCategory): string {
  return CHART_CATEGORIES.find((c) => c.id === id)?.label ?? '其他';
}

/**
 * Birth profile — field-compatible with the host app's `ZiweiBirthFormState`
 * so a casepack can be imported without a translation layer.
 */
export interface BirthProfile {
  subjectName: string;
  gender: Gender;
  calendarMode: CalendarMode;
  /** Solar date, `YYYY-MM-DD` (zero-padded) */
  solarDate: string;
  solarHour: number;
  solarMinute: number;
  lunarYearMode: LunarYearMode;
  lunarYear: number;
  lunarYearGanZhi: string;
  lunarMonth: number;
  lunarDay: number;
  isLeapMonth: boolean;
  /** 0 = 子时 … 11 = 亥时 */
  shiChenIndex: number;
  baziYear: string;
  baziMonth: string;
  baziDay: string;
  baziHour: string;
  baziCandidateIndex: number;
  longitude?: number;
  latitude?: number;
  timezone: string;
  useSolarTime: boolean;
  locationLabel: string;
  note: string;
}

export interface SharedNotes {
  /** 共用主笔记（Markdown）— 命理师的 A+B 混合总结所在 */
  shared: string;
  /** 各排盘系统的独立点评（阶段二统一模型后对应 dossier.reviews） */
  bySystem?: Record<string, string>;
}

export interface SubjectSource {
  format: 'wenmo-mlk' | 'taiyang-tyzw';
  fileName?: string;
  /** The original decrypted row from the .mlk JSON, kept verbatim for traceability */
  raw?: Record<string, unknown>;
  warnings?: string[];
  /** Source-specific extras kept for traceability (e.g. Taiyang note/ink attachments). */
  extras?: Record<string, unknown>;
}

export interface Subject {
  id: string;
  name: string;
  gender: Gender;
  category: ChartCategory;
  tags: string[];
  /** 来源备注（文墨 `no`，原样保留，不做 50 字截断） */
  remark: string;
  notes: SharedNotes;
  birth: BirthProfile;
  birthSummary: string;
  /** true when birth data was parsed heuristically or not fully understood */
  needsReview: boolean;
  source: SubjectSource;
  createdAt: string;
  updatedAt: string;
}

export const CASE_PACK_FORMAT = 'suiyuan-casepack' as const;
export const CASE_PACK_FORMAT_VERSION = 1 as const;
export const CASE_PACK_SCHEMA = 'subject-v1' as const;

export interface Casepack {
  format: typeof CASE_PACK_FORMAT;
  formatVersion: typeof CASE_PACK_FORMAT_VERSION;
  schema: typeof CASE_PACK_SCHEMA;
  exportedAt: string;
  producer: {
    name: string;
    version: string;
  };
  source?: {
    fileName?: string;
    parser?: string;
  };
  counts: {
    subjects: number;
    needsReview: number;
  };
  subjects: Subject[];
}

export interface WenmoCryptoDeps {
  lzmaDecompress: (data: Uint8Array) => Uint8Array | Promise<Uint8Array>;
  desDecryptUtf8: (cipher: Uint8Array) => string;
}

export interface WenmoMlkGroup {
  key: string;
  label: string;
}

export interface WenmoMlkStructure {
  fileSize: number;
  rowCount: number;
  subjectCount: number;
  skippedRows: number;
  mlkIndex: number | null;
  encrypted: boolean;
  plaintext: boolean;
  groups: WenmoMlkGroup[];
}

export interface WenmoParseResult {
  subjects: Subject[];
  warnings: string[];
  structure: WenmoMlkStructure;
  /** true when the file was decrypted (or recognized) but no subject could be built */
  encryptedOnly?: boolean;
}

export interface WenmoParseOptions {
  fileName?: string;
}

/* --------------------------------------------------- Taiyang .tyzw backup */

/**
 * Crypto primitives for `.tyzw` decryption (PBKDF2-HMAC-SHA256 + AES-256-GCM).
 * Injected so Node (CLI/tests) uses node:crypto and the browser uses SubtleCrypto.
 */
export interface TyzwCryptoDeps {
  pbkdf2Sha256(
    password: Uint8Array,
    salt: Uint8Array,
    iterations: number,
    keyLength: number,
  ): Uint8Array | Promise<Uint8Array>;
  /** `ciphertextAndTag` is ciphertext || 16-byte GCM tag (WebCrypto layout). */
  aesGcmDecrypt(
    key: Uint8Array,
    iv: Uint8Array,
    ciphertextAndTag: Uint8Array,
    aad: Uint8Array,
  ): Uint8Array | Promise<Uint8Array>;
}

export interface TyzwStructure {
  fileSize: number;
  formatVersion: string;
  /** cases in the backup's `cases` list plus `mine` when present */
  caseCount: number;
  subjectCount: number;
  skippedCases: number;
  attachmentCount: number;
  /** group labels defined in the backup */
  groups: string[];
  /** records whose birth was recovered from the embedded Wenmo archive row */
  recoveredFromArchive: number;
  unresolvedBirthCount: number;
}

export interface TyzwParseResult {
  subjects: Subject[];
  warnings: string[];
  structure: TyzwStructure;
}

export interface TyzwParseOptions {
  fileName?: string;
  /** ISO timestamp override (tests) */
  now?: string;
}
