import { describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import type { LocalRosterMap, RolePreferenceMap, SeatingConstraint } from '../types/seating';
import { createPresetLayout, createSchoolLevelLayout } from '../services/layout/layoutPresets';
import { parseConstraintsLocally } from '../services/gemini/localRuleParser';
import {
  computeCandidateComparisonMetrics,
  computeSafeSwapSeatIds,
  seatMatchesZone,
  verifySeating,
} from '../services/solver/constraintVerifier';
import {
  solveMinimalPerturbation,
  solveSeatingLocally,
} from '../services/solver/localFallbackSolver';
import { createRolesScaledToCount, solveRoleAssignments } from '../services/solver/roleSolver';
import { buildSeatingHwpxBytes } from '../services/export/seatingHwpxBuilder';
import { buildBackupPayload } from '../services/storage/seatStorage';
import {
  decryptBackupPayload,
  encryptBackupPayload,
  isEncryptedBackupText,
} from '../services/storage/encryptedBackup';

describe('SeatCraft v4 features', () => {
  it('parses, verifies, and solves PIN_ZONE (window/aisle/center/exclude-window/front-center) & range numbers', () => {
    const layout = createPresetLayout('PAIR_COLUMNS', 24); // 4 rows x 8 cols
    const studentIds = Array.from({ length: 24 }, (_, i) => i + 1);

    const parsed = parseConstraintsLocally(
      '1번~2번 창가 배치\n3번 복도 배치\n4번 앞줄 중앙 배치\n5번 창가 제외',
      studentIds,
      layout,
    );
    expect(parsed).toHaveLength(4);
    expect(parsed[0].type).toBe('PIN_ZONE');
    expect(parsed[0].targets).toEqual([1, 2]);
    expect(parsed[0].params.zone).toBe('WINDOW');
    expect(parsed[1].params.zone).toBe('AISLE');
    expect(parsed[2].params.zone).toBe('FRONT_CENTER');
    expect(parsed[3].params.zone).toBe('EXCLUDE_WINDOW');

    const solved = solveSeatingLocally(layout, studentIds, parsed, [], {}, 777);
    expect(solved.feasible).toBe(true);
    expect(solved.candidates[0].hardViolations).toBe(0);

    const assign = solved.candidates[0].assignments;
    const seatOf = (id: number) => {
      const sid = Object.entries(assign).find(([, v]) => v === id)?.[0];
      return layout.seats.find((s) => s.seatId === sid)!;
    };

    expect(seatMatchesZone(seatOf(1), layout, 'WINDOW')).toBe(true);
    expect(seatMatchesZone(seatOf(2), layout, 'WINDOW')).toBe(true);
    expect(seatMatchesZone(seatOf(3), layout, 'AISLE')).toBe(true);
    expect(seatMatchesZone(seatOf(4), layout, 'FRONT_CENTER')).toBe(true);
    expect(seatMatchesZone(seatOf(5), layout, 'EXCLUDE_WINDOW')).toBe(true);
  });

  it('computes Smart Swap safe seats accurately and filters out hard-violating swaps', () => {
    const layout = createPresetLayout('PAIR_COLUMNS', 12); // 3 rows x 6 cols
    const studentIds = Array.from({ length: 12 }, (_, i) => i + 1);
    const constraints: SeatingConstraint[] = [
      {
        id: 'C_PIN1',
        type: 'PIN_ROWS',
        priority: 'HARD',
        targets: [1],
        params: { rows: [1] },
        label: '1번 1행 고정',
        enabled: true,
      },
    ];

    const solved = solveSeatingLocally(layout, studentIds, constraints, [], {}, 123);
    expect(solved.feasible).toBe(true);
    const assign = solved.candidates[0].assignments;
    const seat1Id = Object.entries(assign).find(([, v]) => v === 1)![0];

    const { safeSeatIds, unsafeReasons } = computeSafeSwapSeatIds({
      layout,
      assignments: assign,
      selectedSeatId: seat1Id,
      constraints,
      previousHistory: [],
      anonTags: {},
      lockedSeats: {},
    });

    // Student 1 is pinned to Row 1 -> swapping with Row 2/3 seats must NOT be in safeSeatIds
    for (const seat of layout.seats) {
      if (seat.disabled || seat.seatId === seat1Id) continue;
      if (seat.row === 1) {
        expect(safeSeatIds.has(seat.seatId)).toBe(true);
      } else {
        expect(safeSeatIds.has(seat.seatId)).toBe(false);
        expect(unsafeReasons[seat.seatId]).toContain('1행');
      }
    }
  });

  it('preserves majority of seats during minimal perturbation refinement while ensuring 0 HARD violations', () => {
    const layout = createPresetLayout('PAIR_COLUMNS', 20);
    const studentIds = Array.from({ length: 20 }, (_, i) => i + 1);
    const initial = solveSeatingLocally(layout, studentIds, [], [], {}, 555);
    expect(initial.feasible).toBe(true);
    const baseAssignments = initial.candidates[0].assignments;

    // Pick a student currently NOT in Row 1 and add a HARD constraint moving them to Row 1
    const backSeatEntry = Object.entries(baseAssignments).find(([sid]) => sid.startsWith('R4') || sid.startsWith('R3'))!;
    const targetStudent = backSeatEntry[1];

    const newConstraint: SeatingConstraint = {
      id: 'C_NEW',
      type: 'PIN_ROWS',
      priority: 'HARD',
      targets: [targetStudent],
      params: { rows: [1] },
      label: `${targetStudent}번 1행 고정`,
      enabled: true,
    };

    const refined = solveMinimalPerturbation({
      layout,
      studentIds,
      currentAssignments: baseAssignments,
      constraints: [newConstraint],
      addedConstraints: [newConstraint],
      baseSeed: 888,
    });

    expect(refined.feasible).toBe(true);
    expect(refined.verification?.isFeasible).toBe(true);
    // At least 16 out of 20 students should keep their exact existing seats!
    expect(refined.unchangedCount).toBeGreaterThanOrEqual(16);
    expect(refined.movedCount).toBeLessThanOrEqual(4);
    expect(verifySeating(layout, refined.assignments, [newConstraint]).isFeasible).toBe(true);
  });

  it('optimizes 1st/2nd/3rd choice preferences in 1-student-1-role assignment', () => {
    const studentIds = Array.from({ length: 12 }, (_, i) => i + 1);
    const roles = createRolesScaledToCount(12);
    const preferences: RolePreferenceMap = {};
    studentIds.forEach((id, idx) => {
      preferences[id] = [
        roles[idx % roles.length].id,
        roles[(idx + 1) % roles.length].id,
        roles[(idx + 2) % roles.length].id,
      ];
    });

    const result = solveRoleAssignments({
      studentIds,
      roles,
      pinnedRoles: {},
      excludedRoles: {},
      history: [],
      noRepeatLookbackMonths: 1,
      preferences,
      seed: 333,
    });

    expect(result.feasible).toBe(true);
    expect(result.preferenceSatisfaction?.totalWithPrefs).toBe(12);
    expect(result.preferenceSatisfaction?.firstChoiceRate).toBeGreaterThanOrEqual(75);
    expect(result.preferenceSatisfaction?.top3ChoiceRate).toBeGreaterThanOrEqual(90);
  });

  it('encrypts and decrypts .seatcraft.enc backup payloads with Web Crypto AES-256-GCM', async () => {
    const layout = createPresetLayout('EXAM', 18, { className: '고2 1반 시험대형' });
    expect(layout.aisleAfterCols).toEqual([1, 2, 3]);
    expect(layout.seats.every((s) => s.pairId === undefined)).toBe(true);

    const schoolLayout = createSchoolLevelLayout('MIDDLE_HIGH_EXAM', 20, '중3 2반');
    expect(schoolLayout.mode).toBe('EXAM');

    const payload = buildBackupPayload({
      includeRoster: true,
      studentCount: 18,
      layout,
      constraints: [],
      lockedSeats: {},
      roster: {
        1: { anonId: 1, name: '비밀학생', genderTag: 'M', traitTag: '', absent: false, preferredZone: 'FRONT' },
        2: { anonId: 2, name: '', genderTag: '', traitTag: '', absent: true },
      },
      seatingHistory: [],
      roles: createRolesScaledToCount(17),
      roleHistory: [],
      rolePreferences: { 1: ['R_BOARD', 'R_LUNCH'] },
    });

    const envelope = await encryptBackupPayload(payload, 'teacher-pass-2026');
    const rawEnc = JSON.stringify(envelope);
    expect(isEncryptedBackupText(rawEnc)).toBe(true);
    expect(rawEnc).not.toContain('비밀학생');

    const decrypted = await decryptBackupPayload(rawEnc, 'teacher-pass-2026');
    expect(decrypted.layout.className).toBe('고2 1반 시험대형');
    expect(decrypted.roster?.[1]?.name).toBe('비밀학생');
    expect(decrypted.roster?.[2]?.absent).toBe(true);
    expect(decrypted.rolePreferences?.[1]).toEqual(['R_BOARD', 'R_LUNCH']);

    await expect(decryptBackupPayload(rawEnc, 'wrong-password')).rejects.toThrow();
  });

  it('exports themed MONO HWPX with integrated 1-student-1-role labels & compact long-name charPr', async () => {
    const layout = createPresetLayout('PAIR_COLUMNS', 8, { className: '5학년 1반' });
    const roster: LocalRosterMap = {
      1: { anonId: 1, name: '남궁민수', genderTag: 'M', traitTag: 'leader', preferredZone: 'FRONT' },
    };
    const assignments = { R1C1: 1, R1C2: 2, R1C3: 3, R1C4: 4, R2C1: 5, R2C2: 6, R2C3: 7, R2C4: 8 };
    const metrics = computeCandidateComparisonMetrics({
      layout,
      candidates: [
        {
          planId: 'A',
          title: 'Plan A',
          assignments,
          hardViolations: 0,
          softScore: 100,
          fairnessSummary: '',
          verification: verifySeating(layout, assignments, []),
          source: 'local-fallback',
        },
      ],
      previousHistory: [],
      roster,
      anonTags: { 1: { genderTag: 'M', traitTag: 'leader', preferredZone: 'FRONT' } },
    });
    expect(metrics[0].zonePrefSatisfactionRate).toBe(100);

    const bytes = await buildSeatingHwpxBytes({
      layout,
      assignments,
      roster,
      perspective: 'STUDENT',
      theme: 'MONO',
      roleLabelsByStudent: { 1: '칠판 지우개' },
      showNames: true,
    });

    const zip = await JSZip.loadAsync(bytes);
    const headerXml = (await zip.file('Contents/header.xml')?.async('string')) ?? '';
    const sectionXml = (await zip.file('Contents/section0.xml')?.async('string')) ?? '';
    expect(headerXml).toContain('charPr id="6"');
    expect(headerXml).toContain('charPr id="7"');
    expect(sectionXml).toContain('charPrIDRef="6"'); // 4-char name auto-shrink
    expect(sectionXml).toContain('[칠판 지우개]');
  });
});
