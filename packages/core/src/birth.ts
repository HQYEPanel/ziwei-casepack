/**
 * Birth profile helpers — field-compatible with the host app's
 * `ZiweiBirthFormState`. All calendar math uses lunar-javascript (MIT).
 */

import { Lunar, LunarYear, Solar } from 'lunar-javascript';
import type {
  BirthProfile,
  CalendarMode,
  Gender,
  LunarYearMode,
} from './types.js';

export const MIN_BIRTH_YEAR = 1000;
export const MAX_BIRTH_YEAR = 2100;

export const SHI_CHEN = [
  { index: 0, name: '子时', hour: 0 },
  { index: 1, name: '丑时', hour: 2 },
  { index: 2, name: '寅时', hour: 4 },
  { index: 3, name: '卯时', hour: 6 },
  { index: 4, name: '辰时', hour: 8 },
  { index: 5, name: '巳时', hour: 10 },
  { index: 6, name: '午时', hour: 12 },
  { index: 7, name: '未时', hour: 14 },
  { index: 8, name: '申时', hour: 16 },
  { index: 9, name: '酉时', hour: 18 },
  { index: 10, name: '戌时', hour: 20 },
  { index: 11, name: '亥时', hour: 22 },
] as const;

export const DEFAULT_BIRTH_PROFILE: BirthProfile = {
  subjectName: '',
  gender: 'male',
  calendarMode: 'solar',
  solarDate: '1990-05-15',
  solarHour: 12,
  solarMinute: 0,
  lunarYearMode: 'ad',
  lunarYear: 1990,
  lunarYearGanZhi: '庚午',
  lunarMonth: 4,
  lunarDay: 21,
  isLeapMonth: false,
  shiChenIndex: 6,
  baziYear: '庚午',
  baziMonth: '辛巳',
  baziDay: '庚辰',
  baziHour: '壬午',
  baziCandidateIndex: 0,
  longitude: 116.4074,
  latitude: 39.9042,
  timezone: 'Asia/Shanghai',
  useSolarTime: false,
  locationLabel: '北京市·东城区',
  note: '',
};

const CALENDAR_MODES = new Set<string>(['solar', 'lunar', 'bazi']);
const GENDERS = new Set<string>(['male', 'female']);
const LUNAR_YEAR_MODES = new Set<string>(['ad', 'ganzhi']);
const GANZHI_RE = /^[甲乙丙丁戊己庚辛壬癸][子丑寅卯辰巳午未申酉戌亥]$/;

export function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

export function hourToShiChenIndex(hour: number): number {
  if (hour === 23 || hour === 0) return 0;
  return Math.min(11, Math.max(0, Math.floor((hour + 1) / 2)));
}

export function shiChenIndexToHour(index: number): number {
  return SHI_CHEN[clampInt(index, 0, 11, 6)].hour;
}

/** 地支 → 时辰序号（0=子 … 11=亥） */
export function branchToShiChenIndex(branch: string): number | null {
  const idx = '子丑寅卯辰巳午未申酉戌亥'.indexOf(branch);
  return idx >= 0 ? idx : null;
}

export function normalizeBirthProfile(partial: unknown): BirthProfile {
  const p =
    typeof partial === 'object' && partial !== null
      ? (partial as Partial<BirthProfile>)
      : {};

  const merged: BirthProfile = {
    ...DEFAULT_BIRTH_PROFILE,
    ...p,
    subjectName: typeof p.subjectName === 'string' ? p.subjectName.slice(0, 20) : '',
    note: typeof p.note === 'string' ? p.note.slice(0, 2000) : '',
    gender: GENDERS.has(String(p.gender)) ? (p.gender as Gender) : DEFAULT_BIRTH_PROFILE.gender,
    calendarMode: CALENDAR_MODES.has(String(p.calendarMode))
      ? (p.calendarMode as CalendarMode)
      : DEFAULT_BIRTH_PROFILE.calendarMode,
    lunarYearMode: LUNAR_YEAR_MODES.has(String(p.lunarYearMode))
      ? (p.lunarYearMode as LunarYearMode)
      : DEFAULT_BIRTH_PROFILE.lunarYearMode,
    solarDate:
      typeof p.solarDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(p.solarDate)
        ? p.solarDate
        : DEFAULT_BIRTH_PROFILE.solarDate,
    solarHour: clampInt(p.solarHour, 0, 23, DEFAULT_BIRTH_PROFILE.solarHour),
    solarMinute: clampInt(p.solarMinute, 0, 59, DEFAULT_BIRTH_PROFILE.solarMinute),
    lunarYear: clampInt(p.lunarYear, MIN_BIRTH_YEAR, MAX_BIRTH_YEAR, DEFAULT_BIRTH_PROFILE.lunarYear),
    lunarMonth: clampInt(p.lunarMonth, 1, 12, DEFAULT_BIRTH_PROFILE.lunarMonth),
    lunarDay: clampInt(p.lunarDay, 1, 30, DEFAULT_BIRTH_PROFILE.lunarDay),
    shiChenIndex: clampInt(p.shiChenIndex, 0, 11, DEFAULT_BIRTH_PROFILE.shiChenIndex),
    baziCandidateIndex: clampInt(p.baziCandidateIndex, 0, 99, 0),
    isLeapMonth: Boolean(p.isLeapMonth),
    useSolarTime: Boolean(p.useSolarTime),
    timezone:
      typeof p.timezone === 'string' && p.timezone.trim()
        ? p.timezone.trim().slice(0, 64)
        : DEFAULT_BIRTH_PROFILE.timezone,
  };

  if (typeof p.longitude === 'number' && Number.isFinite(p.longitude)) {
    merged.longitude = Math.min(180, Math.max(-180, p.longitude));
  }
  if (typeof p.latitude === 'number' && Number.isFinite(p.latitude)) {
    merged.latitude = Math.min(90, Math.max(-90, p.latitude));
  } else {
    merged.latitude = undefined;
  }
  if (merged.useSolarTime && !Number.isFinite(merged.longitude)) {
    merged.useSolarTime = false;
  }

  const gz = (v: unknown, fallback: string) =>
    typeof v === 'string' && GANZHI_RE.test(v.slice(0, 2)) ? v.slice(0, 2) : fallback;
  merged.lunarYearGanZhi = gz(p.lunarYearGanZhi, merged.lunarYearGanZhi);
  merged.baziYear = gz(p.baziYear, merged.baziYear);
  merged.baziMonth = gz(p.baziMonth, merged.baziMonth);
  merged.baziDay = gz(p.baziDay, merged.baziDay);
  merged.baziHour = gz(p.baziHour, merged.baziHour);

  return merged;
}

interface SolarDerived {
  lunarYear: number;
  lunarYearGanZhi: string;
  lunarMonth: number;
  lunarDay: number;
  isLeapMonth: boolean;
  baziYear: string;
  baziMonth: string;
  baziDay: string;
  baziHour: string;
}

function deriveFromSolar(solar: any): SolarDerived | null {
  try {
    const lunar = solar.getLunar();
    const eight = lunar.getEightChar();
    return {
      lunarYear: lunar.getYear(),
      lunarYearGanZhi: String(lunar.getYearInGanZhi()),
      lunarMonth: Math.abs(lunar.getMonth()),
      lunarDay: lunar.getDay(),
      isLeapMonth: lunar.getMonth() < 0,
      baziYear: String(eight.getYear()),
      baziMonth: String(eight.getMonth()),
      baziDay: String(eight.getDay()),
      baziHour: String(eight.getTime()),
    };
  } catch {
    return null;
  }
}

/**
 * True only for a real calendar day (rejects e.g. 1995-02-30, 2025-04-31)
 * within the supported birth-year window. lunar-javascript throws on
 * impossible solar dates, so callers validate before applying.
 */
export function isValidSolarDate(year: number, month: number, day: number): boolean {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return false;
  if (year < MIN_BIRTH_YEAR || year > MAX_BIRTH_YEAR) return false;
  if (month < 1 || month > 12 || day < 1) return false;
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  const daysInMonth = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return day <= daysInMonth[month - 1];
}

function solarFromDate(date: string): { y: number; m: number; d: number } | null {
  const m = date.trim().match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (!isValidSolarDate(y, mo, d)) return null;
  return { y, m: mo, d };
}

/**
 * Fill lunar date + four pillars from a solar birth profile.
 * Returns a new profile; never mutates the input.
 */
export function enrichBirthFromSolar(birth: BirthProfile): BirthProfile {
  const parts = solarFromDate(birth.solarDate);
  if (!parts) return { ...birth };
  try {
    const solar = Solar.fromYmdHms(
      parts.y,
      parts.m,
      parts.d,
      birth.solarHour,
      birth.solarMinute,
      0,
    );
    const d = deriveFromSolar(solar);
    if (!d) return { ...birth };
    return {
      ...birth,
      lunarYear: d.lunarYear,
      lunarYearGanZhi: d.lunarYearGanZhi,
      lunarMonth: d.lunarMonth,
      lunarDay: d.lunarDay,
      isLeapMonth: d.isLeapMonth,
      shiChenIndex: hourToShiChenIndex(birth.solarHour),
      baziYear: d.baziYear,
      baziMonth: d.baziMonth,
      baziDay: d.baziDay,
      baziHour: d.baziHour,
    };
  } catch {
    return { ...birth };
  }
}

/** Apply a solar date/time to a profile: sets solar fields + derived lunar/four pillars. */
export function applySolarToBirth(
  birth: BirthProfile,
  when: { year: number; month: number; day: number; hour: number; minute: number },
): BirthProfile {
  const next: BirthProfile = {
    ...birth,
    calendarMode: 'solar',
    solarDate: `${when.year}-${pad2(when.month)}-${pad2(when.day)}`,
    solarHour: when.hour,
    solarMinute: when.minute,
    shiChenIndex: hourToShiChenIndex(when.hour),
    baziCandidateIndex: 0,
  };
  return enrichBirthFromSolar(next);
}

export interface LunarWhen {
  year: number;
  month: number;
  day: number;
  isLeapMonth: boolean;
  hour: number;
  minute: number;
}

/**
 * Apply a lunar date/time: converts to solar via lunar-javascript and fills
 * both lunar fields and four pillars.
 */
export function applyLunarToBirth(
  birth: BirthProfile,
  when: LunarWhen,
): { birth: BirthProfile; ok: boolean } {
  const year = when.year;
  if (year < MIN_BIRTH_YEAR || year > MAX_BIRTH_YEAR) return { birth: { ...birth }, ok: false };
  const monthArg = when.isLeapMonth ? -when.month : when.month;
  try {
    const lunar = Lunar.fromYmdHms(year, monthArg, when.day, when.hour, when.minute, 0);
    const solar = lunar.getSolar();
    const sy = Number(solar.getYear());
    const sm = Number(solar.getMonth());
    const sd = Number(solar.getDay());
    if (!Number.isFinite(sy) || !Number.isFinite(sm) || !Number.isFinite(sd)) {
      return { birth: { ...birth }, ok: false };
    }
    const derived = deriveFromSolar(
      Solar.fromYmdHms(sy, sm, sd, when.hour, when.minute, 0),
    );
    const next: BirthProfile = {
      ...birth,
      calendarMode: 'lunar',
      solarDate: `${sy}-${pad2(sm)}-${pad2(sd)}`,
      solarHour: when.hour,
      solarMinute: when.minute,
      shiChenIndex: hourToShiChenIndex(when.hour),
      lunarYearMode: 'ad',
      lunarYear: year,
      lunarYearGanZhi: String(lunar.getYearInGanZhi()),
      lunarMonth: when.month,
      lunarDay: when.day,
      isLeapMonth: when.isLeapMonth,
      baziCandidateIndex: 0,
      baziYear: derived?.baziYear ?? birth.baziYear,
      baziMonth: derived?.baziMonth ?? birth.baziMonth,
      baziDay: derived?.baziDay ?? birth.baziDay,
      baziHour: derived?.baziHour ?? birth.baziHour,
    };
    return { birth: next, ok: true };
  } catch {
    return { birth: { ...birth }, ok: false };
  }
}

/**
 * Leap month of a lunar year: 0 = none, 1..12 = which month repeats.
 * Wenmo's .mlk export does not keep the leap marker on ct=2 lunar rows
 * (a 闰六月 row and a 六月 row both export as "YYYY-6-D H"), so the parser
 * needs this table to warn when the month could be ambiguous.
 */
/**
 * Map a UTC offset in hours (e.g. 8, 5.5, -5) to a common IANA zone label.
 * Used by both the .mlk (`tz` column) and .tyzw (`timezone` field) parsers.
 * Returns null when the offset has no curated mapping (callers warn + fall back).
 */
export function timezoneLabelForOffset(offset: number): string | null {
  if (!Number.isFinite(offset)) return null;
  const known: Array<[number, string]> = [
    [-11, 'Pacific/Pago_Pago'],
    [-10, 'Pacific/Honolulu'],
    [-9, 'America/Anchorage'],
    [-8, 'America/Los_Angeles'],
    [-7, 'America/Denver'],
    [-6, 'America/Chicago'],
    [-5, 'America/New_York'],
    [-4, 'America/Halifax'],
    [-3, 'America/Sao_Paulo'],
    [-1, 'Atlantic/Azores'],
    [0, 'UTC'],
    [1, 'Europe/Paris'],
    [2, 'Europe/Athens'],
    [3, 'Europe/Moscow'],
    [3.5, 'Asia/Tehran'],
    [4, 'Asia/Dubai'],
    [4.5, 'Asia/Kabul'],
    [5, 'Asia/Karachi'],
    [5.5, 'Asia/Kolkata'],
    [5.75, 'Asia/Kathmandu'],
    [6, 'Asia/Dhaka'],
    [6.5, 'Asia/Yangon'],
    [7, 'Asia/Bangkok'],
    [8, 'Asia/Shanghai'],
    [9, 'Asia/Tokyo'],
    [9.5, 'Australia/Darwin'],
    [10, 'Australia/Sydney'],
    [11, 'Pacific/Noumea'],
    [12, 'Pacific/Auckland'],
    [13, 'Pacific/Tongatapu'],
    [14, 'Pacific/Kiritimati'],
  ];
  for (const [hours, name] of known) {
    if (Math.abs(offset - hours) < 0.01) return name;
  }
  return null;
}

export function getLunarLeapMonth(year: number): number {
  try {
    const leap = Number(LunarYear.fromYear(year).getLeapMonth());
    return Number.isFinite(leap) ? leap : 0;
  } catch {
    return 0;
  }
}

export interface BaziPillars {
  year: string;
  month: string;
  day: string;
  hour: string;
}

export interface BaziResolveOptions {
  /** Lower bound year passed to lunar-javascript (default 1900). Candidates are generated from here up to the current year. */
  baseYear?: number;
  /** Pick a specific candidate by index; by default the most recent candidate is used. */
  candidateIndex?: number;
}

/**
 * Resolve four pillars to all matching solar dates (usually two, 60 years
 * apart). Exposed so UIs can let the user choose when ambiguous.
 */
export function findBaziCandidates(pillars: BaziPillars, baseYear = 1900): any[] {
  try {
    const raw = Solar.fromBaZi(
      pillars.year,
      pillars.month,
      pillars.day,
      pillars.hour,
      2,
      baseYear,
    );
    return Array.isArray(raw) ? raw : raw ? [raw] : [];
  } catch {
    return [];
  }
}

/**
 * Apply four pillars: resolves candidate solar dates via Solar.fromBaZi and
 * fills lunar fields from the chosen candidate. Because four pillars repeat
 * every 60 years a chart is usually ambiguous, so we take the most recent
 * candidate (closest to the present) and report `candidateCount` + the chosen
 * index so callers can flag it or ask the user.
 */
export function applyBaziToBirth(
  birth: BirthProfile,
  pillars: BaziPillars,
  options: BaziResolveOptions = {},
): { birth: BirthProfile; ok: boolean; candidateCount: number; candidateIndex: number } {
  try {
    const candidates = findBaziCandidates(pillars, options.baseYear ?? 1900);
    if (!candidates.length) {
      return { birth: { ...birth }, ok: false, candidateCount: 0, candidateIndex: 0 };
    }
    const index =
      options.candidateIndex !== undefined
        ? clampInt(options.candidateIndex, 0, candidates.length - 1, candidates.length - 1)
        : candidates.length - 1;
    const pick = candidates[index];
    const sy = Number(pick.getYear());
    const sm = Number(pick.getMonth());
    const sd = Number(pick.getDay());
    const shichenIdx = branchToShiChenIndex(pillars.hour.charAt(1)) ?? birth.shiChenIndex;
    const hour = shiChenIndexToHour(shichenIdx);
    const derived = deriveFromSolar(Solar.fromYmdHms(sy, sm, sd, hour, 0, 0));
    const next: BirthProfile = {
      ...birth,
      calendarMode: 'bazi',
      solarDate: `${sy}-${pad2(sm)}-${pad2(sd)}`,
      solarHour: hour,
      solarMinute: 0,
      shiChenIndex: shichenIdx,
      baziYear: pillars.year,
      baziMonth: pillars.month,
      baziDay: pillars.day,
      baziHour: pillars.hour,
      baziCandidateIndex: index,
      lunarYearMode: 'ad',
      lunarYear: derived?.lunarYear ?? birth.lunarYear,
      lunarYearGanZhi: derived?.lunarYearGanZhi ?? birth.lunarYearGanZhi,
      lunarMonth: derived?.lunarMonth ?? birth.lunarMonth,
      lunarDay: derived?.lunarDay ?? birth.lunarDay,
      isLeapMonth: derived?.isLeapMonth ?? birth.isLeapMonth,
    };
    return { birth: next, ok: true, candidateCount: candidates.length, candidateIndex: index };
  } catch {
    return { birth: { ...birth }, ok: false, candidateCount: 0, candidateIndex: 0 };
  }
}

/** Human-readable one-line birth summary (used for duplicate checks & display). */
export function formatBirthSummary(birth: BirthProfile): string {
  const shichen = SHI_CHEN[clampInt(birth.shiChenIndex, 0, 11, 6)].name;
  if (birth.calendarMode === 'lunar') {
    const leap = birth.isLeapMonth ? '闰' : '';
    return `${birth.lunarYear}年 ${leap}${birth.lunarMonth}月${birth.lunarDay}日 ${shichen}`;
  }
  if (birth.calendarMode === 'bazi') {
    return `${birth.baziYear} ${birth.baziMonth} ${birth.baziDay} ${birth.baziHour}`;
  }
  const m = birth.solarDate.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (!m) return '生辰未知';
  return `${m[1]}年${Number(m[2])}月${Number(m[3])}日 ${pad2(birth.solarHour)}:${pad2(birth.solarMinute)}（${shichen}）`;
}
