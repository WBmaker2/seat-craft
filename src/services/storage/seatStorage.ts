import type {
  ClassroomLayout,
  LocalRosterMap,
  PreviousAssignmentRecord,
  SeatingConstraint,
} from '../../types/seating';

const KEYS = {
  ROSTER: 'seat-craft:local-roster:v1',
  HISTORY: 'seat-craft:history:v1',
  LAYOUT: 'seat-craft:layout:v1',
  CONSTRAINTS: 'seat-craft:constraints:v1',
  STUDENT_COUNT: 'seat-craft:student-count:v1',
  API_KEY: 'seat-craft:gemini-api-key:v1',
} as const;

const MAX_HISTORY_MONTHS = 12;

function safeReadJson<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function safeWriteJson(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export function loadLocalRoster(): LocalRosterMap {
  return safeReadJson<LocalRosterMap>(KEYS.ROSTER, {});
}

export function saveLocalRoster(roster: LocalRosterMap): void {
  safeWriteJson(KEYS.ROSTER, roster);
}

export function loadAssignmentHistory(): PreviousAssignmentRecord[] {
  return safeReadJson<PreviousAssignmentRecord[]>(KEYS.HISTORY, []);
}

export function saveAssignmentHistory(records: PreviousAssignmentRecord[]): void {
  safeWriteJson(KEYS.HISTORY, records.slice(0, MAX_HISTORY_MONTHS));
}

export function appendAssignmentHistory(
  record: PreviousAssignmentRecord,
): PreviousAssignmentRecord[] {
  const current = loadAssignmentHistory();
  const next = [record, ...current.filter((r) => r.id !== record.id)].slice(
    0,
    MAX_HISTORY_MONTHS,
  );
  saveAssignmentHistory(next);
  return next;
}

export function deleteAssignmentHistory(id: string): PreviousAssignmentRecord[] {
  const current = loadAssignmentHistory();
  const next = current.filter((r) => r.id !== id);
  saveAssignmentHistory(next);
  return next;
}

export function loadSavedLayout(): ClassroomLayout | null {
  return safeReadJson<ClassroomLayout | null>(KEYS.LAYOUT, null);
}

export function saveLayout(layout: ClassroomLayout): void {
  safeWriteJson(KEYS.LAYOUT, layout);
}

export function loadSavedConstraints(): SeatingConstraint[] | null {
  return safeReadJson<SeatingConstraint[] | null>(KEYS.CONSTRAINTS, null);
}

export function saveConstraints(constraints: SeatingConstraint[]): void {
  safeWriteJson(KEYS.CONSTRAINTS, constraints);
}

export function loadSavedStudentCount(): number | null {
  return safeReadJson<number | null>(KEYS.STUDENT_COUNT, null);
}

export function saveStudentCount(count: number): void {
  safeWriteJson(KEYS.STUDENT_COUNT, count);
}

export function loadApiKey(): string {
  try {
    return window.localStorage.getItem(KEYS.API_KEY) ?? '';
  } catch {
    return '';
  }
}

export function saveApiKey(apiKey: string): void {
  try {
    const trimmed = apiKey.trim();
    if (!trimmed) {
      window.localStorage.removeItem(KEYS.API_KEY);
    } else {
      window.localStorage.setItem(KEYS.API_KEY, trimmed);
    }
  } catch {
    // Ignore storage errors
  }
}
