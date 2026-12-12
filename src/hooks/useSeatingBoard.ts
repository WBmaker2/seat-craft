import { useCallback, useEffect, useMemo, useState } from 'react';
import type {
  CandidateComparisonMetric,
  ClassProfileMeta,
  ClassroomLayout,
  ClassroomRole,
  ConflictDiagnosis,
  ConflictResolutionAction,
  DisplayMode,
  LayoutMode,
  LocalRosterMap,
  LockedSeatMap,
  PerspectiveMode,
  PipelineSolveOutput,
  PreviousAssignmentRecord,
  RoleFairnessReport,
  RoleHistoryRecord,
  RolePreferenceMap,
  RolePreferenceSatisfaction,
  RoleVerificationResult,
  SchoolLevelPreset,
  SeatCraftBackupPayload,
  SeatingCandidate,
  SeatingConstraint,
  SeatingFairnessReport,
  VerificationResult,
} from '../types/seating';
import {
  createPresetLayout,
  createSchoolLevelLayout,
  extractPartnersAndGroups,
  getActiveSeats,
  paintSeatGroup,
  resizeLayoutGrid,
  toggleLayoutAisle,
} from '../services/layout/layoutPresets';
import { extractAnonBalanceTags } from '../services/privacy/localNameMapper';
import {
  computeCandidateComparisonMetrics,
  verifySeating,
} from '../services/solver/constraintVerifier';
import {
  computeRoleFairnessReport,
  computeSeatingFairnessReport,
} from '../services/solver/fairnessAnalytics';
import { computeGroupBalanceStats } from '../services/solver/groupStats';
import {
  computeRolePreferenceSatisfaction,
  createRolesScaledToCount,
  scaleRoleCapacitiesToCount,
  solveRoleAssignments,
  verifyRoleAssignments,
} from '../services/solver/roleSolver';
import {
  parseConstraintsPipeline,
  refineSeatingWithInstruction,
  solveSeatingPipeline,
} from '../services/gemini/seatingPipeline';
import { downloadEncryptedBackup } from '../services/storage/encryptedBackup';
import {
  appendAssignmentHistory,
  appendRoleHistory,
  buildBackupPayload,
  createProfile,
  deleteAssignmentHistory,
  deleteProfile,
  deleteRoleHistory,
  downloadBackupJson,
  duplicateProfile,
  ensureProfileIndex,
  loadApiKey,
  loadAssignmentHistory,
  loadFairnessRotationEnabled,
  loadLocalRoster,
  loadLockedSeats,
  loadRoleHistory,
  loadRolePreferences,
  loadSavedConstraints,
  loadSavedLayout,
  loadSavedRoles,
  loadSavedStudentCount,
  renameProfile,
  saveApiKey,
  saveAssignmentHistory,
  saveConstraints,
  saveFairnessRotationEnabled,
  saveLayout,
  saveLocalRoster,
  saveLockedSeats,
  saveRoleHistory,
  saveRolePreferences,
  saveRoles,
  saveStudentCount,
  setActiveProfileId as persistActiveProfileId,
} from '../services/storage/seatStorage';
import { buildComplex28Demo, buildConflictTestDemo } from '../services/demo/samplePresets';

const DEFAULT_STUDENT_COUNT = 28;
const MAX_UNDO_STEPS = 30;

type PlanId = 'A' | 'B' | 'C';
type UndoStackMap = Record<PlanId, Array<Record<string, number>>>;

function emptyUndoStacks(): UndoStackMap {
  return { A: [], B: [], C: [] };
}

function loadProfileSnapshot(profileId: string, fallbackClassName: string) {
  const count = loadSavedStudentCount(profileId) ?? DEFAULT_STUDENT_COUNT;
  const savedLayout = loadSavedLayout(profileId);
  const layout =
    savedLayout ??
    createPresetLayout('PAIR_COLUMNS', count, {
      className: fallbackClassName || '5학년 3반',
    });
  const roster = loadLocalRoster(profileId);
  const constraints = loadSavedConstraints(profileId) ?? [];
  const lockedSeats = loadLockedSeats(profileId);
  const history = loadAssignmentHistory(profileId);
  const roles = loadSavedRoles(profileId) ?? createRolesScaledToCount(count);
  const roleHistory = loadRoleHistory(profileId);
  const rolePreferences = loadRolePreferences(profileId);
  const fairnessRotation = loadFairnessRotationEnabled(profileId);

  return {
    studentCount: count,
    layout,
    roster,
    constraints,
    lockedSeats,
    history,
    roles,
    roleHistory,
    rolePreferences,
    fairnessRotation,
  };
}

export function useSeatingBoard() {
  const initialIndex = useMemo(() => ensureProfileIndex(), []);
  const initialActiveMeta =
    initialIndex.profiles.find((p) => p.id === initialIndex.activeProfileId) ??
    initialIndex.profiles[0];
  const initialSnap = useMemo(
    () => loadProfileSnapshot(initialIndex.activeProfileId, initialActiveMeta.name),
    [initialIndex.activeProfileId, initialActiveMeta.name],
  );

  // Multi-class profile state
  const [profiles, setProfiles] = useState<ClassProfileMeta[]>(initialIndex.profiles);
  const [activeProfileId, setActiveProfileIdState] = useState<string>(initialIndex.activeProfileId);

  // Per-profile workspace state
  const [studentCount, setStudentCountState] = useState<number>(initialSnap.studentCount);
  const [layout, setLayoutState] = useState<ClassroomLayout>(initialSnap.layout);
  const [roster, setRosterState] = useState<LocalRosterMap>(initialSnap.roster);
  const [constraints, setConstraintsState] = useState<SeatingConstraint[]>(initialSnap.constraints);
  const [lockedSeats, setLockedSeatsState] = useState<LockedSeatMap>(initialSnap.lockedSeats);
  const [history, setHistoryState] = useState<PreviousAssignmentRecord[]>(initialSnap.history);
  const [fairnessRotationEnabled, setFairnessRotationEnabledState] = useState<boolean>(
    initialSnap.fairnessRotation,
  );
  const [apiKey, setApiKeyState] = useState<string>(() => loadApiKey());

  // Seating solver & Undo/Redo state
  const [candidates, setCandidates] = useState<SeatingCandidate[]>([]);
  const [activePlanId, setActivePlanId] = useState<PlanId>('A');
  const [undoStacks, setUndoStacks] = useState<UndoStackMap>(emptyUndoStacks);
  const [redoStacks, setRedoStacks] = useState<UndoStackMap>(emptyUndoStacks);
  const [conflicts, setConflicts] = useState<ConflictDiagnosis[]>([]);
  const [engineUsed, setEngineUsed] = useState<PipelineSolveOutput['engineUsed'] | null>(null);
  const [codeExecutionLog, setCodeExecutionLog] = useState<string | undefined>(undefined);
  const [solveNotice, setSolveNotice] = useState<string | undefined>(undefined);
  const [isSolving, setIsSolving] = useState(false);
  const [isParsing, setIsParsing] = useState(false);
  const [isRefining, setIsRefining] = useState(false);
  const [lastPerturbationNotice, setLastPerturbationNotice] = useState<string | null>(null);

  // 1-Student-1-Role state
  const [roles, setRolesState] = useState<ClassroomRole[]>(initialSnap.roles);
  const [roleHistory, setRoleHistoryState] = useState<RoleHistoryRecord[]>(initialSnap.roleHistory);
  const [rolePreferences, setRolePreferencesState] = useState<RolePreferenceMap>(
    initialSnap.rolePreferences,
  );
  const [roleAssignments, setRoleAssignments] = useState<Record<number, string>>({});
  const [pinnedRoles, setPinnedRoles] = useState<Record<number, string>>({});
  const [excludedRoles, setExcludedRoles] = useState<Record<number, string[]>>({});
  const [roleLookbackMonths, setRoleLookbackMonths] = useState<number>(1);
  const [roleSolveError, setRoleSolveError] = useState<string | null>(null);

  // Board UI state
  const [perspective, setPerspective] = useState<PerspectiveMode>('STUDENT');
  const [displayMode, setDisplayMode] = useState<DisplayMode>('NAME_AND_ID');
  const [editSeatsMode, setEditSeatsMode] = useState(false);
  const [ruleInputText, setRuleInputText] = useState('');
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const studentIds = useMemo(
    () => Array.from({ length: studentCount }, (_, i) => i + 1),
    [studentCount],
  );

  /** Active student numbers excluding transferred/absent numbers */
  const activeStudentIds = useMemo(
    () => studentIds.filter((id) => !roster[id]?.absent),
    [roster, studentIds],
  );

  const absentCount = studentIds.length - activeStudentIds.length;

  const anonTags = useMemo(() => extractAnonBalanceTags(roster), [roster]);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
  }, []);

  useEffect(() => {
    if (!toastMessage) return;
    const timer = window.setTimeout(() => setToastMessage(null), 3500);
    return () => window.clearTimeout(timer);
  }, [toastMessage]);

  // Persist changes scoped to activeProfileId
  useEffect(() => saveStudentCount(studentCount, activeProfileId), [studentCount, activeProfileId]);
  useEffect(() => saveLayout(layout, activeProfileId), [layout, activeProfileId]);
  useEffect(() => saveLocalRoster(roster, activeProfileId), [roster, activeProfileId]);
  useEffect(() => saveConstraints(constraints, activeProfileId), [constraints, activeProfileId]);
  useEffect(() => saveLockedSeats(lockedSeats, activeProfileId), [lockedSeats, activeProfileId]);
  useEffect(() => saveRoles(roles, activeProfileId), [roles, activeProfileId]);
  useEffect(
    () => saveRolePreferences(rolePreferences, activeProfileId),
    [rolePreferences, activeProfileId],
  );
  useEffect(
    () => saveFairnessRotationEnabled(fairnessRotationEnabled, activeProfileId),
    [fairnessRotationEnabled, activeProfileId],
  );

  const hydrateFromProfile = useCallback((profileId: string, profileName: string) => {
    const snap = loadProfileSnapshot(profileId, profileName);
    setActiveProfileIdState(profileId);
    setStudentCountState(snap.studentCount);
    setLayoutState(snap.layout);
    setRosterState(snap.roster);
    setConstraintsState(snap.constraints);
    setLockedSeatsState(snap.lockedSeats);
    setHistoryState(snap.history);
    setRolesState(snap.roles);
    setRoleHistoryState(snap.roleHistory);
    setRolePreferencesState(snap.rolePreferences);
    setFairnessRotationEnabledState(snap.fairnessRotation);
    setCandidates([]);
    setUndoStacks(emptyUndoStacks());
    setRedoStacks(emptyUndoStacks());
    setConflicts([]);
    setEngineUsed(null);
    setSolveNotice(undefined);
    setLastPerturbationNotice(null);
    setCodeExecutionLog(undefined);
    setRoleAssignments({});
    setPinnedRoles({});
    setExcludedRoles({});
    setRoleSolveError(null);
    setEditSeatsMode(false);
    setRuleInputText('');
  }, []);

  // --- Multi-class Profile Actions ---
  const switchClassProfile = useCallback(
    (profileId: string) => {
      if (profileId === activeProfileId) return;
      const nextIndex = persistActiveProfileId(profileId);
      setProfiles(nextIndex.profiles);
      const target = nextIndex.profiles.find((p) => p.id === profileId);
      if (!target) return;
      hydrateFromProfile(profileId, target.name);
      showToast(`"${target.name}" 학급 프로필로 전환했습니다.`);
    },
    [activeProfileId, hydrateFromProfile, showToast],
  );

  const createClassProfile = useCallback(
    (name: string) => {
      const { index, profile } = createProfile(name);
      setProfiles(index.profiles);
      hydrateFromProfile(profile.id, profile.name);
      showToast(`새 학급 프로필 "${profile.name}"을(를) 생성했습니다.`);
    },
    [hydrateFromProfile, showToast],
  );

  const duplicateClassProfile = useCallback(
    (newName: string) => {
      const { index, profile } = duplicateProfile(activeProfileId, newName);
      setProfiles(index.profiles);
      hydrateFromProfile(profile.id, profile.name);
      showToast(`현재 학급을 복제하여 "${profile.name}" 프로필을 만들었습니다.`);
    },
    [activeProfileId, hydrateFromProfile, showToast],
  );

  const renameClassProfile = useCallback(
    (profileId: string, newName: string) => {
      const trimmed = newName.trim();
      if (!trimmed) return;
      const nextIndex = renameProfile(profileId, trimmed);
      setProfiles(nextIndex.profiles);
      if (profileId === activeProfileId) {
        setLayoutState((prev) => ({ ...prev, className: trimmed }));
      }
      showToast(`학급 프로필 이름을 "${trimmed}"(으)로 변경했습니다.`);
    },
    [activeProfileId, showToast],
  );

  const deleteClassProfile = useCallback(
    (profileId: string) => {
      if (profiles.length <= 1) {
        showToast('최소 1개의 학급 프로필은 유지해야 합니다.');
        return;
      }
      const nextIndex = deleteProfile(profileId);
      setProfiles(nextIndex.profiles);
      if (profileId === activeProfileId) {
        const nextMeta =
          nextIndex.profiles.find((p) => p.id === nextIndex.activeProfileId) ??
          nextIndex.profiles[0];
        hydrateFromProfile(nextMeta.id, nextMeta.name);
      }
      showToast('선택한 학급 프로필을 삭제했습니다.');
    },
    [activeProfileId, hydrateFromProfile, profiles.length, showToast],
  );

  const setApiKey = useCallback((key: string) => {
    setApiKeyState(key);
    saveApiKey(key);
  }, []);

  const setLayoutMode = useCallback(
    (mode: LayoutMode, groupSize?: 4 | 6) => {
      setLayoutState((prev) =>
        createPresetLayout(mode, activeStudentIds.length, {
          groupSize: groupSize ?? prev.groupSize ?? 4,
          className: prev.className,
        }),
      );
      setCandidates([]);
      setUndoStacks(emptyUndoStacks());
      setRedoStacks(emptyUndoStacks());
      setConflicts([]);
      setLockedSeatsState({});
      setLastPerturbationNotice(null);
    },
    [activeStudentIds.length],
  );

  const applySchoolLevelPreset = useCallback(
    (preset: SchoolLevelPreset) => {
      const nextLayout = createSchoolLevelLayout(preset, activeStudentIds.length, layout.className);
      setLayoutState(nextLayout);
      setCandidates([]);
      setUndoStacks(emptyUndoStacks());
      setRedoStacks(emptyUndoStacks());
      setConflicts([]);
      setLockedSeatsState({});
      setLastPerturbationNotice(null);
      const label =
        preset === 'ELEMENTARY_LOWER'
          ? '초등 저학년 (2인짝)'
          : preset === 'ELEMENTARY_UPPER'
            ? '초등 고학년 (4인 협동모둠)'
            : '중·고등 시험 대형 (1인 책상)';
      showToast(`${label} 프리셋을 적용했습니다.`);
    },
    [activeStudentIds.length, layout.className, showToast],
  );

  const updateStudentCount = useCallback((count: number) => {
    const clamped = Math.max(4, Math.min(40, count));
    setStudentCountState(clamped);
    setLayoutState((prev) =>
      createPresetLayout(prev.mode, clamped, {
        groupSize: prev.groupSize,
        className: prev.className,
      }),
    );
    setLockedSeatsState((prev) => {
      const next: LockedSeatMap = {};
      for (const [seatId, id] of Object.entries(prev)) {
        if (id <= clamped) next[seatId] = id;
      }
      return next;
    });
    setCandidates([]);
    setUndoStacks(emptyUndoStacks());
    setRedoStacks(emptyUndoStacks());
    setConflicts([]);
    setRoleAssignments({});
  }, []);

  const updateGridDimensions = useCallback((rows: number, cols: number) => {
    setLayoutState((prev) => resizeLayoutGrid(prev, rows, cols));
    setCandidates([]);
    setUndoStacks(emptyUndoStacks());
    setRedoStacks(emptyUndoStacks());
    setConflicts([]);
    setLockedSeatsState({});
  }, []);

  const updateClassName = useCallback(
    (className: string) => {
      setLayoutState((prev) => ({ ...prev, className }));
      if (className.trim()) {
        const nextIndex = renameProfile(activeProfileId, className.trim());
        setProfiles(nextIndex.profiles);
      }
    },
    [activeProfileId],
  );

  const toggleSeatDisabled = useCallback((seatId: string) => {
    setLayoutState((prev) => ({
      ...prev,
      seats: prev.seats.map((s) => (s.seatId === seatId ? { ...s, disabled: !s.disabled } : s)),
    }));
    setLockedSeatsState((prev) => {
      if (!(seatId in prev)) return prev;
      const next = { ...prev };
      delete next[seatId];
      return next;
    });
    setCandidates((prev) =>
      prev.map((cand) => {
        if (!(seatId in cand.assignments)) return cand;
        const nextAssignments = { ...cand.assignments };
        delete nextAssignments[seatId];
        return { ...cand, assignments: nextAssignments };
      }),
    );
  }, []);

  const toggleAisleAfterCol = useCallback((afterCol: number) => {
    setLayoutState((prev) => toggleLayoutAisle(prev, afterCol));
  }, []);

  const paintSeatGroupId = useCallback((seatId: string, groupId: string | undefined) => {
    setLayoutState((prev) => paintSeatGroup(prev, seatId, groupId));
  }, []);

  const activeCandidate = useMemo(() => {
    if (candidates.length === 0) return null;
    return candidates.find((c) => c.planId === activePlanId) ?? candidates[0];
  }, [candidates, activePlanId]);

  const activeAssignments = activeCandidate?.assignments ?? {};
  const effectivePlanId: PlanId = activeCandidate?.planId ?? activePlanId;

  const canUndo = (undoStacks[effectivePlanId]?.length ?? 0) > 0;
  const canRedo = (redoStacks[effectivePlanId]?.length ?? 0) > 0;

  const liveVerification: VerificationResult | null = useMemo(() => {
    if (!activeCandidate) return null;
    return verifySeating(layout, activeCandidate.assignments, constraints, history, anonTags);
  }, [activeCandidate, layout, constraints, history, anonTags]);

  const groupBalanceStats = useMemo(() => {
    if (Object.keys(activeAssignments).length === 0) return [];
    return computeGroupBalanceStats(layout, activeAssignments, roster);
  }, [layout, activeAssignments, roster]);

  const seatingFairnessReport: SeatingFairnessReport = useMemo(
    () => computeSeatingFairnessReport(history, activeStudentIds),
    [history, activeStudentIds],
  );

  const roleFairnessReport: RoleFairnessReport = useMemo(
    () => computeRoleFairnessReport(roleHistory, roles, activeStudentIds),
    [roleHistory, roles, activeStudentIds],
  );

  const candidateComparisonMetrics: CandidateComparisonMetric[] = useMemo(
    () =>
      computeCandidateComparisonMetrics({
        layout,
        candidates,
        previousHistory: history,
        roster,
        anonTags,
      }),
    [anonTags, candidates, history, layout, roster],
  );

  const roleLabelsByStudent: Record<number, string> = useMemo(() => {
    const roleNameById = new Map(roles.map((r) => [r.id, r.name]));
    const sourceAssignments =
      Object.keys(roleAssignments).length > 0
        ? roleAssignments
        : roleHistory[0]?.assignments ?? {};
    const fallbackNames = roleHistory[0]?.roleNames ?? {};
    const map: Record<number, string> = {};
    for (const [idStr, roleId] of Object.entries(sourceAssignments)) {
      const id = Number(idStr);
      const name = roleNameById.get(roleId) ?? fallbackNames[roleId];
      if (name) map[id] = name;
    }
    return map;
  }, [roleAssignments, roleHistory, roles]);

  const toggleSeatLock = useCallback(
    (seatId: string) => {
      const anonId = activeAssignments[seatId];
      setLockedSeatsState((prev) => {
        const next = { ...prev };
        if (seatId in next) {
          delete next[seatId];
          showToast(`${seatId} 좌석 잠금을 해제했습니다.`);
          return next;
        }
        if (typeof anonId !== 'number') return prev;
        for (const [existingSeat, existingStudent] of Object.entries(next)) {
          if (existingStudent === anonId) delete next[existingSeat];
        }
        next[seatId] = anonId;
        showToast(`${anonId}번 학생을 ${seatId} 좌석에 고정 잠금했습니다. 재배정 시 유지됩니다.`);
        return next;
      });
    },
    [activeAssignments, showToast],
  );

  const clearLockedSeats = useCallback(() => {
    setLockedSeatsState({});
    showToast('모든 좌석 잠금을 해제했습니다.');
  }, [showToast]);

  const applyAssignmentsToPlan = useCallback(
    (planId: PlanId, nextAssignments: Record<string, number>) => {
      setCandidates((prev) =>
        prev.map((cand) => {
          if (cand.planId !== planId) return cand;
          const verification = verifySeating(layout, nextAssignments, constraints, history, anonTags);
          return {
            ...cand,
            assignments: nextAssignments,
            hardViolations: verification.hardViolations.length,
            softScore: verification.softScore,
            verification,
          };
        }),
      );
    },
    [anonTags, constraints, history, layout],
  );

  const swapSeats = useCallback(
    (seatIdA: string, seatIdB: string) => {
      if (seatIdA === seatIdB) return;
      if (seatIdA in lockedSeats || seatIdB in lockedSeats) {
        showToast('잠금 고정된 좌석은 잠금을 먼저 해제한 뒤 이동해 주세요.');
        return;
      }
      const seatA = layout.seats.find((s) => s.seatId === seatIdA);
      const seatB = layout.seats.find((s) => s.seatId === seatIdB);
      if (!seatA || !seatB || seatA.disabled || seatB.disabled) return;
      if (!activeCandidate) return;

      const snapshot = { ...activeCandidate.assignments };
      const next = { ...snapshot };
      const valA = next[seatIdA];
      const valB = next[seatIdB];
      if (valB === undefined) delete next[seatIdA];
      else next[seatIdA] = valB;
      if (valA === undefined) delete next[seatIdB];
      else next[seatIdB] = valA;

      setUndoStacks((prev) => ({
        ...prev,
        [effectivePlanId]: [...prev[effectivePlanId], snapshot].slice(-MAX_UNDO_STEPS),
      }));
      setRedoStacks((prev) => ({
        ...prev,
        [effectivePlanId]: [],
      }));
      applyAssignmentsToPlan(effectivePlanId, next);
    },
    [activeCandidate, applyAssignmentsToPlan, effectivePlanId, layout.seats, lockedSeats, showToast],
  );

  const undoSeatSwap = useCallback(() => {
    if (!activeCandidate) return;
    const stack = undoStacks[effectivePlanId];
    if (!stack || stack.length === 0) return;

    const previous = stack[stack.length - 1];
    const current = { ...activeCandidate.assignments };

    setUndoStacks((prev) => ({
      ...prev,
      [effectivePlanId]: prev[effectivePlanId].slice(0, -1),
    }));
    setRedoStacks((prev) => ({
      ...prev,
      [effectivePlanId]: [...prev[effectivePlanId], current].slice(-MAX_UNDO_STEPS),
    }));
    applyAssignmentsToPlan(effectivePlanId, previous);
    showToast('이전 자리 상태로 되돌렸습니다.');
  }, [activeCandidate, applyAssignmentsToPlan, effectivePlanId, showToast, undoStacks]);

  const redoSeatSwap = useCallback(() => {
    if (!activeCandidate) return;
    const stack = redoStacks[effectivePlanId];
    if (!stack || stack.length === 0) return;

    const restored = stack[stack.length - 1];
    const current = { ...activeCandidate.assignments };

    setRedoStacks((prev) => ({
      ...prev,
      [effectivePlanId]: prev[effectivePlanId].slice(0, -1),
    }));
    setUndoStacks((prev) => ({
      ...prev,
      [effectivePlanId]: [...prev[effectivePlanId], current].slice(-MAX_UNDO_STEPS),
    }));
    applyAssignmentsToPlan(effectivePlanId, restored);
    showToast('되돌린 자리 교환을 다시 적용했습니다.');
  }, [activeCandidate, applyAssignmentsToPlan, effectivePlanId, redoStacks, showToast]);

  const addConstraint = useCallback((constraint: SeatingConstraint) => {
    setConstraintsState((prev) => [...prev, constraint]);
    setConflicts([]);
  }, []);

  const updateConstraint = useCallback(
    (id: string, patch: Partial<Omit<SeatingConstraint, 'id'>>) => {
      setConstraintsState((prev) =>
        prev.map((c) => (c.id === id ? { ...c, ...patch } : c)),
      );
      setConflicts([]);
    },
    [],
  );

  const removeConstraint = useCallback((id: string) => {
    setConstraintsState((prev) => prev.filter((c) => c.id !== id));
    setConflicts([]);
  }, []);

  const toggleConstraintPriority = useCallback((id: string) => {
    setConstraintsState((prev) =>
      prev.map((c) =>
        c.id === id ? { ...c, priority: c.priority === 'HARD' ? 'SOFT' : 'HARD' } : c,
      ),
    );
    setConflicts([]);
  }, []);

  const toggleConstraintEnabled = useCallback((id: string) => {
    setConstraintsState((prev) =>
      prev.map((c) => (c.id === id ? { ...c, enabled: !c.enabled } : c)),
    );
    setConflicts([]);
  }, []);

  const clearAllConstraints = useCallback(() => {
    setConstraintsState([]);
    setConflicts([]);
  }, []);

  const parseNaturalLanguageRules = useCallback(
    async (text: string) => {
      if (!text.trim()) return;
      setIsParsing(true);
      try {
        const res = await parseConstraintsPipeline({
          rawText: text,
          studentIds: activeStudentIds,
          layout,
          roster,
          apiKey,
        });
        if (res.constraints.length > 0) {
          setConstraintsState((prev) => [...prev, ...res.constraints]);
          showToast(
            `${res.constraints.length}개의 제약조건을 추출했습니다 (${
              res.engineUsed === 'gemini-stage1' ? 'Gemini Stage 1' : '로컬 규칙 파서'
            }).`,
          );
        } else if (res.notes) {
          showToast(res.notes);
        }
        return res;
      } finally {
        setIsParsing(false);
      }
    },
    [apiKey, layout, roster, showToast, studentIds],
  );

  const executeSolveWithParams = useCallback(
    async (override?: {
      constraints?: SeatingConstraint[];
      lockedSeats?: LockedSeatMap;
    }) => {
      const targetConstraints = override?.constraints ?? constraints;
      const targetLocks = override?.lockedSeats ?? lockedSeats;
      setIsSolving(true);
      setConflicts([]);
      setSolveNotice(undefined);
      setCodeExecutionLog(undefined);
      try {
        const result = await solveSeatingPipeline({
          layout,
          studentIds: activeStudentIds,
          constraints: targetConstraints,
          previousHistory: history,
          roster,
          lockedSeats: targetLocks,
          fairnessRotationEnabled,
          apiKey,
        });
        setEngineUsed(result.engineUsed);
        setCodeExecutionLog(result.codeExecutionLog);
        setSolveNotice(result.notice);
        setLastPerturbationNotice(null);

        if (result.feasible && result.candidates.length > 0) {
          setCandidates(result.candidates);
          setActivePlanId(result.candidates[0].planId);
          setUndoStacks(emptyUndoStacks());
          setRedoStacks(emptyUndoStacks());
          setConflicts([]);
          const lockCount = Object.keys(targetLocks).length;
          showToast(
            lockCount > 0
              ? `잠금 좌석 ${lockCount}개 유지 + 위반 0건 후보안 ${result.candidates.length}종 생성 완료.`
              : `위반 0건 후보안 ${result.candidates.length}종이 생성되었습니다.`,
          );
        } else {
          setConflicts(result.conflicts);
          showToast('필수 제약조건 충돌이 발견되어 배치를 중단했습니다.');
        }
      } finally {
        setIsSolving(false);
      }
    },
    [
      apiKey,
      constraints,
      fairnessRotationEnabled,
      history,
      layout,
      lockedSeats,
      roster,
      showToast,
      studentIds,
    ],
  );

  const runFairAssignment = useCallback(async () => {
    await executeSolveWithParams();
  }, [executeSolveWithParams]);

  const refineCurrentSeating = useCallback(
    async (instructionText: string) => {
      if (!activeCandidate || !instructionText.trim()) return;
      setIsRefining(true);
      setConflicts([]);
      try {
        const res = await refineSeatingWithInstruction({
          instructionText,
          layout,
          studentIds: activeStudentIds,
          currentAssignments: activeCandidate.assignments,
          existingConstraints: constraints,
          previousHistory: history,
          roster,
          lockedSeats,
          apiKey,
        });

        if (res.feasible && res.verification) {
          const snapshot = { ...activeCandidate.assignments };
          setUndoStacks((prev) => ({
            ...prev,
            [effectivePlanId]: [...prev[effectivePlanId], snapshot].slice(-MAX_UNDO_STEPS),
          }));
          setRedoStacks((prev) => ({ ...prev, [effectivePlanId]: [] }));
          if (res.addedConstraints.length > 0) {
            setConstraintsState((prev) => [...prev, ...res.addedConstraints]);
          }
          setCandidates((prev) =>
            prev.map((cand) =>
              cand.planId === effectivePlanId
                ? {
                    ...cand,
                    assignments: res.assignments,
                    hardViolations: res.verification!.hardViolations.length,
                    softScore: res.verification!.softScore,
                    verification: res.verification!,
                  }
                : cand,
            ),
          );
          setLastPerturbationNotice(res.notice);
          showToast(res.notice);
        } else {
          if (res.conflicts.length > 0) setConflicts(res.conflicts);
          setLastPerturbationNotice(res.notice);
          showToast(res.notice);
        }
        return res;
      } catch (err) {
        const msg = err instanceof Error ? err.message : '미세조정 중 오류가 발생했습니다.';
        showToast(msg);
        throw err;
      } finally {
        setIsRefining(false);
      }
    },
    [
      activeCandidate,
      activeStudentIds,
      apiKey,
      constraints,
      effectivePlanId,
      history,
      layout,
      lockedSeats,
      roster,
      showToast,
    ],
  );

  const applyConflictResolution = useCallback(
    async (action: ConflictResolutionAction) => {
      let nextConstraints = constraints;
      let nextLocks = lockedSeats;

      if (action.type === 'RELAX_TO_SOFT' && action.constraintIds?.length) {
        const idSet = new Set(action.constraintIds);
        nextConstraints = constraints.map((c) =>
          idSet.has(c.id) ? { ...c, priority: 'SOFT' as const } : c,
        );
        setConstraintsState(nextConstraints);
      } else if (
        action.type === 'EXPAND_PIN_ROWS' &&
        action.constraintIds?.length &&
        action.targetRows?.length
      ) {
        const idSet = new Set(action.constraintIds);
        const expanded = [...new Set(action.targetRows)].sort((a, b) => a - b);
        const rowText =
          expanded.length === 1
            ? `${expanded[0]}행`
            : `${expanded[0]}~${expanded[expanded.length - 1]}행`;
        nextConstraints = constraints.map((c) => {
          if (!idSet.has(c.id) || c.type !== 'PIN_ROWS') return c;
          const mergedRows = [...new Set([...(c.params.rows ?? []), ...expanded])].sort(
            (a, b) => a - b,
          );
          return {
            ...c,
            params: { ...c.params, rows: mergedRows },
            label: `${c.targets.map((n) => `${n}번`).join('·')} ${rowText} 고정 (완화)`,
          };
        });
        setConstraintsState(nextConstraints);
      } else if (action.type === 'UNLOCK_SEATS' && action.seatIds?.length) {
        const updatedLocks = { ...lockedSeats };
        for (const sid of action.seatIds) {
          delete updatedLocks[sid];
        }
        nextLocks = updatedLocks;
        setLockedSeatsState(nextLocks);
      }

      await executeSolveWithParams({
        constraints: nextConstraints,
        lockedSeats: nextLocks,
      });
    },
    [constraints, executeSolveWithParams, lockedSeats],
  );

  const confirmCurrentAssignmentToHistory = useCallback(
    (monthLabel?: string) => {
      if (!activeCandidate || Object.keys(activeCandidate.assignments).length === 0) {
        showToast('먼저 자리 배정을 실행해 주세요.');
        return;
      }
      const now = new Date();
      const label =
        (typeof monthLabel === 'string' && monthLabel.trim()) ||
        `${now.getFullYear()}년 ${now.getMonth() + 1}월 배치`;
      const { pairs, groups } = extractPartnersAndGroups(layout, activeCandidate.assignments);
      const record: PreviousAssignmentRecord = {
        id: `HIST_${Date.now()}`,
        monthLabel: label,
        savedAt: now.toISOString(),
        layoutMode: layout.mode,
        className: layout.className,
        studentCount,
        assignments: { ...activeCandidate.assignments },
        pairs,
        groups,
      };
      const updated = appendAssignmentHistory(record, activeProfileId);
      setHistoryState(updated);
      showToast(`"${label}" 확정 저장 완료! 다음 달 짝꿍 중복 금지 및 공정성 분석에 반영됩니다.`);
    },
    [activeCandidate, activeProfileId, layout, showToast, studentCount],
  );

  const removeHistoryItem = useCallback(
    (id: string) => {
      const updated = deleteAssignmentHistory(id, activeProfileId);
      setHistoryState(updated);
    },
    [activeProfileId],
  );

  const restoreHistoryItem = useCallback(
    (record: PreviousAssignmentRecord) => {
      const verification = verifySeating(layout, record.assignments, constraints, history, anonTags);
      const restoredCandidate: SeatingCandidate = {
        planId: 'A',
        title: `복원: ${record.monthLabel}`,
        assignments: { ...record.assignments },
        hardViolations: verification.hardViolations.length,
        softScore: verification.softScore,
        fairnessSummary: verification.summary,
        verification,
        source: 'local-fallback',
      };
      setCandidates([restoredCandidate]);
      setActivePlanId('A');
      setUndoStacks(emptyUndoStacks());
      setRedoStacks(emptyUndoStacks());
      showToast(`"${record.monthLabel}" 배치를 보드에 불러왔습니다.`);
    },
    [anonTags, constraints, history, layout, showToast],
  );

  // --- 1-Student-1-Role Actions ---
  const roleVerification: RoleVerificationResult = useMemo(
    () =>
      verifyRoleAssignments({
        studentIds: activeStudentIds,
        roles,
        assignments: roleAssignments,
        pinnedRoles,
        excludedRoles,
        history: roleHistory,
        noRepeatLookbackMonths: roleLookbackMonths,
      }),
    [
      activeStudentIds,
      roles,
      roleAssignments,
      pinnedRoles,
      excludedRoles,
      roleHistory,
      roleLookbackMonths,
    ],
  );

  const rolePreferenceSatisfaction: RolePreferenceSatisfaction = useMemo(
    () => computeRolePreferenceSatisfaction(activeStudentIds, roleAssignments, rolePreferences),
    [activeStudentIds, roleAssignments, rolePreferences],
  );

  const runRoleFairAssignment = useCallback(() => {
    setRoleSolveError(null);
    const res = solveRoleAssignments({
      studentIds: activeStudentIds,
      roles,
      pinnedRoles,
      excludedRoles,
      history: roleHistory,
      noRepeatLookbackMonths: roleLookbackMonths,
      preferences: rolePreferences,
    });
    if (res.feasible) {
      setRoleAssignments(res.assignments);
      const prefNote =
        res.preferenceSatisfaction && res.preferenceSatisfaction.totalWithPrefs > 0
          ? ` (1지망 ${res.preferenceSatisfaction.firstChoiceRate}% · 3지망 이내 ${res.preferenceSatisfaction.top3ChoiceRate}%)`
          : '';
      showToast(`1인 1역할 전원(${activeStudentIds.length}명) 공정 배정 완료${prefNote}.`);
    } else {
      setRoleSolveError(res.errorReason ?? '역할 배정에 실패했습니다.');
      showToast('역할 정원 또는 제약조건을 확인해 주세요.');
    }
  }, [
    activeStudentIds,
    roles,
    pinnedRoles,
    excludedRoles,
    roleHistory,
    roleLookbackMonths,
    rolePreferences,
    showToast,
  ]);

  const swapStudentRoles = useCallback((anonIdA: number, anonIdB: number) => {
    if (anonIdA === anonIdB) return;
    setRoleAssignments((prev) => {
      const roleA = prev[anonIdA];
      const roleB = prev[anonIdB];
      if (!roleA || !roleB) return prev;
      return { ...prev, [anonIdA]: roleB, [anonIdB]: roleA };
    });
  }, []);

  const scaleRolesToStudents = useCallback(() => {
    setRolesState((prev) => scaleRoleCapacitiesToCount(prev, activeStudentIds.length));
    setRoleSolveError(null);
    showToast(`전체 역할 정원을 활성 인원(${activeStudentIds.length}명)에 맞게 자동 조정했습니다.`);
  }, [activeStudentIds.length, showToast]);

  const addRole = useCallback((role: Omit<ClassroomRole, 'id'>) => {
    const newRole: ClassroomRole = {
      ...role,
      id: `ROLE_${Date.now().toString(36)}`,
    };
    setRolesState((prev) => [...prev, newRole]);
  }, []);

  const updateRoleCapacity = useCallback((roleId: string, capacity: number) => {
    const clamped = Math.max(1, Math.min(10, capacity));
    setRolesState((prev) =>
      prev.map((r) => (r.id === roleId ? { ...r, capacity: clamped } : r)),
    );
  }, []);

  const removeRole = useCallback((roleId: string) => {
    setRolesState((prev) => prev.filter((r) => r.id !== roleId));
    setPinnedRoles((prev) => {
      const next = { ...prev };
      for (const [k, v] of Object.entries(next)) {
        if (v === roleId) delete next[Number(k)];
      }
      return next;
    });
    setRoleAssignments((prev) => {
      const next = { ...prev };
      for (const [k, v] of Object.entries(next)) {
        if (v === roleId) delete next[Number(k)];
      }
      return next;
    });
  }, []);

  const togglePinStudentRole = useCallback((anonId: number, roleId: string) => {
    setPinnedRoles((prev) => {
      const next = { ...prev };
      if (next[anonId] === roleId) {
        delete next[anonId];
      } else {
        next[anonId] = roleId;
      }
      return next;
    });
  }, []);

  const setStudentRoleExclusion = useCallback((anonId: number, roleId: string) => {
    setExcludedRoles((prev) => {
      const current = prev[anonId] ?? [];
      if (current.includes(roleId)) {
        const filtered = current.filter((id) => id !== roleId);
        const next = { ...prev };
        if (filtered.length === 0) delete next[anonId];
        else next[anonId] = filtered;
        return next;
      }
      return { ...prev, [anonId]: [...current, roleId] };
    });
  }, []);

  const confirmRoleAssignmentToHistory = useCallback(
    (monthLabel?: string) => {
      if (Object.keys(roleAssignments).length === 0) {
        showToast('먼저 1인 1역할 배정을 실행해 주세요.');
        return;
      }
      const now = new Date();
      const label =
        (typeof monthLabel === 'string' && monthLabel.trim()) ||
        `${now.getFullYear()}년 ${now.getMonth() + 1}월 1인 1역할`;
      const roleNames: Record<string, string> = {};
      roles.forEach((r) => {
        roleNames[r.id] = r.name;
      });
      const rec: RoleHistoryRecord = {
        id: `RHIST_${Date.now()}`,
        monthLabel: label,
        savedAt: now.toISOString(),
        className: layout.className,
        assignments: { ...roleAssignments },
        roleNames,
      };
      const updated = appendRoleHistory(rec, activeProfileId);
      setRoleHistoryState(updated);
      showToast(`"${label}" 확정 저장 완료! 다음 달 역할 중복 방지 및 공정성 분석에 반영됩니다.`);
    },
    [activeProfileId, layout.className, roleAssignments, roles, showToast],
  );

  const removeRoleHistoryItem = useCallback(
    (id: string) => {
      setRoleHistoryState(deleteRoleHistory(id, activeProfileId));
    },
    [activeProfileId],
  );

  // --- Backup / Restore Actions ---
  const exportWorkspaceBackup = useCallback(
    async (includeRoster: boolean, encryptionPassword?: string) => {
      const payload = buildBackupPayload({
        includeRoster,
        studentCount,
        layout,
        constraints,
        lockedSeats,
        roster,
        seatingHistory: history,
        roles,
        roleHistory,
        rolePreferences,
      });
      if (encryptionPassword && encryptionPassword.trim().length > 0) {
        await downloadEncryptedBackup(payload, encryptionPassword);
        showToast('AES-256 비밀번호 암호화 백업 파일(.seatcraft.enc)을 내려받았습니다.');
        return;
      }
      downloadBackupJson(payload);
      showToast(
        includeRoster
          ? '학급 데이터 전체(로컬 명단 포함, API 키 제외) 백업 파일을 내려받았습니다.'
          : '학급 설정 백업 파일(실명 제외 익명 백업)을 내려받았습니다.',
      );
    },
    [
      constraints,
      history,
      layout,
      lockedSeats,
      roleHistory,
      rolePreferences,
      roles,
      roster,
      showToast,
      studentCount,
    ],
  );

  const restoreWorkspaceBackup = useCallback(
    (payload: SeatCraftBackupPayload) => {
      setStudentCountState(payload.studentCount);
      setLayoutState(payload.layout);
      setConstraintsState(payload.constraints);
      setLockedSeatsState(payload.lockedSeats ?? {});
      if (payload.includesRoster && payload.roster) {
        setRosterState(payload.roster);
      }
      setHistoryState(payload.seatingHistory);
      saveAssignmentHistory(payload.seatingHistory, activeProfileId);
      if (payload.roles && payload.roles.length > 0) {
        setRolesState(payload.roles);
      }
      setRoleHistoryState(payload.roleHistory ?? []);
      saveRoleHistory(payload.roleHistory ?? [], activeProfileId);
      if (payload.rolePreferences) {
        setRolePreferencesState(payload.rolePreferences);
      }
      if (payload.layout.className.trim()) {
        const nextIndex = renameProfile(activeProfileId, payload.layout.className.trim());
        setProfiles(nextIndex.profiles);
      }
      setCandidates([]);
      setUndoStacks(emptyUndoStacks());
      setRedoStacks(emptyUndoStacks());
      setConflicts([]);
      setRoleAssignments({});
      setLastPerturbationNotice(null);
      showToast(`"${payload.layout.className}" 백업 데이터를 현재 프로필에 복원했습니다.`);
    },
    [activeProfileId, showToast],
  );

  // --- Demo Scenarios ---
  const loadDemo28 = useCallback(() => {
    const demo = buildComplex28Demo();
    setStudentCountState(demo.studentCount);
    setLayoutState(demo.layout);
    setRosterState(demo.roster);
    setConstraintsState(demo.constraints);
    setHistoryState(demo.history);
    saveAssignmentHistory(demo.history, activeProfileId);
    setLockedSeatsState({});
    setRolesState(createRolesScaledToCount(demo.studentCount));
    setRuleInputText(demo.sampleRuleText);
    setCandidates([]);
    setUndoStacks(emptyUndoStacks());
    setRedoStacks(emptyUndoStacks());
    setConflicts([]);
    setRoleAssignments({});
    setEditSeatsMode(false);
    showToast('28명 4분단 복합 제약 10개 데모 데이터를 불러왔습니다. [공정 배정 실행]을 눌러보세요.');
  }, [activeProfileId, showToast]);

  const loadConflictDemo = useCallback(() => {
    const demo = buildConflictTestDemo();
    setStudentCountState(demo.studentCount);
    setLayoutState(demo.layout);
    setRosterState(demo.roster);
    setConstraintsState(demo.constraints);
    setHistoryState(demo.history);
    saveAssignmentHistory(demo.history, activeProfileId);
    setLockedSeatsState({});
    setRuleInputText(demo.sampleRuleText);
    setCandidates([]);
    setUndoStacks(emptyUndoStacks());
    setRedoStacks(emptyUndoStacks());
    setConflicts([]);
    setEditSeatsMode(false);
    showToast('모순 조건(앞줄 4석에 6명 고정) 테스트를 불러왔습니다. [공정 배정 실행]으로 진단을 확인하세요.');
  }, [activeProfileId, showToast]);

  const activeSeatCount = useMemo(() => getActiveSeats(layout).length, [layout]);

  return {
    // Profiles
    profiles,
    activeProfileId,
    switchClassProfile,
    createClassProfile,
    duplicateClassProfile,
    renameClassProfile,
    deleteClassProfile,
    // Core seating
    studentCount,
    studentIds,
    activeStudentIds,
    absentCount,
    activeSeatCount,
    layout,
    roster,
    setRoster: setRosterState,
    anonTags,
    constraints,
    lockedSeats,
    history,
    apiKey,
    setApiKey,
    candidates,
    candidateComparisonMetrics,
    activePlanId,
    setActivePlanId,
    activeCandidate,
    activeAssignments,
    liveVerification,
    groupBalanceStats,
    seatingFairnessReport,
    roleFairnessReport,
    roleLabelsByStudent,
    fairnessRotationEnabled,
    setFairnessRotationEnabled: setFairnessRotationEnabledState,
    conflicts,
    engineUsed,
    codeExecutionLog,
    solveNotice,
    lastPerturbationNotice,
    isSolving,
    isParsing,
    isRefining,
    perspective,
    setPerspective,
    displayMode,
    setDisplayMode,
    editSeatsMode,
    setEditSeatsMode,
    ruleInputText,
    setRuleInputText,
    toastMessage,
    setToastMessage,
    setLayoutMode,
    applySchoolLevelPreset,
    updateStudentCount,
    updateGridDimensions,
    updateClassName,
    toggleSeatDisabled,
    toggleAisleAfterCol,
    paintSeatGroupId,
    toggleSeatLock,
    clearLockedSeats,
    swapSeats,
    canUndo,
    canRedo,
    undoSeatSwap,
    redoSeatSwap,
    addConstraint,
    updateConstraint,
    removeConstraint,
    toggleConstraintPriority,
    toggleConstraintEnabled,
    clearAllConstraints,
    parseNaturalLanguageRules,
    runFairAssignment,
    refineCurrentSeating,
    applyConflictResolution,
    confirmCurrentAssignmentToHistory,
    removeHistoryItem,
    restoreHistoryItem,
    // 1-student-1-role
    roles,
    roleHistory,
    rolePreferences,
    setRolePreferences: setRolePreferencesState,
    rolePreferenceSatisfaction,
    roleAssignments,
    pinnedRoles,
    excludedRoles,
    roleLookbackMonths,
    setRoleLookbackMonths,
    roleVerification,
    roleSolveError,
    runRoleFairAssignment,
    swapStudentRoles,
    scaleRolesToStudents,
    addRole,
    updateRoleCapacity,
    removeRole,
    togglePinStudentRole,
    setStudentRoleExclusion,
    confirmRoleAssignmentToHistory,
    removeRoleHistoryItem,
    // Backup / Restore
    exportWorkspaceBackup,
    restoreWorkspaceBackup,
    // Demos
    loadDemo28,
    loadConflictDemo,
  };
}
