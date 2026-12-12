import type {
  AnonBalanceTagMap,
  CandidateComparisonMetric,
  ClassroomLayout,
  ConflictDiagnosis,
  ConstraintViolation,
  LocalRosterMap,
  LockedSeatMap,
  PreviousAssignmentRecord,
  SeatCell,
  SeatZonePreference,
  SeatZoneType,
  SeatingCandidate,
  SeatingConstraint,
  VerificationResult,
} from '../../types/seating';
import { extractPartnersAndGroups, getActiveSeats } from '../layout/layoutPresets';
import { computeGroupBalanceStats } from './groupStats';

function pairKey(a: number, b: number): string {
  return a < b ? `${a}-${b}` : `${b}-${a}`;
}

export const SEAT_ZONE_LABELS: Record<SeatZoneType, string> = {
  WINDOW: '창가쪽(1열)',
  AISLE: '복도쪽(끝열)',
  CENTER: '중앙열',
  EXCLUDE_WINDOW: '창가 제외',
  FRONT_CENTER: '앞줄 중앙(1~2행 중앙열)',
};

/**
 * Deterministically evaluates whether a seat cell belongs to a given classroom zone.
 * Column 1 = window side (left in student view), Column `layout.cols` = hallway/aisle side.
 */
export function seatMatchesZone(
  seat: SeatCell,
  layout: ClassroomLayout,
  zone?: SeatZoneType,
  cols?: number[],
): boolean {
  if (cols && cols.length > 0) {
    return cols.includes(seat.col);
  }
  if (!zone) return true;

  const totalCols = Math.max(1, layout.cols);
  const centerCols = new Set<number>();
  if (totalCols <= 2) {
    for (let c = 1; c <= totalCols; c++) centerCols.add(c);
  } else if (totalCols === 3 || totalCols === 4) {
    centerCols.add(2);
    if (totalCols === 4) centerCols.add(3);
  } else {
    // Exclude outermost 1 column on each side (or 2 on 8+ cols)
    const trim = totalCols >= 8 ? 2 : 1;
    for (let c = 1 + trim; c <= totalCols - trim; c++) {
      centerCols.add(c);
    }
  }

  switch (zone) {
    case 'WINDOW':
      return seat.col === 1;
    case 'AISLE':
      return seat.col === totalCols;
    case 'CENTER':
      return centerCols.has(seat.col);
    case 'EXCLUDE_WINDOW':
      return seat.col !== 1;
    case 'FRONT_CENTER': {
      const frontMax = layout.rows >= 2 ? 2 : 1;
      return seat.row <= frontMax && centerCols.has(seat.col);
    }
    default:
      return true;
  }
}

export function seatMatchesPreference(
  seat: SeatCell,
  layout: ClassroomLayout,
  pref: Exclude<SeatZonePreference, ''>,
): boolean {
  const maxRow = Math.max(2, layout.rows);
  const frontMax = maxRow >= 4 ? 2 : 1;
  const backMin = maxRow >= 4 ? maxRow - 1 : maxRow;

  switch (pref) {
    case 'FRONT':
      return seat.row <= frontMax;
    case 'BACK':
      return seat.row >= backMin;
    case 'MIDDLE':
      return seat.row > frontMax && seat.row < backMin;
    case 'WINDOW':
      return seatMatchesZone(seat, layout, 'WINDOW');
    case 'CENTER':
      return seatMatchesZone(seat, layout, 'CENTER');
    case 'AISLE':
      return seatMatchesZone(seat, layout, 'AISLE');
    default:
      return true;
  }
}

export function isPairViolatingSeparation(
  seatA: SeatCell,
  seatB: SeatCell,
  layoutMode: ClassroomLayout['mode'],
  params: SeatingConstraint['params'],
): boolean {
  const minDistance = params.minDistance ?? 1;
  const includeDiagonal = params.includeDiagonal !== false;
  const sameGroupForbidden = params.sameGroupForbidden !== false;

  const dr = Math.abs(seatA.row - seatB.row);
  const dc = Math.abs(seatA.col - seatB.col);

  const dist = includeDiagonal ? Math.max(dr, dc) : dr + dc;
  if (dist <= minDistance) {
    return true;
  }

  if (seatA.pairId && seatB.pairId && seatA.pairId === seatB.pairId) {
    return true;
  }

  if (
    sameGroupForbidden &&
    layoutMode === 'GROUPS' &&
    seatA.groupId &&
    seatB.groupId &&
    seatA.groupId === seatB.groupId
  ) {
    return true;
  }

  return false;
}

export function areSeatsPairedTogether(
  seatA: SeatCell,
  seatB: SeatCell,
  layoutMode: ClassroomLayout['mode'],
): boolean {
  if (layoutMode === 'GROUPS') {
    return Boolean(seatA.groupId && seatA.groupId === seatB.groupId);
  }
  if (seatA.pairId && seatB.pairId && seatA.pairId === seatB.pairId) {
    return true;
  }
  return seatA.row === seatB.row && Math.abs(seatA.col - seatB.col) === 1;
}

/**
 * Builds the set of forbidden historical partner pairs for NO_REPEAT_PARTNER.
 */
export function buildForbiddenHistoryPairs(
  previousHistory: PreviousAssignmentRecord[],
  lookbackMonths: number,
  includeGroupPeers: boolean,
): Set<string> {
  const recent = previousHistory.slice(0, Math.max(1, lookbackMonths));
  const forbidden = new Set<string>();

  for (const rec of recent) {
    for (const [a, b] of rec.pairs) {
      forbidden.add(pairKey(a, b));
    }
    if (includeGroupPeers && rec.groups) {
      for (const members of Object.values(rec.groups)) {
        for (let i = 0; i < members.length; i++) {
          for (let j = i + 1; j < members.length; j++) {
            forbidden.add(pairKey(members[i], members[j]));
          }
        }
      }
    }
  }

  return forbidden;
}

/**
 * 100% deterministic verification of all active HARD and SOFT constraints.
 */
export function verifySeating(
  layout: ClassroomLayout,
  assignments: Record<string, number>,
  constraints: SeatingConstraint[],
  previousHistory: PreviousAssignmentRecord[] = [],
  anonTags: AnonBalanceTagMap = {},
): VerificationResult {
  const seatById = new Map<string, SeatCell>(layout.seats.map((s) => [s.seatId, s]));
  const seatByStudent = new Map<number, SeatCell>();
  const hardViolations: ConstraintViolation[] = [];
  const softViolations: ConstraintViolation[] = [];

  // Structural integrity checks
  for (const [seatId, anonId] of Object.entries(assignments)) {
    const seat = seatById.get(seatId);
    if (!seat) continue;
    if (seat.disabled) {
      hardViolations.push({
        constraintId: 'SYSTEM_DISABLED_SEAT',
        type: 'PIN_ROWS',
        priority: 'HARD',
        message: `${anonId}번 학생이 비활성화된 빈자리(${seatId})에 배정되었습니다.`,
        affectedSeatIds: [seatId],
        affectedAnonIds: [anonId],
      });
      continue;
    }
    const existingSeat = seatByStudent.get(anonId);
    if (existingSeat) {
      hardViolations.push({
        constraintId: 'SYSTEM_DUPLICATE_STUDENT',
        type: 'PIN_ROWS',
        priority: 'HARD',
        message: `${anonId}번 학생이 두 자리(${existingSeat.seatId}, ${seatId})에 중복 배정되었습니다.`,
        affectedSeatIds: [existingSeat.seatId, seatId],
        affectedAnonIds: [anonId],
      });
    } else {
      seatByStudent.set(anonId, seat);
    }
  }

  const enabledConstraints = constraints.filter((c) => c.enabled);
  let hardTotal = 0;
  let hardPassed = 0;
  let softTotal = 0;
  let softPassed = 0;

  for (const constraint of enabledConstraints) {
    const currentViolations: ConstraintViolation[] = [];

    if (constraint.type === 'PIN_ROWS') {
      const allowedRows = new Set(constraint.params.rows ?? [1]);
      for (const anonId of constraint.targets) {
        const seat = seatByStudent.get(anonId);
        if (!seat) continue;
        if (!allowedRows.has(seat.row)) {
          const rowText = [...allowedRows].sort((a, b) => a - b).join('·');
          currentViolations.push({
            constraintId: constraint.id,
            type: constraint.type,
            priority: constraint.priority,
            message: `${anonId}번이 지정 행(${rowText}행)이 아닌 ${seat.row}행에 배정되었습니다.`,
            affectedSeatIds: [seat.seatId],
            affectedAnonIds: [anonId],
          });
        }
      }
    } else if (constraint.type === 'PIN_ZONE') {
      const { zone, cols } = constraint.params;
      for (const anonId of constraint.targets) {
        const seat = seatByStudent.get(anonId);
        if (!seat) continue;
        if (!seatMatchesZone(seat, layout, zone, cols)) {
          const zoneLabel = zone
            ? SEAT_ZONE_LABELS[zone]
            : cols?.length
              ? `${cols.join('·')}열`
              : '지정 구역';
          currentViolations.push({
            constraintId: constraint.id,
            type: constraint.type,
            priority: constraint.priority,
            message: `${anonId}번이 지정 구역(${zoneLabel})이 아닌 ${seat.row}행 ${seat.col}열에 배정되었습니다.`,
            affectedSeatIds: [seat.seatId],
            affectedAnonIds: [anonId],
          });
        }
      }
    } else if (constraint.type === 'SEPARATE_PAIR') {
      const targets = constraint.targets;
      for (let i = 0; i < targets.length; i++) {
        for (let j = i + 1; j < targets.length; j++) {
          const a = targets[i];
          const b = targets[j];
          const seatA = seatByStudent.get(a);
          const seatB = seatByStudent.get(b);
          if (!seatA || !seatB) continue;
          if (isPairViolatingSeparation(seatA, seatB, layout.mode, constraint.params)) {
            currentViolations.push({
              constraintId: constraint.id,
              type: constraint.type,
              priority: constraint.priority,
              message: `${a}번과 ${b}번 분리 조건 위반 (인접 또는 같은 모둠/짝 배치)`,
              affectedSeatIds: [seatA.seatId, seatB.seatId],
              affectedAnonIds: [a, b],
            });
          }
        }
      }
    } else if (constraint.type === 'PAIR_TOGETHER') {
      const targets = constraint.targets;
      if (targets.length >= 2) {
        const a = targets[0];
        const b = targets[1];
        const seatA = seatByStudent.get(a);
        const seatB = seatByStudent.get(b);
        if (seatA && seatB && !areSeatsPairedTogether(seatA, seatB, layout.mode)) {
          currentViolations.push({
            constraintId: constraint.id,
            type: constraint.type,
            priority: constraint.priority,
            message: `${a}번과 ${b}번 짝꿍/같은 모둠 조건 미충족`,
            affectedSeatIds: [seatA.seatId, seatB.seatId],
            affectedAnonIds: [a, b],
          });
        }
      }
    } else if (constraint.type === 'NO_REPEAT_PARTNER') {
      const lookback = constraint.params.lookbackMonths ?? 1;
      const includeGroups = layout.mode === 'GROUPS';
      const forbidden = buildForbiddenHistoryPairs(previousHistory, lookback, includeGroups);

      if (forbidden.size > 0) {
        const { pairs, groups } = extractPartnersAndGroups(layout, assignments);
        const checked = new Set<string>();

        const candidatePairs: [number, number][] = [...pairs];
        if (includeGroups) {
          for (const members of Object.values(groups)) {
            for (let i = 0; i < members.length; i++) {
              for (let j = i + 1; j < members.length; j++) {
                candidatePairs.push([members[i], members[j]]);
              }
            }
          }
        }

        for (const [a, b] of candidatePairs) {
          const k = pairKey(a, b);
          if (checked.has(k)) continue;
          checked.add(k);
          if (forbidden.has(k)) {
            const seatA = seatByStudent.get(a);
            const seatB = seatByStudent.get(b);
            currentViolations.push({
              constraintId: constraint.id,
              type: constraint.type,
              priority: constraint.priority,
              message: `${a}번과 ${b}번이 이전 배치 짝꿍/모둠원과 중복되었습니다.`,
              affectedSeatIds: [seatA?.seatId, seatB?.seatId].filter(Boolean) as string[],
              affectedAnonIds: [a, b],
            });
          }
        }
      }
    } else if (constraint.type === 'BALANCE_GROUP') {
      const attr = constraint.params.attribute ?? 'genderTag';
      const { groups } = extractPartnersAndGroups(layout, assignments);
      const activeGroups = Object.entries(groups).filter(([, members]) => members.length >= 2);

      if (activeGroups.length >= 2) {
        // Gather distinct values for this attribute across seated students
        const distinctValues = new Set<string>();
        for (const [, members] of activeGroups) {
          for (const id of members) {
            const val = anonTags[id]?.[attr];
            if (val) distinctValues.add(val);
          }
        }

        for (const val of distinctValues) {
          const counts = activeGroups.map(([gid, members]) => ({
            gid,
            members,
            count: members.filter((id) => anonTags[id]?.[attr] === val).length,
          }));
          const minC = Math.min(...counts.map((c) => c.count));
          const maxC = Math.max(...counts.map((c) => c.count));

          if (maxC - minC > 1) {
            const maxGroup = counts.find((c) => c.count === maxC)!;
            const affectedSeatIds = maxGroup.members
              .map((id) => seatByStudent.get(id)?.seatId)
              .filter(Boolean) as string[];
            const attrLabel = attr === 'genderTag' ? `성별(${val})` : `역할/성향(${val})`;
            currentViolations.push({
              constraintId: constraint.id,
              type: constraint.type,
              priority: constraint.priority,
              message: `${attrLabel} 모둠 균형 편차 초과 (최소 ${minC}명 ~ 최대 ${maxC}명, ${maxGroup.gid})`,
              affectedSeatIds,
              affectedAnonIds: maxGroup.members,
            });
          }
        }
      }
    }

    if (constraint.priority === 'HARD') {
      hardTotal++;
      if (currentViolations.length === 0) {
        hardPassed++;
      } else {
        hardViolations.push(...currentViolations);
      }
    } else {
      softTotal++;
      if (currentViolations.length === 0) {
        softPassed++;
      } else {
        softViolations.push(...currentViolations);
      }
    }
  }

  const softScore =
    softTotal === 0
      ? 100
      : Math.max(0, Math.round(((softPassed / softTotal) * 100) - Math.min(20, softViolations.length * 3)));

  const isFeasible = hardViolations.length === 0;
  const summary = isFeasible
    ? `필수 제약 ${hardPassed}/${hardTotal} 충족 · 선호 점수 ${softScore}점`
    : `필수 제약 위반 ${hardViolations.length}건 발생 (${hardPassed}/${hardTotal} 충족)`;

  return {
    hardViolations,
    softViolations,
    hardPassed,
    hardTotal,
    softPassed,
    softTotal,
    softScore,
    isFeasible,
    summary,
  };
}

/**
 * Mathematical pre-flight and infeasibility conflict diagnosis.
 * Pinpoints exact conflicting constraint IDs and provides actionable Korean suggestions.
 */
export function diagnoseConflicts(
  layout: ClassroomLayout,
  studentIds: number[],
  constraints: SeatingConstraint[],
  lockedSeats: LockedSeatMap = {},
): ConflictDiagnosis[] {
  const conflicts: ConflictDiagnosis[] = [];
  const activeSeats = getActiveSeats(layout);
  const hardConstraints = constraints.filter((c) => c.enabled && c.priority === 'HARD');
  const seatById = new Map<string, SeatCell>(layout.seats.map((s) => [s.seatId, s]));

  // 0. Locked seat integrity & conflict checks
  const lockedEntries = Object.entries(lockedSeats).filter(([, id]) => studentIds.includes(id));
  const lockedSeatByStudent = new Map<number, SeatCell>();
  for (const [seatId, anonId] of lockedEntries) {
    const seat = seatById.get(seatId);
    if (!seat || seat.disabled) {
      conflicts.push({
        constraintIds: [],
        reason: `${anonId}번 학생이 비활성화된 빈자리(${seatId})에 잠금 고정되어 있습니다.`,
        suggestion: `${seatId} 좌석의 잠금을 해제하거나 빈자리를 다시 활성화해 주세요.`,
        recommendedAction: {
          type: 'UNLOCK_SEATS',
          seatIds: [seatId],
          label: `${seatId} 잠금 해제 후 재탐색`,
        },
      });
      continue;
    }
    lockedSeatByStudent.set(anonId, seat);
  }

  for (const c of hardConstraints) {
    if (c.type === 'PIN_ROWS') {
      const allowedRows = new Set(c.params.rows ?? [1]);
      for (const anonId of c.targets) {
        const lockedSeat = lockedSeatByStudent.get(anonId);
        if (lockedSeat && !allowedRows.has(lockedSeat.row)) {
          conflicts.push({
            constraintIds: [c.id],
            reason: `${anonId}번이 ${lockedSeat.seatId}(${lockedSeat.row}행)에 좌석 잠금되어 있어 필수 행 고정(${[...allowedRows].join('·')}행)과 충돌합니다.`,
            suggestion: `${lockedSeat.seatId} 좌석 잠금을 해제하거나 행 고정 조건을 수정해 주세요.`,
            recommendedAction: {
              type: 'UNLOCK_SEATS',
              seatIds: [lockedSeat.seatId],
              label: `${lockedSeat.seatId} 잠금 해제 후 재탐색`,
            },
          });
        }
      }
    } else if (c.type === 'PIN_ZONE') {
      const zoneSeats = activeSeats.filter((s) =>
        seatMatchesZone(s, layout, c.params.zone, c.params.cols),
      );
      const validTargets = c.targets.filter((id) => studentIds.includes(id));
      if (validTargets.length > zoneSeats.length) {
        const zLabel = c.params.zone ? SEAT_ZONE_LABELS[c.params.zone] : '지정 구역';
        conflicts.push({
          constraintIds: [c.id],
          reason: `${zLabel} 활성 좌석은 ${zoneSeats.length}석뿐인데 필수 배정 대상이 ${validTargets.length}명입니다.`,
          suggestion: '해당 구역 제약을 [선호(SOFT)]로 완화하거나 대상 인원을 줄여주세요.',
          recommendedAction: {
            type: 'RELAX_TO_SOFT',
            constraintIds: [c.id],
            label: '구역 제약을 선호(SOFT)로 완화 후 재탐색',
          },
        });
      }
      for (const anonId of validTargets) {
        const lockedSeat = lockedSeatByStudent.get(anonId);
        if (lockedSeat && !seatMatchesZone(lockedSeat, layout, c.params.zone, c.params.cols)) {
          conflicts.push({
            constraintIds: [c.id],
            reason: `${anonId}번이 ${lockedSeat.seatId}에 좌석 잠금되어 있어 필수 구역 조건과 충돌합니다.`,
            suggestion: `${lockedSeat.seatId} 좌석 잠금을 해제하거나 구역 제약을 완화해 주세요.`,
            recommendedAction: {
              type: 'UNLOCK_SEATS',
              seatIds: [lockedSeat.seatId],
              label: `${lockedSeat.seatId} 잠금 해제 후 재탐색`,
            },
          });
        }
      }
    } else if (c.type === 'SEPARATE_PAIR') {
      for (let i = 0; i < c.targets.length; i++) {
        for (let j = i + 1; j < c.targets.length; j++) {
          const a = c.targets[i];
          const b = c.targets[j];
          const sA = lockedSeatByStudent.get(a);
          const sB = lockedSeatByStudent.get(b);
          if (sA && sB && isPairViolatingSeparation(sA, sB, layout.mode, c.params)) {
            conflicts.push({
              constraintIds: [c.id],
              reason: `좌석 잠금된 ${a}번(${sA.seatId})과 ${b}번(${sB.seatId})이 필수 분리 조건을 위반하는 위치에 고정되어 있습니다.`,
              suggestion: '두 학생 중 한 명의 좌석 잠금을 해제해 주세요.',
              recommendedAction: {
                type: 'UNLOCK_SEATS',
                seatIds: [sB.seatId],
                label: `${sB.seatId} 잠금 해제 후 재탐색`,
              },
            });
          }
        }
      }
    }
  }

  // 1. Total seat capacity check
  if (studentIds.length > activeSeats.length) {
    conflicts.push({
      constraintIds: [],
      reason: `활성 좌석(${activeSeats.length}석)보다 학급 인원(${studentIds.length}명)이 ${studentIds.length - activeSeats.length}명 많습니다.`,
      suggestion: '빈자리로 비활성화된 좌석을 다시 활성화하거나 행/열 수를 늘려주세요.',
    });
  }

  // 2. Per-student allowed row intersection & Hall's condition for PIN_ROWS
  const studentRowConstraints = new Map<
    number,
    { allowedRows: Set<number>; constraintIds: string[] }
  >();
  const allRows = new Set<number>(activeSeats.map((s) => s.row));

  for (const c of hardConstraints) {
    if (c.type !== 'PIN_ROWS') continue;
    const rows = new Set(c.params.rows ?? [1]);
    for (const anonId of c.targets) {
      if (!studentIds.includes(anonId)) continue;
      const existing = studentRowConstraints.get(anonId);
      if (!existing) {
        studentRowConstraints.set(anonId, {
          allowedRows: new Set(rows),
          constraintIds: [c.id],
        });
      } else {
        const intersected = new Set([...existing.allowedRows].filter((r) => rows.has(r)));
        existing.allowedRows = intersected;
        existing.constraintIds.push(c.id);
        if (intersected.size === 0) {
          conflicts.push({
            constraintIds: [...existing.constraintIds],
            reason: `${anonId}번 학생에게 서로 겹치지 않는 행 고정 조건이 중복 지정되었습니다.`,
            suggestion: `${anonId}번의 행 고정 조건 중 하나를 삭제하거나 허용 행 범위를 넓혀주세요.`,
            recommendedAction: {
              type: 'RELAX_TO_SOFT',
              constraintIds: [c.id],
              label: '중복 행 고정 1건 SOFT 완화 후 재탐색',
            },
          });
        }
      }
    }
  }

  // Check exact row-set capacities and cumulative front-row capacities (1..k)
  const seatsPerRow = new Map<number, number>();
  for (const s of activeSeats) {
    seatsPerRow.set(s.row, (seatsPerRow.get(s.row) ?? 0) + 1);
  }

  const rowSubsetsToCheck: number[][] = [];
  const sortedRows = [...allRows].sort((a, b) => a - b);
  for (let i = 0; i < sortedRows.length; i++) {
    rowSubsetsToCheck.push([sortedRows[i]]);
    if (i > 0) {
      rowSubsetsToCheck.push(sortedRows.slice(0, i + 1));
    }
  }
  // Also add any exact allowedRows sets present in constraints
  for (const info of studentRowConstraints.values()) {
    if (info.allowedRows.size > 0) {
      rowSubsetsToCheck.push([...info.allowedRows].sort((a, b) => a - b));
    }
  }

  const seenSubsetKeys = new Set<string>();
  for (const subset of rowSubsetsToCheck) {
    const key = subset.join(',');
    if (seenSubsetKeys.has(key)) continue;
    seenSubsetKeys.add(key);

    const subsetSet = new Set(subset);
    const capacity = subset.reduce((acc, r) => acc + (seatsPerRow.get(r) ?? 0), 0);
    const pinnedStudents: number[] = [];
    const involvedIds = new Set<string>();

    for (const [anonId, info] of studentRowConstraints.entries()) {
      if (info.allowedRows.size > 0 && [...info.allowedRows].every((r) => subsetSet.has(r))) {
        pinnedStudents.push(anonId);
        info.constraintIds.forEach((id) => involvedIds.add(id));
      }
    }

    if (pinnedStudents.length > capacity) {
      const rowLabel = subset.length === 1 ? `${subset[0]}행` : `${subset.join('·')}행`;
      const nextRow = Math.max(...subset) + 1;
      const canExpandRow = nextRow <= layout.rows;
      conflicts.push({
        constraintIds: [...involvedIds],
        reason: `${rowLabel} 활성 좌석은 ${capacity}석뿐인데 필수 고정된 학생이 ${pinnedStudents.length}명(${pinnedStudents.map((n) => `${n}번`).join(', ')})으로 초과했습니다.`,
        suggestion: canExpandRow
          ? `일부 학생의 앞줄 고정 범위를 ${nextRow}행까지 확장하거나 우선순위를 [선호(SOFT)]로 완화해 주세요.`
          : '해당 행 고정 제약의 우선순위를 [선호(SOFT)]로 완화해 주세요.',
        recommendedAction: canExpandRow
          ? {
              type: 'EXPAND_PIN_ROWS',
              constraintIds: [...involvedIds],
              targetRows: [...subset, nextRow],
              label: `${nextRow}행까지 허용 범위 확장 후 재탐색`,
            }
          : {
              type: 'RELAX_TO_SOFT',
              constraintIds: [...involvedIds],
              label: '해당 행 고정 SOFT 완화 후 재탐색',
            },
      });
    }
  }

  // 3. Direct SEPARATE_PAIR vs PAIR_TOGETHER contradiction & disjoint PIN_ROWS on PAIR_TOGETHER
  const hardSeparations = new Map<string, string>();
  for (const c of hardConstraints) {
    if (c.type !== 'SEPARATE_PAIR') continue;
    for (let i = 0; i < c.targets.length; i++) {
      for (let j = i + 1; j < c.targets.length; j++) {
        hardSeparations.set(pairKey(c.targets[i], c.targets[j]), c.id);
      }
    }
  }

  for (const c of hardConstraints) {
    if (c.type !== 'PAIR_TOGETHER' || c.targets.length < 2) continue;
    const [a, b] = c.targets;
    const sepId = hardSeparations.get(pairKey(a, b));
    if (sepId) {
      conflicts.push({
        constraintIds: [c.id, sepId],
        reason: `${a}번과 ${b}번이 동시에 [짝꿍/같은 모둠]과 [분리] 필수 제약에 모두 포함되어 모순됩니다.`,
        suggestion: '두 제약 중 하나를 삭제하거나 비활성화해 주세요.',
        recommendedAction: {
          type: 'RELAX_TO_SOFT',
          constraintIds: [c.id],
          label: '짝꿍 제약을 선호(SOFT)로 완화 후 재탐색',
        },
      });
    }

    if (layout.mode !== 'GROUPS') {
      const rowsA = studentRowConstraints.get(a);
      const rowsB = studentRowConstraints.get(b);
      if (rowsA && rowsB) {
        const common = [...rowsA.allowedRows].filter((r) => rowsB.allowedRows.has(r));
        if (common.length === 0) {
          conflicts.push({
            constraintIds: [c.id, ...rowsA.constraintIds, ...rowsB.constraintIds],
            reason: `${a}번과 ${b}번을 짝꿍으로 배치해야 하지만 서로 다른 행에 필수 고정되어 있습니다.`,
            suggestion: '두 학생의 허용 행이 최소 1개 이상 겹치도록 조정해 주세요.',
            recommendedAction: {
              type: 'RELAX_TO_SOFT',
              constraintIds: [c.id],
              label: '짝꿍 제약을 선호(SOFT)로 완화 후 재탐색',
            },
          });
        }
      }
    }
  }

  return conflicts;
}

/**
 * Evaluates every active unlocked seat as a swap target for `selectedSeatId`,
 * returning which seats keep 0 HARD constraint violations (Smart Swap guidance).
 */
export function computeSafeSwapSeatIds(params: {
  layout: ClassroomLayout;
  assignments: Record<string, number>;
  selectedSeatId: string;
  constraints: SeatingConstraint[];
  previousHistory: PreviousAssignmentRecord[];
  anonTags: AnonBalanceTagMap;
  lockedSeats: LockedSeatMap;
}): { safeSeatIds: Set<string>; unsafeReasons: Record<string, string> } {
  const { layout, assignments, selectedSeatId, constraints, previousHistory, anonTags, lockedSeats } =
    params;
  const safeSeatIds = new Set<string>();
  const unsafeReasons: Record<string, string> = {};

  if (selectedSeatId in lockedSeats) {
    return { safeSeatIds, unsafeReasons };
  }

  for (const seat of layout.seats) {
    if (seat.disabled || seat.seatId === selectedSeatId) continue;
    if (seat.seatId in lockedSeats) {
      unsafeReasons[seat.seatId] = '잠금 고정된 좌석';
      continue;
    }

    const trial = { ...assignments };
    const valA = trial[selectedSeatId];
    const valB = trial[seat.seatId];
    if (valB === undefined) delete trial[selectedSeatId];
    else trial[selectedSeatId] = valB;
    if (valA === undefined) delete trial[seat.seatId];
    else trial[seat.seatId] = valA;

    const ver = verifySeating(layout, trial, constraints, previousHistory, anonTags);
    if (ver.hardViolations.length === 0) {
      safeSeatIds.add(seat.seatId);
    } else {
      unsafeReasons[seat.seatId] = ver.hardViolations[0].message;
    }
  }

  return { safeSeatIds, unsafeReasons };
}

/**
 * Computes side-by-side comparison metrics across candidates A/B/C.
 */
export function computeCandidateComparisonMetrics(params: {
  layout: ClassroomLayout;
  candidates: SeatingCandidate[];
  previousHistory: PreviousAssignmentRecord[];
  roster: LocalRosterMap;
  anonTags: AnonBalanceTagMap;
}): CandidateComparisonMetric[] {
  const { layout, candidates, previousHistory, roster, anonTags } = params;
  const latest = previousHistory[0] ?? null;

  const latestSeatByStudent = new Map<number, string>();
  const latestPairSet = new Set<string>();
  if (latest) {
    for (const [sid, anonId] of Object.entries(latest.assignments ?? {})) {
      latestSeatByStudent.set(anonId, sid);
    }
    for (const [a, b] of latest.pairs ?? []) {
      latestPairSet.add(pairKey(a, b));
    }
  }

  const seatById = new Map(layout.seats.map((s) => [s.seatId, s]));

  return candidates.map((cand) => {
    const entries = Object.entries(cand.assignments);
    let seatMoveRate: number | null = null;
    let newPartnerRate: number | null = null;

    if (latest && entries.length > 0) {
      let moved = 0;
      let compared = 0;
      for (const [sid, anonId] of entries) {
        const prevSeat = latestSeatByStudent.get(anonId);
        if (prevSeat) {
          compared++;
          if (prevSeat !== sid) moved++;
        }
      }
      if (compared > 0) {
        seatMoveRate = Math.round((moved / compared) * 100);
      }

      const { pairs } = extractPartnersAndGroups(layout, cand.assignments);
      if (pairs.length > 0 && latestPairSet.size > 0) {
        const freshCount = pairs.filter(([a, b]) => !latestPairSet.has(pairKey(a, b))).length;
        newPartnerRate = Math.round((freshCount / pairs.length) * 100);
      }
    }

    const groupStats = computeGroupBalanceStats(layout, cand.assignments, roster);
    const balancedGroupCount = groupStats.filter(
      (g) => g.isGenderBalanced && g.isLeaderBalanced,
    ).length;

    let prefTotal = 0;
    let prefMatched = 0;
    for (const [sid, anonId] of entries) {
      const pref = anonTags[anonId]?.preferredZone;
      if (!pref) continue;
      const seat = seatById.get(sid);
      if (!seat) continue;
      prefTotal++;
      if (seatMatchesPreference(seat, layout, pref)) {
        prefMatched++;
      }
    }
    const zonePrefSatisfactionRate =
      prefTotal > 0 ? Math.round((prefMatched / prefTotal) * 100) : null;

    return {
      planId: cand.planId,
      title: cand.title,
      hardViolations: cand.hardViolations,
      softScore: cand.softScore,
      seatMoveRate,
      newPartnerRate,
      balancedGroupCount,
      totalGroupCount: groupStats.length,
      zonePrefSatisfactionRate,
    };
  });
}
