import { useCallback, useEffect, useMemo, useState } from 'react';
import type {
  ClassroomLayout,
  ConflictDiagnosis,
  DisplayMode,
  LayoutMode,
  LocalRosterMap,
  PerspectiveMode,
  PipelineSolveOutput,
  PreviousAssignmentRecord,
  SeatingCandidate,
  SeatingConstraint,
  VerificationResult,
} from '../types/seating';
import {
  createPresetLayout,
  extractPartnersAndGroups,
  getActiveSeats,
  resizeLayoutGrid,
} from '../services/layout/layoutPresets';
import { extractAnonBalanceTags } from '../services/privacy/localNameMapper';
import { verifySeating } from '../services/solver/constraintVerifier';
import {
  parseConstraintsPipeline,
  solveSeatingPipeline,
} from '../services/gemini/seatingPipeline';
import {
  appendAssignmentHistory,
  deleteAssignmentHistory,
  loadApiKey,
  loadAssignmentHistory,
  loadLocalRoster,
  loadSavedConstraints,
  loadSavedLayout,
  loadSavedStudentCount,
  saveApiKey,
  saveConstraints,
  saveLayout,
  saveLocalRoster,
  saveStudentCount,
} from '../services/storage/seatStorage';
import { buildComplex28Demo, buildConflictTestDemo } from '../services/demo/samplePresets';

const DEFAULT_STUDENT_COUNT = 28;

export function useSeatingBoard() {
  const [studentCount, setStudentCountState] = useState<number>(
    () => loadSavedStudentCount() ?? DEFAULT_STUDENT_COUNT,
  );
  const [layout, setLayoutState] = useState<ClassroomLayout>(
    () => loadSavedLayout() ?? createPresetLayout('PAIR_COLUMNS', DEFAULT_STUDENT_COUNT),
  );
  const [roster, setRosterState] = useState<LocalRosterMap>(() => loadLocalRoster());
  const [constraints, setConstraintsState] = useState<SeatingConstraint[]>(
    () => loadSavedConstraints() ?? [],
  );
  const [history, setHistoryState] = useState<PreviousAssignmentRecord[]>(() =>
    loadAssignmentHistory(),
  );
  const [apiKey, setApiKeyState] = useState<string>(() => loadApiKey());

  const [candidates, setCandidates] = useState<SeatingCandidate[]>([]);
  const [activePlanId, setActivePlanId] = useState<'A' | 'B' | 'C'>('A');
  const [conflicts, setConflicts] = useState<ConflictDiagnosis[]>([]);
  const [engineUsed, setEngineUsed] = useState<PipelineSolveOutput['engineUsed'] | null>(null);
  const [codeExecutionLog, setCodeExecutionLog] = useState<string | undefined>(undefined);
  const [solveNotice, setSolveNotice] = useState<string | undefined>(undefined);
  const [isSolving, setIsSolving] = useState(false);
  const [isParsing, setIsParsing] = useState(false);

  const [perspective, setPerspective] = useState<PerspectiveMode>('STUDENT');
  const [displayMode, setDisplayMode] = useState<DisplayMode>('NAME_AND_ID');
  const [editSeatsMode, setEditSeatsMode] = useState(false);
  const [ruleInputText, setRuleInputText] = useState('');
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const studentIds = useMemo(
    () => Array.from({ length: studentCount }, (_, i) => i + 1),
    [studentCount],
  );

  const anonTags = useMemo(() => extractAnonBalanceTags(roster), [roster]);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
  }, []);

  useEffect(() => {
    if (!toastMessage) return;
    const timer = window.setTimeout(() => setToastMessage(null), 3500);
    return () => window.clearTimeout(timer);
  }, [toastMessage]);

  // Persist changes to localStorage
  useEffect(() => saveStudentCount(studentCount), [studentCount]);
  useEffect(() => saveLayout(layout), [layout]);
  useEffect(() => saveLocalRoster(roster), [roster]);
  useEffect(() => saveConstraints(constraints), [constraints]);

  const setApiKey = useCallback((key: string) => {
    setApiKeyState(key);
    saveApiKey(key);
  }, []);

  const setLayoutMode = useCallback(
    (mode: LayoutMode, groupSize?: 4 | 6) => {
      setLayoutState((prev) =>
        createPresetLayout(mode, studentCount, {
          groupSize: groupSize ?? prev.groupSize ?? 4,
          className: prev.className,
        }),
      );
      setCandidates([]);
      setConflicts([]);
    },
    [studentCount],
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
    setCandidates([]);
    setConflicts([]);
  }, []);

  const updateGridDimensions = useCallback((rows: number, cols: number) => {
    setLayoutState((prev) => resizeLayoutGrid(prev, rows, cols));
    setCandidates([]);
    setConflicts([]);
  }, []);

  const updateClassName = useCallback((className: string) => {
    setLayoutState((prev) => ({ ...prev, className }));
  }, []);

  const toggleSeatDisabled = useCallback((seatId: string) => {
    setLayoutState((prev) => ({
      ...prev,
      seats: prev.seats.map((s) => (s.seatId === seatId ? { ...s, disabled: !s.disabled } : s)),
    }));
    // Clear any student sitting in newly disabled seat
    setCandidates((prev) =>
      prev.map((cand) => {
        if (!(seatId in cand.assignments)) return cand;
        const nextAssignments = { ...cand.assignments };
        delete nextAssignments[seatId];
        return { ...cand, assignments: nextAssignments };
      }),
    );
  }, []);

  // Re-verify active candidate deterministically whenever constraints, history, roster tags, or assignments change
  const activeCandidate = useMemo(() => {
    if (candidates.length === 0) return null;
    return candidates.find((c) => c.planId === activePlanId) ?? candidates[0];
  }, [candidates, activePlanId]);

  const liveVerification: VerificationResult | null = useMemo(() => {
    if (!activeCandidate) return null;
    return verifySeating(layout, activeCandidate.assignments, constraints, history, anonTags);
  }, [activeCandidate, layout, constraints, history, anonTags]);

  const activeAssignments = activeCandidate?.assignments ?? {};

  const swapSeats = useCallback(
    (seatIdA: string, seatIdB: string) => {
      if (seatIdA === seatIdB) return;
      const seatA = layout.seats.find((s) => s.seatId === seatIdA);
      const seatB = layout.seats.find((s) => s.seatId === seatIdB);
      if (!seatA || !seatB || seatA.disabled || seatB.disabled) return;

      setCandidates((prev) => {
        if (prev.length === 0) return prev;
        return prev.map((cand) => {
          if (cand.planId !== (activeCandidate?.planId ?? activePlanId)) return cand;
          const next = { ...cand.assignments };
          const valA = next[seatIdA];
          const valB = next[seatIdB];
          if (valB === undefined) delete next[seatIdA];
          else next[seatIdA] = valB;
          if (valA === undefined) delete next[seatIdB];
          else next[seatIdB] = valA;

          const verification = verifySeating(layout, next, constraints, history, anonTags);
          return {
            ...cand,
            assignments: next,
            hardViolations: verification.hardViolations.length,
            softScore: verification.softScore,
            verification,
          };
        });
      });
    },
    [activeCandidate?.planId, activePlanId, anonTags, constraints, history, layout],
  );

  const addConstraint = useCallback((constraint: SeatingConstraint) => {
    setConstraintsState((prev) => [...prev, constraint]);
    setConflicts([]);
  }, []);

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
          studentIds,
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

  const runFairAssignment = useCallback(async () => {
    setIsSolving(true);
    setConflicts([]);
    setSolveNotice(undefined);
    setCodeExecutionLog(undefined);
    try {
      const result = await solveSeatingPipeline({
        layout,
        studentIds,
        constraints,
        previousHistory: history,
        roster,
        apiKey,
      });
      setEngineUsed(result.engineUsed);
      setCodeExecutionLog(result.codeExecutionLog);
      setSolveNotice(result.notice);

      if (result.feasible && result.candidates.length > 0) {
        setCandidates(result.candidates);
        setActivePlanId(result.candidates[0].planId);
        setConflicts([]);
        showToast(
          `위반 0건 후보안 ${result.candidates.length}종이 생성되었습니다.`,
        );
      } else {
        setConflicts(result.conflicts);
        showToast('필수 제약조건 충돌이 발견되어 배치를 중단했습니다.');
      }
    } finally {
      setIsSolving(false);
    }
  }, [apiKey, constraints, history, layout, roster, showToast, studentIds]);

  const confirmCurrentAssignmentToHistory = useCallback(
    (monthLabel?: string) => {
      if (!activeCandidate || Object.keys(activeCandidate.assignments).length === 0) {
        showToast('먼저 자리 배정을 실행해 주세요.');
        return;
      }
      const now = new Date();
      const label =
        monthLabel?.trim() || `${now.getFullYear()}년 ${now.getMonth() + 1}월 배치`;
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
      const updated = appendAssignmentHistory(record);
      setHistoryState(updated);
      showToast(`"${label}" 확정 저장 완료! 다음 달 짝꿍 중복 금지에 자동 반영됩니다.`);
    },
    [activeCandidate, layout, showToast, studentCount],
  );

  const removeHistoryItem = useCallback((id: string) => {
    const updated = deleteAssignmentHistory(id);
    setHistoryState(updated);
  }, []);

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
      showToast(`"${record.monthLabel}" 배치를 보드에 불러왔습니다.`);
    },
    [anonTags, constraints, history, layout, showToast],
  );

  const loadDemo28 = useCallback(() => {
    const demo = buildComplex28Demo();
    setStudentCountState(demo.studentCount);
    setLayoutState(demo.layout);
    setRosterState(demo.roster);
    setConstraintsState(demo.constraints);
    setHistoryState(demo.history);
    setRuleInputText(demo.sampleRuleText);
    setCandidates([]);
    setConflicts([]);
    setEditSeatsMode(false);
    showToast('28명 4분단 복합 제약 10개 데모 데이터를 불러왔습니다. [공정 배정 실행]을 눌러보세요.');
  }, [showToast]);

  const loadConflictDemo = useCallback(() => {
    const demo = buildConflictTestDemo();
    setStudentCountState(demo.studentCount);
    setLayoutState(demo.layout);
    setRosterState(demo.roster);
    setConstraintsState(demo.constraints);
    setHistoryState(demo.history);
    setRuleInputText(demo.sampleRuleText);
    setCandidates([]);
    setConflicts([]);
    setEditSeatsMode(false);
    showToast('모순 조건(앞줄 4석에 6명 고정) 테스트를 불러왔습니다. [공정 배정 실행]으로 진단을 확인하세요.');
  }, [showToast]);

  const activeSeatCount = useMemo(() => getActiveSeats(layout).length, [layout]);

  return {
    studentCount,
    studentIds,
    activeSeatCount,
    layout,
    roster,
    setRoster: setRosterState,
    constraints,
    history,
    apiKey,
    setApiKey,
    candidates,
    activePlanId,
    setActivePlanId,
    activeCandidate,
    activeAssignments,
    liveVerification,
    conflicts,
    engineUsed,
    codeExecutionLog,
    solveNotice,
    isSolving,
    isParsing,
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
    updateStudentCount,
    updateGridDimensions,
    updateClassName,
    toggleSeatDisabled,
    swapSeats,
    addConstraint,
    removeConstraint,
    toggleConstraintPriority,
    toggleConstraintEnabled,
    clearAllConstraints,
    parseNaturalLanguageRules,
    runFairAssignment,
    confirmCurrentAssignmentToHistory,
    removeHistoryItem,
    restoreHistoryItem,
    loadDemo28,
    loadConflictDemo,
  };
}
