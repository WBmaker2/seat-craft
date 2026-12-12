import { z } from 'zod';
import type {
  ClassProfileIndex,
  ClassProfileMeta,
  ClassroomLayout,
  ClassroomRole,
  LocalRosterMap,
  LockedSeatMap,
  PreviousAssignmentRecord,
  RoleHistoryRecord,
  RolePreferenceMap,
  SeatCraftBackupPayload,
  SeatingConstraint,
} from '../../types/seating';

const LEGACY_KEYS = {
  ROSTER: 'seat-craft:local-roster:v1',
  HISTORY: 'seat-craft:history:v1',
  LAYOUT: 'seat-craft:layout:v1',
  CONSTRAINTS: 'seat-craft:constraints:v1',
  STUDENT_COUNT: 'seat-craft:student-count:v1',
  LOCKED_SEATS: 'seat-craft:locked-seats:v1',
  ROLES: 'seat-craft:roles:v1',
  ROLE_HISTORY: 'seat-craft:role-history:v1',
} as const;

const GLOBAL_KEYS = {
  API_KEY: 'seat-craft:gemini-api-key:v1',
  PROFILES: 'seat-craft:profiles:v1',
} as const;

type ProfileSlot =
  | 'roster'
  | 'history'
  | 'layout'
  | 'constraints'
  | 'studentCount'
  | 'lockedSeats'
  | 'roles'
  | 'roleHistory'
  | 'rolePreferences'
  | 'fairnessRotation';

const DEFAULT_PROFILE_ID = 'default';
const MAX_HISTORY_MONTHS = 12;

function getStorage(): Storage | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
    if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis && globalThis.localStorage) {
      return globalThis.localStorage;
    }
  } catch {
    // Ignore storage access errors
  }
  return null;
}

function profileKey(profileId: string, slot: ProfileSlot): string {
  return `seat-craft:p:${profileId}:${slot}:v1`;
}

function safeReadJson<T>(key: string, fallback: T): T {
  const storage = getStorage();
  if (!storage) return fallback;
  try {
    const raw = storage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function safeWriteJson(key: string, value: unknown): void {
  const storage = getStorage();
  if (!storage) return;
  try {
    storage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

function safeRemoveKey(key: string): void {
  const storage = getStorage();
  if (!storage) return;
  try {
    storage.removeItem(key);
  } catch {
    // Ignore
  }
}

/**
 * Ensures multi-class profile index exists and migrates legacy v1 flat keys
 * into the default profile without data loss.
 */
export function ensureProfileIndex(): ClassProfileIndex {
  const existing = safeReadJson<ClassProfileIndex | null>(GLOBAL_KEYS.PROFILES, null);
  if (existing && Array.isArray(existing.profiles) && existing.profiles.length > 0) {
    const validActive = existing.profiles.some((p) => p.id === existing.activeProfileId)
      ? existing.activeProfileId
      : existing.profiles[0].id;
    if (validActive !== existing.activeProfileId) {
      const fixed = { ...existing, activeProfileId: validActive };
      safeWriteJson(GLOBAL_KEYS.PROFILES, fixed);
      return fixed;
    }
    return existing;
  }

  // First run or migration from legacy flat keys
  const storage = getStorage();
  const legacyLayout = safeReadJson<ClassroomLayout | null>(LEGACY_KEYS.LAYOUT, null);
  const initialName = legacyLayout?.className?.trim() || '5학년 3반';
  const now = new Date().toISOString();

  if (storage) {
    const migrations: Array<[string, ProfileSlot]> = [
      [LEGACY_KEYS.ROSTER, 'roster'],
      [LEGACY_KEYS.HISTORY, 'history'],
      [LEGACY_KEYS.LAYOUT, 'layout'],
      [LEGACY_KEYS.CONSTRAINTS, 'constraints'],
      [LEGACY_KEYS.STUDENT_COUNT, 'studentCount'],
      [LEGACY_KEYS.LOCKED_SEATS, 'lockedSeats'],
      [LEGACY_KEYS.ROLES, 'roles'],
      [LEGACY_KEYS.ROLE_HISTORY, 'roleHistory'],
    ];
    for (const [legacyKey, slot] of migrations) {
      const raw = storage.getItem(legacyKey);
      const targetKey = profileKey(DEFAULT_PROFILE_ID, slot);
      if (raw !== null && storage.getItem(targetKey) === null) {
        try {
          storage.setItem(targetKey, raw);
        } catch {
          // Ignore quota issues
        }
      }
    }
  }

  const index: ClassProfileIndex = {
    activeProfileId: DEFAULT_PROFILE_ID,
    profiles: [
      {
        id: DEFAULT_PROFILE_ID,
        name: initialName,
        createdAt: now,
        updatedAt: now,
      },
    ],
  };
  safeWriteJson(GLOBAL_KEYS.PROFILES, index);
  return index;
}

export function getActiveProfileId(): string {
  return ensureProfileIndex().activeProfileId;
}

export function setActiveProfileId(profileId: string): ClassProfileIndex {
  const index = ensureProfileIndex();
  if (!index.profiles.some((p) => p.id === profileId)) return index;
  const next: ClassProfileIndex = {
    ...index,
    activeProfileId: profileId,
  };
  safeWriteJson(GLOBAL_KEYS.PROFILES, next);
  return next;
}

export function createProfile(name: string): { index: ClassProfileIndex; profile: ClassProfileMeta } {
  const index = ensureProfileIndex();
  const now = new Date().toISOString();
  const profile: ClassProfileMeta = {
    id: `cls_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    name: name.trim() || `학급 ${index.profiles.length + 1}`,
    createdAt: now,
    updatedAt: now,
  };
  const next: ClassProfileIndex = {
    activeProfileId: profile.id,
    profiles: [...index.profiles, profile],
  };
  safeWriteJson(GLOBAL_KEYS.PROFILES, next);
  return { index: next, profile };
}

export function duplicateProfile(
  sourceProfileId: string,
  newName: string,
): { index: ClassProfileIndex; profile: ClassProfileMeta } {
  const { index, profile } = createProfile(newName);
  const storage = getStorage();
  if (storage) {
    const slots: ProfileSlot[] = [
      'roster',
      'history',
      'layout',
      'constraints',
      'studentCount',
      'lockedSeats',
      'roles',
      'roleHistory',
      'rolePreferences',
      'fairnessRotation',
    ];
    for (const slot of slots) {
      const raw = storage.getItem(profileKey(sourceProfileId, slot));
      if (raw !== null) {
        try {
          if (slot === 'layout') {
            const parsedLayout = JSON.parse(raw) as ClassroomLayout;
            parsedLayout.className = profile.name;
            storage.setItem(profileKey(profile.id, slot), JSON.stringify(parsedLayout));
          } else {
            storage.setItem(profileKey(profile.id, slot), raw);
          }
        } catch {
          // Ignore
        }
      }
    }
  }
  return { index, profile };
}

export function renameProfile(profileId: string, newName: string): ClassProfileIndex {
  const index = ensureProfileIndex();
  const trimmed = newName.trim();
  if (!trimmed) return index;
  const now = new Date().toISOString();
  const next: ClassProfileIndex = {
    ...index,
    profiles: index.profiles.map((p) =>
      p.id === profileId ? { ...p, name: trimmed, updatedAt: now } : p,
    ),
  };
  safeWriteJson(GLOBAL_KEYS.PROFILES, next);
  return next;
}

export function deleteProfile(profileId: string): ClassProfileIndex {
  const index = ensureProfileIndex();
  if (index.profiles.length <= 1) return index;

  const slots: ProfileSlot[] = [
    'roster',
    'history',
    'layout',
    'constraints',
    'studentCount',
    'lockedSeats',
    'roles',
    'roleHistory',
    'fairnessRotation',
  ];
  for (const slot of slots) {
    safeRemoveKey(profileKey(profileId, slot));
  }

  const remaining = index.profiles.filter((p) => p.id !== profileId);
  const nextActive =
    index.activeProfileId === profileId ? remaining[0].id : index.activeProfileId;
  const next: ClassProfileIndex = {
    activeProfileId: nextActive,
    profiles: remaining,
  };
  safeWriteJson(GLOBAL_KEYS.PROFILES, next);
  return next;
}

function resolveProfileId(profileId?: string): string {
  return profileId || getActiveProfileId();
}

export function loadLocalRoster(profileId?: string): LocalRosterMap {
  return safeReadJson<LocalRosterMap>(profileKey(resolveProfileId(profileId), 'roster'), {});
}

export function saveLocalRoster(roster: LocalRosterMap, profileId?: string): void {
  safeWriteJson(profileKey(resolveProfileId(profileId), 'roster'), roster);
}

export function loadAssignmentHistory(profileId?: string): PreviousAssignmentRecord[] {
  return safeReadJson<PreviousAssignmentRecord[]>(
    profileKey(resolveProfileId(profileId), 'history'),
    [],
  );
}

export function saveAssignmentHistory(
  records: PreviousAssignmentRecord[],
  profileId?: string,
): void {
  safeWriteJson(
    profileKey(resolveProfileId(profileId), 'history'),
    records.slice(0, MAX_HISTORY_MONTHS),
  );
}

export function appendAssignmentHistory(
  record: PreviousAssignmentRecord,
  profileId?: string,
): PreviousAssignmentRecord[] {
  const pid = resolveProfileId(profileId);
  const current = loadAssignmentHistory(pid);
  const next = [record, ...current.filter((r) => r.id !== record.id)].slice(
    0,
    MAX_HISTORY_MONTHS,
  );
  saveAssignmentHistory(next, pid);
  return next;
}

export function deleteAssignmentHistory(
  id: string,
  profileId?: string,
): PreviousAssignmentRecord[] {
  const pid = resolveProfileId(profileId);
  const current = loadAssignmentHistory(pid);
  const next = current.filter((r) => r.id !== id);
  saveAssignmentHistory(next, pid);
  return next;
}

export function loadSavedLayout(profileId?: string): ClassroomLayout | null {
  return safeReadJson<ClassroomLayout | null>(
    profileKey(resolveProfileId(profileId), 'layout'),
    null,
  );
}

export function saveLayout(layout: ClassroomLayout, profileId?: string): void {
  safeWriteJson(profileKey(resolveProfileId(profileId), 'layout'), layout);
}

export function loadSavedConstraints(profileId?: string): SeatingConstraint[] | null {
  return safeReadJson<SeatingConstraint[] | null>(
    profileKey(resolveProfileId(profileId), 'constraints'),
    null,
  );
}

export function saveConstraints(constraints: SeatingConstraint[], profileId?: string): void {
  safeWriteJson(profileKey(resolveProfileId(profileId), 'constraints'), constraints);
}

export function loadSavedStudentCount(profileId?: string): number | null {
  return safeReadJson<number | null>(
    profileKey(resolveProfileId(profileId), 'studentCount'),
    null,
  );
}

export function saveStudentCount(count: number, profileId?: string): void {
  safeWriteJson(profileKey(resolveProfileId(profileId), 'studentCount'), count);
}

export function loadLockedSeats(profileId?: string): LockedSeatMap {
  return safeReadJson<LockedSeatMap>(profileKey(resolveProfileId(profileId), 'lockedSeats'), {});
}

export function saveLockedSeats(lockedSeats: LockedSeatMap, profileId?: string): void {
  safeWriteJson(profileKey(resolveProfileId(profileId), 'lockedSeats'), lockedSeats);
}

export function loadSavedRoles(profileId?: string): ClassroomRole[] | null {
  return safeReadJson<ClassroomRole[] | null>(
    profileKey(resolveProfileId(profileId), 'roles'),
    null,
  );
}

export function saveRoles(roles: ClassroomRole[], profileId?: string): void {
  safeWriteJson(profileKey(resolveProfileId(profileId), 'roles'), roles);
}

export function loadRoleHistory(profileId?: string): RoleHistoryRecord[] {
  return safeReadJson<RoleHistoryRecord[]>(
    profileKey(resolveProfileId(profileId), 'roleHistory'),
    [],
  );
}

export function saveRoleHistory(records: RoleHistoryRecord[], profileId?: string): void {
  safeWriteJson(
    profileKey(resolveProfileId(profileId), 'roleHistory'),
    records.slice(0, MAX_HISTORY_MONTHS),
  );
}

export function appendRoleHistory(
  record: RoleHistoryRecord,
  profileId?: string,
): RoleHistoryRecord[] {
  const pid = resolveProfileId(profileId);
  const current = loadRoleHistory(pid);
  const next = [record, ...current.filter((r) => r.id !== record.id)].slice(
    0,
    MAX_HISTORY_MONTHS,
  );
  saveRoleHistory(next, pid);
  return next;
}

export function deleteRoleHistory(id: string, profileId?: string): RoleHistoryRecord[] {
  const pid = resolveProfileId(profileId);
  const current = loadRoleHistory(pid);
  const next = current.filter((r) => r.id !== id);
  saveRoleHistory(next, pid);
  return next;
}

export function loadFairnessRotationEnabled(profileId?: string): boolean {
  return safeReadJson<boolean>(
    profileKey(resolveProfileId(profileId), 'fairnessRotation'),
    false,
  );
}

export function saveFairnessRotationEnabled(enabled: boolean, profileId?: string): void {
  safeWriteJson(profileKey(resolveProfileId(profileId), 'fairnessRotation'), enabled);
}

export function loadRolePreferences(profileId?: string): RolePreferenceMap {
  return safeReadJson<RolePreferenceMap>(
    profileKey(resolveProfileId(profileId), 'rolePreferences'),
    {},
  );
}

export function saveRolePreferences(prefs: RolePreferenceMap, profileId?: string): void {
  safeWriteJson(profileKey(resolveProfileId(profileId), 'rolePreferences'), prefs);
}

export function loadApiKey(): string {
  const storage = getStorage();
  if (!storage) return '';
  try {
    return storage.getItem(GLOBAL_KEYS.API_KEY) ?? '';
  } catch {
    return '';
  }
}

export function saveApiKey(apiKey: string): void {
  const storage = getStorage();
  if (!storage) return;
  try {
    const trimmed = apiKey.trim();
    if (!trimmed) {
      storage.removeItem(GLOBAL_KEYS.API_KEY);
    } else {
      storage.setItem(GLOBAL_KEYS.API_KEY, trimmed);
    }
  } catch {
    // Ignore storage errors
  }
}

// --- JSON Backup / Restore (NEVER includes API keys!) ---

const BackupPayloadSchema = z.object({
  version: z.literal(2),
  exportedAt: z.string(),
  includesRoster: z.boolean(),
  studentCount: z.number().int().min(4).max(40),
  layout: z.object({
    mode: z.enum(['PAIR_COLUMNS', 'GROUPS', 'U_SHAPE', 'EXAM', 'CUSTOM']),
    rows: z.number().int().min(2).max(12),
    cols: z.number().int().min(2).max(12),
    seats: z.array(
      z.object({
        seatId: z.string(),
        row: z.number().int(),
        col: z.number().int(),
        pairId: z.string().optional(),
        groupId: z.string().optional(),
        disabled: z.boolean(),
      }),
    ),
    groupSize: z.union([z.literal(4), z.literal(6)]).optional(),
    aisleAfterCols: z.array(z.number().int()),
    className: z.string(),
  }),
  constraints: z.array(z.any()),
  lockedSeats: z.record(z.string(), z.number().int()).default({}),
  roster: z.record(z.string(), z.any()).optional(),
  seatingHistory: z.array(z.any()).default([]),
  roles: z.array(z.any()).default([]),
  roleHistory: z.array(z.any()).default([]),
  rolePreferences: z.record(z.string(), z.array(z.string())).optional(),
});

export function buildBackupPayload(params: {
  includeRoster: boolean;
  studentCount: number;
  layout: ClassroomLayout;
  constraints: SeatingConstraint[];
  lockedSeats: LockedSeatMap;
  roster: LocalRosterMap;
  seatingHistory: PreviousAssignmentRecord[];
  roles: ClassroomRole[];
  roleHistory: RoleHistoryRecord[];
  rolePreferences?: RolePreferenceMap;
}): SeatCraftBackupPayload {
  return {
    version: 2,
    exportedAt: new Date().toISOString(),
    includesRoster: params.includeRoster,
    studentCount: params.studentCount,
    layout: params.layout,
    constraints: params.constraints,
    lockedSeats: params.lockedSeats,
    ...(params.includeRoster ? { roster: params.roster } : {}),
    seatingHistory: params.seatingHistory,
    roles: params.roles,
    roleHistory: params.roleHistory,
    ...(params.rolePreferences ? { rolePreferences: params.rolePreferences } : {}),
  };
}

export function parseBackupJson(rawJson: string): SeatCraftBackupPayload {
  const parsed = JSON.parse(rawJson);
  const validated = BackupPayloadSchema.parse(parsed);

  let normalizedRoster: LocalRosterMap | undefined;
  if (validated.roster) {
    normalizedRoster = {};
    for (const [k, v] of Object.entries(validated.roster)) {
      const id = Number(k);
      if (!Number.isNaN(id) && v && typeof v === 'object') {
        normalizedRoster[id] = v as LocalRosterMap[number];
      }
    }
  }

  let normalizedRolePrefs: RolePreferenceMap | undefined;
  if (validated.rolePreferences) {
    normalizedRolePrefs = {};
    for (const [k, v] of Object.entries(validated.rolePreferences)) {
      const id = Number(k);
      if (!Number.isNaN(id) && Array.isArray(v)) {
        normalizedRolePrefs[id] = v;
      }
    }
  }

  return {
    ...validated,
    constraints: validated.constraints as SeatingConstraint[],
    roster: normalizedRoster,
    seatingHistory: validated.seatingHistory as PreviousAssignmentRecord[],
    roles: validated.roles as ClassroomRole[],
    roleHistory: validated.roleHistory as RoleHistoryRecord[],
    rolePreferences: normalizedRolePrefs,
  };
}

export function downloadBackupJson(payload: SeatCraftBackupPayload): void {
  const json = JSON.stringify(payload, null, 2);
  const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const safeClass = (payload.layout.className || '학급').replace(/[^\w가-힣-]/g, '_');
  const dateTag = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  a.href = url;
  a.download = `SeatCraft_백업_${safeClass}_${dateTag}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
