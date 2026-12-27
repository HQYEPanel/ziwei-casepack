import { CHART_CATEGORIES, type ChartCategory, type Subject } from '@ziwei-casepack/core';

export const WORKSPACE_KEY = 'ziwei-casepack.workspace.v1';

export type SourceParser = 'wenmo-mlk' | 'taiyang-tyzw' | 'mixed';

const SOURCE_PARSERS = new Set<string>(['wenmo-mlk', 'taiyang-tyzw', 'mixed']);
const CATEGORY_IDS = new Set<string>(CHART_CATEGORIES.map((c) => c.id));

export interface WorkspaceState {
  version: 1;
  savedAt: string;
  fileName?: string;
  subjects: Subject[];
  selectedId?: string;
  templateMode?: boolean;
  parser?: SourceParser;
  /** Sidebar groups folded by the user; absent in older workspaces. */
  collapsedGroups?: ChartCategory[];
  /**
   * Fold schema: 2 trusts `collapsedGroups` as-is (including an empty array).
   * Workspaces without it (v0.4.0 and earlier, where `[]` meant "everything expanded")
   * are migrated once to the default folding: only the selected subject's group open.
   */
  collapseVersion?: number;
}

const COLLAPSE_VERSION = 2;

function readCollapsedGroups(value: unknown): ChartCategory[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const out: ChartCategory[] = [];
  for (const item of value) {
    if (typeof item === 'string' && CATEGORY_IDS.has(item) && !out.includes(item as ChartCategory)) {
      out.push(item as ChartCategory);
    }
  }
  return out;
}

function looksLikeSubject(value: unknown): value is Subject {
  if (typeof value !== 'object' || value === null) return false;
  const s = value as Partial<Subject>;
  return (
    typeof s.id === 'string' &&
    typeof s.name === 'string' &&
    Array.isArray(s.tags) &&
    typeof s.birth === 'object' &&
    s.birth !== null &&
    typeof s.notes === 'object' &&
    s.notes !== null &&
    typeof s.source === 'object' &&
    s.source !== null
  );
}

export function loadWorkspace(): WorkspaceState | null {
  try {
    const raw = localStorage.getItem(WORKSPACE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<WorkspaceState>;
    if (!parsed || parsed.version !== 1 || !Array.isArray(parsed.subjects)) return null;
    const subjects = parsed.subjects.filter(looksLikeSubject);
    return {
      version: 1,
      savedAt: typeof parsed.savedAt === 'string' ? parsed.savedAt : new Date().toISOString(),
      fileName: typeof parsed.fileName === 'string' ? parsed.fileName : undefined,
      subjects,
      selectedId: typeof parsed.selectedId === 'string' ? parsed.selectedId : undefined,
      templateMode: Boolean(parsed.templateMode),
      parser:
        typeof parsed.parser === 'string' && SOURCE_PARSERS.has(parsed.parser)
          ? (parsed.parser as SourceParser)
          : undefined,
      collapsedGroups:
        parsed.collapseVersion === COLLAPSE_VERSION ? readCollapsedGroups(parsed.collapsedGroups) : undefined,
      collapseVersion: parsed.collapseVersion === COLLAPSE_VERSION ? COLLAPSE_VERSION : undefined,
    };
  } catch {
    return null;
  }
}

export function saveWorkspace(state: Omit<WorkspaceState, 'version' | 'savedAt' | 'collapseVersion'>): void {
  try {
    const payload: WorkspaceState = {
      version: 1,
      savedAt: new Date().toISOString(),
      ...state,
      collapseVersion: COLLAPSE_VERSION,
    };
    localStorage.setItem(WORKSPACE_KEY, JSON.stringify(payload));
  } catch {
    // Quota exceeded or storage disabled: keep working in memory.
  }
}

export function clearWorkspace(): void {
  try {
    localStorage.removeItem(WORKSPACE_KEY);
  } catch {
    // ignore
  }
}
