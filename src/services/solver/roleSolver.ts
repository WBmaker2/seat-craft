import type {
  ClassroomRole,
  RoleHistoryRecord,
  RolePreferenceMap,
  RolePreferenceSatisfaction,
  RoleVerificationResult,
  RoleViolation,
} from '../../types/seating';

export const DEFAULT_CLASSROOM_ROLES: ClassroomRole[] = [
  { id: 'R_BOARD', name: '칠판 지우개', category: '학습', capacity: 2, description: '쉬는 시간 칠판 정리 및 분필·보드마카 점검' },
  { id: 'R_HANDOUT', name: '학습지 배부', category: '학습', capacity: 2, description: '수업 자료·가정통신문 분단별 배부' },
  { id: 'R_TABLET', name: '태블릿·충전함 관리', category: '학습', capacity: 2, description: '스마트기기 보관함 정리 및 충전 확인' },
  { id: 'R_LIBRARY', name: '학급문고 지킴이', category: '학습', capacity: 2, description: '학급 도서 정리 및 대출 기록 관리' },
  { id: 'R_LUNCH', name: '급식·우유 도우미', category: '생활', capacity: 2, description: '우유 배부 및 급식 줄서기·배식 안내' },
  { id: 'R_ATTEND', name: '출석·알림장 도우미', category: '생활', capacity: 2, description: '아침 출석 확인 및 알림장 안내 보조' },
  { id: 'R_SAFETY', name: '복도·안전 지킴이', category: '생활', capacity: 2, description: '이동 수업 줄서기 및 교실 안전 확인' },
  { id: 'R_LOST', name: '분실물·사물함 정리', category: '생활', capacity: 2, description: '교실 분실물 보관함 및 공용 물품 정돈' },
  { id: 'R_ENERGY', name: '에너지 지킴이', category: '환경', capacity: 2, description: '이동 시 전등·선풍기·냉난방기 전원 점검' },
  { id: 'R_AIR', name: '환기·창문 지킴이', category: '환경', capacity: 2, description: '쉬는 시간 교실 환기 및 하교 시 창문 잠금' },
  { id: 'R_RECYCLE', name: '분리수거 지킴이', category: '환경', capacity: 2, description: '종이·플라스틱·일반쓰레기 분리배출 점검' },
  { id: 'R_PLANT', name: '식물·환경 미화', category: '환경', capacity: 2, description: '학급 화분 물주기 및 게시판 정리' },
  { id: 'R_PE', name: '체육·교구 정리', category: '봉사', capacity: 2, description: '체육 수업 준비물 운반 및 정리' },
  { id: 'R_CARE', name: '배려·아침 도우미', category: '봉사', capacity: 2, description: '결석 친구 학습지 챙기기 및 아침 활동 지원' },
];

export function createRolesScaledToCount(studentCount: number): ClassroomRole[] {
  const roles = DEFAULT_CLASSROOM_ROLES.map((r) => ({ ...r }));
  return scaleRoleCapacitiesToCount(roles, studentCount);
}

/**
 * Adjusts role capacities proportionally so total capacity exactly equals studentCount.
 */
export function scaleRoleCapacitiesToCount(
  roles: ClassroomRole[],
  studentCount: number,
): ClassroomRole[] {
  if (roles.length === 0) return [];
  const next = roles.map((r) => ({ ...r, capacity: Math.max(1, r.capacity) }));
  let total = next.reduce((sum, r) => sum + r.capacity, 0);

  // Reduce from end if over capacity
  let idx = next.length - 1;
  while (total > studentCount && next.some((r) => r.capacity > 0)) {
    if (next[idx].capacity > 1) {
      next[idx].capacity--;
      total--;
    } else if (next.every((r) => r.capacity <= 1) && next[idx].capacity === 1) {
      next[idx].capacity = 0;
      total--;
    }
    idx = (idx - 1 + next.length) % next.length;
  }

  // Remove zero-capacity roles only if needed? Keep >= 1 by trimming unused tail if total < roles.length
  const active = next.filter((r) => r.capacity > 0);

  // Add from front if under capacity
  let addIdx = 0;
  while (total < studentCount && active.length > 0) {
    active[addIdx].capacity++;
    total++;
    addIdx = (addIdx + 1) % active.length;
  }

  return active;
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

function shuffle<T>(arr: T[], rand: () => number): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export interface RoleSolveParams {
  studentIds: number[];
  roles: ClassroomRole[];
  pinnedRoles: Record<number, string>;
  excludedRoles: Record<number, string[]>;
  history: RoleHistoryRecord[];
  noRepeatLookbackMonths: number;
  preferences?: RolePreferenceMap;
  seed?: number;
}

export interface RoleSolveOutput {
  feasible: boolean;
  /** Map of anonId -> roleId */
  assignments: Record<number, string>;
  verification: RoleVerificationResult;
  preferenceSatisfaction?: RolePreferenceSatisfaction;
  errorReason?: string;
}

const PREF_WEIGHTS = [100, 60, 30];

export function preferenceScoreFor(
  anonId: number,
  roleId: string,
  preferences?: RolePreferenceMap,
): number {
  const list = preferences?.[anonId];
  if (!list || list.length === 0) return 0;
  const idx = list.indexOf(roleId);
  return idx >= 0 && idx < PREF_WEIGHTS.length ? PREF_WEIGHTS[idx] : 0;
}

export function computeRolePreferenceSatisfaction(
  studentIds: number[],
  assignments: Record<number, string>,
  preferences?: RolePreferenceMap,
): RolePreferenceSatisfaction {
  let totalWithPrefs = 0;
  let firstChoiceCount = 0;
  let top3ChoiceCount = 0;

  for (const anonId of studentIds) {
    const prefs = preferences?.[anonId]?.filter(Boolean) ?? [];
    if (prefs.length === 0) continue;
    totalWithPrefs++;
    const assigned = assignments[anonId];
    if (!assigned) continue;
    const rank = prefs.indexOf(assigned);
    if (rank === 0) {
      firstChoiceCount++;
      top3ChoiceCount++;
    } else if (rank > 0 && rank < 3) {
      top3ChoiceCount++;
    }
  }

  return {
    totalWithPrefs,
    firstChoiceCount,
    top3ChoiceCount,
    firstChoiceRate: totalWithPrefs > 0 ? Math.round((firstChoiceCount / totalWithPrefs) * 100) : 0,
    top3ChoiceRate: totalWithPrefs > 0 ? Math.round((top3ChoiceCount / totalWithPrefs) * 100) : 0,
  };
}

export function buildForbiddenRolesMap(
  history: RoleHistoryRecord[],
  lookbackMonths: number,
): Map<number, Set<string>> {
  const map = new Map<number, Set<string>>();
  if (lookbackMonths <= 0) return map;

  const recent = history.slice(0, lookbackMonths);
  for (const rec of recent) {
    for (const [idStr, roleId] of Object.entries(rec.assignments)) {
      const id = Number(idStr);
      const set = map.get(id) ?? new Set<string>();
      set.add(roleId);
      map.set(id, set);
    }
  }
  return map;
}

export function verifyRoleAssignments(params: {
  studentIds: number[];
  roles: ClassroomRole[];
  assignments: Record<number, string>;
  pinnedRoles: Record<number, string>;
  excludedRoles: Record<number, string[]>;
  history: RoleHistoryRecord[];
  noRepeatLookbackMonths: number;
}): RoleVerificationResult {
  const {
    studentIds,
    roles,
    assignments,
    pinnedRoles,
    excludedRoles,
    history,
    noRepeatLookbackMonths,
  } = params;

  const roleById = new Map(roles.map((r) => [r.id, r]));
  const forbiddenByHistory = buildForbiddenRolesMap(history, noRepeatLookbackMonths);
  const violations: RoleViolation[] = [];
  const countsByRole = new Map<string, number>();

  let assignedCount = 0;
  for (const anonId of studentIds) {
    const roleId = assignments[anonId];
    if (!roleId) continue;
    assignedCount++;

    countsByRole.set(roleId, (countsByRole.get(roleId) ?? 0) + 1);
    const role = roleById.get(roleId);
    const roleName = role?.name ?? roleId;

    const pinned = pinnedRoles[anonId];
    if (pinned && pinned !== roleId) {
      violations.push({
        anonId,
        roleId,
        reason: `${anonId}번은 [${roleById.get(pinned)?.name ?? pinned}] 역할에 고정되어 있습니다.`,
      });
    }

    const excluded = excludedRoles[anonId] ?? [];
    if (excluded.includes(roleId)) {
      violations.push({
        anonId,
        roleId,
        reason: `${anonId}번은 [${roleName}] 역할 제외 조건이 설정되어 있습니다.`,
      });
    }

    if (!pinned && forbiddenByHistory.get(anonId)?.has(roleId)) {
      violations.push({
        anonId,
        roleId,
        reason: `${anonId}번이 이전 달 역할([${roleName}])과 중복 배정되었습니다.`,
      });
    }
  }

  for (const role of roles) {
    const count = countsByRole.get(role.id) ?? 0;
    if (count > role.capacity) {
      violations.push({
        anonId: 0,
        roleId: role.id,
        reason: `[${role.name}] 정원(${role.capacity}명)을 초과해 ${count}명이 배정되었습니다.`,
      });
    }
  }

  const isFeasible = violations.length === 0 && assignedCount === studentIds.length;
  const summary =
    assignedCount === 0
      ? '배정 대기 중'
      : isFeasible
        ? `전원(${assignedCount}/${studentIds.length}명) 공정 배정 완료 · 위반 0건`
        : `역할 제약 위반 ${violations.length}건 발생`;

  return {
    isFeasible,
    violations,
    assignedCount,
    totalStudents: studentIds.length,
    summary,
  };
}

/**
 * Deterministic backtracking solver for 1-student-1-role fair assignment.
 */
export function solveRoleAssignments(params: RoleSolveParams): RoleSolveOutput {
  const {
    studentIds,
    roles,
    pinnedRoles,
    excludedRoles,
    history,
    noRepeatLookbackMonths,
    seed = Date.now(),
  } = params;

  const totalCapacity = roles.reduce((sum, r) => sum + r.capacity, 0);
  if (totalCapacity < studentIds.length) {
    return {
      feasible: false,
      assignments: {},
      verification: verifyRoleAssignments({
        ...params,
        assignments: {},
      }),
      errorReason: `전체 역할 정원(${totalCapacity}명)이 학급 인원(${studentIds.length}명)보다 ${studentIds.length - totalCapacity}명 부족합니다. [정원 자동 맞춤] 버튼을 눌러주세요.`,
    };
  }

  const roleById = new Map(roles.map((r) => [r.id, r]));
  const remainingCap = new Map<string, number>(roles.map((r) => [r.id, r.capacity]));
  const forbiddenByHistory = buildForbiddenRolesMap(history, noRepeatLookbackMonths);

  // Pre-assign pinned students
  const baseAssignments: Record<number, string> = {};
  const unpinnedStudents: number[] = [];

  for (const anonId of studentIds) {
    const pinRoleId = pinnedRoles[anonId];
    if (pinRoleId && roleById.has(pinRoleId)) {
      const rem = remainingCap.get(pinRoleId) ?? 0;
      if (rem <= 0) {
        return {
          feasible: false,
          assignments: {},
          verification: verifyRoleAssignments({ ...params, assignments: {} }),
          errorReason: `[${roleById.get(pinRoleId)?.name}] 역할 정원보다 많은 학생이 고정되었습니다.`,
        };
      }
      baseAssignments[anonId] = pinRoleId;
      remainingCap.set(pinRoleId, rem - 1);
    } else {
      unpinnedStudents.push(anonId);
    }
  }

  // Allowed role IDs per unpinned student
  const allowedByStudent = new Map<number, string[]>();
  for (const anonId of unpinnedStudents) {
    const excluded = new Set(excludedRoles[anonId] ?? []);
    const histForbidden = forbiddenByHistory.get(anonId) ?? new Set<string>();
    const allowed = roles
      .filter((r) => (remainingCap.get(r.id) ?? 0) > 0 && !excluded.has(r.id) && !histForbidden.has(r.id))
      .map((r) => r.id);

    if (allowed.length === 0) {
      return {
        feasible: false,
        assignments: {},
        verification: verifyRoleAssignments({ ...params, assignments: {} }),
        errorReason: `${anonId}번 학생에게 배정 가능한 역할이 없습니다. 이전 달 중복 금지 기간을 줄이거나 제외 조건을 확인해 주세요.`,
      };
    }
    allowedByStudent.set(anonId, allowed);
  }

  const rand = mulberry32(seed);
  // Sort by fewest allowed roles (MRV) with random tie-break
  const ordered = [...unpinnedStudents].sort((a, b) => {
    const diff = (allowedByStudent.get(a)?.length ?? 0) - (allowedByStudent.get(b)?.length ?? 0);
    return diff !== 0 ? diff : rand() - 0.5;
  });

  const assignments: Record<number, string> = { ...baseAssignments };
  let steps = 0;
  const maxSteps = 25000;

  function backtrack(idx: number): boolean {
    if (idx === ordered.length) return true;
    if (++steps > maxSteps) return false;

    const anonId = ordered[idx];
    const shuffled = shuffle(allowedByStudent.get(anonId) ?? [], rand);
    // Prioritize preferred choices first if preferences exist
    const prefs = params.preferences?.[anonId];
    const candidates =
      prefs && prefs.length > 0
        ? shuffled.sort(
            (rA, rB) =>
              preferenceScoreFor(anonId, rB, params.preferences) -
              preferenceScoreFor(anonId, rA, params.preferences),
          )
        : shuffled;

    for (const roleId of candidates) {
      const rem = remainingCap.get(roleId) ?? 0;
      if (rem <= 0) continue;

      assignments[anonId] = roleId;
      remainingCap.set(roleId, rem - 1);

      if (backtrack(idx + 1)) return true;

      delete assignments[anonId];
      remainingCap.set(roleId, rem);
    }

    return false;
  }

  const ok = backtrack(0);
  if (!ok) {
    return {
      feasible: false,
      assignments: {},
      verification: verifyRoleAssignments({ ...params, assignments: {} }),
      errorReason:
        '현재 역할 정원·고정·중복 금지 조건을 동시에 만족하는 배정을 찾지 못했습니다. 중복 금지 개월 수를 줄이거나 역할 정원을 조정해 주세요.',
    };
  }

  // 2-opt preference satisfaction optimization (preserving 0 HARD violations & exact capacities)
  if (params.preferences && Object.keys(params.preferences).length > 0 && unpinnedStudents.length >= 2) {
    const allowedSets = new Map<number, Set<string>>();
    for (const [id, arr] of allowedByStudent.entries()) {
      allowedSets.set(id, new Set(arr));
    }

    let improved = true;
    let passes = 0;
    while (improved && passes < 12) {
      improved = false;
      passes++;
      for (let i = 0; i < unpinnedStudents.length; i++) {
        for (let j = i + 1; j < unpinnedStudents.length; j++) {
          const a = unpinnedStudents[i];
          const b = unpinnedStudents[j];
          const roleA = assignments[a];
          const roleB = assignments[b];
          if (!roleA || !roleB || roleA === roleB) continue;
          if (!allowedSets.get(a)?.has(roleB) || !allowedSets.get(b)?.has(roleA)) continue;

          const curScore =
            preferenceScoreFor(a, roleA, params.preferences) +
            preferenceScoreFor(b, roleB, params.preferences);
          const swapScore =
            preferenceScoreFor(a, roleB, params.preferences) +
            preferenceScoreFor(b, roleA, params.preferences);

          if (swapScore > curScore) {
            assignments[a] = roleB;
            assignments[b] = roleA;
            improved = true;
          }
        }
      }
    }
  }

  const verification = verifyRoleAssignments({
    ...params,
    assignments,
  });

  const preferenceSatisfaction = computeRolePreferenceSatisfaction(
    studentIds,
    assignments,
    params.preferences,
  );

  return {
    feasible: verification.isFeasible,
    assignments,
    verification,
    preferenceSatisfaction,
  };
}
