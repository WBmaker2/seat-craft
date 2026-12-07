import { describe, expect, it } from 'vitest';
import type {
  AnonBalanceTagMap,
  PreviousAssignmentRecord,
  SeatingConstraint,
} from '../types/seating';
import { createPresetLayout } from '../services/layout/layoutPresets';
import { verifySeating } from '../services/solver/constraintVerifier';
import { solveSeatingLocally } from '../services/solver/localFallbackSolver';

describe('localFallbackSolver', () => {
  it('generates 3 distinct 0-violation plans for 28 students in 4 pair-columns with 10 complex constraints', () => {
    const layout = createPresetLayout('PAIR_COLUMNS', 28);
    const studentIds = Array.from({ length: 28 }, (_, i) => i + 1);

    const anonTags: AnonBalanceTagMap = {};
    for (const id of studentIds) {
      anonTags[id] = {
        genderTag: id % 2 === 1 ? 'M' : 'F',
        traitTag: id % 7 === 0 ? 'leader' : undefined,
      };
    }

    const previousHistory: PreviousAssignmentRecord[] = [
      {
        id: 'PREV_1',
        monthLabel: '2026년 11월',
        savedAt: '2026-11-01T00:00:00.000Z',
        layoutMode: 'PAIR_COLUMNS',
        className: '5학년 3반',
        studentCount: 28,
        assignments: {},
        pairs: [
          [1, 2],
          [3, 4],
          [5, 6],
          [7, 8],
          [9, 10],
          [11, 12],
          [13, 14],
          [15, 16],
          [17, 18],
          [19, 20],
          [21, 22],
          [23, 24],
          [25, 26],
          [27, 28],
        ],
        groups: {},
      },
    ];

    const constraints: SeatingConstraint[] = [
      { id: 'C1', type: 'PIN_ROWS', priority: 'HARD', targets: [1, 3], params: { rows: [1] }, label: '1·3번 1행', enabled: true },
      { id: 'C2', type: 'PIN_ROWS', priority: 'HARD', targets: [11, 12], params: { rows: [1, 2] }, label: '11·12번 1~2행', enabled: true },
      { id: 'C3', type: 'SEPARATE_PAIR', priority: 'HARD', targets: [5, 14], params: { minDistance: 1, includeDiagonal: true }, label: '5·14번 분리', enabled: true },
      { id: 'C4', type: 'SEPARATE_PAIR', priority: 'HARD', targets: [2, 9], params: { minDistance: 1, includeDiagonal: true }, label: '2·9번 분리', enabled: true },
      { id: 'C5', type: 'SEPARATE_PAIR', priority: 'HARD', targets: [17, 24], params: { minDistance: 1, includeDiagonal: true }, label: '17·24번 분리', enabled: true },
      { id: 'C6', type: 'SEPARATE_PAIR', priority: 'HARD', targets: [6, 20], params: { minDistance: 1, includeDiagonal: true }, label: '6·20번 분리', enabled: true },
      { id: 'C7', type: 'PAIR_TOGETHER', priority: 'HARD', targets: [15, 22], params: {}, label: '15·22번 짝꿍', enabled: true },
      { id: 'C8', type: 'NO_REPEAT_PARTNER', priority: 'HARD', targets: [], params: { lookbackMonths: 1 }, label: '전월 짝꿍 금지', enabled: true },
      { id: 'C9', type: 'BALANCE_GROUP', priority: 'SOFT', targets: [], params: { attribute: 'genderTag' }, label: '성별 균형', enabled: true },
      { id: 'C10', type: 'BALANCE_GROUP', priority: 'SOFT', targets: [], params: { attribute: 'traitTag' }, label: '리더 균형', enabled: true },
    ];

    const result = solveSeatingLocally(
      layout,
      studentIds,
      constraints,
      previousHistory,
      anonTags,
      20261207,
    );

    expect(result.feasible).toBe(true);
    expect(result.candidates).toHaveLength(3);

    for (const candidate of result.candidates) {
      expect(Object.keys(candidate.assignments)).toHaveLength(28);
      const recheck = verifySeating(
        layout,
        candidate.assignments,
        constraints,
        previousHistory,
        anonTags,
      );
      expect(recheck.isFeasible).toBe(true);
      expect(recheck.hardViolations).toHaveLength(0);
    }

    // Ensure Plan A and Plan B are actually distinct layouts
    expect(JSON.stringify(result.candidates[0].assignments)).not.toEqual(
      JSON.stringify(result.candidates[1].assignments),
    );
  });

  it('returns feasible: false with clear conflict diagnosis when contradictory constraints exist', () => {
    const layout = createPresetLayout('PAIR_COLUMNS', 16);
    const studentIds = Array.from({ length: 16 }, (_, i) => i + 1);
    const constraints: SeatingConstraint[] = [
      { id: 'C_SEP', type: 'SEPARATE_PAIR', priority: 'HARD', targets: [1, 2], params: {}, label: '1·2번 분리', enabled: true },
      { id: 'C_PAIR', type: 'PAIR_TOGETHER', priority: 'HARD', targets: [1, 2], params: {}, label: '1·2번 짝꿍', enabled: true },
    ];

    const result = solveSeatingLocally(layout, studentIds, constraints, [], {}, 42);
    expect(result.feasible).toBe(false);
    expect(result.conflicts.length).toBeGreaterThan(0);
    expect(result.conflicts[0].constraintIds).toContain('C_SEP');
    expect(result.conflicts[0].constraintIds).toContain('C_PAIR');
  });
});
