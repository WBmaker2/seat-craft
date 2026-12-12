import { describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import type { LocalRosterMap, RoleHistoryRecord, SeatingConstraint } from '../types/seating';
import { createPresetLayout } from '../services/layout/layoutPresets';
import { diagnoseConflicts } from '../services/solver/constraintVerifier';
import { solveSeatingLocally } from '../services/solver/localFallbackSolver';
import { computeGroupBalanceStats } from '../services/solver/groupStats';
import {
  createRolesScaledToCount,
  solveRoleAssignments,
} from '../services/solver/roleSolver';
import { buildRoleHwpxBytes } from '../services/export/roleHwpxBuilder';
import { buildBackupPayload, parseBackupJson } from '../services/storage/seatStorage';

describe('SeatCraft v2 features', () => {
  it('preserves locked seats across all 3 candidates and diagnoses locked-seat conflicts', () => {
    const layout = createPresetLayout('PAIR_COLUMNS', 20);
    const studentIds = Array.from({ length: 20 }, (_, i) => i + 1);
    const constraints: SeatingConstraint[] = [
      {
        id: 'C_PIN',
        type: 'PIN_ROWS',
        priority: 'HARD',
        targets: [1],
        params: { rows: [1] },
        label: '1번 1행 고정',
        enabled: true,
      },
      {
        id: 'C_SEP',
        type: 'SEPARATE_PAIR',
        priority: 'HARD',
        targets: [1, 5],
        params: { minDistance: 1, includeDiagonal: true },
        label: '1번·5번 분리',
        enabled: true,
      },
    ];

    const lockedSeats = { R1C1: 1, R3C5: 5, R2C3: 10 };
    const solved = solveSeatingLocally(layout, studentIds, constraints, [], {}, 999, lockedSeats);
    expect(solved.feasible).toBe(true);
    expect(solved.candidates).toHaveLength(3);

    for (const cand of solved.candidates) {
      expect(cand.assignments.R1C1).toBe(1);
      expect(cand.assignments.R3C5).toBe(5);
      expect(cand.assignments.R2C3).toBe(10);
      expect(cand.hardViolations).toBe(0);
    }

    // Conflict: student 1 is pinned to Row 1 but locked onto Row 3
    const conflicts = diagnoseConflicts(layout, studentIds, constraints, { R3C1: 1 });
    expect(conflicts.length).toBeGreaterThan(0);
    expect(conflicts[0].reason).toContain('좌석 잠금');
  });

  it('computes accurate group balance statistics for gender and leaders', () => {
    const layout = createPresetLayout('GROUPS', 8, { groupSize: 4 });
    const roster: LocalRosterMap = {
      1: { anonId: 1, name: '학생1', genderTag: 'M', traitTag: 'leader' },
      2: { anonId: 2, name: '학생2', genderTag: 'M', traitTag: '' },
      3: { anonId: 3, name: '학생3', genderTag: 'F', traitTag: '' },
      4: { anonId: 4, name: '학생4', genderTag: 'F', traitTag: '' },
      5: { anonId: 5, name: '학생5', genderTag: 'M', traitTag: 'leader' },
      6: { anonId: 6, name: '학생6', genderTag: 'M', traitTag: '' },
      7: { anonId: 7, name: '학생7', genderTag: 'F', traitTag: '' },
      8: { anonId: 8, name: '학생8', genderTag: 'F', traitTag: '' },
    };

    const stats = computeGroupBalanceStats(
      layout,
      { R1C1: 1, R1C2: 2, R2C1: 3, R2C2: 4, R1C3: 5, R1C4: 6, R2C3: 7, R2C4: 8 },
      roster,
    );
    expect(stats).toHaveLength(2);
    expect(stats[0].maleCount).toBe(2);
    expect(stats[0].femaleCount).toBe(2);
    expect(stats[0].leaderCount).toBe(1);
    expect(stats[0].isGenderBalanced).toBe(true);
    expect(stats[0].isLeaderBalanced).toBe(true);
  });

  it('solves 1-student-1-role fairly without repeating last month roles and exports valid .hwpx', async () => {
    const studentIds = Array.from({ length: 28 }, (_, i) => i + 1);
    const roles = createRolesScaledToCount(28);
    expect(roles.reduce((s, r) => s + r.capacity, 0)).toBe(28);

    // Month 1 assignment
    const first = solveRoleAssignments({
      studentIds,
      roles,
      pinnedRoles: { 3: roles[0].id },
      excludedRoles: { 5: [roles[1].id] },
      history: [],
      noRepeatLookbackMonths: 1,
      seed: 101,
    });
    expect(first.feasible).toBe(true);
    expect(first.assignments[3]).toBe(roles[0].id);
    expect(first.assignments[5]).not.toBe(roles[1].id);

    // Month 2 assignment avoiding Month 1 repeats
    const history: RoleHistoryRecord[] = [
      {
        id: 'RH_1',
        monthLabel: '2026년 11월 1인 1역할',
        savedAt: '2026-11-01T00:00:00.000Z',
        className: '5학년 3반',
        assignments: first.assignments,
        roleNames: {},
      },
    ];
    const second = solveRoleAssignments({
      studentIds,
      roles,
      pinnedRoles: {},
      excludedRoles: { 5: [roles[1].id] },
      history,
      noRepeatLookbackMonths: 1,
      seed: 202,
    });
    expect(second.feasible).toBe(true);
    expect(second.verification.violations).toHaveLength(0);
    for (const id of studentIds) {
      expect(second.assignments[id]).not.toBe(first.assignments[id]);
    }

    // Role HWPX export verification (mimetype STORE first entry)
    const bytes = await buildRoleHwpxBytes({
      className: '5학년 3반',
      roles,
      assignments: second.assignments,
      roster: { 1: { anonId: 1, name: '김하늘', genderTag: 'F', traitTag: '' } },
      showNames: true,
    });
    expect(bytes[0]).toBe(0x50);
    expect(bytes[1]).toBe(0x4b);
    const compressionMethod = bytes[8] | (bytes[9] << 8);
    expect(compressionMethod).toBe(0);

    const loaded = await JSZip.loadAsync(bytes);
    const sectionXml = (await loaded.file('Contents/section0.xml')?.async('string')) ?? '';
    expect(sectionXml).toContain('1인 1역할 배정표');
    expect(sectionXml).toContain('1번 김하늘');
  });

  it('exports and validates JSON backup payload without leaking API keys', () => {
    const layout = createPresetLayout('PAIR_COLUMNS', 16, { className: '6학년 2반' });
    const roles = createRolesScaledToCount(16);
    const roster: LocalRosterMap = {
      1: { anonId: 1, name: '홍길동', genderTag: 'M', traitTag: 'leader' },
    };

    const payloadNoRoster = buildBackupPayload({
      includeRoster: false,
      studentCount: 16,
      layout,
      constraints: [],
      lockedSeats: { R1C1: 1 },
      roster,
      seatingHistory: [],
      roles,
      roleHistory: [],
    });
    const raw = JSON.stringify(payloadNoRoster);
    expect(raw).not.toContain('홍길동');
    expect(raw).not.toContain('apiKey');

    const restored = parseBackupJson(raw);
    expect(restored.version).toBe(2);
    expect(restored.layout.className).toBe('6학년 2반');
    expect(restored.lockedSeats.R1C1).toBe(1);
    expect(restored.roster).toBeUndefined();
  });
});
