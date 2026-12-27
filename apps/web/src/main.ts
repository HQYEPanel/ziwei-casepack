import './styles.css';
import {
  CHART_CATEGORIES,
  SHI_CHEN,
  buildCasepack,
  casepackToJson,
  categoryLabel,
  subjectsToCsv,
  subjectsToMarkdown,
  isTyzwBytes,
  type BirthProfile,
  type ChartCategory,
  type Subject,
  type TyzwParseResult,
  type WenmoMlkGroup,
  type WenmoParseResult,
} from '@ziwei-casepack/core';
import { parseMlkInWorker, parseTyzwInWorker } from './lib/worker-client';
import {
  OTHER_SECTION,
  SUMMARY_SECTIONS,
  fromTemplateView,
  toTemplateView,
  type MarkdownSection,
} from './lib/sections';
import {
  clearWorkspace,
  loadWorkspace,
  saveWorkspace,
  type SourceParser,
} from './lib/workspace';
import { downloadText, fileStamp } from './lib/download';

type MessageKind = 'info' | 'ok' | 'error';

interface AppState {
  subjects: Subject[];
  selectedId: string | null;
  fileName?: string;
  groups: WenmoMlkGroup[];
  templateMode: boolean;
  query: string;
  busy: boolean;
  message: { kind: MessageKind; text: string } | null;
  importWarnings: string[];
  parser: SourceParser;
}

type SingleParser = 'wenmo-mlk' | 'taiyang-tyzw';

const saved = loadWorkspace();
const state: AppState = {
  subjects: saved?.subjects ?? [],
  selectedId: saved?.selectedId ?? null,
  fileName: saved?.fileName,
  groups: [],
  templateMode: saved?.templateMode ?? false,
  query: '',
  busy: false,
  message: null,
  importWarnings: [],
  parser: saved?.parser ?? 'wenmo-mlk',
};
if (state.selectedId && !state.subjects.some((s) => s.id === state.selectedId)) {
  state.selectedId = state.subjects[0]?.id ?? null;
}

/** Extras (unknown `##` sections / preamble) of the currently rendered template editor. */
let templateExtras: MarkdownSection[] = [];

const ESC: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

function esc(value: unknown): string {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => ESC[ch]);
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function selected(): Subject | undefined {
  // Fall back to the first subject when selectedId is stale (e.g. an id was
  // reassigned after a collision or the workspace was hand-edited).
  return state.subjects.find((s) => s.id === state.selectedId) ?? state.subjects[0];
}

function nowIso(): string {
  return new Date().toISOString();
}

let persistTimer: number | undefined;
function persistNow(): void {
  saveWorkspace({
    fileName: state.fileName,
    subjects: state.subjects,
    selectedId: state.selectedId ?? undefined,
    templateMode: state.templateMode,
    parser: state.parser,
  });
}
function schedulePersist(): void {
  if (persistTimer !== undefined) window.clearTimeout(persistTimer);
  persistTimer = window.setTimeout(() => {
    persistTimer = undefined;
    persistNow();
  }, 250);
}

function setMessage(kind: MessageKind, text: string): void {
  state.message = { kind, text };
  render();
}

function lunarText(b: BirthProfile): string {
  const leap = b.isLeapMonth ? '闰' : '';
  return `${b.lunarYear}年${leap}${b.lunarMonth}月${b.lunarDay}日`;
}

function pillarsText(b: BirthProfile): string {
  return `${b.baziYear} ${b.baziMonth} ${b.baziDay} ${b.baziHour}`;
}

function modeLabel(mode: BirthProfile['calendarMode']): string {
  if (mode === 'lunar') return '农历录入';
  if (mode === 'bazi') return '四柱录入';
  return '公历录入';
}

/* ------------------------------------------------------------------ render */

function render(): void {
  const app = document.getElementById('app');
  if (!app) return;
  const previousDetail = document.querySelector<HTMLElement>('.detail');
  const scrollTop = previousDetail?.scrollTop ?? 0;

  const count = state.subjects.length;
  const reviewCount = state.subjects.filter((s) => s.needsReview).length;

  app.innerHTML = `
    <header class="topbar">
      <div class="brand">
        <span class="brand-mark">紫</span>
        <div>
          <h1>紫微命例包工具</h1>
          <p>文墨天机 .mlk / 太阳紫微 .tyzw → 命主档案 / 随缘测命例包</p>
        </div>
        <span class="local-badge" title="解密与解析都在浏览器内完成，文件不会上传">本地解析 · 不上传</span>
      </div>
      <div class="actions">
        <button id="btn-import" class="btn primary" ${state.busy ? 'disabled' : ''}>导入 .mlk / .tyzw</button>
        <button id="btn-export-pack" class="btn" ${count === 0 ? 'disabled' : ''} title="生成随缘测可直接导入的命例包 JSON">随缘测命例包</button>
        <button id="btn-export-csv" class="btn" ${count === 0 ? 'disabled' : ''}>CSV</button>
        <button id="btn-export-json" class="btn" ${count === 0 ? 'disabled' : ''}>JSON</button>
        <button id="btn-export-md" class="btn" ${count === 0 ? 'disabled' : ''}>Markdown</button>
        <button id="btn-clear" class="btn ghost" ${count === 0 ? 'disabled' : ''}>清空</button>
      </div>
    </header>
    ${
      state.message
        ? `<div class="banner ${state.message.kind}" role="status">
            <span>${esc(state.message.text)}</span>
            <button class="banner-close" data-dismiss aria-label="关闭提示">×</button>
          </div>`
        : ''
    }
    <main class="layout">
      ${renderSidebar(count, reviewCount)}
      ${renderDetail()}
    </main>
    <footer class="footer">
      <span>所有解析、加解密均在当前浏览器本地完成，文件不会离开本机。</span>
      <span>命例包格式 <code>suiyuan-casepack v1</code> · 输出到随缘测命例库</span>
    </footer>
    <input id="file-input" type="file" accept=".mlk,.tyzw,application/octet-stream" multiple hidden />
  `;

  bindEvents();
  const detail = document.querySelector<HTMLElement>('.detail');
  if (detail) detail.scrollTop = scrollTop;
}

function renderSidebar(count: number, reviewCount: number): string {
  const keyword = state.query.trim().toLowerCase();
  const visible = keyword
    ? state.subjects.filter(
        (s) =>
          s.name.toLowerCase().includes(keyword) ||
          s.tags.some((t) => t.toLowerCase().includes(keyword)) ||
          categoryLabel(s.category).includes(keyword),
      )
    : state.subjects;

  const items = visible
    .map((s) => {
      const active = s.id === state.selectedId ? ' active' : '';
      const tags = s.tags.length
        ? `<span class="si-tags">${s.tags.map((t) => `<i>${esc(t)}</i>`).join('')}</span>`
        : '';
      return `
        <li>
          <button class="subject-item${active}" data-select="${esc(s.id)}" type="button">
            <span class="si-top">
              <span class="si-name" data-name-for="${esc(s.id)}">${esc(s.name)}</span>
              ${s.needsReview ? '<span class="dot-warn" title="待核验">!</span>' : ''}
            </span>
            <span class="si-meta">${s.gender === 'female' ? '女' : '男'} · ${esc(categoryLabel(s.category))}${s.notes.shared.trim() ? ' · 已有笔记' : ''}</span>
            <span class="si-birth">${esc(s.birthSummary)}</span>
            ${tags}
          </button>
        </li>`;
    })
    .join('');

  return `
    <aside class="sidebar">
      <div class="dropmini" id="dropzone" role="button" tabindex="0">
        <strong>${state.busy ? '正在本地解析…' : '拖入或点击导入 .mlk / .tyzw'}</strong>
        <span>支持一次选择多个文件，可累加到当前工作区</span>
      </div>
      ${
        state.fileName
          ? `<div class="file-meta">
              <span title="${esc(state.fileName)}">${esc(state.fileName)}</span>
              <span>${count} 条${reviewCount ? ` · ${reviewCount} 条待核验` : ''}</span>
            </div>`
          : ''
      }
      ${
        count > 0
          ? `<input id="search-input" class="search" type="search" placeholder="搜索姓名 / 标签 / 分类" value="${esc(state.query)}" />`
          : ''
      }
      <ul class="subject-list">${items || (count > 0 ? '<li class="list-empty">没有匹配的命主</li>' : '')}</ul>
    </aside>`;
}

function renderDetail(): string {
  const s = selected();
  if (!s) {
    return `
      <section class="detail empty">
        <div class="empty-card">
          <h2>把文墨天机 .mlk 或太阳紫微 .tyzw 拖到这里</h2>
          <p class="lead">在浏览器本地解密、解析命例库，整理成可移植的命主档案，再导出为随缘测命例包或通用文件。</p>
          <ol class="steps">
            <li><b>导入</b>：拖入或用上方按钮选择 .mlk 命例库或太阳紫微 .tyzw 加密备份（.tyzw 会先询问导出时设置的备份口令；解密在本机完成）。</li>
            <li><b>整理</b>：核对生辰与来源备注，为每条命例写标签和论命笔记（可切小节模板）。</li>
            <li><b>导出</b>：生成「随缘测命例包」直接拖进随缘测，或导出 CSV / JSON / Markdown。</li>
          </ol>
          <div class="privacy-note">
            <b>隐私说明</b>：没有后端，没有网络请求；备份口令只用于当次解密，不会上传也不会保存。
          </div>
          <button id="btn-pick-empty" class="btn primary">选择命例文件</button>
        </div>
      </section>`;
  }

  const b = s.birth;
  const warnings = s.source.warnings ?? [];
  const shichen = SHI_CHEN[b.shiChenIndex]?.name ?? '';
  const rawJson = JSON.stringify(s.source.raw ?? {}, null, 2);

  const categoryOptions = CHART_CATEGORIES.map(
    (c) =>
      `<option value="${esc(c.id)}" ${c.id === s.category ? 'selected' : ''}>${esc(c.label)}</option>`,
  ).join('');

  return `
    <section class="detail">
      <div class="detail-head">
        <input id="f-name" class="name-input" value="${esc(s.name)}" maxlength="40" aria-label="命主姓名" />
        ${s.needsReview ? '<span class="badge warn" title="公历换算为推测结果，请人工核对">待核验</span>' : '<span class="badge ok">生辰已解析</span>'}
        <span class="badge">${esc(categoryLabel(s.category))}</span>
      </div>

      <div class="field-row">
        <label class="mini-field">性别
          <select id="f-gender">
            <option value="male" ${s.gender === 'male' ? 'selected' : ''}>男</option>
            <option value="female" ${s.gender === 'female' ? 'selected' : ''}>女</option>
          </select>
        </label>
        <label class="mini-field">分类
          <select id="f-category">${categoryOptions}</select>
        </label>
        <label class="mini-field grow">标签
          <input id="f-tags" value="${esc(s.tags.join(', '))}" placeholder="用逗号分隔，例如：老客户, 已应验" />
        </label>
      </div>

      ${
        s.needsReview
          ? `<div class="notice warn">此条按${esc(modeLabel(b.calendarMode))}解析，公历日期为推算结果，请核对后再导入随缘测。</div>`
          : ''
      }

      <div class="card">
        <div class="card-head"><h3>生辰资料</h3><span class="muted">${esc(modeLabel(b.calendarMode))}</span></div>
        <div class="kv">
          <div><span>公历</span><b>${esc(b.solarDate)} ${pad2(b.solarHour)}:${pad2(b.solarMinute)}${shichen ? `（${esc(shichen)}）` : ''}</b></div>
          <div><span>农历</span><b>${esc(lunarText(b))}</b></div>
          <div><span>四柱</span><b>${esc(pillarsText(b))}</b></div>
          <div><span>经度 / 真太阳时</span><b>${typeof b.longitude === 'number' ? `${esc(b.longitude)}° · ${b.useSolarTime ? '开启' : '关闭'}` : '未设置'}</b></div>
          <div><span>时区</span><b>${esc(b.timezone)}</b></div>
          <div><span>来源文件</span><b>${esc(s.source.fileName ?? '—')}</b></div>
        </div>
        ${
          warnings.length
            ? `<ul class="warnings">${warnings.map((w) => `<li>${esc(w)}</li>`).join('')}</ul>`
            : ''
        }
      </div>

      <div class="card">
        <div class="card-head">
          <h3>来源备注</h3>
          <span class="muted">来自文墨「备注」或太阳紫微命例备注，导入随缘测后写入命例备注</span>
        </div>
        <textarea id="f-remark" class="remark" rows="4" placeholder="命例备注（无内容可留空）">${esc(s.remark)}</textarea>
      </div>

      <div class="card">
        <div class="card-head">
          <h3>论命笔记</h3>
          <label class="switch">
            <input type="checkbox" id="f-template" ${state.templateMode ? 'checked' : ''} />
            <span>按小节填写（A+B 混合）</span>
          </label>
        </div>
        ${state.templateMode ? renderTemplateEditor(s) : renderFreeNotes(s)}
        <p class="hint">${
          state.templateMode
            ? '打开小节模板时，内容以 Markdown 二级标题保存在同一条论命笔记里；关闭开关可整体自由编辑。'
            : '自由填写 Markdown；随时可切换到小节模板，已有内容不会丢失。'
        }</p>
      </div>

      <details class="card raw">
        <summary>原始来源数据（仅用于追溯，导入随缘测时不参与排盘）</summary>
        <pre>${esc(rawJson)}</pre>
      </details>
    </section>`;
}

function renderFreeNotes(s: Subject): string {
  return `<textarea id="f-notes-free" class="notes-free" rows="12" placeholder="## 格局印象&#10;&#10;……&#10;&#10;## 应验记录&#10;&#10;……">${esc(s.notes.shared)}</textarea>`;
}

function renderTemplateEditor(s: Subject): string {
  const view = toTemplateView(s.notes.shared);
  templateExtras = view.extras;
  const knownEditor = SUMMARY_SECTIONS.map(
    (title) => `
      <label class="note-field">
        <span>${esc(title)}</span>
        <textarea data-section="${esc(title)}" rows="2" placeholder="可留空">${esc(view.known[title] ?? '')}</textarea>
      </label>`,
  ).join('');
  const extrasEditor = templateExtras.length
    ? `<div class="extras">
        <h4>保留的其他内容</h4>
        ${templateExtras
          .map(
            (ex, i) => `
            <label class="note-field">
              <span>${esc(ex.title || OTHER_SECTION)}</span>
              <textarea data-extra="${i}" rows="2">${esc(ex.body)}</textarea>
            </label>`,
          )
          .join('')}
      </div>`
    : '';
  return `<div class="template-grid">${knownEditor}${extrasEditor}</div>`;
}

/* ---------------------------------------------------------------- handlers */

function bindEvents(): void {
  const on = (id: string, type: string, handler: EventListenerOrEventListenerObject) => {
    document.getElementById(id)?.addEventListener(type, handler);
  };

  on('btn-import', 'click', pickFile);
  on('btn-pick-empty', 'click', pickFile);
  on('dropzone', 'click', pickFile);
  on('dropzone', 'keydown', (e) => {
    const ke = e as KeyboardEvent;
    if (ke.key === 'Enter' || ke.key === ' ') {
      ke.preventDefault();
      pickFile();
    }
  });
  on('file-input', 'change', (e) => {
    const input = e.currentTarget as HTMLInputElement;
    if (input.files?.length) void handleFiles(input.files);
    input.value = '';
  });

  on('btn-export-pack', 'click', exportPack);
  on('btn-export-csv', 'click', exportCsv);
  on('btn-export-json', 'click', exportJson);
  on('btn-export-md', 'click', exportMarkdown);
  on('btn-clear', 'click', clearAll);

  document.querySelector('[data-dismiss]')?.addEventListener('click', () => {
    state.message = null;
    render();
  });

  document.querySelectorAll<HTMLButtonElement>('[data-select]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.selectedId = btn.dataset.select ?? null;
      persistNow();
      render();
    });
  });

  const search = document.getElementById('search-input') as HTMLInputElement | null;
  if (search) {
    search.addEventListener('input', () => {
      state.query = search.value;
      renderSidebarOnly();
    });
  }

  bindDetail();
}

/** Re-render only the sidebar (keeps focus in the search box). */
function renderSidebarOnly(): void {
  const sidebar = document.querySelector<HTMLElement>('.sidebar');
  if (!sidebar) return;
  const count = state.subjects.length;
  const reviewCount = state.subjects.filter((s) => s.needsReview).length;
  sidebar.outerHTML = renderSidebar(count, reviewCount);
  document.querySelectorAll<HTMLButtonElement>('[data-select]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.selectedId = btn.dataset.select ?? null;
      persistNow();
      render();
    });
  });
  const dropzone = document.getElementById('dropzone');
  dropzone?.addEventListener('click', pickFile);
  dropzone?.addEventListener('keydown', (e) => {
    const ke = e as KeyboardEvent;
    if (ke.key === 'Enter' || ke.key === ' ') {
      ke.preventDefault();
      pickFile();
    }
  });
  const searchNow = document.getElementById('search-input') as HTMLInputElement | null;
  if (searchNow) {
    searchNow.addEventListener('input', () => {
      state.query = searchNow.value;
      renderSidebarOnly();
    });
    // outerHTML replaced the search box, so restore focus + caret to keep typing.
    searchNow.focus();
    const end = searchNow.value.length;
    searchNow.setSelectionRange(end, end);
  }
}

function bindDetail(): void {
  const s = selected();
  if (!s) return;

  const nameInput = document.getElementById('f-name') as HTMLInputElement | null;
  nameInput?.addEventListener('input', () => {
    const v = nameInput.value;
    s.name = v;
    s.birth.subjectName = v;
    s.updatedAt = nowIso();
    const label = document.querySelector(`[data-name-for="${CSS.escape(s.id)}"]`);
    if (label) label.textContent = v || '（未命名）';
    schedulePersist();
  });

  const genderSelect = document.getElementById('f-gender') as HTMLSelectElement | null;
  genderSelect?.addEventListener('change', () => {
    s.gender = genderSelect.value === 'female' ? 'female' : 'male';
    s.birth.gender = s.gender;
    s.updatedAt = nowIso();
    persistNow();
    render();
  });

  const categorySelect = document.getElementById('f-category') as HTMLSelectElement | null;
  categorySelect?.addEventListener('change', () => {
    s.category = categorySelect.value as ChartCategory;
    s.updatedAt = nowIso();
    persistNow();
    render();
  });

  const tagsInput = document.getElementById('f-tags') as HTMLInputElement | null;
  tagsInput?.addEventListener('input', () => {
    s.tags = tagsInput.value
      .split(/[,，]/)
      .map((t) => t.trim().slice(0, 24))
      .filter((t) => t.length > 0)
      .slice(0, 12);
    s.updatedAt = nowIso();
    schedulePersist();
  });

  const remark = document.getElementById('f-remark') as HTMLTextAreaElement | null;
  remark?.addEventListener('input', () => {
    s.remark = remark.value;
    s.birth.note = remark.value.slice(0, 2000);
    s.updatedAt = nowIso();
    schedulePersist();
  });

  const templateToggle = document.getElementById('f-template') as HTMLInputElement | null;
  templateToggle?.addEventListener('change', () => {
    state.templateMode = templateToggle.checked;
    persistNow();
    render();
  });

  const freeNotes = document.getElementById('f-notes-free') as HTMLTextAreaElement | null;
  freeNotes?.addEventListener('input', () => {
    s.notes.shared = freeNotes.value;
    s.updatedAt = nowIso();
    schedulePersist();
  });

  const sectionAreas = Array.from(
    document.querySelectorAll<HTMLTextAreaElement>('textarea[data-section]'),
  );
  const extraAreas = Array.from(
    document.querySelectorAll<HTMLTextAreaElement>('textarea[data-extra]'),
  );
  const recomposeTemplate = () => {
    const known: Record<string, string> = {};
    for (const area of sectionAreas) {
      known[area.dataset.section ?? ''] = area.value;
    }
    const extras = templateExtras.map((ex, i) => {
      const area = extraAreas.find((a) => Number(a.dataset.extra) === i);
      return { title: ex.title, body: area ? area.value : ex.body };
    });
    s.notes.shared = fromTemplateView(known, extras);
    s.updatedAt = nowIso();
    schedulePersist();
  };
  for (const area of [...sectionAreas, ...extraAreas]) {
    area.addEventListener('input', recomposeTemplate);
  }
}

function pickFile(): void {
  (document.getElementById('file-input') as HTMLInputElement | null)?.click();
}

function askTyzwPassword(fileName: string, initialError = ''): Promise<string | null> {
  return new Promise((resolve) => {
    const overlay = document.createElement('div');
    overlay.className = 'pwd-overlay';
    overlay.innerHTML = `
      <form class="pwd-dialog" role="dialog" aria-modal="true" aria-labelledby="pwd-title">
        <h2 id="pwd-title">输入太阳紫微备份口令</h2>
        <p class="pwd-file">${esc(fileName)}</p>
        <p class="pwd-hint">这是太阳紫微导出的加密命例备份（TYZW-CASEBOOK/1）。口令只在当前浏览器内用于本次解密，不会上传，也不会保存。</p>
        <input id="pwd-input" type="password" maxlength="256" autocomplete="current-password" spellcheck="false" placeholder="导出这份备份时设置的口令" />
        <p class="pwd-error"${initialError ? '' : ' hidden'}>${esc(initialError)}</p>
        <div class="pwd-actions">
          <button type="button" class="btn ghost" data-pwd-cancel>取消</button>
          <button type="submit" class="btn primary">解密并导入</button>
        </div>
      </form>`;
    document.body.append(overlay);

    const form = overlay.querySelector<HTMLFormElement>('form')!;
    const input = overlay.querySelector<HTMLInputElement>('#pwd-input')!;
    const error = overlay.querySelector<HTMLElement>('.pwd-error')!;
    let settled = false;
    const close = (value: string | null) => {
      if (settled) return;
      settled = true;
      document.removeEventListener('keydown', onKey, true);
      overlay.remove();
      resolve(value);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        close(null);
      }
    };
    document.addEventListener('keydown', onKey, true);
    overlay.querySelector('[data-pwd-cancel]')?.addEventListener('click', () => close(null));
    overlay.addEventListener('mousedown', (e) => {
      if (e.target === overlay) close(null);
    });
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const value = input.value;
      if (!value) {
        error.hidden = false;
        error.textContent = '请输入备份口令。';
        input.focus();
        return;
      }
      close(value);
    });
    input.focus();
  });
}

async function parseTyzwWithPrompt(
  fileName: string,
  buffer: ArrayBuffer,
): Promise<TyzwParseResult | null> {
  let lastError = '';
  for (let attempt = 0; attempt < 3; attempt++) {
    const password = await askTyzwPassword(fileName, lastError);
    if (password === null) return null;
    try {
      // Worker transfer detaches the buffer, so each attempt gets its own copy.
      return await parseTyzwInWorker(fileName, buffer.slice(0), password);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (!/口令不正确/.test(message)) throw err;
      lastError = message;
    }
  }
  throw new Error(lastError || '备份口令不正确。');
}

function combineParser(
  prior: SingleParser | 'mixed' | 'none',
  batch: Set<SingleParser>,
): SourceParser {
  const all = new Set<SingleParser>(batch);
  if (prior === 'mixed') return 'mixed';
  if (prior !== 'none') all.add(prior);
  if (all.size === 1) return [...all][0];
  return all.size === 0 ? 'wenmo-mlk' : 'mixed';
}

async function handleFiles(fileList: FileList | File[]): Promise<void> {
  const files = Array.from(fileList);
  if (!files.length || state.busy) return;
  state.busy = true;
  state.message = { kind: 'info', text: `正在本地解析 ${files.length} 个文件…` };
  render();

  const errors: string[] = [];
  const warnings: string[] = [];
  let added = 0;
  let firstNewId: string | null = null;
  const priorParser: SingleParser | 'mixed' | 'none' =
    state.subjects.length === 0 ? 'none' : state.parser;
  const batchParsers = new Set<SingleParser>();

  for (const file of files) {
    try {
      const buffer = await file.arrayBuffer();
      const looksTyzw = isTyzwBytes(new Uint8Array(buffer, 0, Math.min(buffer.byteLength, 24)));
      let subjects: Subject[];
      let fileWarnings: string[];
      let groups: WenmoMlkGroup[] | null = null;
      let parser: SingleParser;

      if (looksTyzw) {
        const result = await parseTyzwWithPrompt(file.name, buffer);
        if (!result) {
          errors.push(`${file.name}：已取消输入备份口令`);
          continue;
        }
        subjects = result.subjects;
        fileWarnings = result.warnings;
        parser = 'taiyang-tyzw';
      } else {
        const result: WenmoParseResult = await parseMlkInWorker(file.name, buffer);
        subjects = result.subjects;
        fileWarnings = result.warnings;
        groups = result.structure.groups;
        parser = 'wenmo-mlk';
      }

      if (subjects.length === 0) {
        errors.push(`${file.name}：未解析出命例（${fileWarnings[0] ?? '未识别到有效命例'}）`);
        continue;
      }
      // avoid id collisions if the same file is imported twice
      const existing = new Set(state.subjects.map((x) => x.id));
      let firstIdInBatch: string | null = null;
      for (const subject of subjects) {
        if (existing.has(subject.id)) {
          subject.id = `subj_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
        }
        state.subjects.push(subject);
        existing.add(subject.id);
        if (firstIdInBatch === null) firstIdInBatch = subject.id;
      }
      if (firstNewId === null) firstNewId = firstIdInBatch;
      added += subjects.length;
      batchParsers.add(parser);
      state.parser = combineParser(priorParser, batchParsers);
      if (groups && groups.length) state.groups = groups;
      state.fileName = state.fileName ? `${state.fileName}、${file.name}` : file.name;
      warnings.push(...fileWarnings.map((w) => `${file.name}：${w}`));
    } catch (err) {
      errors.push(`${file.name}：${err instanceof Error ? err.message : String(err)}`);
    }
  }

  state.busy = false;
  state.importWarnings = warnings;

  if (added > 0) {
    state.selectedId = firstNewId ?? state.selectedId ?? state.subjects[0]?.id ?? null;
    state.message = {
      kind: errors.length ? 'error' : 'ok',
      text: `已解析 ${added} 条命主${warnings.length ? `，${warnings.length} 条提示` : ''}${errors.length ? `。失败：${errors.join('；')}` : '。'}`,
    };
    persistNow();
  } else {
    state.message = {
      kind: 'error',
      text: errors.join('；') || '没有解析到命主，请确认文件是文墨天机导出的 .mlk 命例库或太阳紫微导出的 .tyzw 加密备份。',
    };
  }
  render();
}

/* ---------------------------------------------------------------- exports */

function requireSubjects(): Subject[] | null {
  if (state.subjects.length === 0) {
    setMessage('error', '当前没有命主可导出，请先导入 .mlk 或 .tyzw 文件。');
    return null;
  }
  return state.subjects;
}

function exportPack(): void {
  const subjects = requireSubjects();
  if (!subjects) return;
  const pack = buildCasepack(subjects, {
    sourceFileName: state.fileName,
    parser: state.parser,
  });
  downloadText(`随缘测命例包-${fileStamp()}.json`, casepackToJson(pack), 'application/json');
  setMessage(
    'ok',
    `已导出「随缘测命例包」：${subjects.length} 条命主${pack.counts.needsReview ? `，其中 ${pack.counts.needsReview} 条待核验` : ''}。在随缘测命例库导入该文件即可。`,
  );
}

function exportCsv(): void {
  const subjects = requireSubjects();
  if (!subjects) return;
  downloadText(`命例-${fileStamp()}.csv`, subjectsToCsv(subjects), 'text/csv');
  setMessage('ok', `已导出 CSV：${subjects.length} 条（UTF-8 带 BOM，可直接用 Excel / WPS 打开）。`);
}

function exportJson(): void {
  const subjects = requireSubjects();
  if (!subjects) return;
  downloadText(
    `命例数据-${fileStamp()}.json`,
    `${JSON.stringify(subjects, null, 2)}\n`,
    'application/json',
  );
  setMessage('ok', `已导出 JSON：${subjects.length} 条（含完整论命笔记与原始字段）。`);
}

function exportMarkdown(): void {
  const subjects = requireSubjects();
  if (!subjects) return;
  downloadText(
    `命例档案-${fileStamp()}.md`,
    subjectsToMarkdown(subjects, new Date().toISOString()),
    'text/markdown',
  );
  setMessage('ok', `已导出 Markdown 命例档案：${subjects.length} 条。`);
}

function clearAll(): void {
  if (state.subjects.length === 0) return;
  const ok = window.confirm('确定清空当前工作区？本机浏览器里保存的笔记也会一起清除，已导出的文件不受影响。');
  if (!ok) return;
  state.subjects = [];
  state.selectedId = null;
  state.fileName = undefined;
  state.groups = [];
  state.query = '';
  state.importWarnings = [];
  state.parser = 'wenmo-mlk';
  state.message = { kind: 'info', text: '已清空当前工作区。' };
  clearWorkspace();
  render();
}

/* ------------------------------------------------------ global drag & drop */

window.addEventListener('dragover', (e) => {
  e.preventDefault();
  document.body.classList.add('dragging');
});
window.addEventListener('dragleave', (e) => {
  if (e.relatedTarget === null) document.body.classList.remove('dragging');
});
window.addEventListener('drop', (e) => {
  e.preventDefault();
  document.body.classList.remove('dragging');
  const files = e.dataTransfer?.files;
  if (files && files.length) void handleFiles(files);
});

render();
