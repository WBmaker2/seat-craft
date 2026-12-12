import type {
  ClassroomRole,
  PreviousAssignmentRecord,
  RepeatedPairStat,
  RoleFairnessReport,
  RoleHistoryRecord,
  SeatingFairnessReport,
  StudentRoleHistoryStat,
  StudentRowHistoryStat,
} from '../../types/seating';

function parseRowFromSeatId(seatId: string): number | null {
  const match = seatId.match(/^R(\d+)C(\d+)$/);
  if (!match) return null;
  const row = Number(match[1]);
  return Number.isFinite(row) && row >= 1 ? row : null;
}

export function pairKey(a: number, b: number): string {
  return a < b ? `${a}-${b}` : `${b}-${a}`;
}

/**
 * Computes cumulative seating fairness analytics across saved monthly history.
 * Pure deterministic function operating strictly on anonymous student numbers (Zero-PII).
 */
export function computeSeatingFairnessReport(
  history: PreviousAssignmentRecord[],
  studentIds: number[],
): SeatingFairnessReport {
  const studentSet = new Set(studentIds);
  const accum = new Map<
    number,
    {
      totalRecords: number;
      frontCount: number;
      middleCount: number;
      backCount: number;
      normSum: number;
    }
  >();

  for (const id of studentIds) {
    accum.set(id, {
      totalRecords: 0,
      frontCount: 0,
      middleCount: 0,
      backCount: 0,
      normSum: 0,
    });
  }

  const pairCounts: Record<string, number> = {};

  for (const rec of history) {
    // 1. Row distribution per student in this record
    let maxRow = 2;
    const seatRows: Array<{ anonId: number; row: number }> = [];
    for (const [seatId, anonId] of Object.entries(rec.assignments ?? {})) {
      const row = parseRowFromSeatId(seatId);
      if (row === null) continue;
      if (row > maxRow) maxRow = row;
      if (studentSet.has(anonId)) {
        seatRows.push({ anonId, row });
      }
    }

    const frontMax = maxRow >= 4 ? 2 : 1;
    const backMin = maxRow >= 4 ? maxRow - 1 : maxRow;

    for (const { anonId, row } of seatRows) {
      const entry = accum.get(anonId);
      if (!entry) continue;
      entry.totalRecords += 1;
      if (row <= frontMax) entry.frontCount += 1;
      else if (row >= backMin) entry.backCount += 1;
      else entry.middleCount += 1;

      const norm = maxRow > 1 ? (row - 1) / (maxRow - 1) : 0.5;
      entry.normSum += norm;
    }

    // 2. Partner / group co-occurrence (deduplicated per month)
    const monthPairs = new Set<string>();
    for (const [a, b] of rec.pairs ?? []) {
      if (studentSet.has(a) && studentSet.has(b) && a !== b) {
        monthPairs.add(pairKey(a, b));
      }
    }
    if (rec.layoutMode === 'GROUPS' && rec.groups) {
      for (const members of Object.values(rec.groups)) {
        for (let i = 0; i < members.length; i++) {
          for (let j = i + 1; j < members.length; j++) {
            const a = members[i];
            const b = members[j];
            if (studentSet.has(a) && studentSet.has(b) && a !== b) {
              monthPairs.add(pairKey(a, b));
            }
          }
        }
      }
    }

    for (const key of monthPairs) {
      pairCounts[key] = (pairCounts[key] ?? 0) + 1;
    }
  }

  const studentStats: StudentRowHistoryStat[] = studentIds.map((anonId) => {
    const entry = accum.get(anonId)!;
    const avgNormalizedRow =
      entry.totalRecords > 0 ? Number((entry.normSum / entry.totalRecords).toFixed(3)) : 0.5;
    const confidence = Math.min(1, entry.totalRecords / 2);
    const frontPriorityScore =
      entry.totalRecords > 0
        ? Number(((avgNormalizedRow - 0.5) * 2 * confidence).toFixed(3))
        : 0;

    return {
      anonId,
      totalRecords: entry.totalRecords,
      frontCount: entry.frontCount,
      middleCount: entry.middleCount,
      backCount: entry.backCount,
      avgNormalizedRow,
      frontPriorityScore,
    };
  });

  // Compute standard deviation of avgNormalizedRow across recorded students
  const recorded = studentStats.filter((s) => s.totalRecords > 0);
  let rowSpreadIndex = 0;
  if (recorded.length > 1) {
    const mean = recorded.reduce((sum, s) => sum + s.avgNormalizedRow, 0) / recorded.length;
    const variance =
      recorded.reduce((sum, s) => sum + (s.avgNormalizedRow - mean) ** 2, 0) / recorded.length;
    rowSpreadIndex = Number(Math.sqrt(variance).toFixed(3));
  }

  const topRepeatedPairs: RepeatedPairStat[] = Object.entries(pairCounts)
    .filter(([, count]) => count >= 2)
    .map(([key, count]) => {
      const [aStr, bStr] = key.split('-');
      return { studentA: Number(aStr), studentB: Number(bStr), count };
    })
    .sort((a, b) => b.count - a.count || a.studentA - b.studentA || a.studentB - b.studentB);

  return {
    monthsRecorded: history.length,
    studentStats,
    pairCounts,
    topRepeatedPairs,
    rowSpreadIndex,
  };
}

/**
 * Extracts a map of anonId -> frontPriorityScore for use in the seating solver soft objective.
 */
export function buildFrontPriorityMap(
  history: PreviousAssignmentRecord[],
  studentIds: number[],
): Record<number, number> {
  if (history.length === 0) return {};
  const report = computeSeatingFairnessReport(history, studentIds);
  const map: Record<number, number> = {};
  for (const s of report.studentStats) {
    if (Math.abs(s.frontPriorityScore) >= 0.05) {
      map[s.anonId] = s.frontPriorityScore;
    }
  }
  return map;
}

/**
 * Computes cumulative 1-student-1-role rotation fairness across saved role history.
 */
export function computeRoleFairnessReport(
  roleHistory: RoleHistoryRecord[],
  roles: ClassroomRole[],
  studentIds: number[],
): RoleFairnessReport {
  const roleNameById = new Map(roles.map((r) => [r.id, r.name]));
  const totalRoleTypes = roles.length;

  const studentStats: StudentRoleHistoryStat[] = studentIds.map((anonId) => {
    const countByRole = new Map<string, number>();
    const recentRoleNames: string[] = [];
    let totalAssigned = 0;

    for (const rec of roleHistory) {
      const roleId = rec.assignments[anonId];
      if (!roleId) continue;
      totalAssigned += 1;
      const roleName = rec.roleNames?.[roleId] || roleNameById.get(roleId) || roleId;
      countByRole.set(roleName, (countByRole.get(roleName) ?? 0) + 1);
      if (recentRoleNames.length < 4) {
        recentRoleNames.push(roleName);
      }
    }

    const repeatedRoleNames: string[] = [];
    for (const [name, cnt] of countByRole.entries()) {
      if (cnt >= 2) repeatedRoleNames.push(`${name}(${cnt}회)`);
    }

    const uniqueRoleCount = countByRole.size;
    return {
      anonId,
      totalAssigned,
      uniqueRoleCount,
      repeatedRoleNames,
      recentRoleNames,
      unexperiencedRoleCount: Math.max(0, totalRoleTypes - uniqueRoleCount),
    };
  });

  const avgUniqueRoles =
    studentStats.length > 0
      ? Number(
          (
            studentStats.reduce((sum, s) => sum + s.uniqueRoleCount, 0) / studentStats.length
          ).toFixed(2),
        )
      : 0;

  return {
    monthsRecorded: roleHistory.length,
    studentStats,
    avgUniqueRoles,
  };
}
