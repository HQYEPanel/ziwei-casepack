import './styles.css';
import {
  CHART_CATEGORIES,
  SHI_CHEN,
  buildCasepack,
  casepackToJson,
  categoryLabel,
  subjectsToCsv,
  subjectsToMarkdown,
  TOOL_VERSION,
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

interface BannerAction {
  label: string;
  handler: () => void;
}

type CategoryFilter = 'all' | ChartCategory;

const CATEGORY_IDS = new Set<string>(CHART_CATEGORIES.map((c) => c.id));

/** Shown in the footer so users can tell which build they are running. */
const BUILD_STAMP = `${TOOL_VERSION}${typeof __BUILD_TIME__ === 'string' && __BUILD_TIME__ ? ` · 构建 ${__BUILD_TIME__}` : ''}`;

/** True only for the public GitHub Pages demo build (`DEMO_SITE=1`). */
const DEMO_SITE = typeof __DEMO_SITE__ === 'boolean' ? __DEMO_SITE__ : false;

/** Separate from the workspace key so clearing the workspace does not reset the notice. */
const STORAGE_NOTICE_KEY = 'ziwei-casepack.storage-notice-dismissed.v1';

function storageNoticeDismissed(): boolean {
  try {
    return localStorage.getItem(STORAGE_NOTICE_KEY) === '1';
  } catch {
    return false;
  }
}

function setStorageNoticeDismissed(dismissed: boolean): void {
  try {
    if (dismissed) localStorage.setItem(STORAGE_NOTICE_KEY, '1');
    else localStorage.removeItem(STORAGE_NOTICE_KEY);
  } catch {
    // Storage unavailable: the notice simply stays visible for this page view.
  }
}

function storageNoticeTitle(): string {
  return DEMO_SITE ? '在线演示站 · 数据只存在当前浏览器' : '数据只保存在本机（localStorage）';
}

function storageNoticeBody(): string {
  return DEMO_SITE
    ? '清理浏览器缓存、使用无痕窗口、换浏览器或换设备都会丢失，且没有云同步。请用「导出 ▾」保存命例包 / CSV / JSON / Markdown 备份。'
    : '卸载应用、清理 WebView / 浏览器数据或换设备都会丢失，且没有云同步。请定期用「导出 ▾」保存备份。';
}

/** Chevron used by the group fold buttons (rotates via CSS when expanded). */
const CHEVRON_SVG =
  '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" focusable="false"><path d="M6 3.5 10.5 8 6 12.5" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>';

/** Default folding: everything folded except the category of the current subject. */
function defaultCollapsed(subjects: Subject[], current?: ChartCategory): Set<ChartCategory> {
  const present = new Set<ChartCategory>();
  for (const s of subjects) present.add(s.category);
  if (current) present.delete(current);
  return present;
}

interface AppState {
  subjects: Subject[];
  selectedId: string | null;
  fileName?: string;
  groups: WenmoMlkGroup[];
  templateMode: boolean;
  query: string;
  busy: boolean;
  message: { kind: MessageKind; text: string; action?: BannerAction } | null;
  importWarnings: string[];
  parser: SourceParser;
  /** Sidebar category chip filter (session only). */
  categoryFilter: CategoryFilter;
  /** Categories the user folded; persisted with the workspace. */
  collapsed: Set<ChartCategory>;
  /** Batch recategorisation: multi-select mode and selected subject ids. */
  batchMode: boolean;
  batchSelected: Set<string>;
  batchTarget: ChartCategory;
}

type SingleParser = 'wenmo-mlk' | 'taiyang-tyzw';

const saved = loadWorkspace();
const initialSubjects = saved?.subjects ?? [];
const initialSelected = saved?.selectedId ?? initialSubjects[0]?.id ?? null;
const initialSelectedSubject =
  initialSubjects.find((s) => s.id === initialSelected) ?? initialSubjects[0];
const state: AppState = {
  subjects: initialSubjects,
  selectedId: initialSelected,
  fileName: saved?.fileName,
  groups: [],
  templateMode: saved?.templateMode ?? false,
  query: '',
  busy: false,
  message: null,
  importWarnings: [],
  parser: saved?.parser ?? 'wenmo-mlk',
  categoryFilter: 'all',
  collapsed: saved?.collapsedGroups
    ? new Set(saved.collapsedGroups)
    : defaultCollapsed(initialSubjects, initialSelectedSubject?.category),
  batchMode: false,
  batchSelected: new Set<string>(),
  batchTarget: 'family',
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

type SaveStatus = 'idle' | 'saving' | 'auto' | 'manual';

let persistTimer: number | undefined;
let saveStatus: SaveStatus = 'idle';
let lastSavedAt: Date | null = null;
let toastTimer: number | undefined;

function clockText(d: Date): string {
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

function saveStatusText(): string {
  if (saveStatus === 'saving') return '保存中…';
  if (saveStatus === 'auto' && lastSavedAt) return `✓ 已自动保存 · ${clockText(lastSavedAt)}`;
  if (saveStatus === 'manual' && lastSavedAt) return `✓ 已保存 · ${clockText(lastSavedAt)}`;
  return '自动保存已开启';
}

/** Update every save indicator in place; never re-renders the page (keeps caret/focus). */
function updateSaveIndicators(): void {
  const text = saveStatusText();
  document.querySelectorAll<HTMLElement>('[data-save-status]').forEach((el) => {
    el.textContent = text;
    el.dataset.state = saveStatus;
  });
}

function showSaveToast(text: string): void {
  const toast = document.getElementById('save-toast');
  if (!toast) return;
  toast.textContent = text;
  toast.removeAttribute('hidden');
  if (toastTimer !== undefined) window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    toastTimer = undefined;
    toast?.setAttribute('hidden', '');
  }, 2200);
}

function persistNow(options: { manual?: boolean } = {}): void {
  if (persistTimer !== undefined) {
    window.clearTimeout(persistTimer);
    persistTimer = undefined;
  }
  saveWorkspace({
    fileName: state.fileName,
    subjects: state.subjects,
    selectedId: state.selectedId ?? undefined,
    templateMode: state.templateMode,
    parser: state.parser,
    collapsedGroups: [...state.collapsed],
  });
  lastSavedAt = new Date();
  saveStatus = options.manual ? 'manual' : 'auto';
  updateSaveIndicators();
}
function schedulePersist(): void {
  if (persistTimer !== undefined) window.clearTimeout(persistTimer);
  saveStatus = 'saving';
  updateSaveIndicators();
  persistTimer = window.setTimeout(() => {
    persistTimer = undefined;
    persistNow();
  }, 250);
}

/** Explicit save (button or Ctrl/Cmd+S): writes immediately without a full re-render. */
function manualSave(): void {
  if (state.subjects.length === 0) return;
  persistNow({ manual: true });
  const at = lastSavedAt ? clockText(lastSavedAt) : '';
  showSaveToast(`✓ 已保存到本机浏览器${at ? ` · ${at}` : ''}`);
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
        <button id="btn-import" class="btn primary" type="button" ${state.busy ? 'disabled' : ''}>导入 .mlk / .tyzw</button>
        <div class="export-wrap">
          <button id="btn-export" class="btn" type="button" aria-haspopup="menu" aria-expanded="false" ${count === 0 ? 'disabled' : ''}>
            导出 <span class="caret" aria-hidden="true">▾</span>
          </button>
          <div class="menu" id="export-menu" role="menu" aria-label="导出格式" hidden>
            <button id="btn-export-pack" class="menu-item" type="button" role="menuitem">
              <b>随缘测命例包</b><small>可直接导入随缘测</small>
            </button>
            <button id="btn-export-csv" class="menu-item" type="button" role="menuitem">
              <b>CSV</b><small>表格，UTF-8 带 BOM</small>
            </button>
            <button id="btn-export-json" class="menu-item" type="button" role="menuitem">
              <b>JSON</b><small>完整命主数组</small>
            </button>
            <button id="btn-export-md" class="menu-item" type="button" role="menuitem">
              <b>Markdown</b><small>命主档案</small>
            </button>
          </div>
        </div>
        <button id="btn-clear" class="btn ghost" type="button" ${count === 0 ? 'disabled' : ''}>清空</button>
      </div>
    </header>
    <div class="storage-banner" id="storage-banner" role="note"${storageNoticeDismissed() ? ' hidden' : ''}>
      <span class="storage-banner-text"><b>${esc(storageNoticeTitle())}</b>：${esc(storageNoticeBody())}</span>
      <button type="button" class="storage-banner-close" id="btn-storage-dismiss" aria-label="关闭数据保存提醒">知道了</button>
    </div>
    ${
      state.message
        ? `<div class="banner ${state.message.kind}" role="status">
            <span class="banner-text">${esc(state.message.text)}</span>
            <span class="banner-actions">
              ${
                state.message.action
                  ? `<button class="banner-action" type="button" data-banner-action>${esc(state.message.action.label)}</button>`
                  : ''
              }
              <button class="banner-close" data-dismiss aria-label="关闭提示">×</button>
            </span>
          </div>`
        : ''
    }
    <main class="layout">
      ${renderSidebar(count, reviewCount)}
      ${renderDetail()}
    </main>
    <footer class="footer">
      <span>本地解析、不上传、不云同步；数据只存在当前设备，请及时用「导出 ▾」保存备份。</span>
      <span class="footer-meta">
        <button type="button" id="btn-storage-note" class="footer-link" title="重新显示数据保存提醒">数据保存说明</button>
        <span>命例包格式 <code>suiyuan-casepack v1</code></span>
        <span class="ver" title="页面版本号，用于确认是否为最新构建">v${esc(BUILD_STAMP)}</span>
      </span>
    </footer>
    <input id="file-input" type="file" accept=".mlk,.tyzw,application/octet-stream" multiple hidden />
    <div id="save-toast" class="save-toast" role="status" aria-live="polite" hidden></div>
  `;

  bindEvents();
  const detail = document.querySelector<HTMLElement>('.detail');
  if (detail) detail.scrollTop = scrollTop;
  updateSaveIndicators();
}

function matchesQuery(s: Subject, keyword: string): boolean {
  if (!keyword) return true;
  return (
    s.name.toLowerCase().includes(keyword) ||
    s.tags.some((t) => t.toLowerCase().includes(keyword)) ||
    categoryLabel(s.category).includes(keyword)
  );
}

/** Subjects matching the active category chip + search keyword, in import order. */
function visibleByFilterAndQuery(): Subject[] {
  const keyword = state.query.trim().toLowerCase();
  return state.subjects.filter(
    (s) =>
      (state.categoryFilter === 'all' || s.category === state.categoryFilter) &&
      matchesQuery(s, keyword),
  );
}

function renderSubjectItem(s: Subject): string {
  const active = s.id === state.selectedId ? ' active' : '';
  const tags = s.tags.length
    ? `<span class="si-tags">${s.tags.map((t) => `<i>${esc(t)}</i>`).join('')}</span>`
    : '';
  const body = `
    <span class="si-top">
      <span class="si-name" data-name-for="${esc(s.id)}">${esc(s.name)}</span>
      ${s.needsReview ? '<span class="dot-warn" title="待核验">!</span>' : ''}
      ${s.notes.shared.trim() ? '<span class="si-note-dot" title="已有论命笔记"></span>' : ''}
    </span>
    <span class="si-meta">${s.gender === 'female' ? '女' : '男'} · ${esc(s.birthSummary)}</span>
    ${tags}`;
  if (state.batchMode) {
    const checked = state.batchSelected.has(s.id);
    return `
      <li>
        <label class="subject-item batch-item${active}${checked ? ' batch-on' : ''}">
          <input type="checkbox" data-check="${esc(s.id)}" ${checked ? 'checked' : ''} aria-label="选择 ${esc(s.name || '未命名')}" />
          <span class="si-body">${body}</span>
        </label>
      </li>`;
  }
  return `
    <li>
      <button class="subject-item${active}" data-select="${esc(s.id)}" type="button">
        ${body}
      </button>
    </li>`;
}

function renderSidebar(count: number, reviewCount: number): string {
  const searching = state.query.trim().length > 0;
  const present = new Set<ChartCategory>();
  const counts = new Map<ChartCategory, number>();
  for (const s of state.subjects) {
    present.add(s.category);
    counts.set(s.category, (counts.get(s.category) ?? 0) + 1);
  }
  // Drop a filter whose category no longer has any subject (batch move / recategorised).
  if (state.categoryFilter !== 'all' && !present.has(state.categoryFilter)) {
    state.categoryFilter = 'all';
  }
  const filtering = state.categoryFilter !== 'all';

  const orderedCats = CHART_CATEGORIES.map((c) => c.id).filter((id) => present.has(id));
  const visible = visibleByFilterAndQuery();
  const grouped = new Map<ChartCategory, Subject[]>();
  for (const s of visible) {
    const list = grouped.get(s.category);
    if (list) list.push(s);
    else grouped.set(s.category, [s]);
  }
  // Directory rows: while searching only categories with hits are listed; otherwise every
  // category present in the workspace stays visible so one click switches the filter.
  const rowCats = searching ? orderedCats.filter((id) => grouped.has(id)) : orderedCats;

  const groupsHtml = rowCats
    .map((cat) => {
      const list = grouped.get(cat) ?? [];
      const inFilter = !filtering || state.categoryFilter === cat;
      const folded = !searching && state.collapsed.has(cat);
      const expanded = inFilter && list.length > 0 && !folded;
      const chosen = list.filter((s) => state.batchSelected.has(s.id)).length;
      const allChosen = chosen > 0 && chosen === list.length;
      const someChosen = chosen > 0 && chosen < list.length;
      const groupCheck =
        state.batchMode && inFilter
          ? `<label class="sgroup-check" title="全选本组">
              <input type="checkbox" data-group-check="${esc(cat)}" ${allChosen ? 'checked' : ''} ${someChosen ? 'data-indeterminate="1"' : ''} aria-label="全选${esc(categoryLabel(cat))}本组" />
              <span>全选</span>
            </label>`
          : '';
      // The chevron only folds/unfolds this group: it never switches the filter and is
      // never disabled. Search hits auto-expand, and rows outside the active filter are
      // just shortcuts to another filter, so neither of those shows a chevron.
      const arrow =
        searching || !inFilter
          ? ''
          : `<button type="button" class="cat-arrow" data-toggle="${esc(cat)}" aria-expanded="${expanded ? 'true' : 'false'}" aria-label="${expanded ? '折叠' : '展开'}「${esc(categoryLabel(cat))}」">${CHEVRON_SVG}</button>`;
      return `
        <section class="sgroup" data-group="${esc(cat)}"${inFilter ? '' : ' data-inactive="1"'}>
          <div class="cat-row${state.categoryFilter === cat ? ' active' : ''}">
            <button type="button" class="cat-name" data-chip="${esc(cat)}" aria-pressed="${state.categoryFilter === cat}">
              <span class="sgroup-label">${esc(categoryLabel(cat))}</span>
              <b class="sgroup-count">${counts.get(cat) ?? 0}</b>
            </button>
            ${groupCheck}
            ${arrow}
          </div>
          <ul class="subject-list"${expanded ? '' : ' hidden'}>${list.map(renderSubjectItem).join('')}</ul>
        </section>`;
    })
    .join('');

  const batchBar = state.batchMode
    ? `<div class="batch-bar" role="group" aria-label="批量修改分类">
        <span class="batch-count">已选 <b>${state.batchSelected.size}</b> 条</span>
        <label class="batch-target"><span>移入</span>
          <select id="batch-target">${CHART_CATEGORIES.map(
            (c) =>
              `<option value="${esc(c.id)}" ${c.id === state.batchTarget ? 'selected' : ''}>${esc(c.label)}</option>`,
          ).join('')}</select>
        </label>
        <button id="batch-apply" class="btn primary small" type="button" ${state.batchSelected.size === 0 ? 'disabled' : ''}>移动</button>
      </div>`
    : '';

  const allActive = state.categoryFilter === 'all';
  const allFolded = orderedCats.length > 0 && orderedCats.every((cat) => state.collapsed.has(cat));
  const foldAllBtn =
    !searching && !filtering && orderedCats.length > 0
      ? `<button type="button" id="btn-fold-all" class="fold-all" title="折叠全部分组"${allFolded ? ' disabled' : ''}>全部折叠</button>`
      : '';
  const allRow = `<div class="cat-head">
      <button type="button" class="cat-row cat-all${allActive ? ' active' : ''}" data-chip="all" aria-pressed="${allActive}">
        <span class="cat-name">
          <span class="sgroup-label">全部</span>
          <b class="sgroup-count">${count}</b>
        </span>
      </button>
      ${foldAllBtn}
    </div>`;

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
          ? `<div class="search-row">
              <input id="search-input" class="search" type="search" placeholder="搜索姓名 / 标签 / 分类" value="${esc(state.query)}" />
              <button id="btn-batch" class="btn small${state.batchMode ? ' primary' : ''}" type="button" aria-pressed="${state.batchMode}">${state.batchMode ? '完成' : '批量'}</button>
            </div>
            ${batchBar}
            <nav class="cat-nav" aria-label="按分类筛选与折叠">
              ${allRow}
              ${groupsHtml || (searching ? '<p class="list-empty">没有匹配的命主</p>' : '')}
            </nav>`
          : ''
      }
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
          <div class="storage-note">
            <b>数据保存</b>：编辑内容只保存在当前${DEMO_SITE ? '浏览器' : '设备'}本地，不会上传，也不会自动备份。清理浏览器缓存、无痕窗口或换设备后会丢失；请及时用「导出 ▾」保存备份。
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
        <span class="save-group">
          <span class="save-status" data-save-status data-state="idle" role="status" aria-live="polite">自动保存已开启</span>
          <button id="btn-save" class="btn small save-btn" type="button" title="立即保存到本机（Ctrl+S）">保存</button>
        </span>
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

      <div class="detail-grid">
      <div class="card card-birth">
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

      <div class="card card-remark">
        <div class="card-head">
          <h3>来源备注</h3>
          <span class="save-status card-save" data-save-status data-state="idle">自动保存已开启</span>
        </div>
        <p class="hint">来自文墨「备注」或太阳紫微命例备注，导入随缘测后写入命例备注；修改会自动保存在本机。</p>
        <textarea id="f-remark" class="remark" rows="4" placeholder="命例备注（无内容可留空）">${esc(s.remark)}</textarea>
      </div>

      <div class="card card-notes">
        <div class="card-head">
          <h3>论命笔记</h3>
          <div class="card-head-side">
            <span class="save-status card-save" data-save-status data-state="idle">自动保存已开启</span>
            <label class="switch">
              <input type="checkbox" id="f-template" ${state.templateMode ? 'checked' : ''} />
              <span>按小节填写（A+B 混合）</span>
            </label>
          </div>
        </div>
        ${state.templateMode ? renderTemplateEditor(s) : renderFreeNotes(s)}
        <p class="hint">${
          state.templateMode
            ? '打开小节模板时，内容以 Markdown 二级标题保存在同一条论命笔记里；关闭开关可整体自由编辑。修改会自动保存。'
            : '自由填写 Markdown；随时可切换到小节模板，已有内容不会丢失。修改会自动保存，也可点上方「保存」或按 Ctrl+S。'
        }</p>
      </div>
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
  on('file-input', 'change', (e) => {
    const input = e.currentTarget as HTMLInputElement;
    if (input.files?.length) void handleFiles(input.files);
    input.value = '';
  });

  on('btn-export', 'click', (e) => {
    e.stopPropagation();
    toggleExportMenu();
  });
  const runExport = (fn: () => void) => () => {
    closeExportMenu();
    fn();
  };
  on('btn-export-pack', 'click', runExport(exportPack));
  on('btn-export-csv', 'click', runExport(exportCsv));
  on('btn-export-json', 'click', runExport(exportJson));
  on('btn-export-md', 'click', runExport(exportMarkdown));
  on('btn-clear', 'click', clearAll);
  on('btn-save', 'click', () => manualSave());

  on('btn-storage-dismiss', 'click', () => {
    setStorageNoticeDismissed(true);
    document.getElementById('storage-banner')?.setAttribute('hidden', '');
  });
  on('btn-storage-note', 'click', () => {
    setStorageNoticeDismissed(false);
    const notice = document.getElementById('storage-banner');
    notice?.removeAttribute('hidden');
    notice?.scrollIntoView({ block: 'nearest' });
  });

  document.querySelector('[data-dismiss]')?.addEventListener('click', () => {
    state.message = null;
    render();
  });
  document.querySelector('[data-banner-action]')?.addEventListener('click', () => {
    state.message?.action?.handler();
  });

  bindSidebar();
  bindDetail();
}

/** Apply a category filter from the sidebar directory and keep the detail pane in sync. */
function selectCategory(chip: string): void {
  if (chip === 'all' || state.categoryFilter === chip) {
    state.categoryFilter = 'all';
    renderSidebarOnly({ resetScroll: true });
    return;
  }
  if (!CATEGORY_IDS.has(chip)) return;
  const category = chip as ChartCategory;
  state.categoryFilter = category;
  state.collapsed.delete(category);
  // If the selected subject is outside the chosen category, jump to its first match so
  // clicking a category always gives visible feedback on the right as well.
  const current = selected();
  if (!current || current.category !== category) {
    const keyword = state.query.trim().toLowerCase();
    const first = state.subjects.find((s) => s.category === category && matchesQuery(s, keyword));
    if (first) {
      state.selectedId = first.id;
      persistNow();
      render();
      scrollSidebarTop();
      return;
    }
  }
  persistNow();
  renderSidebarOnly({ resetScroll: true });
}

/**
 * Click on a group row (category name or chevron):
 * - folded -> unfold it and filter to that category (detail jumps to its first subject);
 * - open -> fold it; if it is the active filter, also return to "all";
 * - while searching, or filtering another category -> switch the filter and unfold it.
 */
function clickGroup(category: ChartCategory): void {
  const searching = state.query.trim().length > 0;
  const filtering = state.categoryFilter !== 'all';
  if (searching || (filtering && state.categoryFilter !== category)) {
    selectCategory(category);
    return;
  }
  if (filtering) {
    // The active category is open: fold it and go back to "all".
    state.collapsed.add(category);
    state.categoryFilter = 'all';
    persistNow();
    renderSidebarOnly({ resetScroll: true });
    return;
  }
  if (state.collapsed.has(category)) {
    selectCategory(category);
    return;
  }
  state.collapsed.add(category);
  persistNow();
  renderSidebarOnly();
}

function scrollSidebarTop(): void {
  const sidebar = document.querySelector<HTMLElement>('.sidebar');
  if (sidebar) sidebar.scrollTop = 0;
}

function closeExportMenu(): void {
  const menu = document.getElementById('export-menu');
  const btn = document.getElementById('btn-export');
  if (menu) menu.setAttribute('hidden', '');
  if (btn) btn.setAttribute('aria-expanded', 'false');
}

function toggleExportMenu(): void {
  const menu = document.getElementById('export-menu');
  const btn = document.getElementById('btn-export');
  if (!menu || !btn) return;
  if (menu.hasAttribute('hidden')) {
    menu.removeAttribute('hidden');
    btn.setAttribute('aria-expanded', 'true');
  } else {
    closeExportMenu();
  }
}

document.addEventListener('click', (e) => {
  const menu = document.getElementById('export-menu');
  if (!menu || menu.hasAttribute('hidden')) return;
  const target = e.target instanceof Element ? e.target : null;
  if (!target || !target.closest('.export-wrap')) closeExportMenu();
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closeExportMenu();
  if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 's') {
    // Keep the browser "save page" dialog out of the way and persist the workspace instead.
    if (state.subjects.length === 0 || document.querySelector('.pwd-overlay')) return;
    e.preventDefault();
    manualSave();
  }
});

/** Attach handlers inside the sidebar markup (shared by full and sidebar-only renders). */
function bindSidebar(): void {
  const dropzone = document.getElementById('dropzone');
  dropzone?.addEventListener('click', pickFile);
  dropzone?.addEventListener('keydown', (e) => {
    const ke = e as KeyboardEvent;
    if (ke.key === 'Enter' || ke.key === ' ') {
      ke.preventDefault();
      pickFile();
    }
  });

  const search = document.getElementById('search-input') as HTMLInputElement | null;
  search?.addEventListener('input', () => {
    state.query = search.value;
    renderSidebarOnly({ keepSearchFocus: true });
  });

  document.getElementById('btn-batch')?.addEventListener('click', () => {
    state.batchMode = !state.batchMode;
    state.batchSelected.clear();
    renderSidebarOnly();
  });

  document.querySelectorAll<HTMLButtonElement>('[data-chip]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const chip = btn.dataset.chip ?? 'all';
      if (chip === 'all') selectCategory('all');
      else clickGroup(chip as ChartCategory);
    });
  });

  document.querySelectorAll<HTMLButtonElement>('[data-toggle]').forEach((btn) => {
    btn.addEventListener('click', () => {
      // Same action as clicking the category name: fold when open, unfold (+filter) when folded.
      const cat = btn.dataset.toggle as ChartCategory | undefined;
      if (cat) clickGroup(cat);
    });
  });

  document.getElementById('btn-fold-all')?.addEventListener('click', () => {
    const all = new Set<ChartCategory>();
    document.querySelectorAll<HTMLElement>('.sgroup').forEach((sec) => {
      const cat = sec.dataset.group;
      if (cat) all.add(cat as ChartCategory);
    });
    state.collapsed = all;
    persistNow();
    renderSidebarOnly();
  });

  document.querySelectorAll<HTMLButtonElement>('[data-select]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.select ?? null;
      state.selectedId = id;
      const picked = state.subjects.find((x) => x.id === id);
      if (picked) state.collapsed.delete(picked.category);
      persistNow();
      render();
    });
  });

  if (!state.batchMode) return;

  document.querySelectorAll<HTMLInputElement>('[data-check]').forEach((box) => {
    box.addEventListener('change', () => {
      const id = box.dataset.check ?? '';
      if (box.checked) state.batchSelected.add(id);
      else state.batchSelected.delete(id);
      renderSidebarOnly();
    });
  });

  document.querySelectorAll<HTMLInputElement>('[data-group-check]').forEach((box) => {
    if (box.dataset.indeterminate === '1') box.indeterminate = true;
    box.addEventListener('change', () => {
      const cat = box.dataset.groupCheck as ChartCategory;
      const ids = visibleByFilterAndQuery()
        .filter((s) => s.category === cat)
        .map((s) => s.id);
      if (box.checked) ids.forEach((id) => state.batchSelected.add(id));
      else ids.forEach((id) => state.batchSelected.delete(id));
      renderSidebarOnly();
    });
  });

  const target = document.getElementById('batch-target') as HTMLSelectElement | null;
  target?.addEventListener('change', () => {
    if (target.value && CATEGORY_IDS.has(target.value)) {
      state.batchTarget = target.value as ChartCategory;
    }
  });

  document.getElementById('batch-apply')?.addEventListener('click', applyBatchMove);
}

/** Re-render only the sidebar (keeps scroll position; optionally keeps caret in the search box). */
function renderSidebarOnly(options: { keepSearchFocus?: boolean; resetScroll?: boolean } = {}): void {
  const sidebar = document.querySelector<HTMLElement>('.sidebar');
  if (!sidebar) return;
  const scrollTop = options.resetScroll ? 0 : sidebar.scrollTop;
  const count = state.subjects.length;
  const reviewCount = state.subjects.filter((s) => s.needsReview).length;
  sidebar.outerHTML = renderSidebar(count, reviewCount);
  const next = document.querySelector<HTMLElement>('.sidebar');
  if (next) next.scrollTop = scrollTop;
  bindSidebar();
  if (options.keepSearchFocus) {
    // outerHTML replaced the search box, so restore focus + caret to keep typing.
    const searchNow = document.getElementById('search-input') as HTMLInputElement | null;
    if (searchNow) {
      searchNow.focus();
      const end = searchNow.value.length;
      searchNow.setSelectionRange(end, end);
    }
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
    // Keep the new group open; the sidebar moves the card on the full re-render.
    state.collapsed.delete(s.category);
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

function applyBatchMove(): void {
  if (!state.batchMode || state.batchSelected.size === 0) return;
  const target = state.batchTarget;
  const targetLabel = categoryLabel(target);
  const now = nowIso();
  const changes: Array<{ id: string; from: ChartCategory }> = [];
  for (const s of state.subjects) {
    if (!state.batchSelected.has(s.id) || s.category === target) continue;
    changes.push({ id: s.id, from: s.category });
    s.category = target;
    s.updatedAt = now;
  }
  state.batchMode = false;
  state.batchSelected.clear();
  if (changes.length === 0) {
    setMessage('info', `所选命例已经都在「${targetLabel}」中，无需移动。`);
    return;
  }
  state.collapsed.delete(target);
  persistNow();
  state.message = {
    kind: 'ok',
    text: `已把 ${changes.length} 条移到「${targetLabel}」。`,
    action: {
      label: '撤销',
      handler: () => {
        const previous = new Map(changes.map((c) => [c.id, c.from]));
        const stamp = nowIso();
        for (const s of state.subjects) {
          const from = previous.get(s.id);
          if (from) {
            s.category = from;
            s.updatedAt = stamp;
            state.collapsed.delete(from);
          }
        }
        persistNow();
        setMessage('ok', `已撤销：${changes.length} 条命例已恢复到原分类。`);
      },
    },
  };
  render();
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
  const hadSubjects = state.subjects.length > 0;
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
    const current = state.subjects.find((s) => s.id === state.selectedId);
    if (!hadSubjects) {
      // Fresh workspace: fold every group except the selected subject's one.
      state.collapsed = defaultCollapsed(state.subjects, current?.category);
    } else if (current) {
      state.collapsed.delete(current.category);
    }
    // Make sure freshly imported subjects are visible, even from a filtered or batch view.
    state.categoryFilter = 'all';
    state.batchMode = false;
    state.batchSelected.clear();
    state.message = {
      kind: errors.length ? 'error' : 'ok',
      text: `已解析 ${added} 条命主${warnings.length ? `，${warnings.length} 条提示` : ''}${errors.length ? `。失败：${errors.join('；')}` : '。'}数据只保存在本机，请记得用「导出 ▾」保存备份。`,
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
    `已导出「随缘测命例包」：${subjects.length} 条命主${pack.counts.needsReview ? `，其中 ${pack.counts.needsReview} 条待核验` : ''}。在随缘测命例库导入该文件即可。建议把备份文件另存到网盘或移动硬盘。`,
  );
}

function exportCsv(): void {
  const subjects = requireSubjects();
  if (!subjects) return;
  downloadText(`命例-${fileStamp()}.csv`, subjectsToCsv(subjects), 'text/csv');
  setMessage('ok', `已导出 CSV：${subjects.length} 条（UTF-8 带 BOM，可直接用 Excel / WPS 打开）。建议把备份文件另存到网盘或移动硬盘。`);
}

function exportJson(): void {
  const subjects = requireSubjects();
  if (!subjects) return;
  downloadText(
    `命例数据-${fileStamp()}.json`,
    `${JSON.stringify(subjects, null, 2)}\n`,
    'application/json',
  );
  setMessage('ok', `已导出 JSON：${subjects.length} 条（含完整论命笔记与原始字段）。建议把备份文件另存到网盘或移动硬盘。`);
}

function exportMarkdown(): void {
  const subjects = requireSubjects();
  if (!subjects) return;
  downloadText(
    `命例档案-${fileStamp()}.md`,
    subjectsToMarkdown(subjects, new Date().toISOString()),
    'text/markdown',
  );
  setMessage('ok', `已导出 Markdown 命例档案：${subjects.length} 条。建议把备份文件另存到网盘或移动硬盘。`);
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
  state.categoryFilter = 'all';
  state.collapsed = new Set();
  state.batchMode = false;
  state.batchSelected.clear();
  state.batchTarget = 'family';
  state.message = { kind: 'info', text: '已清空当前工作区。' };
  clearWorkspace();
  saveStatus = 'idle';
  lastSavedAt = null;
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
