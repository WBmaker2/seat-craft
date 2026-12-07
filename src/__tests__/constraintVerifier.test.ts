import { describe, expect, it } from 'vitest';
import type {
  AnonBalanceTagMap,
  PreviousAssignmentRecord,
  SeatingConstraint,
} from '../types/seating';
import { createPresetLayout } from '../services/layout/layoutPresets';
import { diagnoseConflicts, verifySeating } from '../services/solver/constraintVerifier';

describe('constraintVerifier', () => {
  it('detects PIN_ROWS violations accurately', () => {
    const layout = createPresetLayout('PAIR_COLUMNS', 16); // 3 rows x 6 cols
    const constraints: SeatingConstraint[] = [
      {
        id: 'C1',
        type: 'PIN_ROWS',
        priority: 'HARD',
        targets: [3, 11],
        params: { rows: [1] },
        label: '3번·11번 1행 고정',
        enabled: true,
      },
    ];

    const assignments: Record<string, number> = {
      R1C1: 3,
      R2C1: 11, // Violation: row 2 instead of row 1
    };

    const result = verifySeating(layout, assignments, constraints);
    expect(result.isFeasible).toBe(false);
    expect(result.hardViolations).toHaveLength(1);
    expect(result.hardViolations[0].affectedAnonIds).toContain(11);
  });

  it('detects SEPARATE_PAIR violations on orthogonal, diagonal, and same-group seats', () => {
    const pairLayout = createPresetLayout('PAIR_COLUMNS', 24);
    const sepConstraint: SeatingConstraint[] = [
      {
        id: 'C_SEP',
        type: 'SEPARATE_PAIR',
        priority: 'HARD',
        targets: [5, 14],
        params: { minDistance: 1, includeDiagonal: true, sameGroupForbidden: true },
        label: '5번·14번 분리',
        enabled: true,
      },
    ];

    // Diagonal adjacency (R1C2 and R2C3) -> VIOLATION
    const diagRes = verifySeating(pairLayout, { R1C2: 5, R2C3: 14 }, sepConstraint);
    expect(diagRes.isFeasible).toBe(false);
    expect(diagRes.hardViolations).toHaveLength(1);

    // Distance 2 apart (R1C1 and R3C4) -> PASS
    const farRes = verifySeating(pairLayout, { R1C1: 5, R3C4: 14 }, sepConstraint);
    expect(farRes.isFeasible).toBe(true);
    expect(farRes.hardViolations).toHaveLength(0);

    // GROUPS mode same group -> VIOLATION even if far inside 6-person group
    const groupLayout = createPresetLayout('GROUPS', 24, { groupSize: 6 });
    const sameGroupRes = verifySeating(groupLayout, { R1C1: 5, R3C2: 14 }, sepConstraint);
    expect(sameGroupRes.isFeasible).toBe(false);
  });

  it('detects PAIR_TOGETHER and NO_REPEAT_PARTNER violations', () => {
    const layout = createPresetLayout('PAIR_COLUMNS', 16);
    const history: PreviousAssignmentRecord[] = [
      {
        id: 'H1',
        monthLabel: '2026년 11월',
        savedAt: '2026-11-01T00:00:00.000Z',
        layoutMode: 'PAIR_COLUMNS',
        className: '5학년 3반',
        studentCount: 16,
        assignments: {},
        pairs: [[1, 2]],
        groups: {},
      },
    ];

    const constraints: SeatingConstraint[] = [
      {
        id: 'C_PAIR',
        type: 'PAIR_TOGETHER',
        priority: 'HARD',
        targets: [7, 8],
        params: {},
        label: '7번·8번 짝꿍',
        enabled: true,
      },
      {
        id: 'C_HIST',
        type: 'NO_REPEAT_PARTNER',
        priority: 'HARD',
        targets: [],
        params: { lookbackMonths: 1 },
        label: '전월 짝꿍 중복 금지',
        enabled: true,
      },
    ];

    // 1 and 2 repeat as pair P-1-1, while 7 and 8 are split across pairs -> 2 violations
    const bad = verifySeating(
      layout,
      { R1C1: 1, R1C2: 2, R1C3: 7, R2C3: 8 },
      constraints,
      history,
    );
    expect(bad.isFeasible).toBe(false);
    expect(bad.hardViolations).toHaveLength(2);

    // 1 and 2 separated into different pairs, 7 and 8 paired in P-1-2 -> PASS
    const good = verifySeating(
      layout,
      { R1C1: 1, R2C1: 2, R1C3: 7, R1C4: 8 },
      constraints,
      history,
    );
    expect(good.isFeasible).toBe(true);
    expect(good.hardViolations).toHaveLength(0);
  });

  it('detects BALANCE_GROUP imbalance across groups', () => {
    const layout = createPresetLayout('GROUPS', 8, { groupSize: 4 });
    const anonTags: AnonBalanceTagMap = {
      1: { genderTag: 'M' },
      2: { genderTag: 'M' },
      3: { genderTag: 'M' },
      4: { genderTag: 'M' },
      5: { genderTag: 'F' },
      6: { genderTag: 'F' },
      7: { genderTag: 'F' },
      8: { genderTag: 'F' },
    };
    const constraints: SeatingConstraint[] = [
      {
        id: 'C_BAL',
        type: 'BALANCE_GROUP',
        priority: 'SOFT',
        targets: [],
        params: { attribute: 'genderTag' },
        label: '성별 균형',
        enabled: true,
      },
    ];

    // G1 all M, G2 all F -> unbalanced
    const unbalanced = verifySeating(
      layout,
      { R1C1: 1, R1C2: 2, R2C1: 3, R2C2: 4, R1C3: 5, R1C4: 6, R2C3: 7, R2C4: 8 },
      constraints,
      [],
      anonTags,
    );
    expect(unbalanced.softViolations.length).toBeGreaterThan(0);

    // G1: 2M 2F, G2: 2M 2F -> balanced
    const balanced = verifySeating(
      layout,
      { R1C1: 1, R1C2: 2, R2C1: 5, R2C2: 6, R1C3: 3, R1C4: 4, R2C3: 7, R2C4: 8 },
      constraints,
      [],
      anonTags,
    );
    expect(balanced.softViolations).toHaveLength(0);
    expect(balanced.softScore).toBe(100);
  });

  it('diagnoses mathematical row-pin overflow conflicts (6 students pinned to 4 front-row seats)', () => {
    const layout = createPresetLayout('PAIR_COLUMNS', 16); // Row 1 has 6 seats; disable 2 to leave 4
    layout.seats.forEach((s) => {
      if (s.row === 1 && s.col >= 5) s.disabled = true;
    });

    const studentIds = Array.from({ length: 14 }, (_, i) => i + 1);
    const constraints: SeatingConstraint[] = [
      {
        id: 'PIN_A',
        type: 'PIN_ROWS',
        priority: 'HARD',
        targets: [1, 2, 3, 4, 5, 6],
        params: { rows: [1] },
        label: '1~6번 1행 고정',
        enabled: true,
      },
    ];

    const conflicts = diagnoseConflicts(layout, studentIds, constraints);
    expect(conflicts.length).toBeGreaterThan(0);
    expect(conflicts[0].constraintIds).toContain('PIN_A');
    expect(conflicts[0].reason).toContain('4석');
    expect(conflicts[0].reason).toContain('6명');
  });
});
