import { useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  ClipboardList,
  DatabaseBackup,
  FlaskConical,
  History,
  KeyRound,
  LayoutGrid,
  Loader2,
  Play,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import { useSeatingBoard } from './hooks/useSeatingBoard';
import { LayoutEditorPanel } from './components/LayoutEditorPanel';
import { ConstraintInputPanel } from './components/ConstraintInputPanel';
import { ClassroomBoard } from './components/ClassroomBoard';
import { RoleAssignmentBoard } from './components/RoleAssignmentBoard';
import { FairnessAnalyticsBoard } from './components/FairnessAnalyticsBoard';
import { SeatRevealModal } from './components/SeatRevealModal';
import { ProfileSwitcher } from './components/ProfileSwitcher';
import { LocalRosterModal } from './components/LocalRosterModal';
import { HistoryDrawer } from './components/HistoryDrawer';
import { ApiKeyModal } from './components/ApiKeyModal';
import { BackupRestoreModal } from './components/BackupRestoreModal';

type WorkspaceTab = 'SEATING' | 'ROLES' | 'FAIRNESS';

export default function App() {
  const board = useSeatingBoard();
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('SEATING');
  const [rosterOpen, setRosterOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [apiKeyOpen, setApiKeyOpen] = useState(false);
  const [backupOpen, setBackupOpen] = useState(false);
  const [revealOpen, setRevealOpen] = useState(false);

  const canSolve =
    !board.isSolving &&
    board.activeSeatCount >= board.activeStudentIds.length &&
    board.activeStudentIds.length >= 4;

  const registeredRosterCount = Object.values(board.roster).filter(
    (e) => e.anonId <= board.studentCount && !e.absent && e.name.trim().length > 0,
  ).length;

  return (
    <div className="min-h-screen flex flex-col bg-[#F6F4EE] text-[#18221E]">
      {/* Top Application Header */}
      <header className="no-print sticky top-0 z-30 border-b border-[#DEDAD0] bg-[#FDFCFA]/95 backdrop-blur-sm">
        <div className="mx-auto flex max-w-[1520px] flex-wrap items-center justify-between gap-3 px-4 py-2.5 sm:px-6">
          <div className="flex flex-wrap items-center gap-3.5">
            <div className="flex items-center gap-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#1F4A3C] text-white shadow-xs">
                <LayoutGrid className="h-5 w-5" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h1 className="text-base font-extrabold tracking-tight text-[#14201C]">
                    SeatCraft
                  </h1>
                  <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                    <ShieldCheck className="h-3 w-3" />
                    실명 미전송 Zero-PII
                  </span>
                </div>
                <p className="text-[11px] text-[#5B6B64]">
                  생활지도 제약조건 기반 학급 자리배치 · 모둠 · 1인 1역할 공정 배정기
                </p>
              </div>
            </div>

            {/* Multi-class Profile Switcher */}
            <ProfileSwitcher
              profiles={board.profiles}
              activeProfileId={board.activeProfileId}
              onSwitch={board.switchClassProfile}
              onCreate={board.createClassProfile}
              onDuplicate={board.duplicateClassProfile}
              onRename={board.renameClassProfile}
              onDelete={board.deleteClassProfile}
            />

            {/* Primary Workspace Mode Switcher */}
            <nav
              role="tablist"
              aria-label="작업 모드 선택"
              className="inline-flex rounded-xl border border-[#DAD5CA] bg-[#F2EFE8] p-1 text-xs font-bold"
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'SEATING'}
                onClick={() => setActiveTab('SEATING')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 transition ${
                  activeTab === 'SEATING'
                    ? 'bg-white text-[#16352B] shadow-xs'
                    : 'text-[#5B6B64] hover:text-[#18221E]'
                }`}
              >
                <LayoutGrid className="h-3.5 w-3.5" />
                <span>자리배치 · 모둠</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'ROLES'}
                onClick={() => setActiveTab('ROLES')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 transition ${
                  activeTab === 'ROLES'
                    ? 'bg-white text-[#16352B] shadow-xs'
                    : 'text-[#5B6B64] hover:text-[#18221E]'
                }`}
              >
                <ClipboardList className="h-3.5 w-3.5" />
                <span>1인 1역할 배정</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'FAIRNESS'}
                onClick={() => setActiveTab('FAIRNESS')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 transition ${
                  activeTab === 'FAIRNESS'
                    ? 'bg-white text-[#16352B] shadow-xs'
                    : 'text-[#5B6B64] hover:text-[#18221E]'
                }`}
              >
                <BarChart3 className="h-3.5 w-3.5" />
                <span>공정성 분석</span>
              </button>
            </nav>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Quick sample scenario loaders */}
            <button
              type="button"
              onClick={board.loadDemo28}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#D4CFC3] bg-[#F7F5F0] px-2.5 py-1.5 text-xs font-semibold text-[#2A3933] transition hover:bg-[#EAE6DC]"
            >
              <Sparkles className="h-3.5 w-3.5 text-[#1F4A3C]" />
              <span>28명 복합 데모</span>
            </button>

            {activeTab === 'SEATING' && (
              <button
                type="button"
                onClick={board.loadConflictDemo}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#D4CFC3] bg-[#F7F5F0] px-2.5 py-1.5 text-xs font-semibold text-[#2A3933] transition hover:bg-[#EAE6DC]"
              >
                <FlaskConical className="h-3.5 w-3.5 text-amber-700" />
                <span>모순 진단 테스트</span>
              </button>
            )}

            <div className="h-5 w-px bg-[#DEDAD0] hidden sm:block" />

            <button
              type="button"
              onClick={() => setHistoryOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#D4CFC3] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#18221E] transition hover:bg-[#F7F5F0]"
            >
              <History className="h-3.5 w-3.5 text-[#4E5E57]" />
              <span>배치 이력</span>
              <span className="tabular-nums rounded bg-[#EFECE4] px-1.5 py-0.5 text-[10px] font-bold text-[#18221E]">
                {board.history.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setBackupOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#D4CFC3] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#18221E] transition hover:bg-[#F7F5F0]"
            >
              <DatabaseBackup className="h-3.5 w-3.5 text-[#4E5E57]" />
              <span>백업·복원</span>
            </button>

            <button
              type="button"
              onClick={() => setApiKeyOpen(true)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition ${
                board.apiKey
                  ? 'border-emerald-300 bg-emerald-50 text-emerald-900 hover:bg-emerald-100/70'
                  : 'border-[#D4CFC3] bg-white text-[#4E5E57] hover:bg-[#F7F5F0]'
              }`}
            >
              <KeyRound className="h-3.5 w-3.5" />
              <span>{board.apiKey ? 'Gemini API 연결됨' : 'API 키 설정 (로컬 모드)'}</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Split-Pane Workspace */}
      <main className="mx-auto w-full max-w-[1520px] flex-1 px-4 py-5 sm:px-6">
        {activeTab === 'SEATING' ? (
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(340px,36%)_1fr] items-start">
            {/* Left Control Panel (35~36%) */}
            <aside className="no-print flex flex-col gap-4">
              <LayoutEditorPanel
                layout={board.layout}
                studentCount={board.studentCount}
                activeStudentCount={board.activeStudentIds.length}
                absentCount={board.absentCount}
                activeSeatCount={board.activeSeatCount}
                roster={board.roster}
                editSeatsMode={board.editSeatsMode}
                onToggleEditSeatsMode={() => board.setEditSeatsMode((v) => !v)}
                onChangeMode={board.setLayoutMode}
                onApplySchoolPreset={board.applySchoolLevelPreset}
                onChangeStudentCount={board.updateStudentCount}
                onChangeGridDimensions={board.updateGridDimensions}
                onChangeClassName={board.updateClassName}
                onOpenRosterModal={() => setRosterOpen(true)}
              />

              <ConstraintInputPanel
                layout={board.layout}
                studentCount={board.studentCount}
                roster={board.roster}
                constraints={board.constraints}
                ruleInputText={board.ruleInputText}
                onChangeRuleInputText={board.setRuleInputText}
                isParsing={board.isParsing}
                hasApiKey={Boolean(board.apiKey)}
                onParseRules={board.parseNaturalLanguageRules}
                onAddConstraint={board.addConstraint}
                onUpdateConstraint={board.updateConstraint}
                onRemoveConstraint={board.removeConstraint}
                onTogglePriority={board.toggleConstraintPriority}
                onToggleEnabled={board.toggleConstraintEnabled}
                onClearAll={board.clearAllConstraints}
              />

              {/* Primary Solve CTA */}
              <div className="rounded-xl border border-[#16352B]/20 bg-[#FDFCFA] p-3.5 shadow-xs">
                <button
                  type="button"
                  disabled={!canSolve}
                  onClick={board.runFairAssignment}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#1F4A3C] px-4 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-[#15352B] active:scale-[0.99] disabled:opacity-45 disabled:cursor-not-allowed"
                >
                  {board.isSolving ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span>
                        {board.apiKey
                          ? 'Gemini Python CSP 실행 및 2차 검산 중...'
                          : '로컬 백트래킹 CSP 후보안 3종 탐색 중...'}
                      </span>
                    </>
                  ) : (
                    <>
                      <Play className="h-4 w-4 fill-current" />
                      <span>
                        {Object.keys(board.lockedSeats).length > 0
                          ? `잠금 ${Object.keys(board.lockedSeats).length}석 유지 · 나머지 재배정`
                          : '공정 배정 실행 (후보안 3종 생성)'}
                      </span>
                    </>
                  )}
                </button>
                <p className="mt-1.5 text-center text-[11px] text-[#5B6B64]">
                  {board.fairnessRotationEnabled
                    ? '장기 앞·뒷줄 자동 순환 보정 ON · 위반 0건 100% 결정론적 검산'
                    : board.apiKey
                      ? 'gemini-3.5-flash-lite Code Execution + 클라이언트 100% 결정론적 재검증'
                      : '브라우저 내장 백트래킹 CSP 솔버 실행 (오프라인·무료 즉시 동작)'}
                </p>
              </div>
            </aside>

            {/* Right Interactive Classroom Board (64~65%) */}
            <section aria-label="교실 좌석 배치 보드">
              <ClassroomBoard
                layout={board.layout}
                roster={board.roster}
                anonTags={board.anonTags}
                history={board.history}
                constraints={board.constraints}
                lockedSeats={board.lockedSeats}
                groupBalanceStats={board.groupBalanceStats}
                candidates={board.candidates}
                comparisonMetrics={board.candidateComparisonMetrics}
                roleLabelsByStudent={board.roleLabelsByStudent}
                activePlanId={board.activePlanId}
                onSelectPlan={board.setActivePlanId}
                activeAssignments={board.activeAssignments}
                verification={board.liveVerification}
                conflicts={board.conflicts}
                isSolving={board.isSolving}
                isRefining={board.isRefining}
                lastPerturbationNotice={board.lastPerturbationNotice}
                onRefineSeating={board.refineCurrentSeating}
                onApplyConflictResolution={board.applyConflictResolution}
                engineUsed={board.engineUsed}
                codeExecutionLog={board.codeExecutionLog}
                solveNotice={board.solveNotice}
                perspective={board.perspective}
                onChangePerspective={board.setPerspective}
                displayMode={board.displayMode}
                onChangeDisplayMode={board.setDisplayMode}
                editSeatsMode={board.editSeatsMode}
                onToggleSeatDisabled={board.toggleSeatDisabled}
                onToggleAisleAfterCol={board.toggleAisleAfterCol}
                onPaintSeatGroup={board.paintSeatGroupId}
                onToggleSeatLock={board.toggleSeatLock}
                onClearLockedSeats={board.clearLockedSeats}
                onSwapSeats={board.swapSeats}
                canUndo={board.canUndo}
                canRedo={board.canRedo}
                onUndoSwap={board.undoSeatSwap}
                onRedoSwap={board.redoSeatSwap}
                onOpenRevealModal={() => setRevealOpen(true)}
                onConfirmHistory={board.confirmCurrentAssignmentToHistory}
              />
            </section>
          </div>
        ) : activeTab === 'ROLES' ? (
          <RoleAssignmentBoard
            classNameLabel={board.layout.className}
            studentCount={board.activeStudentIds.length}
            studentIds={board.activeStudentIds}
            roster={board.roster}
            displayMode={board.displayMode}
            onChangeDisplayMode={board.setDisplayMode}
            roles={board.roles}
            roleHistory={board.roleHistory}
            rolePreferences={board.rolePreferences}
            onChangeRolePreferences={board.setRolePreferences}
            preferenceSatisfaction={board.rolePreferenceSatisfaction}
            roleAssignments={board.roleAssignments}
            pinnedRoles={board.pinnedRoles}
            excludedRoles={board.excludedRoles}
            roleLookbackMonths={board.roleLookbackMonths}
            onChangeLookbackMonths={board.setRoleLookbackMonths}
            roleVerification={board.roleVerification}
            roleSolveError={board.roleSolveError}
            onRunSolve={board.runRoleFairAssignment}
            onSwapStudents={board.swapStudentRoles}
            onScaleRolesToStudents={board.scaleRolesToStudents}
            onAddRole={board.addRole}
            onUpdateCapacity={board.updateRoleCapacity}
            onRemoveRole={board.removeRole}
            onTogglePinRole={board.togglePinStudentRole}
            onToggleExcludeRole={board.setStudentRoleExclusion}
            onConfirmHistory={board.confirmRoleAssignmentToHistory}
            onDeleteRoleHistory={board.removeRoleHistoryItem}
          />
        ) : (
          <FairnessAnalyticsBoard
            classNameLabel={board.layout.className}
            studentIds={board.activeStudentIds}
            roster={board.roster}
            displayMode={board.displayMode}
            seatingReport={board.seatingFairnessReport}
            roleReport={board.roleFairnessReport}
            fairnessRotationEnabled={board.fairnessRotationEnabled}
            onToggleFairnessRotation={board.setFairnessRotationEnabled}
          />
        )}
      </main>

      {/* Toast Notification */}
      {board.toastMessage && (
        <div
          role="status"
          aria-live="polite"
          className="no-print fixed bottom-5 right-5 z-50 flex max-w-md items-center gap-2.5 rounded-xl border border-[#16352B] bg-[#18221E] px-4 py-3 text-xs font-semibold text-white shadow-xl"
        >
          {board.toastMessage.includes('충돌') || board.toastMessage.includes('확인') ? (
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />
          ) : (
            <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-400" />
          )}
          <span className="leading-snug">{board.toastMessage}</span>
          <button
            type="button"
            onClick={() => board.setToastMessage(null)}
            aria-label="알림 닫기"
            className="ml-1 rounded p-0.5 text-white/70 hover:text-white"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Classroom TV Fullscreen Presentation Overlay */}
      <SeatRevealModal
        key={`reveal-${revealOpen ? 'open' : 'closed'}-${board.activePlanId}`}
        open={revealOpen}
        onClose={() => setRevealOpen(false)}
        layout={board.layout}
        assignments={board.activeAssignments}
        roster={board.roster}
        initialPerspective={board.perspective}
        initialDisplayMode={board.displayMode}
      />

      {/* Native <dialog> Modals & Drawer */}
      <LocalRosterModal
        key={`roster-${rosterOpen ? 'open' : 'closed'}-${board.activeProfileId}-${board.studentCount}`}
        open={rosterOpen}
        onClose={() => setRosterOpen(false)}
        studentCount={board.studentCount}
        roster={board.roster}
        onSaveRoster={board.setRoster}
      />

      <HistoryDrawer
        open={historyOpen}
        onClose={() => setHistoryOpen(false)}
        history={board.history}
        onRestore={board.restoreHistoryItem}
        onDelete={board.removeHistoryItem}
      />

      <BackupRestoreModal
        key={`backup-${backupOpen ? 'open' : 'closed'}-${board.activeProfileId}`}
        open={backupOpen}
        onClose={() => setBackupOpen(false)}
        classNameLabel={board.layout.className}
        studentCount={board.studentCount}
        rosterCount={registeredRosterCount}
        constraintCount={board.constraints.length}
        seatingHistoryCount={board.history.length}
        roleHistoryCount={board.roleHistory.length}
        onExportBackup={board.exportWorkspaceBackup}
        onRestoreBackup={board.restoreWorkspaceBackup}
      />

      <ApiKeyModal
        key={`apikey-${apiKeyOpen ? 'open' : 'closed'}`}
        open={apiKeyOpen}
        onClose={() => setApiKeyOpen(false)}
        apiKey={board.apiKey}
        onSaveApiKey={board.setApiKey}
      />
    </div>
  );
}
