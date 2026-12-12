import type {
  AnonBalanceTagMap,
  ClassroomLayout,
  ConflictDiagnosis,
  LockedSeatMap,
  PreviousAssignmentRecord,
  SeatCell,
  SeatingCandidate,
  SeatingConstraint,
} from '../../types/seating';
import { getActiveSeats } from '../layout/layoutPresets';
import {
  areSeatsPairedTogether,
  buildForbiddenHistoryPairs,
  diagnoseConflicts,
  isPairViolatingSeparation,
  verifySeating,
} from './constraintVerifier';
import { buildFrontPriorityMap } from './fairnessAnalytics';

export interface LocalSolveResult {
  feasible: boolean;
  candidates: SeatingCandidate[];
  conflicts: ConflictDiagnosis[];
}

function mulberry32(seed: number): () => number {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffleInPlace<T>(arr: T[], rand: () => number): T[] {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

interface CompiledHardRules {
  allowedRows: Map<number, Set<number>>;
  separations: Map<number, Array<{ other: number; params: SeatingConstraint['params'] }>>;
  pairTogether: Map<number, number[]>;
  forbiddenHistoryPairs: Set<string>;
}

function pairKey(a: number, b: number): string {
  return a < b ? `${a}-${b}` : `${b}-${a}`;
}

function compileHardRules(
  layout: ClassroomLayout,
  constraints: SeatingConstraint[],
  previousHistory: PreviousAssignmentRecord[],
): CompiledHardRules {
  const allowedRows = new Map<number, Set<number>>();
  const separations = new Map<
    number,
    Array<{ other: number; params: SeatingConstraint['params'] }>
  >();
  const pairTogether = new Map<number, number[]>();
  const forbiddenHistoryPairs = new Set<string>();

  for (const c of constraints) {
    if (!c.enabled || c.priority !== 'HARD') continue;

    if (c.type === 'PIN_ROWS') {
      const rows = new Set(c.params.rows ?? [1]);
      for (const id of c.targets) {
        const cur = allowedRows.get(id);
        if (!cur) {
          allowedRows.set(id, new Set(rows));
        } else {
          allowedRows.set(id, new Set([...cur].filter((r) => rows.has(r))));
        }
      }
    } else if (c.type === 'SEPARATE_PAIR') {
      for (let i = 0; i < c.targets.length; i++) {
        for (let j = i + 1; j < c.targets.length; j++) {
          const a = c.targets[i];
          const b = c.targets[j];
          const listA = separations.get(a) ?? [];
          listA.push({ other: b, params: c.params });
          separations.set(a, listA);

          const listB = separations.get(b) ?? [];
          listB.push({ other: a, params: c.params });
          separations.set(b, listB);
        }
      }
    } else if (c.type === 'PAIR_TOGETHER' && c.targets.length >= 2) {
      const [a, b] = c.targets;
      const listA = pairTogether.get(a) ?? [];
      listA.push(b);
      pairTogether.set(a, listA);

      const listB = pairTogether.get(b) ?? [];
      listB.push(a);
      pairTogether.set(b, listB);
    } else if (c.type === 'NO_REPEAT_PARTNER') {
      const lookback = c.params.lookbackMonths ?? 1;
      const forbidden = buildForbiddenHistoryPairs(
        previousHistory,
        lookback,
        layout.mode === 'GROUPS',
      );
      forbidden.forEach((k) => forbiddenHistoryPairs.add(k));
    }
  }

  return { allowedRows, separations, pairTogether, forbiddenHistoryPairs };
}

function isPlacementHardValid(
  studentId: number,
  seat: SeatCell,
  assignedSeatByStudent: Map<number, SeatCell>,
  assignedStudentBySeat: Map<string, number>,
  layout: ClassroomLayout,
  hardRules: CompiledHardRules,
): boolean {
  // 1. PIN_ROWS check
  const allowed = hardRules.allowedRows.get(studentId);
  if (allowed && !allowed.has(seat.row)) {
    return false;
  }

  // 2. SEPARATE_PAIR check against already-placed students
  const sepList = hardRules.separations.get(studentId);
  if (sepList) {
    for (const { other, params } of sepList) {
      const otherSeat = assignedSeatByStudent.get(other);
      if (otherSeat && isPairViolatingSeparation(seat, otherSeat, layout.mode, params)) {
        return false;
      }
    }
  }

  // 3. PAIR_TOGETHER check against already-placed partners
  const partnerList = hardRules.pairTogether.get(studentId);
  if (partnerList) {
    for (const partner of partnerList) {
      const partnerSeat = assignedSeatByStudent.get(partner);
      if (partnerSeat && !areSeatsPairedTogether(seat, partnerSeat, layout.mode)) {
        return false;
      }
    }
  }

  // 4. NO_REPEAT_PARTNER check against already-placed seatmates/groupmates
  if (hardRules.forbiddenHistoryPairs.size > 0) {
    for (const [otherSeatId, otherStudent] of assignedStudentBySeat.entries()) {
      if (!hardRules.forbiddenHistoryPairs.has(pairKey(studentId, otherStudent))) continue;
      const otherSeat = assignedSeatByStudent.get(otherStudent);
      if (!otherSeat || otherSeat.seatId !== otherSeatId) continue;

      const samePair = Boolean(seat.pairId && otherSeat.pairId && seat.pairId === otherSeat.pairId);
      const sameGroup =
        layout.mode === 'GROUPS' &&
        Boolean(seat.groupId && otherSeat.groupId && seat.groupId === otherSeat.groupId);
      if (samePair || sameGroup) {
        return false;
      }
    }
  }

  return true;
}

function solveSingleAttempt(
  layout: ClassroomLayout,
  activeSeats: SeatCell[],
  studentIds: number[],
  hardRules: CompiledHardRules,
  rand: () => number,
  maxSteps: number,
  lockedSeats: LockedSeatMap = {},
): Record<string, number> | null {
  const activeSeatById = new Map(activeSeats.map((s) => [s.seatId, s]));
  const assignedSeatByStudent = new Map<number, SeatCell>();
  const assignedStudentBySeat = new Map<string, number>();

  // Pre-assign locked seats
  const lockedStudents = new Set<number>();
  for (const [seatId, anonId] of Object.entries(lockedSeats)) {
    if (!studentIds.includes(anonId)) continue;
    const seat = activeSeatById.get(seatId);
    if (!seat) return null;
    if (
      !isPlacementHardValid(
        anonId,
        seat,
        assignedSeatByStudent,
        assignedStudentBySeat,
        layout,
        hardRules,
      )
    ) {
      return null;
    }
    assignedSeatByStudent.set(anonId, seat);
    assignedStudentBySeat.set(seat.seatId, anonId);
    lockedStudents.add(anonId);
  }

  const remainingStudents = studentIds.filter((id) => !lockedStudents.has(id));

  // Order remaining students by MRV (most constrained first: PIN_ROWS + PAIR_TOGETHER + SEPARATE_PAIR)
  const orderedStudents = [...remainingStudents].sort((a, b) => {
    const score = (id: number) => {
      let s = 0;
      const rows = hardRules.allowedRows.get(id);
      if (rows) s += 100 - rows.size * 10;
      s += (hardRules.pairTogether.get(id)?.length ?? 0) * 60;
      s += (hardRules.separations.get(id)?.length ?? 0) * 20;
      return s;
    };
    const diff = score(b) - score(a);
    return diff !== 0 ? diff : rand() - 0.5;
  });

  // Keep PAIR_TOGETHER partners adjacent in placement order for instant pruning
  const finalOrder: number[] = [];
  const added = new Set<number>(lockedStudents);
  for (const id of orderedStudents) {
    if (added.has(id)) continue;
    finalOrder.push(id);
    added.add(id);
    const partners = hardRules.pairTogether.get(id) ?? [];
    for (const p of partners) {
      if (!added.has(p) && studentIds.includes(p)) {
        finalOrder.push(p);
        added.add(p);
      }
    }
  }

  let steps = 0;

  function backtrack(idx: number): boolean {
    if (idx === finalOrder.length) return true;
    if (++steps > maxSteps) return false;

    const studentId = finalOrder[idx];
    const allowed = hardRules.allowedRows.get(studentId);
    const partners = hardRules.pairTogether.get(studentId) ?? [];
    const placedPartnerSeat = partners
      .map((p) => assignedSeatByStudent.get(p))
      .find((s): s is SeatCell => Boolean(s));

    // Filter candidate seats quickly
    const candidateSeats: SeatCell[] = [];
    for (const seat of activeSeats) {
      if (assignedStudentBySeat.has(seat.seatId)) continue;
      if (allowed && !allowed.has(seat.row)) continue;
      if (placedPartnerSeat && !areSeatsPairedTogether(seat, placedPartnerSeat, layout.mode)) {
        continue;
      }
      candidateSeats.push(seat);
    }

    if (candidateSeats.length === 0) return false;
    shuffleInPlace(candidateSeats, rand);

    for (const seat of candidateSeats) {
      if (
        !isPlacementHardValid(
          studentId,
          seat,
          assignedSeatByStudent,
          assignedStudentBySeat,
          layout,
          hardRules,
        )
      ) {
        continue;
      }

      assignedSeatByStudent.set(studentId, seat);
      assignedStudentBySeat.set(seat.seatId, studentId);

      if (backtrack(idx + 1)) {
        return true;
      }

      assignedSeatByStudent.delete(studentId);
      assignedStudentBySeat.delete(seat.seatId);
    }

    return false;
  }

  if (!backtrack(0)) return null;

  const result: Record<string, number> = {};
  for (const [seatId, studentId] of assignedStudentBySeat.entries()) {
    result[seatId] = studentId;
  }
  return result;
}

function computeFairnessRotationBonus(
  layout: ClassroomLayout,
  assignments: Record<string, number>,
  frontPriorityMap: Record<number, number>,
): number {
  const keys = Object.keys(frontPriorityMap);
  if (keys.length === 0 || layout.rows <= 1) return 0;

  const seatById = new Map(layout.seats.map((s) => [s.seatId, s]));
  let bonus = 0;
  for (const [seatId, anonId] of Object.entries(assignments)) {
    const priority = frontPriorityMap[anonId];
    if (!priority) continue;
    const seat = seatById.get(seatId);
    if (!seat) continue;
    // normFront: +1 at row 1 (front), -1 at last row (back)
    const normRow = (seat.row - 1) / Math.max(1, layout.rows - 1);
    const frontness = 1 - 2 * normRow;
    bonus += priority * frontness * 3;
  }
  return bonus;
}

/**
 * Improves soft constraints, HARD BALANCE_GROUP, and optional multi-month row rotation fairness
 * via fast 2-opt random swaps while preserving 0 violations on all local hard rules.
 */
function optimizeAssignment(
  layout: ClassroomLayout,
  initial: Record<string, number>,
  constraints: SeatingConstraint[],
  previousHistory: PreviousAssignmentRecord[],
  anonTags: AnonBalanceTagMap,
  rand: () => number,
  iterations = 180,
  lockedSeats: LockedSeatMap = {},
  frontPriorityMap: Record<number, number> = {},
): Record<string, number> {
  let best = { ...initial };
  let bestVer = verifySeating(layout, best, constraints, previousHistory, anonTags);
  const hasFairnessRotation = Object.keys(frontPriorityMap).length > 0;

  if (
    bestVer.hardViolations.length === 0 &&
    bestVer.softViolations.length === 0 &&
    !hasFairnessRotation
  ) {
    return best;
  }

  const lockedSeatIds = new Set(Object.keys(lockedSeats));
  const occupiedSeatIds = Object.keys(best).filter((seatId) => !lockedSeatIds.has(seatId));
  if (occupiedSeatIds.length < 2) return best;

  const scoreOf = (
    v: ReturnType<typeof verifySeating>,
    assignmentMap: Record<string, number>,
  ) =>
    -v.hardViolations.length * 10000 +
    v.softScore * 10 -
    v.softViolations.length * 15 +
    (hasFairnessRotation ? computeFairnessRotationBonus(layout, assignmentMap, frontPriorityMap) : 0);

  let bestScore = scoreOf(bestVer, best);

  for (let it = 0; it < iterations; it++) {
    const i = Math.floor(rand() * occupiedSeatIds.length);
    let j = Math.floor(rand() * occupiedSeatIds.length);
    if (i === j) j = (j + 1) % occupiedSeatIds.length;

    const s1 = occupiedSeatIds[i];
    const s2 = occupiedSeatIds[j];
    const trial = { ...best, [s1]: best[s2], [s2]: best[s1] };
    const trialVer = verifySeating(layout, trial, constraints, previousHistory, anonTags);
    const trialScore = scoreOf(trialVer, trial);

    if (trialScore > bestScore) {
      best = trial;
      bestVer = trialVer;
      bestScore = trialScore;
      if (
        bestVer.hardViolations.length === 0 &&
        bestVer.softViolations.length === 0 &&
        !hasFairnessRotation
      ) {
        break;
      }
    }
  }

  return best;
}

function assignmentSignature(assignments: Record<string, number>): string {
  return Object.keys(assignments)
    .sort()
    .map((k) => `${k}:${assignments[k]}`)
    .join('|');
}

function assignmentDifferenceRatio(
  a: Record<string, number>,
  b: Record<string, number>,
): number {
  const keys = Object.keys(a);
  if (keys.length === 0) return 0;
  let diff = 0;
  for (const k of keys) {
    if (a[k] !== b[k]) diff++;
  }
  return diff / keys.length;
}

const PLAN_TITLES: Record<'A' | 'B' | 'C', string> = {
  A: '균형 우선안 (Plan A)',
  B: '대안 배치안 (Plan B)',
  C: '다양성 분산안 (Plan C)',
};

/**
 * Browser-native deterministic backtracking + local search CSP fallback solver.
 * Produces up to 3 distinct valid seating plans with 0 HARD violations.
 */
export function solveSeatingLocally(
  layout: ClassroomLayout,
  studentIds: number[],
  constraints: SeatingConstraint[],
  previousHistory: PreviousAssignmentRecord[] = [],
  anonTags: AnonBalanceTagMap = {},
  baseSeed = Date.now(),
  lockedSeats: LockedSeatMap = {},
  fairnessRotationEnabled = false,
): LocalSolveResult {
  const preConflicts = diagnoseConflicts(layout, studentIds, constraints, lockedSeats);
  if (preConflicts.length > 0) {
    return { feasible: false, candidates: [], conflicts: preConflicts };
  }

  const activeSeats = getActiveSeats(layout);
  const hardRules = compileHardRules(layout, constraints, previousHistory);
  const frontPriorityMap = fairnessRotationEnabled
    ? buildFrontPriorityMap(previousHistory, studentIds)
    : {};

  const validPlans: Array<{
    assignments: Record<string, number>;
    verification: ReturnType<typeof verifySeating>;
    rotationBonus: number;
  }> = [];
  const seenSignatures = new Set<string>();

  const maxRestarts = 48;
  for (let attempt = 0; attempt < maxRestarts && validPlans.length < 9; attempt++) {
    const rand = mulberry32(baseSeed + attempt * 7919 + 13);
    const raw = solveSingleAttempt(
      layout,
      activeSeats,
      studentIds,
      hardRules,
      rand,
      12000,
      lockedSeats,
    );
    if (!raw) continue;

    const optimized = optimizeAssignment(
      layout,
      raw,
      constraints,
      previousHistory,
      anonTags,
      rand,
      fairnessRotationEnabled ? 240 : 160,
      lockedSeats,
      frontPriorityMap,
    );
    const verification = verifySeating(layout, optimized, constraints, previousHistory, anonTags);

    if (verification.isFeasible) {
      const sig = assignmentSignature(optimized);
      if (!seenSignatures.has(sig)) {
        seenSignatures.add(sig);
        validPlans.push({
          assignments: optimized,
          verification,
          rotationBonus: fairnessRotationEnabled
            ? computeFairnessRotationBonus(layout, optimized, frontPriorityMap)
            : 0,
        });
      }
    }
  }

  if (validPlans.length === 0) {
    const hardList = constraints.filter((c) => c.enabled && c.priority === 'HARD');
    const relaxCandidates = hardList.filter(
      (c) => c.type === 'NO_REPEAT_PARTNER' || c.type === 'SEPARATE_PAIR',
    );
    const targetRelaxIds =
      relaxCandidates.length > 0 ? [relaxCandidates[relaxCandidates.length - 1].id] : hardList.slice(-1).map((c) => c.id);

    return {
      feasible: false,
      candidates: [],
      conflicts: [
        {
          constraintIds: hardList.map((c) => c.id),
          reason:
            '현재 설정된 모든 필수(HARD) 제약조건을 동시에 만족하는 배치를 찾지 못했습니다. 분리 조건 또는 이전 짝꿍 제외 조건이 과도하게 겹쳤을 수 있습니다.',
          suggestion:
            '일부 분리 조건이나 이전 짝꿍 중복 금지 조건의 우선순위를 [선호(SOFT)]로 낮추어 다시 실행해 보세요.',
          recommendedAction:
            targetRelaxIds.length > 0
              ? {
                  type: 'RELAX_TO_SOFT',
                  constraintIds: targetRelaxIds,
                  label: '충돌 가능 제약 1건 SOFT 완화 후 재탐색',
                }
              : undefined,
        },
      ],
    };
  }

  // Sort by highest softScore + rotationBonus, then pick up to 3 most diverse solutions
  validPlans.sort(
    (a, b) =>
      b.verification.softScore +
      b.rotationBonus -
      (a.verification.softScore + a.rotationBonus),
  );

  const selected: typeof validPlans = [validPlans[0]];
  for (let k = 1; k < 3; k++) {
    let bestPick: (typeof validPlans)[number] | null = null;
    let bestMetric = -Infinity;

    for (const plan of validPlans) {
      if (selected.includes(plan)) continue;
      const minDiff = Math.min(
        ...selected.map((s) => assignmentDifferenceRatio(s.assignments, plan.assignments)),
      );
      const metric = plan.verification.softScore * 0.6 + minDiff * 40;
      if (metric > bestMetric) {
        bestMetric = metric;
        bestPick = plan;
      }
    }

    if (bestPick) {
      selected.push(bestPick);
    }
  }

  const planIds: Array<'A' | 'B' | 'C'> = ['A', 'B', 'C'];
  const candidates: SeatingCandidate[] = selected.map((item, idx) => {
    const planId = planIds[idx];
    const v = item.verification;
    const fairnessSummary =
      v.softTotal > 0
        ? `필수 제약 ${v.hardPassed}/${v.hardTotal} 완벽 충족 · 선호 제약 ${v.softPassed}/${v.softTotal} 달성 (점수 ${v.softScore}점)`
        : `필수 제약 ${v.hardPassed}/${v.hardTotal} 완벽 충족 · 공정 랜덤 분산 완료`;

    return {
      planId,
      title: PLAN_TITLES[planId],
      assignments: item.assignments,
      hardViolations: v.hardViolations.length,
      softScore: v.softScore,
      fairnessSummary,
      verification: v,
      source: 'local-fallback',
    };
  });

  return {
    feasible: true,
    candidates,
    conflicts: [],
  };
}
