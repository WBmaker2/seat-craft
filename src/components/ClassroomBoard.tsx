import { Fragment, useEffect, useMemo, useState } from 'react';
import {
  AlertOctagon,
  ArrowLeftRight,
  BookmarkCheck,
  BookOpen,
  CheckCircle2,
  Code2,
  Columns3,
  Download,
  Eye,
  FileText,
  FlipVertical2,
  Image as ImageIcon,
  Info,
  Loader2,
  Lock,
  MessageSquarePlus,
  Paintbrush,
  Palette,
  Pin,
  Presentation,
  Printer,
  Redo2,
  Sparkles,
  SquareDashed,
  Undo2,
  Unlock,
  Wand2,
  X,
} from 'lucide-react';
import type {
  AnonBalanceTagMap,
  CandidateComparisonMetric,
  ClassroomLayout,
  ConflictDiagnosis,
  ConflictResolutionAction,
  CustomEditTool,
  DisplayMode,
  ExportTheme,
  GroupBalanceStat,
  LocalRosterMap,
  LockedSeatMap,
  PageOrientation,
  PerspectiveExportMode,
  PerspectiveMode,
  PipelineSolveOutput,
  PreviousAssignmentRecord,
  SeatCell,
  SeatingCandidate,
  SeatingConstraint,
  VerificationResult,
} from '../types/seating';
import { buildVisualGridOrder } from '../services/export/templates/seatingSectionXml';
import { downloadSeatingHwpx } from '../services/export/seatingHwpxBuilder';
import { exportSeatingPng } from '../services/export/canvasPngExporter';
import { computeSafeSwapSeatIds } from '../services/solver/constraintVerifier';
import { CandidateComparisonPanel } from './CandidateComparisonPanel';
import { GroupBalanceSummary } from './GroupBalanceSummary';

interface ClassroomBoardProps {
  layout: ClassroomLayout;
  roster: LocalRosterMap;
  anonTags: AnonBalanceTagMap;
  history: PreviousAssignmentRecord[];
  constraints: SeatingConstraint[];
  lockedSeats: LockedSeatMap;
  groupBalanceStats: GroupBalanceStat[];
  candidates: SeatingCandidate[];
  comparisonMetrics: CandidateComparisonMetric[];
  roleLabelsByStudent: Record<number, string>;
  activePlanId: 'A' | 'B' | 'C';
  onSelectPlan: (planId: 'A' | 'B' | 'C') => void;
  activeAssignments: Record<string, number>;
  verification: VerificationResult | null;
  conflicts: ConflictDiagnosis[];
  isSolving: boolean;
  isRefining: boolean;
  lastPerturbationNotice: string | null;
  onRefineSeating: (instructionText: string) => Promise<unknown>;
  onApplyConflictResolution: (action: ConflictResolutionAction) => void;
  engineUsed: PipelineSolveOutput['engineUsed'] | null;
  codeExecutionLog?: string;
  solveNotice?: string;
  perspective: PerspectiveMode;
  onChangePerspective: (mode: PerspectiveMode) => void;
  displayMode: DisplayMode;
  onChangeDisplayMode: (mode: DisplayMode) => void;
  editSeatsMode: boolean;
  onToggleSeatDisabled: (seatId: string) => void;
  onToggleAisleAfterCol: (afterCol: number) => void;
  onPaintSeatGroup: (seatId: string, groupId: string | undefined) => void;
  onToggleSeatLock: (seatId: string) => void;
  onClearLockedSeats: () => void;
  onSwapSeats: (seatIdA: string, seatIdB: string) => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndoSwap: () => void;
  onRedoSwap: () => void;
  onOpenRevealModal: () => void;
  onConfirmHistory: (monthLabel?: string) => void;
}

const GROUP_STYLES = [
  'bg-emerald-50/75 border-emerald-300 text-emerald-950',
  'bg-sky-50/75 border-sky-300 text-sky-950',
  'bg-amber-50/75 border-amber-300 text-amber-950',
  'bg-rose-50/75 border-rose-300 text-rose-950',
  'bg-violet-50/75 border-violet-300 text-violet-950',
  'bg-cyan-50/75 border-cyan-300 text-cyan-950',
  'bg-orange-50/75 border-orange-300 text-orange-950',
  'bg-lime-50/75 border-lime-300 text-lime-950',
];

function groupStyleClass(groupId?: string): string {
  if (!groupId) return GROUP_STYLES[0];
  const n = Number(groupId.replace(/\D/g, '')) || 1;
  return GROUP_STYLES[(n - 1) % GROUP_STYLES.length];
}

export function ClassroomBoard({
  layout,
  roster,
  anonTags,
  history,
  constraints,
  lockedSeats,
  groupBalanceStats,
  candidates,
  comparisonMetrics,
  roleLabelsByStudent,
  activePlanId,
  onSelectPlan,
  activeAssignments,
  verification,
  conflicts,
  isSolving,
  isRefining,
  lastPerturbationNotice,
  onRefineSeating,
  onApplyConflictResolution,
  engineUsed,
  codeExecutionLog,
  solveNotice,
  perspective,
  onChangePerspective,
  displayMode,
  onChangeDisplayMode,
  editSeatsMode,
  onToggleSeatDisabled,
  onToggleAisleAfterCol,
  onPaintSeatGroup,
  onToggleSeatLock,
  onClearLockedSeats,
  onSwapSeats,
  canUndo,
  canRedo,
  onUndoSwap,
  onRedoSwap,
  onOpenRevealModal,
  onConfirmHistory,
}: ClassroomBoardProps) {
  const [draggedSeatId, setDraggedSeatId] = useState<string | null>(null);
  const [dragOverSeatId, setDragOverSeatId] = useState<string | null>(null);
  const [selectedSeatId, setSelectedSeatId] = useState<string | null>(null);
  const [orientation, setOrientation] = useState<PageOrientation>('LANDSCAPE');
  const [exportTheme, setExportTheme] = useState<ExportTheme>('CLASSIC');
  const [includeRolesOnExport, setIncludeRolesOnExport] = useState(false);
  const [showCompareTable, setShowCompareTable] = useState(false);
  const [refineText, setRefineText] = useState('');
  const [showCodeLog, setShowCodeLog] = useState(false);
  const [exportingHwpx, setExportingHwpx] = useState<PerspectiveExportMode | null>(null);
  const [customTool, setCustomTool] = useState<CustomEditTool>('DISABLE');
  const [brushGroupId, setBrushGroupId] = useState<string>('G1');

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        if (e.shiftKey) {
          if (canRedo) {
            e.preventDefault();
            onRedoSwap();
          }
        } else if (canUndo) {
          e.preventDefault();
          onUndoSwap();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [canRedo, canUndo, onRedoSwap, onUndoSwap]);

  const { rowOrder, colSlots } = useMemo(
    () => buildVisualGridOrder(layout, perspective),
    [layout, perspective],
  );

  const seatLookup = useMemo(
    () => new Map<string, SeatCell>(layout.seats.map((s) => [`${s.row}-${s.col}`, s])),
    [layout.seats],
  );

  const hardViolatedSeatIds = useMemo(() => {
    const set = new Set<string>();
    verification?.hardViolations.forEach((v) => v.affectedSeatIds.forEach((id) => set.add(id)));
    return set;
  }, [verification]);

  const softViolatedSeatIds = useMemo(() => {
    const set = new Set<string>();
    verification?.softViolations.forEach((v) => v.affectedSeatIds.forEach((id) => set.add(id)));
    return set;
  }, [verification]);

  const pinnedStudents = useMemo(() => {
    const set = new Set<number>();
    for (const c of constraints) {
      if (c.enabled && c.type === 'PIN_ROWS') {
        c.targets.forEach((t) => set.add(t));
      }
    }
    return set;
  }, [constraints]);

  const hasAssignments = Object.keys(activeAssignments).length > 0;
  const hasAnyRoleLabels = Object.keys(roleLabelsByStudent).length > 0;

  // Smart Swap: compute which seats keep 0 HARD violations when swapped with selectedSeatId
  const smartSwapInfo = useMemo(() => {
    if (!selectedSeatId || editSeatsMode || !hasAssignments) return null;
    return computeSafeSwapSeatIds({
      layout,
      assignments: activeAssignments,
      selectedSeatId,
      constraints,
      previousHistory: history,
      anonTags,
      lockedSeats,
    });
  }, [activeAssignments, anonTags, constraints, editSeatsMode, hasAssignments, history, layout, lockedSeats, selectedSeatId]);

  const handleRefineSubmit = async () => {
    if (!refineText.trim() || isRefining) return;
    try {
      await onRefineSeating(refineText.trim());
      setRefineText('');
    } catch {
      // Toast already shown by hook
    }
  };

  const handleSeatClick = (seat: SeatCell) => {
    if (editSeatsMode) {
      if (customTool === 'GROUP') {
        if (!seat.disabled) {
          onPaintSeatGroup(seat.seatId, brushGroupId || undefined);
        }
      } else {
        onToggleSeatDisabled(seat.seatId);
      }
      setSelectedSeatId(null);
      return;
    }
    if (seat.disabled || !hasAssignments) return;

    if (!selectedSeatId) {
      setSelectedSeatId(seat.seatId);
    } else if (selectedSeatId === seat.seatId) {
      setSelectedSeatId(null);
    } else {
      onSwapSeats(selectedSeatId, seat.seatId);
      setSelectedSeatId(null);
    }
  };

  const handleHwpxDownload = async (mode: PerspectiveExportMode) => {
    if (!hasAssignments) return;
    setExportingHwpx(mode);
    try {
      await downloadSeatingHwpx({
        layout,
        assignments: activeAssignments,
        roster,
        perspective: mode,
        orientation,
        showNames: displayMode !== 'ANON_ONLY',
        theme: exportTheme,
        roleLabelsByStudent: includeRolesOnExport ? roleLabelsByStudent : undefined,
      });
    } finally {
      setExportingHwpx(null);
    }
  };

  const handlePngDownload = () => {
    if (!hasAssignments) return;
    exportSeatingPng({
      layout,
      assignments: activeAssignments,
      roster,
      perspective,
      displayMode,
      theme: exportTheme,
      roleLabelsByStudent: includeRolesOnExport ? roleLabelsByStudent : undefined,
    });
  };

  const gridTemplateColumns = useMemo(() => {
    return colSlots
      .map((slot) => (slot.type === 'AISLE' ? 'minmax(14px, 24px)' : 'minmax(0, 1fr)'))
      .join(' ');
  }, [colSlots]);

  const chalkboardBanner = (
    <div className="mx-auto w-full max-w-md">
      <div className="relative rounded-xl border-2 border-[#133127] bg-[#1F4A3C] px-6 py-2.5 text-center shadow-sm">
        <span className="text-sm font-bold tracking-[0.35em] text-white">
          {perspective === 'STUDENT' ? '칠 판' : '칠 판 · 교 탁'}
        </span>
        <div className="mt-0.5 text-[10px] font-medium text-emerald-100/80">
          {perspective === 'STUDENT'
            ? '학생 시점 · 교실 뒤 게시판 부착용'
            : '교사 시점 · 교탁 기준 (좌우·상하 반전)'}
        </div>
        <div className="mx-auto mt-1.5 h-1 w-24 rounded-full bg-[#C69C6D]/80" />
      </div>
    </div>
  );

  return (
    <div className="flex flex-col gap-4">
      {/* Top Toolbar: Candidate Tabs + Perspective + Display Mode */}
      <div className="no-print flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-[#DEDAD0] bg-white px-4 py-3 shadow-xs">
        {/* Candidate switcher */}
        <div className="flex items-center gap-1.5" role="tablist" aria-label="배치 후보안 선택">
          {candidates.length > 0 ? (
            candidates.map((cand) => {
              const active = cand.planId === activePlanId;
              const isOk = cand.hardViolations === 0;
              return (
                <button
                  key={cand.planId}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => {
                    onSelectPlan(cand.planId);
                    setSelectedSeatId(null);
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-bold transition ${
                    active
                      ? 'border-[#1F4A3C] bg-[#1F4A3C] text-white shadow-xs'
                      : 'border-[#DDD8CE] bg-[#FAF9F5] text-[#2A3933] hover:bg-[#EFECE4]'
                  }`}
                >
                  <span>후보안 {cand.planId}</span>
                  <span
                    className={`tabular-nums rounded px-1.5 py-0.5 text-[10px] font-bold ${
                      active
                        ? isOk
                          ? 'bg-emerald-500/30 text-emerald-100'
                          : 'bg-red-500/40 text-red-100'
                        : isOk
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-red-100 text-red-700'
                    }`}
                  >
                    {isOk ? `${cand.softScore}점` : `위반 ${cand.hardViolations}`}
                  </span>
                </button>
              );
            })
          ) : (
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#5E6E67]">
              <Sparkles className="h-3.5 w-3.5 text-[#1F4A3C]" />
              좌측에서 조건 설정 후 [공정 배정 실행]을 눌러주세요
            </span>
          )}
          {candidates.length >= 2 && (
            <button
              type="button"
              onClick={() => setShowCompareTable((v) => !v)}
              className={`ml-1 inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-bold transition ${
                showCompareTable
                  ? 'border-[#1F4A3C] bg-[#EBF3EF] text-[#16352B]'
                  : 'border-[#DDD8CE] bg-white text-[#4E5E57] hover:bg-[#F7F5F0]'
              }`}
            >
              <Columns3 className="h-3.5 w-3.5" />
              <span>비교표</span>
            </button>
          )}
        </div>

        {/* Perspective, Undo/Redo, Reveal & Display toggles */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Undo / Redo */}
          {hasAssignments && (
            <div className="inline-flex items-center rounded-lg border border-[#D8D3C8] bg-[#FAF9F5] p-0.5">
              <button
                type="button"
                disabled={!canUndo}
                onClick={onUndoSwap}
                title="자리 교환 실행 취소 (⌘Z / Ctrl+Z)"
                aria-label="실행 취소"
                className="rounded-md p-1.5 text-[#2A3933] transition hover:bg-white disabled:opacity-35"
              >
                <Undo2 className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                disabled={!canRedo}
                onClick={onRedoSwap}
                title="자리 교환 다시 실행 (⇧⌘Z / Ctrl+Shift+Z)"
                aria-label="다시 실행"
                className="rounded-md p-1.5 text-[#2A3933] transition hover:bg-white disabled:opacity-35"
              >
                <Redo2 className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {/* Classroom TV Reveal Mode CTA */}
          <button
            type="button"
            disabled={!hasAssignments}
            onClick={onOpenRevealModal}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#1F4A3C] bg-[#1F4A3C] px-2.5 py-1.5 text-xs font-bold text-white shadow-xs transition hover:bg-[#15352B] disabled:opacity-40"
          >
            <Presentation className="h-3.5 w-3.5" />
            <span>교실 발표 모드</span>
          </button>

          <button
            type="button"
            onClick={() =>
              onChangePerspective(perspective === 'STUDENT' ? 'TEACHER' : 'STUDENT')
            }
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition ${
              perspective === 'TEACHER'
                ? 'border-[#1F4A3C] bg-[#EBF3EF] text-[#16352B]'
                : 'border-[#D8D3C8] bg-[#FAF9F5] text-[#2A3933] hover:bg-[#EFECE4]'
            }`}
          >
            <FlipVertical2 className="h-3.5 w-3.5" />
            <span>{perspective === 'STUDENT' ? '학생 시점 (칠판 위)' : '교사 시점 (칠판 아래)'}</span>
          </button>

          <div
            className="inline-flex rounded-lg border border-[#D8D3C8] bg-[#FAF9F5] p-0.5 text-[11px] font-semibold"
            role="group"
            aria-label="좌석 표시 방식"
          >
            {(
              [
                { id: 'ANON_ONLY', label: '번호만' },
                { id: 'NAME_AND_ID', label: '번호+이름' },
                { id: 'GROUP_COLOR', label: '모둠색' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => onChangeDisplayMode(opt.id)}
                className={`rounded-md px-2 py-1 transition ${
                  displayMode === opt.id
                    ? 'bg-white text-[#18221E] shadow-xs'
                    : 'text-[#63736C] hover:text-[#18221E]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Side-by-Side Candidate Comparison Matrix */}
      {showCompareTable && (
        <CandidateComparisonPanel
          metrics={comparisonMetrics}
          activePlanId={activePlanId}
          onSelectPlan={(pid) => {
            onSelectPlan(pid);
            setSelectedSeatId(null);
          }}
        />
      )}

      {/* Conversational Minimal Perturbation Refinement Bar */}
      {hasAssignments && (
        <div className="no-print rounded-xl border border-[#DEDAD0] bg-white px-4 py-3 shadow-xs space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <MessageSquarePlus className="h-4 w-4 shrink-0 text-[#1F4A3C]" />
            <input
              type="text"
              value={refineText}
              onChange={(e) => setRefineText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void handleRefineSubmit();
              }}
              aria-label="대화형 최소 이동 미세조정 요청"
              placeholder='최소 이동 미세조정: 예) "5번 1행 고정", "8번 창가 배치", "3번과 14번 분리" (나머지 자리 최대한 유지)'
              className="flex-1 min-w-[240px] rounded-lg border border-[#D8D3C8] bg-[#FCFBF8] px-3 py-1.5 text-xs text-[#18221E] focus:border-[#1F4A3C] focus:bg-white"
            />
            <button
              type="button"
              disabled={isRefining || !refineText.trim()}
              onClick={() => void handleRefineSubmit()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#1F4A3C] px-3.5 py-1.5 text-xs font-bold text-white transition hover:bg-[#15352B] disabled:opacity-45"
            >
              {isRefining ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Wand2 className="h-3.5 w-3.5" />
              )}
              <span>최소 이동 재조정</span>
            </button>
          </div>
          {lastPerturbationNotice && (
            <p className="text-[11px] font-semibold text-emerald-800">{lastPerturbationNotice}</p>
          )}
        </div>
      )}

      {/* Conflict Diagnosis Alert (when infeasible) */}
      {conflicts.length > 0 && (
        <div className="no-print rounded-xl border border-red-300 bg-red-50 p-4 space-y-2.5">
          <div className="flex items-center gap-2 text-sm font-bold text-red-800">
            <AlertOctagon className="h-4 w-4 shrink-0" />
            <span>필수 제약조건 충돌로 배정 불가 ({conflicts.length}건 진단됨)</span>
          </div>
          <ul className="space-y-2">
            {conflicts.map((conf, i) => (
              <li
                key={i}
                className="rounded-lg border border-red-200 bg-white/90 p-3 text-xs space-y-2"
              >
                <div className="space-y-1">
                  <p className="font-bold text-red-900">{conf.reason}</p>
                  <p className="text-[#3C4B44]">
                    <span className="font-semibold text-emerald-800">완화 제안: </span>
                    {conf.suggestion}
                  </p>
                </div>
                {conf.recommendedAction && (
                  <div className="flex justify-end">
                    <button
                      type="button"
                      disabled={isSolving}
                      onClick={() => onApplyConflictResolution(conf.recommendedAction!)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#1F4A3C] px-3 py-1.5 text-[11px] font-bold text-white shadow-xs transition hover:bg-[#15352B] disabled:opacity-45"
                    >
                      <Wand2 className="h-3.5 w-3.5" />
                      <span>{conf.recommendedAction.label}</span>
                    </button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Live Deterministic Verification Banner */}
      {verification && (
        <div
          className={`no-print rounded-xl border px-4 py-3 text-xs transition ${
            verification.isFeasible
              ? 'border-emerald-200 bg-emerald-50/80 text-emerald-950'
              : 'border-red-300 bg-red-50 text-red-900'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-bold">
              {verification.isFeasible ? (
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" />
              ) : (
                <AlertOctagon className="h-4 w-4 shrink-0 text-red-600" />
              )}
              <span className="tabular-nums">{verification.summary}</span>
            </div>

            <div className="flex items-center gap-2">
              {engineUsed && (
                <span className="rounded-full bg-white/80 border border-black/10 px-2.5 py-0.5 text-[11px] font-semibold text-[#3C4B44]">
                  {engineUsed === 'gemini-csp'
                    ? 'Gemini 3.5 Python CSP + 2차 검산'
                    : engineUsed === 'gemini-with-local-repair'
                      ? 'Gemini CSP + 로컬 보완 검산'
                      : '로컬 백트래킹 CSP + 검산'}
                </span>
              )}
              {codeExecutionLog && (
                <button
                  type="button"
                  onClick={() => setShowCodeLog((v) => !v)}
                  className="inline-flex items-center gap-1 rounded-md border border-emerald-300 bg-white px-2 py-0.5 text-[11px] font-semibold text-emerald-900 hover:bg-emerald-50"
                >
                  <Code2 className="h-3 w-3" />
                  <span>{showCodeLog ? 'Python 로그 숨기기' : 'Python 실행 검증 보기'}</span>
                </button>
              )}
            </div>
          </div>

          {solveNotice && (
            <p className="mt-1.5 flex items-center gap-1.5 text-[11px] text-[#3E5248]">
              <Info className="h-3.5 w-3.5 shrink-0" />
              <span>{solveNotice}</span>
            </p>
          )}

          {verification.hardViolations.length > 0 && (
            <ul className="mt-2 space-y-1 border-t border-red-200 pt-2">
              {verification.hardViolations.map((v, idx) => (
                <li key={idx} className="font-semibold text-red-800">
                  · [필수 위반] {v.message}
                </li>
              ))}
            </ul>
          )}

          {verification.softViolations.length > 0 && (
            <ul className="mt-1.5 space-y-0.5 text-[11px] text-amber-900">
              {verification.softViolations.slice(0, 3).map((v, idx) => (
                <li key={idx}>· [선호 참고] {v.message}</li>
              ))}
            </ul>
          )}

          {showCodeLog && codeExecutionLog && (
            <pre className="mt-2.5 max-h-48 overflow-auto rounded-lg bg-[#15221D] p-3 font-mono text-[11px] text-emerald-100 leading-relaxed">
              {codeExecutionLog}
            </pre>
          )}
        </div>
      )}

      {/* Main Classroom Canvas (Printable Area) */}
      <div className="print-board-wrapper rounded-2xl border border-[#DEDAD0] bg-white p-5 sm:p-6 shadow-xs space-y-5">
        {/* Print & Board Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EFECE4] pb-3">
          <div>
            <h2 className="text-base font-bold text-[#18221E]">
              {layout.className || '학급'} 자리 배치도
            </h2>
            <p className="text-xs text-[#63736C]">
              {editSeatsMode
                ? customTool === 'GROUP'
                  ? `모둠 브러시(${brushGroupId.replace('G', '')}모둠): 좌석을 클릭해 모둠을 자유롭게 묶어 주세요.`
                  : '빈자리 편집 모드: 책상을 클릭해 빈자리로 전환하거나 아래 통로 버튼을 클릭하세요.'
                : hasAssignments
                  ? '학생 카드를 드래그하거나 두 자리를 차례로 클릭해 수동 교환하세요 (실시간 제약 자동 검산).'
                  : '배치 형태를 확인하고 빈자리·통로·모둠을 자유롭게 조정할 수 있습니다.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {Object.keys(lockedSeats).length > 0 && (
              <div className="no-print inline-flex items-center gap-1.5 rounded-full border border-amber-300 bg-amber-50 px-2.5 py-1 text-xs font-bold text-amber-900">
                <Lock className="h-3.5 w-3.5 text-amber-700" />
                <span className="tabular-nums">잠금 좌석 {Object.keys(lockedSeats).length}개</span>
                <button
                  type="button"
                  onClick={onClearLockedSeats}
                  className="ml-1 rounded px-1.5 py-0.5 text-[10px] font-bold text-amber-800 hover:bg-amber-200/70"
                >
                  전체 해제
                </button>
              </div>
            )}
            {selectedSeatId && !editSeatsMode && (
              <div className="no-print flex flex-wrap items-center gap-1.5 rounded-xl border border-[#1F4A3C]/40 bg-[#EBF3EF] px-3 py-1.5 text-xs">
                <ArrowLeftRight className="h-3.5 w-3.5 text-[#1F4A3C]" />
                <span className="font-bold text-[#14201C]">
                  {selectedSeatId} 선택됨
                  {smartSwapInfo ? ` · 안전 교환 ${smartSwapInfo.safeSeatIds.size}석` : ''}
                </span>
                {typeof activeAssignments[selectedSeatId] === 'number' && (
                  <button
                    type="button"
                    onClick={() => onToggleSeatLock(selectedSeatId)}
                    className="inline-flex items-center gap-1 rounded-md border border-amber-400 bg-amber-50 px-2 py-0.5 text-[11px] font-bold text-amber-900 hover:bg-amber-100"
                  >
                    {selectedSeatId in lockedSeats ? (
                      <>
                        <Unlock className="h-3 w-3" />
                        <span>잠금 해제</span>
                      </>
                    ) : (
                      <>
                        <Lock className="h-3 w-3" />
                        <span>이 좌석 잠금</span>
                      </>
                    )}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setSelectedSeatId(null)}
                  aria-label="좌석 선택 취소"
                  className="rounded p-0.5 text-[#4E5E57] hover:bg-white"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Custom Layout Edit Toolbar (Empty seat / Group brush / Aisle toggles) */}
        {editSeatsMode && (
          <div className="no-print flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50/70 px-3.5 py-2.5 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-lg border border-amber-300 bg-white p-0.5 font-bold">
                <button
                  type="button"
                  onClick={() => setCustomTool('DISABLE')}
                  className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 transition ${
                    customTool === 'DISABLE'
                      ? 'bg-amber-600 text-white'
                      : 'text-[#4E5E57] hover:text-[#18221E]'
                  }`}
                >
                  <SquareDashed className="h-3.5 w-3.5" />
                  <span>빈자리 토글</span>
                </button>
                <button
                  type="button"
                  onClick={() => setCustomTool('GROUP')}
                  className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 transition ${
                    customTool === 'GROUP'
                      ? 'bg-[#1F4A3C] text-white'
                      : 'text-[#4E5E57] hover:text-[#18221E]'
                  }`}
                >
                  <Paintbrush className="h-3.5 w-3.5" />
                  <span>모둠 브러시</span>
                </button>
              </div>

              {customTool === 'GROUP' && (
                <div className="flex flex-wrap items-center gap-1">
                  {(['G1', 'G2', 'G3', 'G4', 'G5', 'G6', 'G7', 'G8'] as const).map((gid) => (
                    <button
                      key={gid}
                      type="button"
                      onClick={() => setBrushGroupId(gid)}
                      className={`rounded-md border px-2 py-0.5 text-[11px] font-bold transition ${
                        brushGroupId === gid
                          ? 'border-[#1F4A3C] bg-[#1F4A3C] text-white'
                          : 'border-[#D4CFC3] bg-white text-[#2A3933] hover:bg-[#EFECE4]'
                      }`}
                    >
                      {gid.replace('G', '')}모둠
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Aisle Toggle Buttons */}
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-bold text-amber-950">통로 위치:</span>
              {Array.from({ length: Math.max(0, layout.cols - 1) }, (_, idx) => idx + 1).map(
                (colNum) => {
                  const active = layout.aisleAfterCols.includes(colNum);
                  return (
                    <button
                      key={colNum}
                      type="button"
                      onClick={() => onToggleAisleAfterCol(colNum)}
                      aria-pressed={active}
                      className={`tabular-nums rounded-md border px-2 py-0.5 text-[11px] font-bold transition ${
                        active
                          ? 'border-[#1F4A3C] bg-[#1F4A3C] text-white'
                          : 'border-amber-300 bg-white text-amber-950 hover:bg-amber-100'
                      }`}
                    >
                      {colNum}|{colNum + 1}열
                    </button>
                  );
                },
              )}
            </div>
          </div>
        )}

        {/* Chalkboard Top (Student Perspective) */}
        {perspective === 'STUDENT' && chalkboardBanner}

        {/* Interactive Desk Matrix */}
        <div className="overflow-x-auto py-1">
          <div className="min-w-[560px] space-y-2.5">
            {rowOrder.map((origRow) => (
              <div key={origRow} className="flex items-center gap-2.5">
                {/* Row label */}
                <div className="w-11 shrink-0 text-right">
                  <span className="tabular-nums text-[11px] font-bold text-[#6B7B74]">
                    {origRow}행
                  </span>
                  {origRow === 1 && (
                    <span className="block text-[9px] font-semibold text-[#1F4A3C]">앞줄</span>
                  )}
                </div>

                {/* Row cells + aisles */}
                <div
                  className="grid flex-1 gap-2"
                  style={{ gridTemplateColumns }}
                >
                  {colSlots.map((slot, cIdx) => {
                    if (slot.type === 'AISLE') {
                      return (
                        <div
                          key={`aisle-${origRow}-${cIdx}`}
                          aria-hidden="true"
                          className="flex items-center justify-center"
                        >
                          <div className="h-8 w-px border-l border-dashed border-[#DDD8CE]" />
                        </div>
                      );
                    }

                    const seat = seatLookup.get(`${origRow}-${slot.originalCol}`);
                    if (!seat) return <Fragment key={`missing-${origRow}-${cIdx}`} />;

                    const anonId = activeAssignments[seat.seatId];
                    const studentEntry = typeof anonId === 'number' ? roster[anonId] : undefined;
                    const showName =
                      displayMode !== 'ANON_ONLY' && Boolean(studentEntry?.name?.trim());
                    const isHardError = hardViolatedSeatIds.has(seat.seatId);
                    const isSoftWarn = !isHardError && softViolatedSeatIds.has(seat.seatId);
                    const isLocked = seat.seatId in lockedSeats;
                    const isSelected = selectedSeatId === seat.seatId;
                    const isDragOver = dragOverSeatId === seat.seatId;
                    const isSmartSafe = Boolean(smartSwapInfo?.safeSeatIds.has(seat.seatId));
                    const smartUnsafeReason = smartSwapInfo?.unsafeReasons[seat.seatId];
                    const isPinned = typeof anonId === 'number' && pinnedStudents.has(anonId);
                    const roleBadgeText =
                      includeRolesOnExport && typeof anonId === 'number'
                        ? roleLabelsByStudent[anonId]
                        : undefined;
                    const useGroupTint =
                      !seat.disabled &&
                      (displayMode === 'GROUP_COLOR' ||
                        layout.mode === 'GROUPS' ||
                        (layout.mode === 'CUSTOM' && Boolean(seat.groupId?.startsWith('G'))));

                    if (seat.disabled) {
                      return (
                        <button
                          key={seat.seatId}
                          type="button"
                          onClick={() => handleSeatClick(seat)}
                          disabled={!editSeatsMode}
                          aria-label={`${seat.row}행 ${seat.col}열 빈자리`}
                          className={`flex h-20 flex-col items-center justify-center rounded-xl border border-dashed border-[#D5D0C5] bg-[#F4F2EC] text-[#9BA6A0] transition ${
                            editSeatsMode
                              ? 'cursor-pointer hover:border-[#1F4A3C] hover:bg-emerald-50/50 hover:text-[#1F4A3C]'
                              : 'cursor-default'
                          }`}
                        >
                          <SquareDashed className="h-4 w-4 mb-0.5 opacity-60" />
                          <span className="text-[11px] font-medium">빈자리</span>
                        </button>
                      );
                    }

                    const baseColor = isHardError
                      ? 'border-red-500 bg-red-50 text-red-950 ring-2 ring-red-400/50'
                      : isLocked
                        ? 'border-amber-500 bg-amber-50/70 text-[#18221E] ring-1 ring-amber-400/60'
                        : isSoftWarn
                          ? 'border-amber-400 bg-amber-50/60 text-[#18221E]'
                          : useGroupTint
                            ? groupStyleClass(seat.groupId)
                            : 'border-[#D4CFC3] bg-[#FCFBF8] text-[#18221E] hover:border-[#9AA8A1]';

                    return (
                      <div
                        key={seat.seatId}
                        role="button"
                        tabIndex={0}
                        draggable={!editSeatsMode && hasAssignments && !isLocked}
                        onClick={() => handleSeatClick(seat)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            handleSeatClick(seat);
                          }
                        }}
                        onDragStart={() => {
                          if (isLocked) return;
                          setDraggedSeatId(seat.seatId);
                          setSelectedSeatId(null);
                        }}
                        onDragOver={(e) => {
                          if (!editSeatsMode && !isLocked && draggedSeatId && draggedSeatId !== seat.seatId) {
                            e.preventDefault();
                            setDragOverSeatId(seat.seatId);
                          }
                        }}
                        onDragLeave={() => {
                          if (dragOverSeatId === seat.seatId) setDragOverSeatId(null);
                        }}
                        onDrop={(e) => {
                          e.preventDefault();
                          if (draggedSeatId && draggedSeatId !== seat.seatId) {
                            onSwapSeats(draggedSeatId, seat.seatId);
                          }
                          setDraggedSeatId(null);
                          setDragOverSeatId(null);
                        }}
                        onDragEnd={() => {
                          setDraggedSeatId(null);
                          setDragOverSeatId(null);
                        }}
                        aria-label={`${seat.row}행 ${seat.col}열 ${
                          typeof anonId === 'number'
                            ? `${anonId}번 ${showName ? studentEntry?.name : ''}`
                            : '미배정'
                        }${isLocked ? ' (좌석 잠금됨)' : ''}`}
                        title={smartUnsafeReason ? `교환 시 위반: ${smartUnsafeReason}` : undefined}
                        data-safe-swap={isSmartSafe ? 'true' : undefined}
                        className={`group relative flex h-20 select-none flex-col items-center justify-center rounded-xl border px-2 py-1.5 text-center transition ${baseColor} ${
                          isSelected ? 'ring-2 ring-[#1F4A3C] border-[#1F4A3C] scale-[1.02]' : ''
                        } ${
                          isSmartSafe
                            ? 'ring-2 ring-emerald-500/80 border-emerald-500 bg-emerald-50/50'
                            : smartUnsafeReason && !isSelected
                              ? 'opacity-60 border-red-300'
                              : ''
                        } ${
                          isDragOver ? 'ring-2 ring-emerald-500 scale-[1.03] shadow-md' : ''
                        } ${
                          editSeatsMode
                            ? 'cursor-pointer hover:border-amber-500 hover:bg-amber-50/40'
                            : isLocked
                              ? 'cursor-default shadow-[0_1px_2px_rgba(180,83,9,0.12)]'
                              : hasAssignments
                                ? 'cursor-grab active:cursor-grabbing shadow-[0_1px_2px_rgba(24,34,30,0.05)]'
                                : 'cursor-default'
                        }`}
                      >
                        {/* Top micro badges + Lock toggle */}
                        <div className="absolute top-1 inset-x-1.5 flex items-center justify-between">
                          {(layout.mode === 'GROUPS' || layout.mode === 'CUSTOM') &&
                          seat.groupId?.startsWith('G') ? (
                            <span className="text-[9px] font-bold opacity-70 pointer-events-none">
                              {seat.groupId.replace('G', '')}모둠
                            </span>
                          ) : (
                            <span className="tabular-nums text-[9px] font-medium opacity-45 pointer-events-none">
                              {seat.seatId}
                            </span>
                          )}
                          <div className="flex items-center gap-0.5">
                            {isPinned && (
                              <Pin className="h-3 w-3 text-sky-700 pointer-events-none" aria-label="행 고정 학생" />
                            )}
                            {!editSeatsMode && typeof anonId === 'number' && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onToggleSeatLock(seat.seatId);
                                }}
                                title={isLocked ? '좌석 잠금 해제' : '이 학생을 현재 좌석에 고정 잠금 (재배정 시 유지)'}
                                aria-label={`${seat.seatId} 좌석 잠금 ${isLocked ? '해제' : '설정'}`}
                                className={`no-print rounded p-0.5 transition ${
                                  isLocked
                                    ? 'bg-amber-200/80 text-amber-900 opacity-100'
                                    : 'text-[#8A9791] opacity-0 group-hover:opacity-100 focus:opacity-100 hover:bg-[#EAE6DC] hover:text-[#18221E]'
                                }`}
                              >
                                {isLocked ? (
                                  <Lock className="h-3 w-3" />
                                ) : (
                                  <Unlock className="h-3 w-3" />
                                )}
                              </button>
                            )}
                          </div>
                        </div>

                        {typeof anonId === 'number' ? (
                          <div className="mt-2 flex flex-col items-center">
                            {showName ? (
                              <>
                                <span className="tabular-nums text-[11px] font-semibold text-[#55665F] leading-none">
                                  {anonId}번
                                </span>
                                <span className="mt-1 text-sm font-bold tracking-tight text-[#14201C] truncate max-w-full">
                                  {studentEntry?.name.trim()}
                                </span>
                              </>
                            ) : (
                              <span className="tabular-nums text-base font-bold text-[#14201C]">
                                {anonId}번
                              </span>
                            )}
                            {roleBadgeText && (
                              <span className="mt-0.5 max-w-full truncate rounded bg-[#EBF3EF] px-1 text-[9px] font-bold text-[#1F4A3C]">
                                {roleBadgeText}
                              </span>
                            )}
                          </div>
                        ) : (
                          <span className="mt-1 text-xs font-medium text-[#98A49E]">대기</span>
                        )}

                        {/* Gender/trait micro indicator dot when local tags exist */}
                        {typeof anonId === 'number' &&
                          (studentEntry?.genderTag || studentEntry?.traitTag) && (
                            <div className="no-print absolute bottom-1 right-1.5 flex items-center gap-1 pointer-events-none">
                              {studentEntry.traitTag === 'leader' && (
                                <span className="rounded bg-[#1F4A3C]/12 px-1 text-[9px] font-bold text-[#1F4A3C]">
                                  리더
                                </span>
                              )}
                              {studentEntry.genderTag && (
                                <span
                                  className={`h-1.5 w-1.5 rounded-full ${
                                    studentEntry.genderTag === 'M' ? 'bg-sky-500' : 'bg-rose-400'
                                  }`}
                                  title={studentEntry.genderTag === 'M' ? '남' : '여'}
                                />
                              )}
                            </div>
                          )}
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Chalkboard Bottom (Teacher Perspective) */}
        {perspective === 'TEACHER' && chalkboardBanner}
      </div>

      {/* Group / Column Balance Analytics Panel */}
      <GroupBalanceSummary stats={groupBalanceStats} />

      {/* Bottom Export & Monthly History Save Bar */}
      <div className="no-print flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#DEDAD0] bg-white px-4 py-3 shadow-xs">
        <button
          type="button"
          disabled={!hasAssignments}
          onClick={() => onConfirmHistory()}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#1F4A3C] px-3.5 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-[#15352B] disabled:opacity-40 disabled:cursor-not-allowed"
        >
          <BookmarkCheck className="h-4 w-4" />
          <span>이번 달 배치 확정 저장</span>
        </button>

        <div className="flex flex-wrap items-center gap-2">
          {/* Export Theme selector */}
          <div
            className="inline-flex items-center gap-0.5 rounded-lg border border-[#D8D3C8] bg-[#FAF9F5] p-0.5 text-[11px] font-semibold"
            role="group"
            aria-label="출력 디자인 테마"
          >
            <Palette className="mx-1 h-3 w-3 text-[#63736C]" />
            {(
              [
                { id: 'CLASSIC', label: '클래식' },
                { id: 'PASTEL', label: '파스텔' },
                { id: 'MONO', label: '흑백절약' },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setExportTheme(t.id)}
                className={`rounded-md px-1.5 py-1 transition ${
                  exportTheme === t.id ? 'bg-white text-[#18221E] shadow-xs' : 'text-[#63736C]'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {hasAnyRoleLabels && (
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-[#D8D3C8] bg-[#FAF9F5] px-2.5 py-1.5 text-[11px] font-semibold text-[#2A3933]">
              <input
                type="checkbox"
                checked={includeRolesOnExport}
                onChange={(e) => setIncludeRolesOnExport(e.target.checked)}
                className="h-3.5 w-3.5 accent-[#1F4A3C]"
              />
              <span>역할 동시 표기</span>
            </label>
          )}

          {/* A4 orientation toggle for HWPX */}
          <div
            className="inline-flex rounded-lg border border-[#D8D3C8] bg-[#FAF9F5] p-0.5 text-[11px] font-semibold"
            role="group"
            aria-label="HWPX 용지 방향"
          >
            <button
              type="button"
              onClick={() => setOrientation('LANDSCAPE')}
              className={`rounded-md px-2 py-1 transition ${
                orientation === 'LANDSCAPE'
                  ? 'bg-white text-[#18221E] shadow-xs'
                  : 'text-[#63736C]'
              }`}
            >
              A4 가로
            </button>
            <button
              type="button"
              onClick={() => setOrientation('PORTRAIT')}
              className={`rounded-md px-2 py-1 transition ${
                orientation === 'PORTRAIT'
                  ? 'bg-white text-[#18221E] shadow-xs'
                  : 'text-[#63736C]'
              }`}
            >
              A4 세로
            </button>
          </div>

          <button
            type="button"
            disabled={!hasAssignments || exportingHwpx !== null}
            onClick={() => void handleHwpxDownload(perspective)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#1F4A3C] bg-[#EBF3EF] px-3 py-2 text-xs font-bold text-[#16352B] transition hover:bg-[#DCECE4] disabled:opacity-40 disabled:cursor-not-allowed"
          >
            {exportingHwpx === perspective ? (
              <Download className="h-3.5 w-3.5 animate-bounce" />
            ) : (
              <FileText className="h-3.5 w-3.5" />
            )}
            <span>좌석표 .hwpx</span>
          </button>

          <button
            type="button"
            disabled={!hasAssignments || exportingHwpx !== null}
            onClick={() => void handleHwpxDownload('BOTH')}
            title="1쪽 학생 시점(게시판용) + 2쪽 교사 시점(교탁용) 2페이지 합본 한글 파일"
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#1F4A3C] bg-[#1F4A3C] px-3 py-2 text-xs font-bold text-white transition hover:bg-[#15352B] disabled:opacity-40 disabled:cursor-not-allowed"
          >
            {exportingHwpx === 'BOTH' ? (
              <Download className="h-3.5 w-3.5 animate-bounce" />
            ) : (
              <BookOpen className="h-3.5 w-3.5" />
            )}
            <span>합본 .hwpx (2p)</span>
          </button>

          <button
            type="button"
            disabled={!hasAssignments}
            onClick={handlePngDownload}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#D4CFC3] bg-[#FAF9F5] px-3 py-2 text-xs font-bold text-[#18221E] transition hover:bg-[#EFECE4] disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <ImageIcon className="h-3.5 w-3.5" />
            <span>PNG 저장</span>
          </button>

          <button
            type="button"
            disabled={!hasAssignments}
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#D4CFC3] bg-[#FAF9F5] px-3 py-2 text-xs font-bold text-[#18221E] transition hover:bg-[#EFECE4] disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <Printer className="h-3.5 w-3.5" />
            <span>A4 인쇄</span>
          </button>
        </div>
      </div>

      {/* Subtle footer hint */}
      <div className="no-print flex items-center justify-between text-[11px] text-[#72827B] px-1">
        <span className="inline-flex items-center gap-1">
          <Eye className="h-3.5 w-3.5" />
          학생 시점(칠판 위)과 교사 시점(칠판 아래) 모두 .hwpx·PNG로 각각 내려받을 수 있습니다.
        </span>
      </div>
    </div>
  );
}
