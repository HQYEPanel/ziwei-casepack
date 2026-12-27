import { categoryLabel, type Subject } from './types.js';

/**
 * Neutralise spreadsheet formula injection: text cells that begin with
 * `= + - @` (or tab/CR) are prefixed with an apostrophe so Excel/WPS treat
 * them as plain text. Numeric cells (e.g. negative longitude) are untouched.
 */
function csvCell(value: string | number | boolean | undefined | null): string {
  let text = value == null ? '' : String(value);
  if (typeof value === 'string' && /^[=+\-@\t\r]/.test(text)) {
    text = `'${text}`;
  }
  if (/[",\r\n]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

function lunarText(s: Subject): string {
  const b = s.birth;
  const leap = b.isLeapMonth ? '闰' : '';
  return `${b.lunarYear}年${leap}${b.lunarMonth}月${b.lunarDay}日`;
}

function pillarsText(s: Subject): string {
  const b = s.birth;
  return `${b.baziYear} ${b.baziMonth} ${b.baziDay} ${b.baziHour}`;
}

/**
 * Generic UTF-8 CSV (with BOM so Excel/WPS open it correctly).
 * Columns are deliberately wide enough to keep all casepack fields visible.
 */
export function subjectsToCsv(subjects: Subject[]): string {
  const headers = [
    '姓名',
    '性别',
    '分类',
    '标签',
    '公历生日',
    '出生时间',
    '农历生日',
    '四柱',
    '经度',
    '时区',
    '真太阳时',
    '来源备注',
    '命理师总结',
    '待核验',
  ];
  const lines = [headers.join(',')];
  for (const s of subjects) {
    const b = s.birth;
    lines.push(
      [
        s.name,
        s.gender === 'female' ? '女' : '男',
        categoryLabel(s.category),
        s.tags.join(' '),
        b.solarDate,
        `${String(b.solarHour).padStart(2, '0')}:${String(b.solarMinute).padStart(2, '0')}`,
        lunarText(s),
        pillarsText(s),
        b.longitude ?? '',
        b.timezone,
        b.useSolarTime ? '是' : '否',
        s.remark,
        s.notes.shared,
        s.needsReview ? '是' : '否',
      ]
        .map(csvCell)
        .join(','),
    );
  }
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}

export function casepackToJson(pack: unknown): string {
  return `${JSON.stringify(pack, null, 2)}\n`;
}

/** Human-readable archive (Markdown) — suitable for notes apps. */
export function subjectToMarkdown(s: Subject): string {
  const b = s.birth;
  const lines: string[] = [];
  lines.push(`## ${s.name}（${s.gender === 'female' ? '女' : '男'} · ${categoryLabel(s.category)}）`);
  lines.push('');
  if (s.tags.length) {
    lines.push(`- 标签：${s.tags.join('、')}`);
  }
  lines.push(`- 公历：${b.solarDate} ${String(b.solarHour).padStart(2, '0')}:${String(b.solarMinute).padStart(2, '0')}`);
  lines.push(`- 农历：${lunarText(s)}`);
  lines.push(`- 四柱：${pillarsText(s)}`);
  if (typeof b.longitude === 'number') {
    lines.push(`- 经度：${b.longitude}（真太阳时：${b.useSolarTime ? '开' : '关'}）`);
  }
  lines.push(`- 时区：${b.timezone}`);
  if (s.needsReview) {
    lines.push(`- ⚠️ 待核验`);
  }
  lines.push('');
  if (s.remark) {
    lines.push('### 来源备注');
    lines.push('');
    lines.push(s.remark);
    lines.push('');
  }
  if (s.notes.shared.trim()) {
    lines.push('### 论命笔记');
    lines.push('');
    lines.push(s.notes.shared.trim());
    lines.push('');
  }
  const bySystem = s.notes.bySystem ?? {};
  for (const [system, text] of Object.entries(bySystem)) {
    if (!text.trim()) continue;
    lines.push(`### 分系统点评 · ${system}`);
    lines.push('');
    lines.push(text.trim());
    lines.push('');
  }
  const warnings = s.source.warnings ?? [];
  if (warnings.length) {
    lines.push('### 解析提示');
    lines.push('');
    for (const w of warnings) lines.push(`- ${w}`);
    lines.push('');
  }
  return lines.join('\n').trimEnd();
}

export function subjectsToMarkdown(subjects: Subject[], exportedAt?: string): string {
  const lines: string[] = [];
  lines.push('# 命例档案');
  lines.push('');
  if (exportedAt) lines.push(`导出时间：${exportedAt}`);
  lines.push(`共 ${subjects.length} 条`);
  lines.push('');
  for (const s of subjects) {
    lines.push(subjectToMarkdown(s));
    lines.push('');
    lines.push('---');
    lines.push('');
  }
  return `${lines.join('\n').trimEnd()}\n`;
}

/** Single-subject archive page (used by the web preview). */
export function stringifySubject(subject: Subject): string {
  return `${JSON.stringify(subject, null, 2)}\n`;
}
