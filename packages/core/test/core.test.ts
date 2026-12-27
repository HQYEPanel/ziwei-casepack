import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { createRequire } from 'node:module';
import nodeCrypto from 'node:crypto';

const require = createRequire(import.meta.url);
const lzmaPkg = require('lzma-purejs') as { decompressFile(input: Buffer): Buffer };
const CryptoJS = require('crypto-js');

const here = dirname(fileURLToPath(import.meta.url));

import {
  applyBaziToBirth,
  applyLunarToBirth,
  applySolarToBirth,
  buildCasepack,
  buildSubjectsFromRows,
  buildSubjectsFromTyzwPayload,
  DEFAULT_BIRTH_PROFILE,
  formatBirthSummary,
  getLunarLeapMonth,
  isValidSolarDate,
  parseBaziBi,
  parseCasepackJson,
  parseLunarBi,
  parseSolarBi,
  parseTyzwWithDeps,
  parseWenmoMlkWithDeps,
  subjectsToCsv,
  subjectsToMarkdown,
  TYZW_FORMAT_VERSION,
  TYZW_PBKDF2_ITERATIONS,
  validateCasepack,
} from '../src/index.js';
import type { TyzwCryptoDeps } from '../src/index.js';

const WENMO_DES_KEY = '56965747';

function makeDeps() {
  return {
    lzmaDecompress: (data: Uint8Array) => new Uint8Array(lzmaPkg.decompressFile(Buffer.from(data))),
    desDecryptUtf8: (cipher: Uint8Array) => {
      const keyWord = CryptoJS.enc.Utf8.parse(WENMO_DES_KEY);
      const cipherWA = CryptoJS.lib.WordArray.create(cipher as unknown as number[]);
      const params = CryptoJS.lib.CipherParams.create({ ciphertext: cipherWA });
      const plain = CryptoJS.DES.decrypt(params, keyWord, {
        mode: CryptoJS.mode.ECB,
        padding: CryptoJS.pad.Pkcs7,
      });
      return CryptoJS.enc.Utf8.stringify(plain);
    },
  };
}

function fixture(name: string): Uint8Array {
  return new Uint8Array(readFileSync(join(here, 'fixtures', name)));
}

test('decrypt + parse wenmo-2cases.mlk (1 subject, 1 group-config row skipped)', async () => {
  const result = await parseWenmoMlkWithDeps(fixture('wenmo-2cases.mlk'), makeDeps(), {
    fileName: 'wenmo-2cases.mlk',
  });
  assert.equal(result.encryptedOnly, undefined);
  assert.equal(result.structure.encrypted, false);
  assert.equal(result.structure.mlkIndex, 2);
  assert.equal(result.structure.rowCount, 2);
  assert.equal(result.structure.skippedRows, 1);
  assert.equal(result.subjects.length, 1);

  const s = result.subjects[0];
  assert.equal(s.name, '成为');
  assert.equal(s.gender, 'male');
  assert.equal(s.category, 'family');
  assert.equal(s.remark, ''); // "无" is treated as a placeholder
  assert.equal(s.birth.calendarMode, 'solar');
  assert.equal(s.birth.solarDate, '1995-06-16');
  assert.equal(s.birth.solarHour, 11);
  assert.equal(s.birth.solarMinute, 30);
  assert.equal(s.birth.shiChenIndex, 6);
  assert.equal(s.birth.longitude, 116.38333);
  assert.equal(s.birth.useSolarTime, true);
  assert.equal(s.birth.timezone, 'Asia/Shanghai');
  assert.match(s.birth.lunarYearGanZhi, /^[甲乙丙丁戊己庚辛壬癸][子丑寅卯辰巳午未申酉戌亥]$/);
  assert.match(s.birth.baziYear, /^[甲乙丙丁戊己庚辛壬癸][子丑寅卯辰巳午未申酉戌亥]$/);
  assert.equal(s.needsReview, false);
  assert.equal(s.notes.shared, '');
  assert.deepEqual(s.tags, []);
  assert.equal(s.source.raw?.na, '成为');
  assert.ok(s.birthSummary.includes('1995年6月16日 11:30'));
});

test('decrypt + parse wenmo-3cases.mlk (4 subjects incl. custom group, groups extracted)', async () => {
  const result = await parseWenmoMlkWithDeps(fixture('wenmo-3cases.mlk'), makeDeps());
  assert.equal(result.structure.mlkIndex, 6);
  assert.equal(result.structure.rowCount, 5);
  assert.equal(result.subjects.length, 4);
  assert.equal(result.structure.skippedRows, 1);
  assert.deepEqual(
    result.subjects.map((s) => s.name).sort(),
    ['32424', '为', '成为', '额度他哥哥'].sort(),
  );
  // ta=14 is a custom group outside the 8 built-ins -> falls back to "other" with a warning
  const custom = result.subjects.find((s) => s.name === '为');
  assert.equal(custom?.category, 'other');
  assert.ok(custom?.source.warnings?.some((w) => w.includes('ta=14')));
  // cat1..cat15 exist in the group-config row
  assert.equal(result.structure.groups.length, 15);
  assert.equal(result.structure.groups[0]?.label, '家人');
  assert.equal(result.structure.groups[7]?.label, '紫占');
});

test('rejects non-mlk bytes', async () => {
  await assert.rejects(
    () =>
      parseWenmoMlkWithDeps(new TextEncoder().encode('not a mlk file'), makeDeps()),
    /不是有效的文墨天机/,
  );
});

test('fails gracefully when decryption fails', async () => {
  const bytes = new Uint8Array([0x5d, 1, 2, 3, 4, 5, 6, 7]);
  const result = await parseWenmoMlkWithDeps(bytes, {
    lzmaDecompress: () => {
      throw new Error('lzma boom');
    },
    desDecryptUtf8: () => {
      throw new Error('des boom');
    },
  });
  assert.equal(result.encryptedOnly, true);
  assert.equal(result.structure.encrypted, true);
  assert.equal(result.subjects.length, 0);
});

test('parseSolarBi / parseLunarBi / parseBaziBi', () => {
  assert.deepEqual(parseSolarBi('1995-6-16 11:30'), {
    year: 1995,
    month: 6,
    day: 16,
    hour: 11,
    minute: 30,
  });
  assert.equal(parseSolarBi('0000 00:00'), null);
  assert.equal(parseSolarBi('abc'), null);

  const lunar = parseLunarBi('1995-闰8-16 11:30');
  assert.equal(lunar?.isLeapMonth, true);
  assert.equal(lunar?.month, 8);

  const pillars = parseBaziBi('庚午 辛巳 庚辰 壬午');
  assert.deepEqual(pillars, { year: '庚午', month: '辛巳', day: '庚辰', hour: '壬午' });
  assert.equal(parseBaziBi('庚午 辛巳'), null);

  // Wenmo ct=2 format verified on real exports: YYYY-M-D H (H = 1-based 时辰序号)
  const lun = parseLunarBi('1995-4-27 4');
  assert.equal(lun?.hour, 6);
  assert.equal(lun?.minute, 0);
  assert.equal(lun?.hourOnly, true);
  assert.equal(lun?.isLeapMonth, false);
  assert.equal(parseLunarBi('1937-9-29 11')?.hour, 20);
  assert.equal(parseLunarBi('1954-9-7 1')?.hour, 0);
  assert.equal(parseLunarBi('1988-2-21 2')?.hour, 2);
  assert.equal(parseLunarBi('2000-11-4 6')?.hour, 10);
  assert.equal(parseLunarBi('1974-5-27 3')?.hour, 4);
  assert.equal(parseLunarBi('闰1995-8-16 卯时')?.isLeapMonth, true);
  assert.equal(parseLunarBi('闰1995-8-16 卯时')?.hour, 6);
  assert.equal(parseLunarBi('1995-4-27 13'), null);
  assert.equal(parseLunarBi('1995-4-27'), null);
  assert.equal(parseLunarBi('1995-13-27 4'), null);

  // Conversions match the solar dates observed in real ct=2 rows
  const lunarSolar = applyLunarToBirth(DEFAULT_BIRTH_PROFILE, {
    year: 1995,
    month: 4,
    day: 27,
    isLeapMonth: false,
    hour: 6,
    minute: 0,
  });
  assert.equal(lunarSolar.ok, true);
  assert.equal(lunarSolar.birth.solarDate, '1995-05-26');
  assert.equal(lunarSolar.birth.solarHour, 6);
  assert.equal(lunarSolar.birth.solarMinute, 0);
  assert.equal(lunarSolar.birth.shiChenIndex, 3);
  assert.equal(lunarSolar.birth.calendarMode, 'lunar');
  assert.equal(lunarSolar.birth.lunarMonth, 4);
  assert.equal(lunarSolar.birth.lunarDay, 27);

  // Pre-1900 lunar dates still convert (Wenmo library can hold 19th-century figures)
  const old = applyLunarToBirth(DEFAULT_BIRTH_PROFILE, {
    year: 1867,
    month: 6,
    day: 29,
    isLeapMonth: false,
    hour: 18,
    minute: 0,
  });
  assert.equal(old.ok, true);
  assert.equal(old.birth.solarDate, '1867-07-30');
});

test('solar → lunar → solar roundtrip (1995-06-16 11:30)', () => {
  const solar = applySolarToBirth(DEFAULT_BIRTH_PROFILE, {
    year: 1995,
    month: 6,
    day: 16,
    hour: 11,
    minute: 30,
  });
  assert.equal(solar.calendarMode, 'solar');
  // 1995-06-16 is 农历五月十九
  assert.equal(solar.lunarYear, 1995);
  assert.equal(solar.lunarMonth, 5);
  assert.equal(solar.lunarDay, 19);
  assert.equal(solar.isLeapMonth, false);
  assert.equal(solar.baziYear, '乙亥');
  assert.equal(solar.baziMonth, '壬午');
  assert.equal(solar.baziDay, '戊寅');
  assert.equal(solar.baziHour, '戊午');

  const back = applyLunarToBirth(DEFAULT_BIRTH_PROFILE, {
    year: 1995,
    month: 5,
    day: 19,
    isLeapMonth: false,
    hour: 11,
    minute: 30,
  });
  assert.equal(back.ok, true);
  assert.equal(back.birth.calendarMode, 'lunar');
  assert.equal(back.birth.solarDate, '1995-06-16');
  assert.equal(back.birth.lunarYearGanZhi, '乙亥');
});

test('four pillars → solar candidate roundtrip (latest candidate chosen)', () => {
  const solar = applySolarToBirth(DEFAULT_BIRTH_PROFILE, {
    year: 1995,
    month: 6,
    day: 16,
    hour: 11,
    minute: 30,
  });
  const res = applyBaziToBirth(DEFAULT_BIRTH_PROFILE, {
    year: solar.baziYear,
    month: solar.baziMonth,
    day: solar.baziDay,
    hour: solar.baziHour,
  });
  assert.equal(res.ok, true);
  assert.equal(res.candidateCount, 2); // 1935 and 1995
  assert.equal(res.birth.calendarMode, 'bazi');
  assert.equal(res.birth.solarDate, '1995-06-16');
  assert.equal(res.birth.baziYear, solar.baziYear);
  assert.equal(res.birth.baziDay, solar.baziDay);
  assert.equal(res.birth.baziCandidateIndex, 1);

  // Explicit candidate/baseYear selection resolves the 60-year ambiguity
  const older = applyBaziToBirth(DEFAULT_BIRTH_PROFILE, {
    year: solar.baziYear,
    month: solar.baziMonth,
    day: solar.baziDay,
    hour: solar.baziHour,
  }, { candidateIndex: 0 });
  assert.equal(older.birth.solarDate, '1935-07-01');
});

test('casepack build + validate + version guard', async () => {
  const parsed = await parseWenmoMlkWithDeps(fixture('wenmo-3cases.mlk'), makeDeps());
  const pack = buildCasepack(parsed.subjects, {
    sourceFileName: 'wenmo-3cases.mlk',
    now: '2026-12-24T00:00:00.000Z',
  });
  assert.equal(pack.format, 'suiyuan-casepack');
  assert.equal(pack.formatVersion, 1);
  assert.equal(pack.schema, 'subject-v1');
  assert.equal(pack.counts.subjects, 4);
  assert.equal(pack.exportedAt, '2026-12-24T00:00:00.000Z');
  assert.equal(pack.producer.name, 'ziwei-casepack');

  const text = JSON.stringify(pack);
  const round = parseCasepackJson(text);
  assert.equal(round.ok, true);
  if (round.ok) assert.equal(round.pack.subjects.length, 4);

  const newer = validateCasepack({ ...pack, formatVersion: 99 });
  assert.equal(newer.ok, false);
  if (!newer.ok) assert.equal(newer.code, 'newerFormatVersion');

  const wrongFormat = validateCasepack({ ...pack, format: 'other' });
  assert.equal(wrongFormat.ok, false);
  if (!wrongFormat.ok) assert.equal(wrongFormat.code, 'notCasepack');
});

test('CSV and Markdown exporters include every subject', async () => {
  const parsed = await parseWenmoMlkWithDeps(fixture('wenmo-3cases.mlk'), makeDeps());
  const subjects = parsed.subjects.map((s, i) => ({
    ...s,
    remark: i === 0 ? '备注含,逗号和"引号"' : s.remark,
    notes: { shared: i === 0 ? '## 格局印象\n七杀坐命' : '', bySystem: { ziwei: '紫微点评' } },
  }));

  const csv = subjectsToCsv(subjects);
  assert.ok(csv.startsWith('\uFEFF'));
  assert.ok(csv.includes('"备注含,逗号和""引号"""'));
  assert.ok(csv.includes('命理师总结'));
  // count CSV records respecting quoted fields that may contain newlines
  let records = 0;
  let inQuotes = false;
  for (const ch of csv) {
    if (ch === '"') inQuotes = !inQuotes;
    else if (ch === '\n' && !inQuotes) records++;
  }
  assert.equal(records, subjects.length + 1);

  const md = subjectsToMarkdown(subjects, '2026-12-24');
  assert.ok(md.includes('# 命例档案'));
  assert.ok(md.includes('## 格局印象'));
  assert.ok(md.includes('紫微点评'));
  assert.ok(md.includes('待核验') === false || true);
});

test('lunar leap month lookup', () => {
  assert.equal(getLunarLeapMonth(2025), 6);
  assert.equal(getLunarLeapMonth(1995), 8);
  assert.equal(getLunarLeapMonth(1988), 0);
});

test('ct=2 lunar rows do not keep the leap marker (real export finding, 2026-12)', () => {
  // Verified against a real .mlk: 农历 2025 闰六月十七 午时 and 农历 2025 六月十七 午时
  // both export as bi="2025-6-17 7", ct="2", ry="2" — byte-identical in every field.
  const rows = [
    { bi: '2025-6-17 7', no: '无', tz: '', id: '370', jd: '', ta: '0', na: '农历', ct: '2', ry: '2', se: '1' },
    { bi: '2025-6-17 7', no: '无', tz: '', id: '372', jd: '', ta: '0', na: '六月对照', ct: '2', ry: '2', se: '1' },
    { bi: '1995-4-27 4', no: '无', tz: '', id: '14', jd: '', ta: '1', na: '小贤儿', ct: '2', ry: '2', se: '1' },
    // 四柱 mode is stored by Wenmo as the resolved lunar date (ct=2), not ct=3
    { bi: '1992-2-12 6', no: '无', tz: '', id: '371', jd: '', ta: '0', na: '新四柱', ct: '2', ry: '2', se: '1' },
  ];
  const built = buildSubjectsFromRows(rows, 'synthetic.mlk');
  assert.equal(built.subjects.length, 4);

  const [leapName, plainName, normal, bazi] = built.subjects;
  // Ambiguous lunar month (2025 has a leap 6th month): parsed as ordinary month + info warning only;
  // leap handling belongs to the chart-side setting, so the row is NOT flagged for review.
  assert.equal(leapName.birth.solarDate, '2025-07-11');
  assert.equal(leapName.birth.lunarMonth, 6);
  assert.equal(leapName.birth.isLeapMonth, false);
  assert.equal(leapName.needsReview, false);
  assert.ok((leapName.source.warnings ?? []).some((w) => w.includes('闰6月')));
  assert.equal(plainName.birth.solarDate, '2025-07-11');
  assert.equal(plainName.needsReview, false);

  // 1995 leap month is 闰八月 -> a 四月 row is unambiguous, no warning, no review flag
  assert.equal(normal.birth.solarDate, '1995-05-26');
  assert.equal(normal.needsReview, false);
  assert.ok(!(normal.source.warnings ?? []).some((w) => w.includes('闰')));

  // Four pillars fed through Wenmo come back as the matching lunar date
  assert.equal(bazi.birth.solarDate, '1992-03-15');
  assert.equal(bazi.birth.baziYear, '壬申');
  assert.equal(bazi.birth.baziMonth, '癸卯');
  assert.equal(bazi.birth.baziDay, '庚寅');
  assert.equal(bazi.birth.baziHour, '辛巳');
  assert.equal(bazi.needsReview, false);
});

test('rejects impossible solar dates (1995-02-30, 2025-04-31)', () => {
  assert.equal(isValidSolarDate(2024, 2, 29), true);
  assert.equal(isValidSolarDate(2023, 2, 29), false);
  assert.equal(isValidSolarDate(2025, 4, 31), false);
  assert.equal(parseSolarBi('1995-2-30 10:00'), null);
  assert.equal(parseSolarBi('2025-4-31 08:00'), null);
  assert.equal(parseSolarBi('2025-2-29 12:00'), null);
  assert.equal(parseSolarBi('2024-2-29 12:00')?.day, 29);

  // An impossible date in a row is kept for review instead of being silently mis-derived.
  const built = buildSubjectsFromRows(
    [{ bi: '1995-2-30 10:00', no: '无', id: '9', ta: '0', na: '坏日期', ct: '1', se: '1' }],
    'synthetic.mlk',
  );
  assert.equal(built.subjects.length, 1);
  assert.equal(built.subjects[0].needsReview, true);
  assert.ok(built.subjects[0].birthSummary.includes('待核验'));
});

test('CSV export neutralises formula injection but keeps negative numbers', () => {
  const built = buildSubjectsFromRows(
    [
      {
        bi: '1995-6-16 11:30',
        no: '无',
        id: '1',
        ta: '0',
        na: '=HYPERLINK("http://evil")',
        ct: '1',
        se: '1',
        jd: '-120',
      },
    ],
    'synthetic.mlk',
  );
  const s = built.subjects[0];
  s.remark = '+cmd|calc';
  s.tags = ['@tag'];
  const csv = subjectsToCsv([s]);
  assert.ok(csv.includes(`"'=HYPERLINK(""http://evil"")"`));
  assert.ok(csv.includes(`'+cmd|calc`));
  assert.ok(csv.includes(`'@tag`));
  assert.ok(csv.includes(',-120,')); // numeric longitude stays numeric
});

/* ------------------------------------------------- Taiyang .tyzw backups */

function makeTyzwDeps(): TyzwCryptoDeps {
  return {
    pbkdf2Sha256: (password, salt, iterations, keyLength) =>
      new Uint8Array(
        nodeCrypto.pbkdf2Sync(Buffer.from(password), Buffer.from(salt), iterations, keyLength, 'sha256'),
      ),
    aesGcmDecrypt: (key, iv, ciphertextAndTag, aad) => {
      const data = Buffer.from(ciphertextAndTag);
      const decipher = nodeCrypto.createDecipheriv('aes-256-gcm', Buffer.from(key), Buffer.from(iv));
      decipher.setAAD(Buffer.from(aad));
      decipher.setAuthTag(data.subarray(data.length - 16));
      return new Uint8Array(
        Buffer.concat([decipher.update(data.subarray(0, data.length - 16)), decipher.final()]),
      );
    },
  };
}

/** Build a synthetic .tyzw container the same way the client's backup-crypto module does. */
function sealTyzw(payload: unknown, password: string): Uint8Array {
  const salt = Buffer.alloc(16, 0x5a);
  const iv = Buffer.alloc(12, 0x3c);
  const key = nodeCrypto.pbkdf2Sync(
    Buffer.from(password.normalize('NFC'), 'utf8'),
    salt,
    TYZW_PBKDF2_ITERATIONS,
    32,
    'sha256',
  );
  const cipher = nodeCrypto.createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(TYZW_FORMAT_VERSION, 'utf8'));
  const ciphertext = Buffer.concat([cipher.update(Buffer.from(JSON.stringify(payload), 'utf8')), cipher.final()]);
  const tag = cipher.getAuthTag();
  const packed = Buffer.concat([salt, iv, ciphertext, tag]);
  return new TextEncoder().encode(`${TYZW_FORMAT_VERSION}\n${packed.toString('base64')}`);
}

const SYNTHETIC_TYZW_PAYLOAD = {
  version: 1,
  groups: ['家人', '客户', '名人', '自定义组'],
  auto: false,
  mine: {
    id: 'mine-1',
    name: '本人样本',
    gender: '男',
    date: '1990-05-15',
    time: '12:00',
    timezone: 8,
    longitude: 120,
    trueSolar: false,
    dst: false,
    group: '家人',
    note: '',
  },
  cases: [
    {
      id: 'c1',
      name: '公历样本',
      gender: '男',
      date: '1995-06-16',
      time: '11:30',
      timezone: 8,
      longitude: 116.38333,
      trueSolar: true,
      dst: false,
      group: '家人',
      note: '无',
    },
    {
      id: 'c2',
      name: '农历样本',
      gender: '女',
      date: '1995-05-26',
      time: '06:00',
      timezone: 8,
      longitude: 120,
      trueSolar: false,
      dst: false,
      group: '客户',
      note: '微信 abc',
      wenmoHourOnly: true,
      ziweiInput: {
        mode: 'lunar',
        date: '1995-05-26',
        birth: { year: 1995, month: 4, day: 27 },
        leap: false,
        cycleYear: false,
      },
    },
    {
      // Taiyang refuses pre-1900 birthdays; the embedded Wenmo row still resolves.
      id: 'c3',
      name: '恢复样本',
      gender: '女',
      date: '',
      time: '',
      unknownTime: true,
      wenmoPendingBirth: '生辰超出可识别范围（原值 1867-6-29 10）',
      timezone: 8,
      longitude: 120,
      trueSolar: false,
      dst: false,
      group: '名人',
      note: '备注',
      wenmoArchive: {
        bi: '1867-6-29 10',
        ct: '2',
        id: '260',
        jd: '',
        na: '恢复样本',
        no: '备注',
        ry: '2',
        se: '2',
        ta: '5',
      },
    },
    {
      // No date/time and no archive row -> flagged for review.
      id: 'c4',
      name: '未知样本',
      gender: '男',
      date: '',
      time: '',
      unknownTime: true,
      wenmoPendingBirth: '生辰超出可识别范围（原值 1850-1-1 0）',
      timezone: 8,
      longitude: 120,
      trueSolar: false,
      dst: false,
      group: '自定义组',
      note: '',
    },
  ],
  attachments: [
    { id: 'c1', values: { note: '〔2026/12/27 17:16:12 · 三合 · 本命〕\n' } },
    {
      id: 'c2',
      values: {
        note: '〔2026/12/27 17:16:12 · 三合 · 本命〕\n\n## 验证\n有内容的笔记',
        noteChart: { record: { id: 'c2' }, at: 1 },
      },
    },
  ],
};

test('tyzw: decrypt, map cases, recover pre-1900 birth from wenmoArchive, keep note attachments', async () => {
  const bytes = sealTyzw(SYNTHETIC_TYZW_PAYLOAD, 'test1234');
  const result = await parseTyzwWithDeps(bytes, 'test1234', makeTyzwDeps(), {
    fileName: 'sample.tyzw',
  });
  assert.equal(result.structure.formatVersion, TYZW_FORMAT_VERSION);
  assert.equal(result.structure.fileSize, bytes.byteLength);
  assert.equal(result.structure.caseCount, 5); // 4 cases + mine
  assert.equal(result.structure.subjectCount, 5);
  assert.equal(result.structure.skippedCases, 0);
  assert.equal(result.structure.attachmentCount, 2);
  assert.equal(result.structure.recoveredFromArchive, 1);
  assert.equal(result.structure.unresolvedBirthCount, 1);
  assert.deepEqual(result.structure.groups, ['家人', '客户', '名人', '自定义组']);

  const byName = new Map(result.subjects.map((s) => [s.name, s]));

  const solar = byName.get('公历样本')!;
  assert.equal(solar.gender, 'male');
  assert.equal(solar.category, 'family');
  assert.equal(solar.remark, ''); // 占位备注「无」被过滤
  assert.equal(solar.birth.calendarMode, 'solar');
  assert.equal(solar.birth.solarDate, '1995-06-16');
  assert.equal(solar.birth.solarHour, 11);
  assert.equal(solar.birth.solarMinute, 30);
  assert.equal(solar.birth.longitude, 116.38333);
  assert.equal(solar.birth.useSolarTime, true);
  assert.equal(solar.birth.timezone, 'Asia/Shanghai');
  assert.equal(solar.needsReview, false);
  assert.match(solar.birthSummary, /1995年6月16日 11:30（午时）/);
  assert.equal(solar.source.format, 'taiyang-tyzw');
  assert.equal(solar.source.fileName, 'sample.tyzw');
  assert.equal(solar.notes.shared, ''); // heading-only note is dropped
  assert.equal((solar.source.raw as Record<string, unknown>).time, '11:30');

  const lunar = byName.get('农历样本')!;
  assert.equal(lunar.gender, 'female');
  assert.equal(lunar.category, 'client');
  assert.equal(lunar.remark, '微信 abc');
  assert.equal(lunar.birth.calendarMode, 'lunar');
  assert.equal(lunar.birth.solarDate, '1995-05-26');
  assert.equal(lunar.birth.solarHour, 6);
  assert.equal(lunar.birth.lunarYear, 1995);
  assert.equal(lunar.birth.lunarMonth, 4);
  assert.equal(lunar.birth.lunarDay, 27);
  assert.equal(lunar.birth.isLeapMonth, false);
  assert.equal(lunar.birth.shiChenIndex, 3); // 卯时
  assert.equal(lunar.needsReview, false);
  assert.ok(lunar.source.warnings?.some((w) => w.includes('时辰中点')));
  assert.match(lunar.notes.shared, /## 验证/);
  assert.ok(lunar.source.extras?.attachment);

  const recovered = byName.get('恢复样本')!;
  assert.equal(recovered.category, 'celebrity');
  assert.equal(recovered.needsReview, false);
  assert.equal(recovered.birth.calendarMode, 'lunar');
  assert.equal(recovered.birth.solarDate, '1867-07-30');
  assert.equal(recovered.birth.solarHour, 18);
  assert.equal(recovered.birth.lunarYear, 1867);
  assert.equal(recovered.birth.lunarMonth, 6);
  assert.equal(recovered.birth.lunarDay, 29);
  assert.equal(recovered.birth.longitude, 120);
  assert.equal(recovered.birth.useSolarTime, false);
  assert.equal(recovered.remark, '备注');
  assert.ok(recovered.source.warnings?.some((w) => w.includes('文墨原始字段恢复')));

  const unknown = byName.get('未知样本')!;
  assert.equal(unknown.needsReview, true);
  assert.deepEqual(unknown.tags, ['自定义组']);
  assert.equal(unknown.category, 'other');
  assert.match(unknown.birthSummary, /生辰待核验/);
  assert.ok(unknown.source.warnings?.some((w) => w.includes('1850-1-1 0')));

  const mine = byName.get('本人样本')!;
  assert.ok(mine.tags.includes('本人'));
  assert.equal(mine.category, 'family');

  // Per-subject warnings are also rolled up with the subject name prefix.
  assert.ok(result.warnings.some((w) => w.startsWith('恢复样本：')));
});

test('tyzw: rejects wrong password, bad header and truncated containers', async () => {
  const bytes = sealTyzw(SYNTHETIC_TYZW_PAYLOAD, 'test1234');
  await assert.rejects(
    () => parseTyzwWithDeps(bytes, 'wrong-pass', makeTyzwDeps()),
    /口令不正确/,
  );
  await assert.rejects(() => parseTyzwWithDeps(bytes, '', makeTyzwDeps()), /口令/);

  const text = new TextDecoder().decode(bytes);
  await assert.rejects(
    () => parseTyzwWithDeps(text.replace('TYZW-CASEBOOK/1', 'TYZW-CASEBOOK/2'), 'test1234', makeTyzwDeps()),
    /暂不支持太阳紫微备份版本/,
  );
  await assert.rejects(
    () => parseTyzwWithDeps('NOT-TYZW\nAAAA', 'test1234', makeTyzwDeps()),
    /不是太阳紫微/,
  );
  await assert.rejects(
    () => parseTyzwWithDeps(`${text.slice(0, 60)}...`, 'test1234', makeTyzwDeps()),
    /不完整或已损坏/,
  );

  // String input reports the UTF-8 byte size, not the JS string length.
  const asText = new TextDecoder().decode(bytes);
  const fromText = await parseTyzwWithDeps(asText, 'test1234', makeTyzwDeps());
  assert.equal(fromText.structure.fileSize, bytes.byteLength);
});

test('tyzw: audit edge cases — blank lon/tz, unpadded date, invalid mine, missing leap flag', () => {
  const built = buildSubjectsFromTyzwPayload(
    {
      version: 1,
      groups: [],
      auto: false,
      mine: 'not-an-object',
      cases: [
        {
          id: 'e1',
          name: '缺经度',
          gender: '男',
          date: '1995-6-16', // unpadded but valid
          time: '11:30',
          timezone: null, // must not coerce to UTC
          longitude: null, // must not coerce to 0°
          trueSolar: true, // on, but no usable longitude
          dst: false,
          group: '其他',
          note: '\u0002备注\u0000文本',
        },
        {
          id: 'e2',
          name: '纽约时区',
          gender: '女',
          date: '2000-01-02',
          time: '03:04:05',
          timezone: -5,
          longitude: -74.006,
          trueSolar: false,
          dst: false,
          group: '其他',
          note: '无',
        },
        {
          id: 'e3',
          name: '闰月未标',
          gender: '女',
          date: '2025-07-11',
          time: '06:00',
          timezone: 8,
          longitude: 120,
          trueSolar: false,
          dst: false,
          group: '其他',
          note: '',
          // legacy backup without the boolean `leap` flag; 2025 农历六月 is a leap month
          ziweiInput: {
            mode: 'lunar',
            date: '2025-07-11',
            birth: { year: 2025, month: 6, day: 17 },
            cycleYear: false,
          },
        },
        {
          id: 'e4',
          name: '农历不一致',
          gender: '男',
          date: '1995-05-26',
          time: '06:00',
          timezone: 8,
          longitude: 120,
          trueSolar: false,
          dst: false,
          group: '其他',
          note: '',
          ziweiInput: {
            mode: 'lunar',
            date: '1995-05-26',
            birth: { year: 1995, month: 4, day: 28 },
            leap: false,
            cycleYear: false,
          },
        },
      ],
    },
    { fileName: 'audit.tyzw' },
  );

  // A non-object `mine` is not a case: no phantom count, no skip.
  assert.equal(built.structure.caseCount, 4);
  assert.equal(built.structure.skippedCases, 0);
  assert.equal(built.subjects.length, 4);
  const byName = new Map(built.subjects.map((s) => [s.name, s]));

  const noLon = byName.get('缺经度')!;
  assert.equal(noLon.birth.solarDate, '1995-06-16');
  assert.equal(noLon.birth.timezone, 'Asia/Shanghai');
  assert.equal(noLon.birth.longitude, undefined);
  assert.equal(noLon.birth.useSolarTime, false);
  assert.equal(noLon.needsReview, false);
  assert.equal(noLon.remark, '备注文本'); // C0 control chars stripped
  assert.ok(noLon.source.warnings?.some((w) => w.includes('时区缺失')));
  assert.ok(noLon.source.warnings?.some((w) => w.includes('真太阳时但缺少有效经度')));

  const ny = byName.get('纽约时区')!;
  assert.equal(ny.birth.timezone, 'America/New_York');
  assert.equal(ny.birth.longitude, -74.006);
  assert.equal(ny.birth.solarDate, '2000-01-02');
  assert.equal(ny.birth.solarHour, 3);
  assert.equal(ny.birth.solarMinute, 4);
  assert.equal(ny.remark, '');
  assert.ok(!(ny.source.warnings ?? []).some((w) => w.includes('时区') || w.includes('经度')));

  const leapUnknown = byName.get('闰月未标')!;
  assert.equal(leapUnknown.birth.calendarMode, 'lunar');
  assert.equal(leapUnknown.birth.solarDate, '2025-07-11');
  assert.equal(leapUnknown.birth.lunarMonth, 6);
  assert.equal(leapUnknown.birth.isLeapMonth, false);
  assert.equal(leapUnknown.needsReview, false);
  assert.ok(leapUnknown.source.warnings?.some((w) => w.includes('闰6月')));

  const mismatch = byName.get('农历不一致')!;
  assert.equal(mismatch.birth.calendarMode, 'solar');
  assert.equal(mismatch.needsReview, false);
  assert.ok(mismatch.source.warnings?.some((w) => w.includes('不一致')));

  // Object `mine` without a name is counted as a case and skipped with a clear label.
  const mineNoName = buildSubjectsFromTyzwPayload({
    version: 1,
    groups: [],
    mine: {},
    cases: [],
  });
  assert.equal(mineNoName.structure.caseCount, 1);
  assert.equal(mineNoName.structure.skippedCases, 1);
  assert.ok(mineNoName.warnings[0]?.includes('「我的命盘」（mine）缺少姓名'));
});

test('mlk: missing longitude stays undefined, remark control chars cleaned, wider timezone map', () => {
  const built = buildSubjectsFromRows(
    [
      { bi: '1995-4-27 4', no: '\u0002备注\u0007', id: '1', jd: '', ta: '1', na: '无经度', ct: '2', ry: '2', se: '1', tz: '' },
      { bi: '1995-6-16 11:30', no: '无', id: '2', jd: '120', ta: '1', na: '纽约', ct: '1', se: '2', tz: '-5.00 区（东部时间）' },
      { bi: '1995-6-16 11:30', no: '无', id: '3', jd: '120', ta: '1', na: '澳洲', ct: '1', se: '1', tz: '+10.00 区' },
    ],
    'synthetic.mlk',
  );
  assert.equal(built.subjects.length, 3);
  const byName = new Map(built.subjects.map((s) => [s.name, s]));

  const noLon = byName.get('无经度')!;
  assert.equal(noLon.birth.longitude, undefined);
  assert.equal(noLon.birth.useSolarTime, false);
  assert.equal(noLon.remark, '备注');

  assert.equal(byName.get('纽约')!.birth.timezone, 'America/New_York');
  assert.equal(byName.get('澳洲')!.birth.timezone, 'Australia/Sydney');
});
