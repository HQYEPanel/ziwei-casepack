/**
 * Wenmo Tianji .mlk parser (crypto primitives are injected by the caller:
 * LZMA decompress + DES-ECB decrypt with key "56965747" + custom base64).
 */

import {
  applyBaziToBirth,
  applyLunarToBirth,
  applySolarToBirth,
  branchToShiChenIndex,
  DEFAULT_BIRTH_PROFILE,
  formatBirthSummary,
  getLunarLeapMonth,
  timezoneLabelForOffset,
  hourToShiChenIndex,
  isValidSolarDate,
  type BaziPillars,
} from './birth.js';
import { isWenmoMlkBytes, WENMO_MLK_MAGIC } from './ident.js';
import type {
  BirthProfile,
  Casepack,
  ChartCategory,
  Gender,
  Subject,
  WenmoCryptoDeps,
  WenmoMlkGroup,
  WenmoParseOptions,
  WenmoParseResult,
} from './types.js';

export { isWenmoMlkBytes, WENMO_MLK_MAGIC };

export const MLK_PART_DELIM = '\\ ';

const B64_ALPHABET =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

export const WENMO_TA_TO_CATEGORY: Record<string, ChartCategory> = {
  '0': 'family',
  '1': 'friend',
  '2': 'classmate',
  '3': 'colleague',
  '4': 'client',
  '5': 'celebrity',
  '6': 'other',
  '7': 'ziwei-divination',
};

const REMARK_PLACEHOLDERS = new Set([
  '',
  '无',
  '無',
  '-',
  '--',
  '—',
  'none',
  'null',
  'n/a',
  'na',
]);

export type RawWenmoRow = Record<string, unknown>;

function str(v: unknown): string {
  if (typeof v === 'string') return v;
  if (typeof v === 'number' && Number.isFinite(v)) return String(v);
  return '';
}

export function wenmoCustomB64Decode(input: string): Uint8Array {
  const decode = new Int32Array(256).fill(-1);
  for (let i = 0; i < B64_ALPHABET.length; i++) {
    decode[B64_ALPHABET.charCodeAt(i)] = i;
  }
  decode['='.charCodeAt(0)] = -2;

  const out: number[] = [];
  let p = 0;
  while (p < input.length) {
    let a = -1;
    while (p < input.length && a === -1) a = decode[input.charCodeAt(p++)];
    if (a === -1) break;
    let b = -1;
    while (p < input.length && b === -1) b = decode[input.charCodeAt(p++)];
    if (b === -1) break;
    out.push((a << 2) | ((b & 0x30) >> 4));
    if (p >= input.length) break;
    let c = input.charCodeAt(p++);
    if (c === 61) break;
    c = decode[c];
    if (c === -1) break;
    out.push(((b & 0x0f) << 4) | ((c & 0x3c) >> 2));
    if (p >= input.length) break;
    let d = input.charCodeAt(p++);
    if (d === 61) break;
    d = decode[d];
    if (d === -1) break;
    out.push(((c & 3) << 6) | d);
  }
  return Uint8Array.from(out);
}

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.trim();
  if (clean.length === 0 || clean.length % 2 !== 0 || /[^0-9a-fA-F]/.test(clean)) {
    throw new Error('文墨 .mlk 解密后数据格式异常');
  }
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < clean.length; i += 2) {
    out[i / 2] = parseInt(clean.slice(i, i + 2), 16);
  }
  return out;
}

export interface DecryptedMlkPayload {
  jsonText: string;
  mlkIndex: number;
}

/** LZMA(outer) → DES(ECB) → custom base64 → LZMA(inner) → JSON text */
export async function decryptMlkPayloadWithDeps(
  data: Uint8Array,
  deps: WenmoCryptoDeps,
): Promise<DecryptedMlkPayload> {
  const hexOuter = new TextDecoder('utf-8').decode(await deps.lzmaDecompress(data));
  const plain = deps.desDecryptUtf8(hexToBytes(hexOuter));
  const parts = plain.split(MLK_PART_DELIM);
  if (parts.length < 2) {
    throw new Error('文墨 .mlk 解密后结构异常');
  }
  const mlkIndex = Number.parseInt(
    new TextDecoder('utf-8').decode(wenmoCustomB64Decode(parts[0])),
    10,
  );
  const innerLzma = wenmoCustomB64Decode(parts[1]);
  const jsonText = new TextDecoder('utf-8').decode(await deps.lzmaDecompress(innerLzma));
  return {
    jsonText,
    mlkIndex: Number.isFinite(mlkIndex) ? mlkIndex : 0,
  };
}

export interface SolarBiParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
}

const BI_YMD_HM_RE = /^(\d{1,4})[-/.](\d{1,2})[-/.](\d{1,2})[ T]+(\d{1,2})[:：](\d{1,2})$/;
const BI_CN_RE = /^(\d{1,4})年(\d{1,2})月(\d{1,2})日\s*(\d{1,2})[:：时](\d{1,2})?分?$/;

export function parseSolarBi(raw: string): SolarBiParts | null {
  const s = raw.trim();
  if (!s) return null;
  const m = s.match(BI_YMD_HM_RE) ?? s.match(BI_CN_RE);
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const hour = Number(m[4]);
  const minute = m[5] === undefined ? 0 : Number(m[5]);
  if (year < 1000 || year > 2100) return null;
  if (!isValidSolarDate(year, month, day)) return null;
  if (hour < 0 || hour > 23) return null;
  if (minute < 0 || minute > 59) return null;
  return { year, month, day, hour, minute };
}

export interface LunarBiParts extends SolarBiParts {
  isLeapMonth: boolean;
  hasExplicitTime: boolean;
  /**
   * true when the source only gave a 时辰序号 (1=子 … 12=亥) or 地支,
   * not a clock time; `hour` is then the midpoint of that 时辰
   * (e.g. 4 → 卯时 → 06:00), matching Wenmo's own day-level precision.
   */
  hourOnly?: boolean;
}

const LUNAR_YMD_RE = /^(\d{1,4})[-/.年](\d{1,2})[-/.月](\d{1,2})日?(?:[\sT]+(.+))?$/;
const BRANCH_TIME_RE = /^([子丑寅卯辰巳午未申酉戌亥])时?$/;

/**
 * Parse Wenmo ct=2 lunar birth strings. Verified against 7 real exported
 * rows: `bi` is `YYYY-M-D H` where H is the 1-based 时辰序号 (1=子 … 12=亥),
 * optionally with a `闰` marker on the month. Also accepts `HH:mm` clock
 * times and 地支时辰 strings ("卯时") for handcrafted input.
 */
export function parseLunarBi(raw: string): LunarBiParts | null {
  const original = raw.trim();
  if (!original) return null;
  const isLeapMonth = /闰/.test(original);
  const cleaned = original.replace(/闰/g, '').replace(/\s+/g, ' ').trim();
  const m = cleaned.match(LUNAR_YMD_RE);
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (year < 1000 || year > 2100) return null;
  if (month < 1 || month > 12 || day < 1 || day > 30) return null;

  const timeRaw = (m[4] ?? '').trim();
  if (!timeRaw) return null;

  // 1) clock time HH:mm / H:MM
  const clock = timeRaw.match(/^(\d{1,2})[:：](\d{1,2})$/);
  if (clock) {
    const hour = Number(clock[1]);
    const minute = Number(clock[2]);
    if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;
    return { year, month, day, hour, minute, isLeapMonth, hasExplicitTime: true };
  }

  // 2) 时辰序号 1..12 (1=子, 2=丑, … 12=亥) → midpoint clock hour
  const idx = timeRaw.match(/^(\d{1,2})$/);
  if (idx) {
    const n = Number(idx[1]);
    if (n < 1 || n > 12) return null;
    return {
      year,
      month,
      day,
      hour: (n - 1) * 2,
      minute: 0,
      isLeapMonth,
      hasExplicitTime: true,
      hourOnly: true,
    };
  }

  // 3) 地支时辰（"子时" / "卯"）
  const branch = timeRaw.match(BRANCH_TIME_RE);
  if (branch) {
    const b = branchToShiChenIndex(branch[1]);
    if (b === null) return null;
    return {
      year,
      month,
      day,
      hour: b * 2,
      minute: 0,
      isLeapMonth,
      hasExplicitTime: true,
      hourOnly: true,
    };
  }

  return null;
}

/** Extract four pillars (年 月 日 时) from a bazi birth string. */
export function parseBaziBi(raw: string): BaziPillars | null {
  const s = raw.trim();
  if (!s) return null;
  const pairs = s.match(/[甲乙丙丁戊己庚辛壬癸][子丑寅卯辰巳午未申酉戌亥]/g);
  if (!pairs || pairs.length < 4) return null;
  return { year: pairs[0], month: pairs[1], day: pairs[2], hour: pairs[3] };
}

export function isWenmoCaseRow(row: RawWenmoRow): boolean {
  if (!str(row.na).trim() || !str(row.bi).trim() || !str(row.se).trim() || !str(row.ct).trim()) {
    return false;
  }
  if (row.cat1 !== undefined) return false;
  if (str(row.ta) === '65533') return false;
  return true;
}

export function normalizeRemark(raw: string): string {
  // Drop C0 control characters (e.g. the stray \u0002 seen in real Wenmo `no`
  // values) while keeping tabs/newlines; then trim and normalise placeholders.
  const s = raw
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .trim();
  if (REMARK_PLACEHOLDERS.has(s.toLowerCase())) return '';
  return s;
}

function parseTimezone(tzRaw: string, warnings: string[]): string {
  const m = tzRaw.match(/^([+-])(\d{1,2})(?:\.(\d{1,2}))?/);
  if (!m) return 'Asia/Shanghai';
  const sign = m[1] === '-' ? -1 : 1;
  const hours = sign * Number(m[2]) + sign * (m[3] ? Number(m[3]) / 60 : 0);
  const label = timezoneLabelForOffset(hours);
  if (label) return label;
  warnings.push(`时区「${tzRaw}」暂未精确映射，已按 Asia/Shanghai 保存。`);
  return 'Asia/Shanghai';
}

function randomSubjectId(): string {
  const c = (globalThis as { crypto?: Crypto }).crypto;
  if (c && typeof c.randomUUID === 'function') {
    return `subj_${c.randomUUID().replace(/-/g, '').slice(0, 16)}`;
  }
  return `subj_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
}

interface MapRowContext {
  fileName?: string;
  now: string;
  warnings: string[];
}

function mapRowToSubject(row: RawWenmoRow, ctx: MapRowContext): Subject | null {
  const name = str(row.na).trim();
  if (!name) return null;

  const warnings: string[] = [];
  const ta = str(row.ta).trim();
  const category: ChartCategory = WENMO_TA_TO_CATEGORY[ta] ?? 'other';
  if (ta && !(ta in WENMO_TA_TO_CATEGORY)) {
    warnings.push(`未知分组 ta=${ta}，已归入「其他」。`);
  }

  const gender: Gender = str(row.se).trim() === '2' ? 'female' : 'male';
  const remark = normalizeRemark(str(row.no));

  let birth: BirthProfile = {
    ...DEFAULT_BIRTH_PROFILE,
    subjectName: name,
    gender,
    note: remark,
    locationLabel: '',
    latitude: undefined,
    // No fake Beijing longitude when the row carries no `jd`: undefined means "unknown".
    longitude: undefined,
  };

  // longitude
  const jdRaw = str(row.jd).trim();
  if (jdRaw) {
    const lon = Number(jdRaw);
    if (Number.isFinite(lon) && lon >= -180 && lon <= 180) {
      birth.longitude = lon;
      birth.useSolarTime = true;
    } else {
      warnings.push(`经度「${jdRaw}」无法识别，已忽略。`);
    }
  }

  const tzRaw = str(row.tz).trim();
  const timezone = parseTimezone(tzRaw, warnings);
  birth.timezone = timezone;

  const ct = str(row.ct).trim() || '1';
  const bi = str(row.bi).trim();
  let needsReview = false;
  let birthResolved = false;

  if (ct === '1' || ct === '0') {
    const parts = parseSolarBi(bi);
    if (parts) {
      birth = applySolarToBirth(birth, parts);
      birthResolved = true;
    } else {
      birth.calendarMode = 'solar';
      needsReview = true;
      warnings.push(`公历生辰串「${bi}」无法解析，待核验。`);
    }
  } else if (ct === '2') {
    const parts = parseLunarBi(bi);
    if (parts) {
      const applied = applyLunarToBirth(birth, {
        year: parts.year,
        month: parts.month,
        day: parts.day,
        isLeapMonth: parts.isLeapMonth,
        hour: parts.hour,
        minute: parts.minute,
      });
      if (applied.ok) {
        birth = applied.birth;
        birthResolved = true;
        const leapMonth = getLunarLeapMonth(parts.year);
        if (leapMonth > 0 && leapMonth === parts.month && !parts.isLeapMonth) {
          // Info only: Wenmo does not record the leap flag; how a leap month
          // is handled belongs to the chart-side setting, not to the import.
          warnings.push(
            `农历 ${parts.year} 年有闰${parts.month}月，文墨导出不保留闰月标记；本条按普通${parts.month}月换算为公历 ${birth.solarDate}，若实为闰月请在排盘设置里处理或改用公历录入。`,
          );
        }
        if (parts.hourOnly) {
          warnings.push(
            `农历生辰「${bi}」仅精确到时辰，出生时刻按时辰中点 ${String(birth.solarHour).padStart(2, '0')}:00 记录，换算公历为 ${birth.solarDate}。`,
          );
        } else {
          warnings.push(`农历生辰「${bi}」已换算为公历 ${birth.solarDate}。`);
        }
      } else {
        birth.calendarMode = 'lunar';
        needsReview = true;
        warnings.push(`农历生辰「${bi}」无法换算为公历，待核验。`);
      }
    } else {
      birth.calendarMode = 'lunar';
      needsReview = true;
      warnings.push(`农历生辰串「${bi}」格式未识别，已保留在备注与来源数据中，待核验。`);
    }
  } else if (ct === '3') {
    const pillars = parseBaziBi(bi);
    birth.calendarMode = 'bazi';
    if (pillars) {
      const applied = applyBaziToBirth(birth, pillars);
      birth = applied.birth;
      needsReview = true;
      warnings.push('四柱生辰按干支串解析，公历日期由反查得出，请核对。');
      if (!applied.ok) {
        warnings.push(`四柱「${bi}」无法反查公历日期，待核验。`);
      } else {
        birthResolved = true;
        if (applied.candidateCount > 1) {
          warnings.push(
            `四柱反查得到 ${applied.candidateCount} 个候选公历日期（相隔 60 年），已取最近的 ${applied.birth.solarDate}，请核对。`,
          );
        }
      }
    } else {
      needsReview = true;
      warnings.push(`四柱生辰串「${bi}」格式未识别，待核验。`);
    }
  } else {
    needsReview = true;
    warnings.push(`未知历法 ct=${ct}，已按公历尝试解析，待核验。`);
    const parts = parseSolarBi(bi);
    if (parts) {
      birth = applySolarToBirth(birth, parts);
      birthResolved = true;
    }
  }

  birth.subjectName = name;
  birth.gender = gender;
  birth.note = remark;

  const birthSummary = birthResolved
    ? formatBirthSummary(birth)
    : `生辰待核验（原始：${bi || '空'}）`;
  const subject: Subject = {
    id: randomSubjectId(),
    name,
    gender,
    category,
    tags: [],
    remark,
    notes: { shared: '' },
    birth,
    birthSummary,
    needsReview,
    source: {
      format: 'wenmo-mlk',
      fileName: ctx.fileName,
      raw: { ...row },
      warnings,
    },
    createdAt: ctx.now,
    updatedAt: ctx.now,
  };
  ctx.warnings.push(...warnings.map((w) => `${name}：${w}`));
  return subject;
}

export function extractGroups(rows: RawWenmoRow[]): WenmoMlkGroup[] {
  const config = rows.find((r) => r.cat1 !== undefined || r.ta === '65533');
  if (!config) return [];
  const groups: WenmoMlkGroup[] = [];
  for (let i = 1; i <= 15; i++) {
    const key = `cat${i}`;
    const label = str(config[key]).trim();
    if (label) groups.push({ key, label });
  }
  return groups;
}

function parsePlaintextRows(text: string): RawWenmoRow[] | null {
  const trimmed = text.trim();
  if (!trimmed.startsWith('[') && !trimmed.startsWith('{')) return null;
  try {
    const parsed = JSON.parse(trimmed) as unknown;
    if (Array.isArray(parsed)) return parsed as RawWenmoRow[];
    return null;
  } catch {
    return null;
  }
}

export function buildSubjectsFromRows(
  rows: RawWenmoRow[],
  fileName: string | undefined,
): { subjects: Subject[]; warnings: string[]; skippedRows: number; groups: WenmoMlkGroup[] } {
  const warnings: string[] = [];
  const subjects: Subject[] = [];
  const now = new Date().toISOString();
  let skippedRows = 0;

  for (const row of rows) {
    if (typeof row !== 'object' || row === null) {
      skippedRows++;
      continue;
    }
    if (!isWenmoCaseRow(row)) {
      skippedRows++;
      continue;
    }
    const ctx: MapRowContext = { fileName, now, warnings };
    const subject = mapRowToSubject(row, ctx);
    if (subject) subjects.push(subject);
    else skippedRows++;
  }

  return { subjects, warnings, skippedRows, groups: extractGroups(rows) };
}

/**
 * Map one raw Wenmo row to a Subject. Exposed so other importers that embed
 * the original Wenmo row (e.g. Taiyang `.tyzw` backups) can reuse the exact
 * same conversion when their own client could not place the birth.
 */
export function wenmoRowToSubject(
  row: RawWenmoRow,
  fileName?: string,
): { subject: Subject | null; warnings: string[] } {
  const warnings: string[] = [];
  const ctx: MapRowContext = { fileName, now: new Date().toISOString(), warnings };
  const subject = mapRowToSubject(row, ctx);
  return { subject, warnings };
}

/**
 * Parse a Wenmo .mlk byte buffer. Accepts plaintext JSON arrays too
 * (useful for tests and handcrafted fixtures).
 */
export async function parseWenmoMlkWithDeps(
  data: Uint8Array,
  deps: WenmoCryptoDeps,
  options: WenmoParseOptions = {},
): Promise<WenmoParseResult> {
  if (!isWenmoMlkBytes(data)) {
    throw new Error('不是有效的文墨天机 .mlk 文件');
  }

  const asUtf8 = new TextDecoder('utf-8', { fatal: false }).decode(data);
  const plainRows = parsePlaintextRows(asUtf8);
  if (plainRows) {
    const built = buildSubjectsFromRows(plainRows, options.fileName);
    return {
      subjects: built.subjects,
      warnings: built.warnings,
      structure: {
        fileSize: data.byteLength,
        rowCount: plainRows.length,
        subjectCount: built.subjects.length,
        skippedRows: built.skippedRows,
        mlkIndex: null,
        encrypted: false,
        plaintext: true,
        groups: built.groups,
      },
    };
  }

  try {
    const { jsonText, mlkIndex } = await decryptMlkPayloadWithDeps(data, deps);
    const parsed = JSON.parse(jsonText) as unknown;
    if (!Array.isArray(parsed)) {
      throw new Error('命例 JSON 不是数组');
    }
    const rows = parsed as RawWenmoRow[];
    const built = buildSubjectsFromRows(rows, options.fileName);

    if (built.subjects.length === 0) {
      built.warnings.push(
        built.skippedRows > 0
          ? `解密成功，共 ${rows.length} 行，但未识别到可转换的命例（已跳过 ${built.skippedRows} 行分组配置或缺少关键字段的行）。`
          : '解密成功，但命例库为空。',
      );
      return {
        subjects: [],
        warnings: built.warnings,
        structure: {
          fileSize: data.byteLength,
          rowCount: rows.length,
          subjectCount: 0,
          skippedRows: built.skippedRows,
          mlkIndex,
          encrypted: false,
          plaintext: false,
          groups: built.groups,
        },
        encryptedOnly: true,
      };
    }

    return {
      subjects: built.subjects,
      warnings: built.warnings,
      structure: {
        fileSize: data.byteLength,
        rowCount: rows.length,
        subjectCount: built.subjects.length,
        skippedRows: built.skippedRows,
        mlkIndex,
        encrypted: false,
        plaintext: false,
        groups: built.groups,
      },
    };
  } catch (err) {
    const message =
      err instanceof Error && err.message
        ? err.message
        : '文墨 .mlk 解密失败，可能来自不同版本客户端。';
    return {
      subjects: [],
      warnings: [message],
      structure: {
        fileSize: data.byteLength,
        rowCount: 0,
        subjectCount: 0,
        skippedRows: 0,
        mlkIndex: null,
        encrypted: true,
        plaintext: false,
        groups: [],
      },
      encryptedOnly: true,
    };
  }
}

export type { Casepack };
