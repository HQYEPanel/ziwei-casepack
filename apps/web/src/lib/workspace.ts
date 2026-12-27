import type { Subject } from '@ziwei-casepack/core';

export const WORKSPACE_KEY = 'ziwei-casepack.workspace.v1';

export type SourceParser = 'wenmo-mlk' | 'taiyang-tyzw' | 'mixed';

const SOURCE_PARSERS = new Set<string>(['wenmo-mlk', 'taiyang-tyzw', 'mixed']);

export interface WorkspaceState {
  version: 1;
  savedAt: string;
  fileName?: string;
  subjects: Subject[];
  selectedId?: string;
  templateMode?: boolean;
  parser?: SourceParser;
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
    };
  } catch {
    return null;
  }
}

export function saveWorkspace(state: Omit<WorkspaceState, 'version' | 'savedAt'>): void {
  try {
    const payload: WorkspaceState = {
      version: 1,
      savedAt: new Date().toISOString(),
      ...state,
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
