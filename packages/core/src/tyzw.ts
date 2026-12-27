/**
 * Taiyang Ziwei (太阳紫微) `.tyzw` encrypted casebook backup parser.
 *
 * The format was reconstructed from the client's own backup module
 * (dialogs/backup-crypto.js) and verified against real exports:
 *
 *   line 1 : `TYZW-CASEBOOK/1`
 *   line 2 : base64( salt[16] || iv[12] || AES-256-GCM ciphertext || tag[16] )
 *   key    : PBKDF2-HMAC-SHA256(password.normalize('NFC'), salt, 600000, 32)
 *   AAD    : `TYZW-CASEBOOK/1` (UTF-8)
 *   plain  : UTF-8 JSON `{ version: 1, groups, cases, mine, auto, attachments? }`
 *
 * Crypto primitives are injected so the same parser runs in Node
 * (CLI/tests, `node:crypto`) and in the browser (Web Worker, SubtleCrypto).
 */

import {
  applyLunarToBirth,
  applySolarToBirth,
  DEFAULT_BIRTH_PROFILE,
  formatBirthSummary,
  getLunarLeapMonth,
  isValidSolarDate,
  pad2,
  timezoneLabelForOffset,
} from './birth.js';
import { normalizeRemark, wenmoRowToSubject, type RawWenmoRow } from './mlk.js';
import type {
  BirthProfile,
  ChartCategory,
  Gender,
  Subject,
  TyzwCryptoDeps,
  TyzwParseOptions,
  TyzwParseResult,
  TyzwStructure,
} from './types.js';

export const TYZW_HEADER_PREFIX = 'TYZW-CASEBOOK/';
export const TYZW_FORMAT_VERSION = 'TYZW-CASEBOOK/1';
export const TYZW_PBKDF2_ITERATIONS = 600_000;
export const TYZW_SALT_LENGTH = 16;
export const TYZW_IV_LENGTH = 12;
export const TYZW_TAG_LENGTH = 16;
export const TYZW_MAX_PLAIN_BYTES = 64 * 1024 * 1024;

const TYZW_HEADER_BYTES = TYZW_SALT_LENGTH + TYZW_IV_LENGTH;
const TYZW_MIN_PACKED_BYTES = TYZW_HEADER_BYTES + TYZW_TAG_LENGTH;
const TYZW_MAX_FILE_CHARS =
  TYZW_FORMAT_VERSION.length +
  5 +
  4 * Math.ceil((TYZW_MAX_PLAIN_BYTES + TYZW_MIN_PACKED_BYTES) / 3);

/**
 * Taiyang's case groups. Anything else is kept as a tag so custom group
 * names are not lost when mapped onto the single-value `ChartCategory`.
 */
export const TAIYANG_GROUP_TO_CATEGORY: Record<string, ChartCategory> = {
  家人: 'family',
  朋友: 'friend',
  同学: 'classmate',
  同事: 'colleague',
  客户: 'client',
  名人: 'celebrity',
  占卜: 'ziwei-divination',
  紫占: 'ziwei-divination',
  其他: 'other',
  学习: 'other',
};

const UTF8_ENCODER = new TextEncoder();
const UTF8_DECODER = new TextDecoder('utf-8');

const B64_LOOKUP = (() => {
  const table = new Int16Array(128).fill(-1);
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  for (let i = 0; i < alphabet.length; i++) table[alphabet.charCodeAt(i)] = i;
  return table;
})();

function str(v: unknown): string {
  if (typeof v === 'string') return v;
  if (typeof v === 'number' && Number.isFinite(v)) return String(v);
  return '';
}

function randomSubjectId(): string {
  const c = (globalThis as { crypto?: Crypto }).crypto;
  if (c && typeof c.randomUUID === 'function') {
    return `subj_${c.randomUUID().replace(/-/g, '').slice(0, 16)}`;
  }
  return `subj_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
}

function decodeStandardBase64(encoded: string, byteLength: number): Uint8Array {
  const out = new Uint8Array(byteLength);
  let o = 0;
  let buffer = 0;
  let bits = 0;
  for (let i = 0; i < encoded.length; i++) {
    const code = encoded.charCodeAt(i);
    if (code === 61) break; // '='
    const value = code < 128 ? B64_LOOKUP[code] : -1;
    if (value < 0) throw new Error('备份文件不完整或已损坏。');
    buffer = ((buffer << 6) | value) & 0xffff;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      if (o >= byteLength) throw new Error('备份文件不完整或已损坏。');
      out[o++] = (buffer >> bits) & 0xff;
      buffer &= (1 << bits) - 1;
    }
  }
  if (o !== byteLength) throw new Error('备份文件不完整或已损坏。');
  return out;
}

export interface TyzwContainer {
  header: string;
  formatVersion: number;
  salt: Uint8Array;
  iv: Uint8Array;
  /** ciphertext || 16-byte GCM tag */
  ciphertextAndTag: Uint8Array;
  /** decoded byte length of salt + iv + ciphertext + tag */
  packedBytes: number;
}

/** Cheap magic check for file pickers / CLI routing. */
export function isTyzwBytes(data: Uint8Array): boolean {
  const head = data.subarray(0, TYZW_FORMAT_VERSION.length + 4);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(head).startsWith(TYZW_HEADER_PREFIX);
  } catch {
    return false;
  }
}

export function isTyzwText(text: string): boolean {
  return text.replace(/^\uFEFF/, '').startsWith(TYZW_HEADER_PREFIX);
}

/** Split the text container into salt / iv / ciphertext+tag, mirroring the client's own checks. */
export function parseTyzwContainer(text: string): TyzwContainer {
  const clean = text.replace(/^\uFEFF/, '');
  const separator = clean.indexOf('\n');
  if (separator < 0) throw new Error('太阳紫微备份文件不完整或已损坏。');
  const header = clean.slice(0, separator).replace(/\r$/, '');
  if (!header.startsWith(TYZW_HEADER_PREFIX)) {
    throw new Error('不是太阳紫微加密命例备份（缺少 TYZW-CASEBOOK 标识）。');
  }
  if (header !== TYZW_FORMAT_VERSION) {
    throw new Error(
      `暂不支持太阳紫微备份版本「${header}」（当前支持 ${TYZW_FORMAT_VERSION}）。`,
    );
  }
  const encoded = clean.slice(separator + 1).replace(/\s+$/, '');
  if (
    clean.length > TYZW_MAX_FILE_CHARS ||
    !encoded.length ||
    encoded.length % 4 !== 0 ||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)
  ) {
    throw new Error('太阳紫微备份文件不完整或已损坏。');
  }
  const padding = encoded.endsWith('==') ? 2 : encoded.endsWith('=') ? 1 : 0;
  const length = (encoded.length / 4) * 3 - padding;
  if (length <= TYZW_MIN_PACKED_BYTES || length > TYZW_MAX_PLAIN_BYTES + TYZW_MIN_PACKED_BYTES) {
    throw new Error('太阳紫微备份文件大小无效。');
  }
  const bytes = decodeStandardBase64(encoded, length);
  return {
    header,
    formatVersion: 1,
    salt: bytes.slice(0, TYZW_SALT_LENGTH),
    iv: bytes.slice(TYZW_SALT_LENGTH, TYZW_SALT_LENGTH + TYZW_IV_LENGTH),
    ciphertextAndTag: bytes.slice(TYZW_HEADER_BYTES),
    packedBytes: length,
  };
}

/** Decrypt the container to the UTF-8 JSON text. Throws Chinese, user-facing errors. */
export async function decryptTyzwWithDeps(
  data: Uint8Array | string,
  password: string,
  deps: TyzwCryptoDeps,
): Promise<{ jsonText: string; container: TyzwContainer; fileSize: number }> {
  const text = typeof data === 'string' ? data : UTF8_DECODER.decode(data);
  const fileSize = typeof data === 'string' ? UTF8_ENCODER.encode(text).byteLength : data.byteLength;
  const container = parseTyzwContainer(text);
  if (typeof password !== 'string' || password.length === 0) {
    throw new Error('请输入太阳紫微备份口令。');
  }
  const passwordBytes = UTF8_ENCODER.encode(password.normalize('NFC'));
  const key = await deps.pbkdf2Sha256(
    passwordBytes,
    container.salt,
    TYZW_PBKDF2_ITERATIONS,
    32,
  );
  let plain: Uint8Array;
  try {
    plain = await deps.aesGcmDecrypt(
      key,
      container.iv,
      container.ciphertextAndTag,
      UTF8_ENCODER.encode(container.header),
    );
  } catch {
    throw new Error('备份口令不正确，或太阳紫微备份文件已损坏。');
  }
  let jsonText: string;
  try {
    jsonText = new TextDecoder('utf-8', { fatal: true }).decode(plain);
  } catch {
    throw new Error('太阳紫微备份内的命例资料格式无效。');
  }
  return { jsonText, container, fileSize };
}

/** Timezone offset (hours) → IANA label used by BirthProfile. */
function timezoneLabel(offset: number, warnings: string[]): string {
  const label = timezoneLabelForOffset(offset);
  if (label) return label;
  warnings.push(`时区 UTC${offset >= 0 ? '+' : ''}${offset} 暂未精确映射，已按 Asia/Shanghai 保存。`);
  return 'Asia/Shanghai';
}

/** Parse `YYYY-M-D` or `YYYY-MM-DD` into a zero-padded `YYYY-MM-DD`, or null. */
function normalizeSolarDate(date: string): string | null {
  const m = date.trim().match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (!isValidSolarDate(year, month, day)) return null;
  return `${year}-${pad2(month)}-${pad2(day)}`;
}

/** Present, non-blank scalar (null / undefined / '' must not coerce to 0). */
function isPresentScalar(value: unknown): boolean {
  if (value === null || value === undefined) return false;
  if (typeof value === 'string') return value.trim().length > 0;
  return typeof value === 'number' ? Number.isFinite(value) : true;
}

function parseClockTime(time: string): { hour: number; minute: number } | null {
  const m = time.trim().match(/^([01]\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?$/);
  if (!m) return null;
  return { hour: Number(m[1]), minute: Number(m[2]) };
}

interface TyzwZiweiInput {
  mode?: unknown;
  date?: unknown;
  birth?: { year?: unknown; month?: unknown; day?: unknown } | null;
  leap?: unknown;
  cycleYear?: unknown;
}

interface TyzwAttachment {
  id?: unknown;
  values?: Record<string, unknown> | null;
}

interface PendingBirthStats {
  recoveredFromArchive: number;
  unresolvedBirthCount: number;
}

/**
 * Drop a note whose only content is the auto-generated context heading
 * (`〔2026/12/27 17:16:12 · 三合 · 本命〕`), so empty notes stay empty.
 */
function meaningfulNote(note: string): string {
  const trimmed = note.trim();
  if (!trimmed) return '';
  const stripped = trimmed.replace(/^〔[^〕\n]*〕\s*/u, '').trim();
  return stripped ? trimmed : '';
}

function mapTyzwCase(
  record: Record<string, unknown>,
  ctx: {
    fileName?: string;
    now: string;
    attachmentMap: Map<string, TyzwAttachment>;
    warnings: string[];
    stats: PendingBirthStats;
  },
): Subject | null {
  const name = str(record.name).trim();
  if (!name) return null;

  const warnings: string[] = [];
  const gender: Gender = record.gender === '女' ? 'female' : 'male';
  const group = str(record.group).trim();
  const category: ChartCategory = TAIYANG_GROUP_TO_CATEGORY[group] ?? 'other';
  const tags: string[] = [];
  if (group && !(group in TAIYANG_GROUP_TO_CATEGORY)) {
    tags.push(group);
    warnings.push(`自定义分组「${group}」不在随缘测分类中，已归入「其他」并保留为标签。`);
  }
  const remark = normalizeRemark(str(record.note));

  let birth: BirthProfile = {
    ...DEFAULT_BIRTH_PROFILE,
    subjectName: name,
    gender,
    note: remark,
    latitude: undefined,
    longitude: undefined,
    locationLabel: '',
  };

  if (isPresentScalar(record.timezone)) {
    const tz = Number(record.timezone);
    if (Number.isFinite(tz) && tz >= -12 && tz <= 14) {
      birth.timezone = timezoneLabel(tz, warnings);
    } else {
      warnings.push(`时区「${str(record.timezone)}」无法识别，已按 Asia/Shanghai 保存。`);
    }
  } else {
    warnings.push('时区缺失或无效，已按 Asia/Shanghai 保存。');
  }

  const hasLonInput = isPresentScalar(record.longitude);
  const lonRaw = Number(record.longitude);
  const hasLon = hasLonInput && Number.isFinite(lonRaw) && Math.abs(lonRaw) <= 180;
  if (hasLon) {
    birth.longitude = lonRaw;
    birth.useSolarTime = record.trueSolar === true;
  } else if (hasLonInput) {
    warnings.push(`经度「${str(record.longitude)}」无法识别，已忽略。`);
  } else if (record.trueSolar === true) {
    warnings.push('启用了真太阳时但缺少有效经度，已关闭真太阳时校正。');
  }
  if (record.dst === true) {
    warnings.push(
      '该命例在太阳紫微中启用了夏令时校正（dst=true）；随缘测出生档案不含夏令时字段，请按需在排盘端核对。',
    );
  }

  const dateText = str(record.date).trim();
  const clockText = str(record.time).trim();
  const solarDateKey = normalizeSolarDate(dateText);
  const solarParts = solarDateKey
    ? {
        year: Number(solarDateKey.slice(0, 4)),
        month: Number(solarDateKey.slice(5, 7)),
        day: Number(solarDateKey.slice(8, 10)),
      }
    : null;
  const clock = parseClockTime(clockText);
  const unknownTime = record.unknownTime === true;
  const hourOnly = record.wenmoHourOnly === true;
  const pendingLabel =
    str(record.wenmoPendingBirth).trim() ||
    [dateText, clockText].filter(Boolean).join(' ') ||
    '无出生日期与时间';

  let resolved = false;
  let needsReview = false;

  if (!unknownTime && solarParts && solarDateKey && clock) {
    const ziwei =
      record.ziweiInput && typeof record.ziweiInput === 'object' && !Array.isArray(record.ziweiInput)
        ? (record.ziweiInput as TyzwZiweiInput)
        : null;
    const ziweiBirth = ziwei && ziwei.birth && typeof ziwei.birth === 'object' ? ziwei.birth : null;
    const lunarYear = Number(ziweiBirth?.year);
    const lunarMonth = Number(ziweiBirth?.month);
    const lunarDay = Number(ziweiBirth?.day);
    const ziweiDateKey = ziwei ? normalizeSolarDate(str(ziwei.date)) : null;
    const lunarInputUsable =
      ziwei !== null &&
      ziweiBirth !== null &&
      ziwei.mode === 'lunar' &&
      ziweiDateKey !== null &&
      ziweiDateKey === solarDateKey &&
      ziwei.cycleYear !== true &&
      Number.isInteger(lunarYear) &&
      Number.isInteger(lunarMonth) &&
      Number.isInteger(lunarDay);

    if (lunarInputUsable && ziweiBirth) {
      const applied = applyLunarToBirth(birth, {
        year: lunarYear,
        month: lunarMonth,
        day: lunarDay,
        isLeapMonth: ziwei?.leap === true,
        hour: clock.hour,
        minute: clock.minute,
      });
      if (applied.ok && applied.birth.solarDate === solarDateKey) {
        birth = applied.birth;
        resolved = true;
        // Newer backups store an explicit boolean `leap`; older ones may omit it.
        // Only when the flag is missing and the month repeats in that lunar year
        // is the month ambiguous — same info-only warning as the .mlk parser.
        if (ziwei && typeof ziwei.leap !== 'boolean') {
          const leapMonth = getLunarLeapMonth(lunarYear);
          if (leapMonth > 0 && leapMonth === lunarMonth) {
            warnings.push(
              `农历 ${lunarYear} 年有闰${lunarMonth}月，太阳紫微备份未记录闰月标记；本条按普通${lunarMonth}月换算为公历 ${solarDateKey}，若实为闰月请在排盘设置里处理或改用公历录入。`,
            );
          }
        }
      } else {
        warnings.push(
          `太阳紫微的农历输入（${lunarYear}年${ziwei?.leap === true ? '闰' : ''}${lunarMonth}月${lunarDay}日）与保存的公历日期 ${solarDateKey} 不一致，已按公历日期读取，请核对。`,
        );
      }
    } else if (ziwei && ziwei.mode === 'lunar') {
      warnings.push(`太阳紫微保存的农历输入不完整或与公历日期 ${solarDateKey} 不对应，已按公历日期读取，请核对。`);
    }
    if (!resolved) {
      birth = applySolarToBirth(birth, {
        year: solarParts.year,
        month: solarParts.month,
        day: solarParts.day,
        hour: clock.hour,
        minute: clock.minute,
      });
      resolved = true;
    }
    if (hourOnly) {
      warnings.push(
        `原文墨记录仅精确到时辰，太阳紫微按 ${pad2(clock.hour)}:${pad2(clock.minute)}（时辰中点）保存；随缘测排盘时按出生时间所落时辰计算。`,
      );
    }
  } else if (!unknownTime && solarParts && !clock) {
    warnings.push(`出生日期为 ${solarDateKey}，但缺少出生时刻，待核验。`);
  }

  // Taiyang refuses birthdays outside 1900–2100 (e.g. 1867/1887/1893) and keeps
  // no date/time for them. The backup still carries the original Wenmo row
  // (`wenmoArchive`), so the birth can be recovered deterministically.
  let recoveredBirth: BirthProfile | null = null;
  if (!resolved) {
    const archive = record.wenmoArchive;
    if (archive && typeof archive === 'object' && !Array.isArray(archive)) {
      const inner = wenmoRowToSubject(archive as RawWenmoRow, ctx.fileName);
      if (inner.subject && !inner.subject.needsReview) {
        recoveredBirth = {
          ...inner.subject.birth,
          subjectName: name,
          gender,
          note: remark,
          timezone: birth.timezone,
          ...(hasLon ? { longitude: lonRaw, useSolarTime: record.trueSolar === true } : {}),
        };
        warnings.push(...(inner.subject.source.warnings ?? []));
        warnings.push(
          `太阳紫微未识别该条生辰（${pendingLabel}），已按备份中保留的文墨原始字段恢复为 ${formatBirthSummary(recoveredBirth)}。`,
        );
        birth = recoveredBirth;
        resolved = true;
        ctx.stats.recoveredFromArchive++;
      }
    }
  }

  if (!resolved) {
    needsReview = true;
    ctx.stats.unresolvedBirthCount++;
    if (solarParts && !clock) {
      warnings.push(`太阳紫微未保存该条的出生时刻（${pendingLabel}），待核验。`);
    } else {
      warnings.push(`太阳紫微未保存该条的出生日期与时间（${pendingLabel}），且备份中没有可恢复的文墨原始字段，待核验。`);
    }
  }

  const birthSummary = resolved
    ? formatBirthSummary(birth)
    : solarParts && solarDateKey && !clock
      ? `时辰未知（公历 ${solarDateKey}）`
      : `生辰待核验（${pendingLabel}）`;

  birth.subjectName = name;
  birth.gender = gender;
  birth.note = remark;

  // Attachments: notes + ink/annotations pinned to this case id.
  const id = str(record.id).trim();
  const attachment = id ? ctx.attachmentMap.get(id) : undefined;
  let sharedNote = '';
  let extras: Record<string, unknown> | undefined;
  if (attachment && attachment.values && typeof attachment.values === 'object') {
    if (typeof attachment.values.note === 'string') {
      sharedNote = meaningfulNote(attachment.values.note);
    }
    extras = { attachment };
  }

  const subject: Subject = {
    id: randomSubjectId(),
    name,
    gender,
    category,
    tags,
    remark,
    notes: { shared: sharedNote },
    birth,
    birthSummary,
    needsReview,
    source: {
      format: 'taiyang-tyzw',
      fileName: ctx.fileName,
      raw: { ...record },
      warnings,
      ...(extras ? { extras } : {}),
    },
    createdAt: ctx.now,
    updatedAt: ctx.now,
  };
  ctx.warnings.push(...warnings.map((w) => `${name}：${w}`));
  return subject;
}

export interface TyzwPayloadBuildResult {
  subjects: Subject[];
  warnings: string[];
  structure: Omit<TyzwStructure, 'fileSize' | 'formatVersion' | 'subjectCount'>;
}

/**
 * Map the decrypted backup payload (`{version, groups, cases, mine, auto, attachments}`)
 * to Subjects. Exported separately so tests can exercise the mapping without crypto.
 */
export function buildSubjectsFromTyzwPayload(
  payload: unknown,
  options: TyzwParseOptions = {},
): TyzwPayloadBuildResult {
  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) {
    throw new Error('太阳紫微命例备份数据格式无效。');
  }
  const obj = payload as Record<string, unknown>;
  if (obj.version !== 1) {
    throw new Error(
      `太阳紫微命例备份数据版本 ${String(obj.version ?? '缺失')} 不受支持（当前支持 version 1）。`,
    );
  }
  if (!Array.isArray(obj.cases)) {
    throw new Error('太阳紫微命例备份缺少命例列表。');
  }
  const groups = Array.isArray(obj.groups)
    ? obj.groups.filter((g): g is string => typeof g === 'string')
    : [];

  const attachmentMap = new Map<string, TyzwAttachment>();
  let attachmentCount = 0;
  if (Array.isArray(obj.attachments)) {
    attachmentCount = obj.attachments.length;
    for (const item of obj.attachments) {
      if (item && typeof item === 'object') {
        const att = item as TyzwAttachment;
        const id = str(att.id).trim();
        if (id && att.values && typeof att.values === 'object') attachmentMap.set(id, att);
      }
    }
  }

  const warnings: string[] = [];
  const subjects: Subject[] = [];
  const now = options.now ?? new Date().toISOString();
  const stats: PendingBirthStats = { recoveredFromArchive: 0, unresolvedBirthCount: 0 };
  let skippedCases = 0;

  const rawCases: Array<{ record: unknown; label: string }> = obj.cases.map((record, index) => ({
    record,
    label: `第 ${index + 1} 条命例`,
  }));
  const hasMine = Boolean(obj.mine) && typeof obj.mine === 'object' && !Array.isArray(obj.mine);
  if (hasMine) {
    rawCases.push({ record: obj.mine, label: '「我的命盘」（mine）' });
  }

  const ctx = {
    fileName: options.fileName,
    now,
    attachmentMap,
    warnings,
    stats,
  };

  for (const { record, label } of rawCases) {
    if (!record || typeof record !== 'object' || Array.isArray(record)) {
      skippedCases++;
      warnings.push(`${label}不是有效对象，已跳过。`);
      continue;
    }
    const typed = record as Record<string, unknown>;
    const isMine = hasMine && obj.mine === record;
    const subject = mapTyzwCase(typed, ctx);
    if (!subject) {
      skippedCases++;
      warnings.push(`${label}缺少姓名，已跳过。`);
      continue;
    }
    if (isMine) {
      subject.tags = [...new Set([...subject.tags, '本人'])];
    }
    subjects.push(subject);
  }

  const caseCount = obj.cases.length + (hasMine ? 1 : 0);
  return {
    subjects,
    warnings,
    structure: {
      caseCount,
      skippedCases,
      attachmentCount,
      groups,
      recoveredFromArchive: stats.recoveredFromArchive,
      unresolvedBirthCount: stats.unresolvedBirthCount,
    },
  };
}

/**
 * Parse a `.tyzw` buffer with the given backup password.
 * Resolves to a subject list; rejects with Chinese, user-facing errors.
 */
export async function parseTyzwWithDeps(
  data: Uint8Array | string,
  password: string,
  deps: TyzwCryptoDeps,
  options: TyzwParseOptions = {},
): Promise<TyzwParseResult> {
  const { jsonText, container, fileSize } = await decryptTyzwWithDeps(data, password, deps);
  let payload: unknown;
  try {
    payload = JSON.parse(jsonText);
  } catch {
    throw new Error('太阳紫微备份内的命例资料不是有效 JSON。');
  }
  const built = buildSubjectsFromTyzwPayload(payload, options);
  return {
    subjects: built.subjects,
    warnings: built.warnings,
    structure: {
      ...built.structure,
      fileSize,
      formatVersion: container.header,
      subjectCount: built.subjects.length,
    },
  };
}
