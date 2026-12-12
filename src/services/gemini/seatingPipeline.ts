import type {
  AnonBalanceTagMap,
  ClassroomLayout,
  LocalRosterMap,
  LockedSeatMap,
  PerturbationSolveResult,
  PipelineSolveOutput,
  PreviousAssignmentRecord,
  SeatingCandidate,
  SeatingConstraint,
} from '../../types/seating';
import {
  constraintSetJsonSchema,
  seatingSolutionsJsonSchema,
  Stage1ResponseSchema,
  Stage2ResponseSchema,
} from '../../schemas/seatingSchemas';
import { getActiveSeats } from '../layout/layoutPresets';
import {
  anonymizeRuleText,
  assertNoRealNamesInPayload,
  extractAnonBalanceTags,
} from '../privacy/localNameMapper';
import { diagnoseConflicts, verifySeating } from '../solver/constraintVerifier';
import { buildFrontPriorityMap } from '../solver/fairnessAnalytics';
import { solveMinimalPerturbation, solveSeatingLocally } from '../solver/localFallbackSolver';
import {
  createGeminiClient,
  extractCodeExecutionLog,
  extractInteractionOutputText,
  GEMINI_MODEL,
  parseJsonLenient,
} from './geminiClient';
import { parseConstraintsLocally } from './localRuleParser';

export interface ParseConstraintsOutput {
  constraints: SeatingConstraint[];
  engineUsed: 'gemini-stage1' | 'local-parser';
  anonymizedText: string;
  notes?: string;
}

/**
 * Stage 1: Converts natural-language classroom management rules into structured SeatingConstraint JSON.
 * Enforces Zero-PII anonymization and blocks unregistered real names before any external transmission.
 */
export async function parseConstraintsPipeline(params: {
  rawText: string;
  studentIds: number[];
  layout: ClassroomLayout;
  roster: LocalRosterMap;
  apiKey?: string;
}): Promise<ParseConstraintsOutput> {
  const { rawText, studentIds, layout, roster, apiKey } = params;

  const anon = anonymizeRuleText(rawText, roster);
  if (anon.blocked) {
    throw new Error(anon.blockReasons.join('\n'));
  }

  const activeSeats = getActiveSeats(layout);
  const trimmedKey = apiKey?.trim() ?? '';

  if (!trimmedKey) {
    const localParsed = parseConstraintsLocally(anon.anonymizedText, studentIds, layout);
    return {
      constraints: localParsed,
      engineUsed: 'local-parser',
      anonymizedText: anon.anonymizedText,
      notes:
        localParsed.length > 0
          ? 'API 키 미입력 상태로 로컬 규칙 파서로 변환했습니다. Gemini API 키를 연결하면 복합 자연어도 정교하게 분석됩니다.'
          : '인식된 조건이 없습니다. "3번, 11번 앞줄(1~2행) 고정, 5번과 14번 분리"처럼 번호와 조건을 입력해 주세요.',
    };
  }

  const prompt = `학급 학생 번호 목록: ${studentIds.join(', ')} (총 ${studentIds.length}명)
교실 배치 형태: ${layout.mode} (${layout.rows}행 × ${layout.cols}열, 활성 좌석 ${activeSeats.length}석)

아래 담임교사의 자연어 생활지도 조건을 구조화 제약 JSON으로 변환해줘.
규칙:
1. 절대 학생 실명을 만들어내지 말고 오직 익명 번호(정수)만 사용해.
2. 지원 제약 유형:
   - PIN_ROWS: 특정 번호를 지정 행(params.rows, 1행=칠판 가장 앞줄)에 배치
   - PIN_ZONE: 특정 번호를 교실 구역(params.zone: "WINDOW"=창가 1열 | "AISLE"=복도 끝열 | "CENTER"=중앙열 | "EXCLUDE_WINDOW"=창가 제외 | "FRONT_CENTER"=앞줄 중앙)에 배치
   - SEPARATE_PAIR: 두 번호 이상을 상하좌우·대각선 인접 및 같은 모둠 금지 (params.minDistance=1, includeDiagonal=true, sameGroupForbidden=true)
   - PAIR_TOGETHER: 두 번호를 짝꿍 또는 같은 모둠으로 배치
   - NO_REPEAT_PARTNER: 이전 배치 히스토리와 짝꿍/같은 모둠 중복 금지 (params.lookbackMonths=1)
   - BALANCE_GROUP: 모둠/분단별 속성(params.attribute: "genderTag" | "traitTag") 균등 분배
3. "반드시", "절대", "필수", "고정", "금지" 표현은 priority="HARD", "가능하면", "되도록", "균형" 등은 priority="SOFT"로 분류해.

교사 입력 조건(익명화 완료):
"${anon.anonymizedText}"`;

  // Hard Zero-PII assertion before network call
  assertNoRealNamesInPayload(prompt, roster);

  try {
    const ai = createGeminiClient(trimmedKey);
    const interaction = await ai.interactions.create({
      model: GEMINI_MODEL,
      input: prompt,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: constraintSetJsonSchema,
      },
      generation_config: {
        thinking_level: 'minimal',
      },
    });

    const rawJson = extractInteractionOutputText(interaction);
    const parsedUnknown = parseJsonLenient(rawJson);
    const validated = Stage1ResponseSchema.parse(parsedUnknown);

    const constraints: SeatingConstraint[] = validated.constraints.map((item, idx) => ({
      id: item.id || `G${Date.now().toString(36).slice(-3)}_${idx + 1}`,
      type: item.type,
      priority: item.priority,
      targets: item.targets.filter((id) => studentIds.includes(id)),
      params: item.params ?? {},
      label: item.label,
      enabled: true,
    }));

    return {
      constraints,
      engineUsed: 'gemini-stage1',
      anonymizedText: anon.anonymizedText,
      notes: validated.notes,
    };
  } catch (err) {
    // Graceful fallback to local parser if API returns quota/network/parse error
    const fallbackParsed = parseConstraintsLocally(anon.anonymizedText, studentIds, layout);
    const message = err instanceof Error ? err.message : '알 수 없는 API 오류';
    return {
      constraints: fallbackParsed,
      engineUsed: 'local-parser',
      anonymizedText: anon.anonymizedText,
      notes: `Gemini Stage 1 호출 실패(${message})로 로컬 규칙 파서로 자동 전환되었습니다.`,
    };
  }
}

/**
 * Stage 2: Runs Gemini 3.5 Flash-Lite with Python `code_execution` CSP solver,
 * then deterministically re-verifies every returned candidate with `constraintVerifier.ts`.
 * Automatically repairs or falls back to local backtracking solver if offline, rate-limited, or invalid.
 */
export async function solveSeatingPipeline(params: {
  layout: ClassroomLayout;
  studentIds: number[];
  constraints: SeatingConstraint[];
  previousHistory: PreviousAssignmentRecord[];
  roster: LocalRosterMap;
  lockedSeats?: LockedSeatMap;
  fairnessRotationEnabled?: boolean;
  apiKey?: string;
}): Promise<PipelineSolveOutput> {
  const {
    layout,
    studentIds,
    constraints,
    previousHistory,
    roster,
    lockedSeats = {},
    fairnessRotationEnabled = false,
    apiKey,
  } = params;
  const anonTags: AnonBalanceTagMap = extractAnonBalanceTags(roster);

  // 1. Pre-flight deterministic mathematical conflict diagnosis
  const preConflicts = diagnoseConflicts(layout, studentIds, constraints, lockedSeats);
  if (preConflicts.length > 0) {
    return {
      feasible: false,
      candidates: [],
      conflicts: preConflicts,
      engineUsed: 'local-fallback',
      notice: '필수 제약조건 간 수학적 모순이 사전 탐지되었습니다. 아래 완화 제안을 확인해 주세요.',
    };
  }

  const trimmedKey = apiKey?.trim() ?? '';

  // 2. If no API key, run local backtracking + 2-opt fallback solver directly
  if (!trimmedKey) {
    const localResult = solveSeatingLocally(
      layout,
      studentIds,
      constraints,
      previousHistory,
      anonTags,
      Date.now(),
      lockedSeats,
      fairnessRotationEnabled,
    );
    return {
      feasible: localResult.feasible,
      candidates: localResult.candidates,
      conflicts: localResult.conflicts,
      engineUsed: 'local-fallback',
      notice: fairnessRotationEnabled
        ? '로컬 백트래킹 CSP 솔버 + 장기 앞·뒷줄 공정성 자동 보정으로 위반 0건 후보안을 생성했습니다.'
        : '로컬 백트래킹 CSP 솔버로 위반 0건 후보안을 생성했습니다. (Gemini API 키 입력 시 Python code_execution 병행 검증 가능)',
    };
  }

  // 3. Construct strictly anonymous Stage 2 payload (ZERO student names!)
  const activeSeats = getActiveSeats(layout).map((s) => ({
    seatId: s.seatId,
    row: s.row,
    col: s.col,
    pairId: s.pairId,
    groupId: s.groupId,
  }));

  const enabledConstraints = constraints
    .filter((c) => c.enabled)
    .map((c) => ({
      id: c.id,
      type: c.type,
      priority: c.priority,
      targets: c.targets,
      params: c.params,
    }));

  const recentHistoryPayload = previousHistory.slice(0, 3).map((h) => ({
    monthLabel: h.monthLabel,
    pairs: h.pairs,
    groups: h.groups,
  }));

  const frontPriorityMap = fairnessRotationEnabled
    ? buildFrontPriorityMap(previousHistory, studentIds)
    : {};
  const preferFrontPriorityIds = Object.entries(frontPriorityMap)
    .filter(([, score]) => score >= 0.25)
    .sort(([, a], [, b]) => b - a)
    .map(([id]) => Number(id));

  const anonymousInputPayload = {
    layoutMode: layout.mode,
    rows: layout.rows,
    cols: layout.cols,
    activeSeats,
    studentIds,
    lockedSeats,
    constraints: enabledConstraints,
    previousAssignments: recentHistoryPayload,
    anonBalanceTags: anonTags,
    ...(preferFrontPriorityIds.length > 0 ? { preferFrontPriorityIds } : {}),
  };

  // Hard Zero-PII assertion before sending to Gemini
  assertNoRealNamesInPayload(anonymousInputPayload, roster);

  const stage2Prompt = `반드시 Python code_execution으로 제약충족(백트래킹 또는 다중 시드 탐색) 알고리즘을 실행하여
아래 좌석 좌표와 모든 HARD 제약(및 lockedSeats 고정 좌석)을 위반 0건으로 만족하는 서로 다른 후보안 3개(planId: "A", "B", "C")를 생성해줘.
실행하는 Python 코드 내에서 직접 모든 HARD 제약 위반 건수가 0인지 assert 검증하고, 모든 studentIds가 activeSeats에 중복 없이 1:1 배치되었는지 검증한 뒤 JSON으로 반환해줘.
만약 모든 HARD 제약을 동시에 만족하는 해가 수학적으로 불가능하다면 feasible: false와 충돌하는 제약 ID 쌍 및 최소 완화안을 반환해줘.

제약 규칙 정의:
- lockedSeats: { seatId: anonId }로 지정된 학생은 반드시 해당 seatId에 정확히 고정 배치되어야 함.
- PIN_ROWS: targets의 각 학생은 seat.row in params.rows 이어야 함.
- PIN_ZONE: targets의 각 학생은 지정 구역(WINDOW: col==1, AISLE: col==cols, CENTER: 중앙열, EXCLUDE_WINDOW: col!=1, FRONT_CENTER: row<=2 및 중앙열)에 배치되어야 함.
- SEPARATE_PAIR: targets 내 임의 두 학생의 좌석 (r1,c1), (r2,c2)에 대해 includeDiagonal!=false이면 max(|r1-r2|,|c1-c2|) > minDistance(기본1) 이어야 하며, 같은 pairId 및 (layoutMode=="GROUPS"일 때) 같은 groupId 금지.
- PAIR_TOGETHER: targets[0], targets[1]은 layoutMode=="GROUPS"이면 같은 groupId, 아니면 같은 pairId(또는 같은 행 인접 열)여야 함.
- NO_REPEAT_PARTNER: previousAssignments의 pairs(및 GROUPS 모드일 때 groups 내 쌍)와 동일한 짝/모둠 금지.
- BALANCE_GROUP: anonBalanceTags 속성이 모둠/분단별 편차 1 이하가 되도록 최적화.

입력 데이터 (100% 익명 번호):
${JSON.stringify(anonymousInputPayload)}`;

  assertNoRealNamesInPayload(stage2Prompt, roster);

  try {
    const ai = createGeminiClient(trimmedKey);
    const interaction = await ai.interactions.create({
      model: GEMINI_MODEL,
      input: stage2Prompt,
      tools: [{ type: 'code_execution' }],
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: seatingSolutionsJsonSchema,
      },
      generation_config: {
        thinking_level: 'medium',
      },
    });

    const codeExecutionLog = extractCodeExecutionLog(interaction);
    const rawJson = extractInteractionOutputText(interaction);
    const parsedUnknown = parseJsonLenient(rawJson);
    const validated = Stage2ResponseSchema.parse(parsedUnknown);

    if (!validated.feasible && validated.plans.length === 0) {
      // Double-check with local solver just in case AI gave up prematurely
      const localCheck = solveSeatingLocally(
        layout,
        studentIds,
        constraints,
        previousHistory,
        anonTags,
        Date.now(),
        lockedSeats,
      );
      if (localCheck.feasible) {
        return {
          feasible: true,
          candidates: localCheck.candidates,
          conflicts: [],
          engineUsed: 'gemini-with-local-repair',
          codeExecutionLog,
          notice: 'AI 탐색에서 해를 찾지 못해 로컬 백트래킹 솔버가 위반 0건 후보안을 보완 생성했습니다.',
        };
      }
      return {
        feasible: false,
        candidates: [],
        conflicts: validated.conflicts.length > 0 ? validated.conflicts : localCheck.conflicts,
        engineUsed: 'gemini-csp',
        codeExecutionLog,
      };
    }

    // 4. 100% Deterministic Client Re-verification of every Gemini candidate (including lockedSeats)
    const verifiedCandidates: SeatingCandidate[] = [];
    const activeSeatIdSet = new Set(activeSeats.map((s) => s.seatId));
    const expectedStudentSet = new Set(studentIds);
    const lockedEntries = Object.entries(lockedSeats).filter(([, id]) => expectedStudentSet.has(id));

    for (const plan of validated.plans) {
      const assignmentMap: Record<string, number> = {};
      const seenStudents = new Set<number>();
      let validMapping = true;

      for (const entry of plan.assignments) {
        if (!activeSeatIdSet.has(entry.seatId) || !expectedStudentSet.has(entry.anonId)) {
          validMapping = false;
          break;
        }
        if (seenStudents.has(entry.anonId)) {
          validMapping = false;
          break;
        }
        assignmentMap[entry.seatId] = entry.anonId;
        seenStudents.add(entry.anonId);
      }

      if (validMapping) {
        for (const [lockedSeatId, lockedAnonId] of lockedEntries) {
          if (assignmentMap[lockedSeatId] !== lockedAnonId) {
            validMapping = false;
            break;
          }
        }
      }

      if (!validMapping || seenStudents.size !== studentIds.length) {
        continue;
      }

      const verification = verifySeating(
        layout,
        assignmentMap,
        constraints,
        previousHistory,
        anonTags,
      );

      if (verification.isFeasible) {
        verifiedCandidates.push({
          planId: plan.planId,
          title: plan.title || `후보안 ${plan.planId}`,
          assignments: assignmentMap,
          hardViolations: 0,
          softScore: verification.softScore,
          fairnessSummary: plan.fairnessSummary || verification.summary,
          verification,
          source: 'gemini-csp',
        });
      }
    }

    // If fewer than 3 verified plans passed deterministic check, top up with local solver
    if (verifiedCandidates.length < 3) {
      const localTopUp = solveSeatingLocally(
        layout,
        studentIds,
        constraints,
        previousHistory,
        anonTags,
        Date.now(),
        lockedSeats,
        fairnessRotationEnabled,
      );
      if (localTopUp.feasible) {
        const usedIds = new Set(verifiedCandidates.map((c) => c.planId));
        const allPlanIds: Array<'A' | 'B' | 'C'> = ['A', 'B', 'C'];
        for (const localCand of localTopUp.candidates) {
          if (verifiedCandidates.length >= 3) break;
          const nextPlanId = allPlanIds.find((pid) => !usedIds.has(pid));
          if (!nextPlanId) break;
          usedIds.add(nextPlanId);
          verifiedCandidates.push({
            ...localCand,
            planId: nextPlanId,
          });
        }
      }
    }

    if (verifiedCandidates.length === 0) {
      return {
        feasible: false,
        candidates: [],
        conflicts:
          validated.conflicts.length > 0
            ? validated.conflicts
            : [
                {
                  constraintIds: enabledConstraints
                    .filter((c) => c.priority === 'HARD')
                    .map((c) => c.id),
                  reason: '검산 결과 모든 필수 제약을 만족하는 유효 후보안을 생성하지 못했습니다.',
                  suggestion: '일부 필수 제약을 [선호(SOFT)]로 변경해 다시 시도해 주세요.',
                },
              ],
        engineUsed: 'gemini-csp',
        codeExecutionLog,
      };
    }

    const hadRepair = verifiedCandidates.some((c) => c.source === 'local-fallback');
    return {
      feasible: true,
      candidates: verifiedCandidates.sort((a, b) => a.planId.localeCompare(b.planId)),
      conflicts: [],
      engineUsed: hadRepair ? 'gemini-with-local-repair' : 'gemini-csp',
      codeExecutionLog,
      notice: hadRepair
        ? 'Gemini Python CSP 결과를 클라이언트 검증기로 재검산하고 부족한 후보안을 로컬 솔버로 보완했습니다.'
        : 'Gemini 3.5 Flash-Lite Python Code Execution 생성 + 클라이언트 결정론적 2차 검산 완료 (위반 0건).',
    };
  } catch (err) {
    // Graceful fallback on network/429/invalid key errors
    const localResult = solveSeatingLocally(
      layout,
      studentIds,
      constraints,
      previousHistory,
      anonTags,
      Date.now(),
      lockedSeats,
      fairnessRotationEnabled,
    );
    const errMsg = err instanceof Error ? err.message : 'API 호출 실패';
    return {
      feasible: localResult.feasible,
      candidates: localResult.candidates,
      conflicts: localResult.conflicts,
      engineUsed: 'local-fallback',
      notice: `Gemini API 호출 오류(${errMsg})로 로컬 백트래킹 솔버가 자동 폴백 실행되었습니다.`,
    };
  }
}

/**
 * Conversational Refinement Pipeline (Minimal Perturbation CSP):
 * Anonymizes follow-up teacher instruction (Zero-PII), parses additional rules,
 * and re-optimizes the current assignment while moving the fewest possible students.
 */
export async function refineSeatingWithInstruction(params: {
  instructionText: string;
  layout: ClassroomLayout;
  studentIds: number[];
  currentAssignments: Record<string, number>;
  existingConstraints: SeatingConstraint[];
  previousHistory: PreviousAssignmentRecord[];
  roster: LocalRosterMap;
  lockedSeats?: LockedSeatMap;
  apiKey?: string;
}): Promise<PerturbationSolveResult> {
  const {
    instructionText,
    layout,
    studentIds,
    currentAssignments,
    existingConstraints,
    previousHistory,
    roster,
    lockedSeats = {},
    apiKey,
  } = params;

  const parsed = await parseConstraintsPipeline({
    rawText: instructionText,
    studentIds,
    layout,
    roster,
    apiKey,
  });

  if (parsed.constraints.length === 0) {
    return {
      feasible: false,
      assignments: currentAssignments,
      verification: null,
      unchangedCount: studentIds.length,
      movedCount: 0,
      movedStudentIds: [],
      conflicts: [],
      addedConstraints: [],
      notice:
        '추가 요청에서 구체적인 자리 조건을 인식하지 못했습니다. 예: "5번 1행 고정", "3번과 14번 분리", "8번 창가 배치"',
    };
  }

  const mergedConstraints = [...existingConstraints, ...parsed.constraints];
  const anonTags = extractAnonBalanceTags(roster);

  return solveMinimalPerturbation({
    layout,
    studentIds,
    currentAssignments,
    constraints: mergedConstraints,
    addedConstraints: parsed.constraints,
    previousHistory,
    anonTags,
    lockedSeats,
  });
}
