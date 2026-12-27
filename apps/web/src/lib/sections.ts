/**
 * A+B hybrid 论命笔记:
 * - Free mode: one Markdown textarea.
 * - Template mode: fixed sections (格局印象 / 性格 / 事业 / 婚姻感情 / 健康 / 用神建议 / 应验记录)
 *   stored back into the same Markdown string as `## <标题>` blocks, so both modes
 *   roundtrip through `subject.notes.shared` without a second field.
 */

export const SUMMARY_SECTIONS = [
  '格局印象',
  '性格',
  '事业',
  '婚姻感情',
  '健康',
  '用神建议',
  '应验记录',
] as const;

export const OTHER_SECTION = '其他';

export interface MarkdownSection {
  title: string;
  body: string;
}

const HEADING_RE = /^##\s+(.+?)\s*$/;

/** Split a Markdown note into `##` sections. Text without a heading becomes 「其他」. */
export function splitMarkdownSections(markdown: string): MarkdownSection[] {
  const text = markdown.replace(/\r\n?/g, '\n').trim();
  if (!text) return [];
  const lines = text.split('\n');
  const sections: MarkdownSection[] = [];
  let current: MarkdownSection | null = null;

  const push = (title: string, bodyLines: string[]) => {
    const body = bodyLines.join('\n').trim();
    if (!title && !body) return;
    sections.push({ title: title || OTHER_SECTION, body });
  };

  let buffer: string[] = [];
  let hasHeading = false;
  for (const line of lines) {
    const m = line.match(HEADING_RE);
    if (m) {
      hasHeading = true;
      if (current) push(current.title, buffer);
      current = { title: m[1], body: '' };
      buffer = [];
    } else {
      buffer.push(line);
    }
  }
  if (current) push(current.title, buffer);

  if (!hasHeading) {
    return [{ title: OTHER_SECTION, body: text }];
  }
  // Preamble before the first heading is preserved under 其他.
  const firstHeadingIndex = lines.findIndex((l) => HEADING_RE.test(l));
  const preamble = lines.slice(0, firstHeadingIndex).join('\n').trim();
  if (preamble) sections.unshift({ title: OTHER_SECTION, body: preamble });
  return sections.filter((s) => s.title || s.body);
}

/** Compose sections back into Markdown (`## title` + body). Empty sections are dropped. */
export function composeMarkdownSections(sections: MarkdownSection[]): string {
  const blocks: string[] = [];
  for (const s of sections) {
    const title = s.title.trim();
    const body = s.body.trim();
    if (!body) continue;
    blocks.push(`## ${title}\n\n${body}`);
  }
  return blocks.join('\n\n');
}

/**
 * Map Markdown into fixed template slots. Unknown `##` sections and 其他 are
 * returned separately so they can be displayed and preserved on export.
 */
export function toTemplateView(markdown: string): {
  known: Record<string, string>;
  extras: MarkdownSection[];
} {
  const known: Record<string, string> = {};
  for (const title of SUMMARY_SECTIONS) known[title] = '';
  const extras: MarkdownSection[] = [];
  const knownSet = new Set<string>(SUMMARY_SECTIONS);
  for (const section of splitMarkdownSections(markdown)) {
    if (knownSet.has(section.title)) {
      known[section.title] = known[section.title]
        ? `${known[section.title]}\n\n${section.body}`
        : section.body;
    } else {
      extras.push(section);
    }
  }
  return { known, extras };
}

/** Rebuild Markdown from template slots (fixed order) + preserved extras. */
export function fromTemplateView(known: Record<string, string>, extras: MarkdownSection[]): string {
  const sections: MarkdownSection[] = SUMMARY_SECTIONS.map((title) => ({
    title,
    body: known[title] ?? '',
  }));
  return composeMarkdownSections([...sections, ...extras]);
}
