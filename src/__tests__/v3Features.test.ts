import { describe, expect, it, beforeEach } from 'vitest';
import JSZip from 'jszip';
import type {
  PreviousAssignmentRecord,
  RoleHistoryRecord,
  SeatingConstraint,
} from '../types/seating';
import {
  createPresetLayout,
  paintSeatGroup,
  toggleLayoutAisle,
} from '../services/layout/layoutPresets';
import { diagnoseConflicts } from '../services/solver/constraintVerifier';
import {
  computeRoleFairnessReport,
  computeSeatingFairnessReport,
} from '../services/solver/fairnessAnalytics';
import { solveSeatingLocally } from '../services/solver/localFallbackSolver';
import { createRolesScaledToCount } from '../services/solver/roleSolver';
import { buildSeatingHwpxBytes } from '../services/export/seatingHwpxBuilder';
import {
  createProfile,
  deleteProfile,
  duplicateProfile,
  ensureProfileIndex,
  loadLocalRoster,
  loadSavedLayout,
  saveLayout,
  saveLocalRoster,
  setActiveProfileId,
} from '../services/storage/seatStorage';

class MemoryStorage implements Storage {
  private store = new Map<string, string>();
  get length() {
    return this.store.size;
  }
  clear() {
    this.store.clear();
  }
  getItem(key: string) {
    return this.store.has(key) ? this.store.get(key)! : null;
  }
  key(index: number) {
    return [...this.store.keys()][index] ?? null;
  }
  removeItem(key: string) {
    this.store.delete(key);
  }
  setItem(key: string, value: string) {
    this.store.set(key, String(value));
  }
}

describe('SeatCraft v3 features (Phase 1~3)', () => {
  beforeEach(() => {
    Object.defineProperty(globalThis, 'localStorage', {
      value: new MemoryStorage(),
      configurable: true,
      writable: true,
    });
  });

  it('produces actionable recommendedAction on PIN_ROWS overflow and locked seat conflicts', () => {
    const layout = createPresetLayout('PAIR_COLUMNS', 16); // 4 rows x 6 cols -> row 1 has 6 seats
    const studentIds = Array.from({ length: 16 }, (_, i) => i + 1);
    const overflowConstraints: SeatingConstraint[] = [
      {
        id: 'C_OVERFLOW',
        type: 'PIN_ROWS',
        priority: 'HARD',
        targets: [1, 2, 3, 4, 5, 6, 7], // 7 students pinned to 6 seats in row 1
        params: { rows: [1] },
        label: '1~7번 1행 고정',
        enabled: true,
      },
    ];

    const conflicts = diagnoseConflicts(layout, studentIds, overflowConstraints);
    expect(conflicts.length).toBeGreaterThan(0);
    expect(conflicts[0].recommendedAction?.type).toBe('EXPAND_PIN_ROWS');
    expect(conflicts[0].recommendedAction?.targetRows).toEqual([1, 2]);

    const lockConflicts = diagnoseConflicts(
      layout,
      studentIds,
      [
        {
          id: 'C_PIN1',
          type: 'PIN_ROWS',
          priority: 'HARD',
          targets: [1],
          params: { rows: [1] },
          label: '1번 1행 고정',
          enabled: true,
        },
      ],
      { R3C1: 1 },
    );
    expect(lockConflicts.length).toBeGreaterThan(0);
    expect(lockConflicts[0].recommendedAction?.type).toBe('UNLOCK_SEATS');
    expect(lockConflicts[0].recommendedAction?.seatIds).toEqual(['R3C1']);
  });

  it('computes cumulative seating & role fairness analytics and rewards back-row students in solver', () => {
    const studentIds = [1, 2, 3, 4, 5, 6, 7, 8];
    const history: PreviousAssignmentRecord[] = [
      {
        id: 'H1',
        monthLabel: '2026년 10월',
        savedAt: '2026-10-01T00:00:00Z',
        layoutMode: 'PAIR_COLUMNS',
        className: '5학년 3반',
        studentCount: 8,
        assignments: {
          R1C1: 1,
          R1C2: 2,
          R2C1: 3,
          R2C2: 4,
          R3C1: 5,
          R3C2: 6,
          R4C1: 7,
          R4C2: 8,
        },
        pairs: [
          [1, 2],
          [3, 4],
          [5, 6],
          [7, 8],
        ],
        groups: {},
      },
      {
        id: 'H2',
        monthLabel: '2026년 11월',
        savedAt: '2026-11-01T00:00:00Z',
        layoutMode: 'PAIR_COLUMNS',
        className: '5학년 3반',
        studentCount: 8,
        assignments: {
          R1C1: 1,
          R1C2: 2,
          R2C1: 3,
          R2C2: 4,
          R3C1: 5,
          R3C2: 6,
          R4C1: 7,
          R4C2: 8,
        },
        pairs: [
          [1, 2],
          [3, 4],
          [5, 6],
          [7, 8],
        ],
        groups: {},
      },
    ];

    const report = computeSeatingFairnessReport(history, studentIds);
    expect(report.monthsRecorded).toBe(2);
    expect(report.topRepeatedPairs).toHaveLength(4);
    expect(report.topRepeatedPairs[0].count).toBe(2);

    const s1 = report.studentStats.find((s) => s.anonId === 1)!;
    const s8 = report.studentStats.find((s) => s.anonId === 8)!;
    expect(s1.frontCount).toBe(2);
    expect(s8.backCount).toBe(2);
    expect(s8.frontPriorityScore).toBeGreaterThan(0.5);
    expect(s1.frontPriorityScore).toBeLessThan(-0.5);

    // Solver with fairnessRotationEnabled still produces 0 HARD violations
    const layout = createPresetLayout('PAIR_COLUMNS', 12);
    const solved = solveSeatingLocally(
      layout,
      Array.from({ length: 12 }, (_, i) => i + 1),
      [],
      history,
      {},
      42,
      {},
      true,
    );
    expect(solved.feasible).toBe(true);
    expect(solved.candidates[0].hardViolations).toBe(0);

    // Role fairness report
    const roles = createRolesScaledToCount(8);
    const roleHist: RoleHistoryRecord[] = [
      {
        id: 'R1',
        monthLabel: '10월',
        savedAt: '2026-10-01T00:00:00Z',
        className: '5학년 3반',
        assignments: { 1: roles[0].id, 2: roles[1].id },
        roleNames: { [roles[0].id]: roles[0].name, [roles[1].id]: roles[1].name },
      },
      {
        id: 'R2',
        monthLabel: '11월',
        savedAt: '2026-11-01T00:00:00Z',
        className: '5학년 3반',
        assignments: { 1: roles[0].id, 2: roles[2].id },
        roleNames: { [roles[0].id]: roles[0].name, [roles[2].id]: roles[2].name },
      },
    ];
    const roleReport = computeRoleFairnessReport(roleHist, roles, [1, 2]);
    expect(roleReport.studentStats[0].repeatedRoleNames.length).toBe(1);
    expect(roleReport.studentStats[1].uniqueRoleCount).toBe(2);
  });

  it('builds combined 2-page Student+Teacher HWPX with pageBreak="1" and uncompressed mimetype', async () => {
    const layout = createPresetLayout('GROUPS', 12, { groupSize: 4, className: '5학년 3반' });
    const assignments: Record<string, number> = {};
    let idx = 1;
    for (const s of layout.seats) {
      if (!s.disabled && idx <= 12) {
        assignments[s.seatId] = idx++;
      }
    }

    const bytes = await buildSeatingHwpxBytes({
      layout,
      assignments,
      roster: { 1: { anonId: 1, name: '김하늘', genderTag: 'F', traitTag: 'leader' } },
      perspective: 'BOTH',
      orientation: 'LANDSCAPE',
      showNames: true,
    });

    // Verify PKZIP header & STORE compression on first entry (mimetype)
    expect(bytes[0]).toBe(0x50);
    expect(bytes[1]).toBe(0x4b);
    const compressionMethod = bytes[8] | (bytes[9] << 8);
    expect(compressionMethod).toBe(0);

    const zip = await JSZip.loadAsync(bytes);
    const sectionXml = (await zip.file('Contents/section0.xml')?.async('string')) ?? '';
    expect(sectionXml).toContain('pageBreak="1"');
    expect(sectionXml).toContain('[ 칠  판 ]');
    expect(sectionXml).toContain('[ 칠  판 · 교  탁 ]');
    expect(sectionXml).toContain('id="101"');
    expect(sectionXml).toContain('id="201"');
    expect(sectionXml).toContain('모둠별 역할 기입표');
  });

  it('migrates legacy v1 storage keys into default profile and isolates multi-class profiles', () => {
    // Seed legacy flat keys before ensureProfileIndex runs
    globalThis.localStorage.setItem(
      'seat-craft:layout:v1',
      JSON.stringify(createPresetLayout('PAIR_COLUMNS', 20, { className: '기존 4학년 1반' })),
    );
    globalThis.localStorage.setItem(
      'seat-craft:local-roster:v1',
      JSON.stringify({ 1: { anonId: 1, name: '이서준', genderTag: 'M', traitTag: '' } }),
    );

    const index = ensureProfileIndex();
    expect(index.profiles).toHaveLength(1);
    expect(index.profiles[0].name).toBe('기존 4학년 1반');
    expect(loadLocalRoster('default')[1]?.name).toBe('이서준');

    // Create isolated second profile
    const { profile: second } = createProfile('과학 동아리');
    saveLocalRoster({ 1: { anonId: 1, name: '박지민', genderTag: 'F', traitTag: '' } }, second.id);
    saveLayout(createPresetLayout('GROUPS', 12, { className: '과학 동아리' }), second.id);

    expect(loadLocalRoster('default')[1]?.name).toBe('이서준');
    expect(loadLocalRoster(second.id)[1]?.name).toBe('박지민');
    expect(loadSavedLayout(second.id)?.className).toBe('과학 동아리');

    // Duplicate & delete profile
    const { profile: dup } = duplicateProfile(second.id, '과학 동아리 2반');
    expect(loadLocalRoster(dup.id)[1]?.name).toBe('박지민');
    expect(loadSavedLayout(dup.id)?.className).toBe('과학 동아리 2반');

    setActiveProfileId('default');
    const afterDelete = deleteProfile(dup.id);
    expect(afterDelete.profiles.some((p) => p.id === dup.id)).toBe(false);
  });

  it('supports CUSTOM layout aisle toggling and seat group painting', () => {
    let layout = createPresetLayout('CUSTOM', 16);
    expect(layout.aisleAfterCols).toEqual([2, 4]);

    layout = toggleLayoutAisle(layout, 3);
    expect(layout.aisleAfterCols).toEqual([2, 3, 4]);
    layout = toggleLayoutAisle(layout, 2);
    expect(layout.aisleAfterCols).toEqual([3, 4]);

    layout = paintSeatGroup(layout, 'R1C1', 'G5');
    expect(layout.seats.find((s) => s.seatId === 'R1C1')?.groupId).toBe('G5');
  });
});
