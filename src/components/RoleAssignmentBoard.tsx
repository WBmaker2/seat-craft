import { useMemo, useState } from 'react';
import {
  AlertOctagon,
  ArrowLeftRight,
  BookmarkCheck,
  CheckCircle2,
  ClipboardList,
  Download,
  FileText,
  Heart,
  History,
  Image as ImageIcon,
  Pin,
  PinOff,
  Play,
  Plus,
  Printer,
  Scale,
  Trash2,
  Ban,
} from 'lucide-react';
import type {
  ClassroomRole,
  DisplayMode,
  LocalRosterMap,
  RoleCategory,
  RoleHistoryRecord,
  RolePreferenceMap,
  RolePreferenceSatisfaction,
  RoleVerificationResult,
} from '../types/seating';
import { downloadRoleHwpx } from '../services/export/roleHwpxBuilder';
import { exportRolePng } from '../services/export/rolePngExporter';

interface RoleAssignmentBoardProps {
  classNameLabel: string;
  studentCount: number;
  studentIds: number[];
  roster: LocalRosterMap;
  displayMode: DisplayMode;
  onChangeDisplayMode: (mode: DisplayMode) => void;
  roles: ClassroomRole[];
  roleHistory: RoleHistoryRecord[];
  rolePreferences: RolePreferenceMap;
  onChangeRolePreferences: (next: RolePreferenceMap) => void;
  preferenceSatisfaction: RolePreferenceSatisfaction;
  roleAssignments: Record<number, string>;
  pinnedRoles: Record<number, string>;
  excludedRoles: Record<number, string[]>;
  roleLookbackMonths: number;
  onChangeLookbackMonths: (months: number) => void;
  roleVerification: RoleVerificationResult;
  roleSolveError: string | null;
  onRunSolve: () => void;
  onSwapStudents: (anonIdA: number, anonIdB: number) => void;
  onScaleRolesToStudents: () => void;
  onAddRole: (role: Omit<ClassroomRole, 'id'>) => void;
  onUpdateCapacity: (roleId: string, capacity: number) => void;
  onRemoveRole: (roleId: string) => void;
  onTogglePinRole: (anonId: number, roleId: string) => void;
  onToggleExcludeRole: (anonId: number, roleId: string) => void;
  onConfirmHistory: () => void;
  onDeleteRoleHistory: (id: string) => void;
}

const CATEGORY_STYLE: Record<RoleCategory, string> = {
  학습: 'bg-sky-50 text-sky-800 border-sky-200',
  생활: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  환경: 'bg-amber-50 text-amber-800 border-amber-200',
  봉사: 'bg-violet-50 text-violet-800 border-violet-200',
};

export function RoleAssignmentBoard({
  classNameLabel,
  studentCount,
  studentIds,
  roster,
  displayMode,
  onChangeDisplayMode,
  roles,
  roleHistory,
  rolePreferences,
  onChangeRolePreferences,
  preferenceSatisfaction,
  roleAssignments,
  pinnedRoles,
  excludedRoles,
  roleLookbackMonths,
  onChangeLookbackMonths,
  roleVerification,
  roleSolveError,
  onRunSolve,
  onSwapStudents,
  onScaleRolesToStudents,
  onAddRole,
  onUpdateCapacity,
  onRemoveRole,
  onTogglePinRole,
  onToggleExcludeRole,
  onConfirmHistory,
  onDeleteRoleHistory,
}: RoleAssignmentBoardProps) {
  const [selectedStudentId, setSelectedStudentId] = useState<number | null>(null);
  const [newRoleName, setNewRoleName] = useState('');
  const [newRoleCategory, setNewRoleCategory] = useState<RoleCategory>('생활');
  const [newRoleCapacity, setNewRoleCapacity] = useState(2);
  const [newRoleDesc, setNewRoleDesc] = useState('');
  const [showAddRole, setShowAddRole] = useState(false);

  // Quick exclusion builder
  const [exclStudent, setExclStudent] = useState('1');
  const [exclRoleId, setExclRoleId] = useState(roles[0]?.id ?? '');
  const [exportingHwpx, setExportingHwpx] = useState(false);

  // 1st/2nd/3rd choice preference paste builder
  const [showPrefPaste, setShowPrefPaste] = useState(false);
  const [prefBulkText, setPrefBulkText] = useState('');

  const prefStudentCount = useMemo(
    () =>
      Object.values(rolePreferences).filter((arr) => Array.isArray(arr) && arr.length > 0).length,
    [rolePreferences],
  );

  const applyPreferencePaste = () => {
    const lines = prefBulkText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    const next: RolePreferenceMap = { ...rolePreferences };

    const findRoleId = (token: string): string | null => {
      const clean = token.trim().replace(/\s+/g, '');
      if (!clean) return null;
      const exact = roles.find((r) => r.name.replace(/\s+/g, '') === clean || r.id === clean);
      if (exact) return exact.id;
      const partial = roles.find(
        (r) =>
          r.name.replace(/\s+/g, '').includes(clean) || clean.includes(r.name.replace(/\s+/g, '')),
      );
      return partial?.id ?? null;
    };

    for (const line of lines) {
      const m = line.match(/^(\d{1,2})\s*번?\s*[:,\t ]+(.+)$/);
      if (!m) continue;
      const anonId = Number(m[1]);
      if (!studentIds.includes(anonId)) continue;
      const tokens = m[2]
        .split(/[,/\t|]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      const matchedIds: string[] = [];
      for (const tok of tokens) {
        const rid = findRoleId(tok);
        if (rid && !matchedIds.includes(rid)) {
          matchedIds.push(rid);
        }
        if (matchedIds.length >= 3) break;
      }
      if (matchedIds.length > 0) {
        next[anonId] = matchedIds;
      }
    }

    onChangeRolePreferences(next);
    setPrefBulkText('');
    setShowPrefPaste(false);
  };

  const totalCapacity = useMemo(
    () => roles.reduce((sum, r) => sum + r.capacity, 0),
    [roles],
  );

  const membersByRole = useMemo(() => {
    const map = new Map<string, number[]>();
    for (const [idStr, roleId] of Object.entries(roleAssignments)) {
      const id = Number(idStr);
      const list = map.get(roleId) ?? [];
      list.push(id);
      map.set(roleId, list);
    }
    for (const list of map.values()) {
      list.sort((a, b) => a - b);
    }
    return map;
  }, [roleAssignments]);

  const violatedStudentIds = useMemo(
    () => new Set(roleVerification.violations.map((v) => v.anonId)),
    [roleVerification],
  );

  const hasAssignments = Object.keys(roleAssignments).length > 0;
  const showNames = displayMode !== 'ANON_ONLY';

  const handleStudentClick = (anonId: number) => {
    if (!hasAssignments) return;
    if (selectedStudentId === null) {
      setSelectedStudentId(anonId);
    } else if (selectedStudentId === anonId) {
      setSelectedStudentId(null);
    } else {
      onSwapStudents(selectedStudentId, anonId);
      setSelectedStudentId(null);
    }
  };

  const handleAddRoleSubmit = () => {
    if (!newRoleName.trim()) return;
    onAddRole({
      name: newRoleName.trim(),
      category: newRoleCategory,
      capacity: Math.max(1, Math.min(10, newRoleCapacity)),
      description: newRoleDesc.trim() || '학급 공동 활동 지원',
    });
    setNewRoleName('');
    setNewRoleDesc('');
    setNewRoleCapacity(2);
    setShowAddRole(false);
  };

  const handleDownloadHwpx = async () => {
    if (!hasAssignments) return;
    setExportingHwpx(true);
    try {
      await downloadRoleHwpx({
        className: classNameLabel,
        roles,
        assignments: roleAssignments,
        roster,
        showNames,
      });
    } finally {
      setExportingHwpx(false);
    }
  };

  const excludedEntries = useMemo(() => {
    const list: Array<{ anonId: number; roleId: string; roleName: string }> = [];
    const roleMap = new Map(roles.map((r) => [r.id, r.name]));
    for (const [idStr, rIds] of Object.entries(excludedRoles)) {
      for (const rId of rIds) {
        list.push({ anonId: Number(idStr), roleId: rId, roleName: roleMap.get(rId) ?? rId });
      }
    }
    return list;
  }, [excludedRoles, roles]);

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(340px,36%)_1fr] items-start">
      {/* Left Control Column */}
      <aside className="no-print flex flex-col gap-4">
        {/* Role Catalog Management */}
        <section className="rounded-xl border border-[#DEDAD0] bg-white p-4 shadow-xs space-y-3">
          <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-[#EFECE4]">
            <div className="flex items-center gap-2">
              <ClipboardList className="h-4 w-4 text-[#1F4A3C]" />
              <h2 className="text-sm font-bold text-[#18221E]">1인 1역할 목록 및 정원</h2>
            </div>
            <span
              className={`tabular-nums rounded-full px-2 py-0.5 text-[11px] font-bold ${
                totalCapacity === studentCount
                  ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                  : totalCapacity < studentCount
                    ? 'bg-red-50 text-red-700 border border-red-200'
                    : 'bg-amber-50 text-amber-800 border border-amber-200'
              }`}
            >
              정원 {totalCapacity} / 인원 {studentCount}명
            </span>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={onScaleRolesToStudents}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#D4CFC3] bg-[#F7F5F0] px-2.5 py-1.5 text-xs font-semibold text-[#1F4A3C] transition hover:bg-[#ECE8DD]"
            >
              <Scale className="h-3.5 w-3.5" />
              <span>인원수({studentCount}명)에 정원 자동 맞춤</span>
            </button>

            <button
              type="button"
              onClick={() => setShowAddRole((v) => !v)}
              className="inline-flex items-center gap-1 rounded-lg bg-[#1F4A3C] px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-[#15352B]"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>역할 추가</span>
            </button>
          </div>

          {showAddRole && (
            <div className="rounded-xl border border-[#D5D0C5] bg-[#FAF9F5] p-3 space-y-2 text-xs">
              <div className="grid grid-cols-[1fr_auto_auto] gap-2">
                <input
                  type="text"
                  value={newRoleName}
                  onChange={(e) => setNewRoleName(e.target.value)}
                  placeholder="역할명 (예: 알림판 관리)"
                  className="rounded border border-[#CFCAC0] bg-white px-2 py-1 text-xs font-medium"
                />
                <select
                  value={newRoleCategory}
                  onChange={(e) => setNewRoleCategory(e.target.value as RoleCategory)}
                  className="rounded border border-[#CFCAC0] bg-white px-2 py-1 text-xs"
                >
                  <option value="학습">학습</option>
                  <option value="생활">생활</option>
                  <option value="환경">환경</option>
                  <option value="봉사">봉사</option>
                </select>
                <input
                  type="number"
                  min={1}
                  max={10}
                  value={newRoleCapacity}
                  onChange={(e) => setNewRoleCapacity(Number(e.target.value) || 1)}
                  aria-label="역할 정원"
                  className="tabular-nums w-14 rounded border border-[#CFCAC0] bg-white px-2 py-1 text-center font-bold"
                />
              </div>
              <input
                type="text"
                value={newRoleDesc}
                onChange={(e) => setNewRoleDesc(e.target.value)}
                placeholder="주요 활동 내용 (선택)"
                className="w-full rounded border border-[#CFCAC0] bg-white px-2 py-1 text-xs"
              />
              <div className="flex justify-end gap-1.5">
                <button
                  type="button"
                  onClick={() => setShowAddRole(false)}
                  className="rounded px-2.5 py-1 text-xs font-medium text-[#5B6B64] hover:bg-[#EAE6DC]"
                >
                  취소
                </button>
                <button
                  type="button"
                  onClick={handleAddRoleSubmit}
                  className="rounded bg-[#1F4A3C] px-3 py-1 text-xs font-semibold text-white hover:bg-[#15352B]"
                >
                  등록
                </button>
              </div>
            </div>
          )}

          <ul className="max-h-72 space-y-1.5 overflow-y-auto pr-0.5">
            {roles.map((role) => (
              <li
                key={role.id}
                className="flex items-center gap-2 rounded-lg border border-[#E6E2D8] bg-[#FCFBF8] px-2.5 py-1.5 text-xs"
              >
                <span
                  className={`shrink-0 rounded border px-1.5 py-0.5 text-[10px] font-bold ${CATEGORY_STYLE[role.category]}`}
                >
                  {role.category}
                </span>
                <span className="min-w-0 flex-1 truncate font-semibold text-[#18221E]" title={role.description}>
                  {role.name}
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => onUpdateCapacity(role.id, role.capacity - 1)}
                    disabled={role.capacity <= 1}
                    aria-label={`${role.name} 정원 감소`}
                    className="h-5 w-5 rounded border border-[#D8D3C8] bg-white text-[11px] font-bold disabled:opacity-35"
                  >
                    -
                  </button>
                  <span className="tabular-nums w-6 text-center font-bold text-[#18221E]">
                    {role.capacity}
                  </span>
                  <button
                    type="button"
                    onClick={() => onUpdateCapacity(role.id, role.capacity + 1)}
                    disabled={role.capacity >= 10}
                    aria-label={`${role.name} 정원 증가`}
                    className="h-5 w-5 rounded border border-[#D8D3C8] bg-white text-[11px] font-bold disabled:opacity-35"
                  >
                    +
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => onRemoveRole(role.id)}
                  aria-label={`${role.name} 삭제`}
                  className="rounded p-1 text-[#8A9791] hover:bg-red-50 hover:text-red-600"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </li>
            ))}
          </ul>
        </section>

        {/* Fairness Options & Exclusions */}
        <section className="rounded-xl border border-[#DEDAD0] bg-white p-4 shadow-xs space-y-3">
          <div className="flex items-center gap-2 pb-2 border-b border-[#EFECE4]">
            <History className="h-4 w-4 text-[#1F4A3C]" />
            <h2 className="text-sm font-bold text-[#18221E]">공정 배정 조건</h2>
          </div>

          <label className="flex items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-[#4E5E57]">이전 역할 중복 금지 기간</span>
            <select
              value={roleLookbackMonths}
              onChange={(e) => onChangeLookbackMonths(Number(e.target.value))}
              className="rounded-lg border border-[#D4CFC3] bg-[#FCFBF8] px-2.5 py-1 text-xs font-semibold text-[#18221E]"
            >
              <option value={0}>중복 허용 (미적용)</option>
              <option value={1}>최근 1개월 중복 금지</option>
              <option value={2}>최근 2개월 중복 금지</option>
              <option value={3}>최근 3개월 중복 금지</option>
            </select>
          </label>

          {/* 1st/2nd/3rd Choice Preference Survey Import */}
          <div className="pt-2 border-t border-[#EFECE4] space-y-2">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#1F4A3C]">
                <Heart className="h-3.5 w-3.5" />
                학생 희망 지망 (1·2·3지망 · {prefStudentCount}명 등록)
              </span>
              <div className="flex items-center gap-1.5">
                {prefStudentCount > 0 && (
                  <button
                    type="button"
                    onClick={() => onChangeRolePreferences({})}
                    className="text-[11px] font-medium text-[#7A8781] hover:text-red-600"
                  >
                    초기화
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowPrefPaste((v) => !v)}
                  className="rounded border border-[#D4CFC3] bg-[#F7F5F0] px-2 py-0.5 text-[11px] font-semibold text-[#18221E] hover:bg-[#EAE6DC]"
                >
                  {showPrefPaste ? '닫기' : '지망 일괄 입력'}
                </button>
              </div>
            </div>

            {showPrefPaste && (
              <div className="rounded-lg border border-[#D8D3C8] bg-[#FAF8F4] p-2.5 space-y-2 text-xs">
                <p className="text-[11px] text-[#5B6B64]">
                  구글폼·엑셀 결과를 한 줄에 한 명씩 붙여넣으세요. 예:{' '}
                  <code className="font-mono">1 칠판, 급식, 에너지</code>
                </p>
                <textarea
                  rows={4}
                  value={prefBulkText}
                  onChange={(e) => setPrefBulkText(e.target.value)}
                  placeholder={`1 칠판, 급식, 에너지\n2 태블릿, 체육, 도서\n3 학습지, 환기, 식물`}
                  aria-label="역할 1·2·3지망 일괄 입력"
                  className="w-full rounded border border-[#CFCAC0] bg-white p-2 text-xs"
                />
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={applyPreferencePaste}
                    className="rounded-md bg-[#1F4A3C] px-3 py-1 text-xs font-bold text-white hover:bg-[#15352B]"
                  >
                    지망 반영
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Add student role exclusion */}
          <div className="pt-2 border-t border-[#EFECE4] space-y-2">
            <span className="block text-[11px] font-semibold text-[#5B6B64]">
              특정 학생 역할 제외 (건강·배려 사유 등)
            </span>
            <div className="flex items-center gap-1.5 text-xs">
              <select
                value={exclStudent}
                onChange={(e) => setExclStudent(e.target.value)}
                className="tabular-nums rounded border border-[#D4CFC3] bg-[#FCFBF8] px-2 py-1 font-semibold"
              >
                {studentIds.map((id) => (
                  <option key={id} value={id}>
                    {id}번{roster[id]?.name ? ` ${roster[id].name}` : ''}
                  </option>
                ))}
              </select>
              <select
                value={exclRoleId || roles[0]?.id || ''}
                onChange={(e) => setExclRoleId(e.target.value)}
                className="min-w-0 flex-1 rounded border border-[#D4CFC3] bg-[#FCFBF8] px-2 py-1 font-medium"
              >
                {roles.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => {
                  const targetRole = exclRoleId || roles[0]?.id;
                  if (targetRole) onToggleExcludeRole(Number(exclStudent), targetRole);
                }}
                className="shrink-0 inline-flex items-center gap-1 rounded bg-[#2A3933] px-2.5 py-1 text-xs font-semibold text-white hover:bg-[#18221E]"
              >
                <Ban className="h-3 w-3" />
                제외
              </button>
            </div>

            {excludedEntries.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {excludedEntries.map((item) => (
                  <button
                    key={`${item.anonId}-${item.roleId}`}
                    type="button"
                    onClick={() => onToggleExcludeRole(item.anonId, item.roleId)}
                    title="클릭하여 제외 해제"
                    className="inline-flex items-center gap-1 rounded-full border border-rose-200 bg-rose-50 px-2 py-0.5 text-[11px] font-semibold text-rose-800 hover:bg-rose-100"
                  >
                    <span>
                      {item.anonId}번 · {item.roleName} 제외
                    </span>
                    <span>×</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Saved Role History summary */}
          {roleHistory.length > 0 && (
            <div className="pt-2 border-t border-[#EFECE4] space-y-1.5">
              <span className="block text-[11px] font-semibold text-[#5B6B64]">
                저장된 역할 이력 ({roleHistory.length}건 · 중복 방지 반영 중)
              </span>
              <ul className="space-y-1 max-h-28 overflow-y-auto">
                {roleHistory.map((h) => (
                  <li
                    key={h.id}
                    className="flex items-center justify-between rounded bg-[#F7F5F0] px-2.5 py-1 text-[11px]"
                  >
                    <span className="font-semibold text-[#18221E]">{h.monthLabel}</span>
                    <button
                      type="button"
                      onClick={() => onDeleteRoleHistory(h.id)}
                      aria-label={`${h.monthLabel} 이력 삭제`}
                      className="text-[#8A9791] hover:text-red-600"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>

        {/* Primary Role Solve CTA */}
        <div className="rounded-xl border border-[#16352B]/20 bg-[#FDFCFA] p-3.5 shadow-xs">
          <button
            type="button"
            onClick={onRunSolve}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#1F4A3C] px-4 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-[#15352B]"
          >
            <Play className="h-4 w-4 fill-current" />
            <span>1인 1역할 공정 배정 실행</span>
          </button>
          <p className="mt-1.5 text-center text-[11px] text-[#5B6B64]">
            고정 핀·제외 조건·이전 달 중복 금지를 모두 만족하는 공정 배정을 즉시 계산합니다.
          </p>
        </div>
      </aside>

      {/* Right Role Board */}
      <section className="flex flex-col gap-4">
        {/* Top bar */}
        <div className="no-print flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-[#DEDAD0] bg-white px-4 py-3 shadow-xs">
          <div className="flex items-center gap-2">
            {roleVerification.assignedCount > 0 ? (
              roleVerification.isFeasible ? (
                <span className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-800">
                  <CheckCircle2 className="h-4 w-4 text-emerald-700" />
                  {roleVerification.summary}
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 text-xs font-bold text-red-700">
                  <AlertOctagon className="h-4 w-4 text-red-600" />
                  {roleVerification.summary}
                </span>
              )
            ) : (
              <span className="text-xs font-semibold text-[#5E6E67]">
                좌측에서 역할 정원을 확인한 뒤 [1인 1역할 공정 배정 실행]을 눌러주세요
              </span>
            )}
          </div>

          <div className="inline-flex rounded-lg border border-[#D8D3C8] bg-[#FAF9F5] p-0.5 text-[11px] font-semibold">
            <button
              type="button"
              onClick={() => onChangeDisplayMode('ANON_ONLY')}
              className={`rounded-md px-2.5 py-1 transition ${
                displayMode === 'ANON_ONLY'
                  ? 'bg-white text-[#18221E] shadow-xs'
                  : 'text-[#63736C]'
              }`}
            >
              번호만
            </button>
            <button
              type="button"
              onClick={() => onChangeDisplayMode('NAME_AND_ID')}
              className={`rounded-md px-2.5 py-1 transition ${
                displayMode !== 'ANON_ONLY'
                  ? 'bg-white text-[#18221E] shadow-xs'
                  : 'text-[#63736C]'
              }`}
            >
              번호+이름
            </button>
          </div>
        </div>

        {/* Preference Satisfaction Banner */}
        {hasAssignments && preferenceSatisfaction.totalWithPrefs > 0 && (
          <div className="no-print flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50/75 px-4 py-2.5 text-xs text-emerald-950">
            <div className="flex items-center gap-2 font-bold">
              <Heart className="h-4 w-4 text-emerald-700" />
              <span>학생 희망 지망 만족도 리포트 ({preferenceSatisfaction.totalWithPrefs}명 응답 기준)</span>
            </div>
            <div className="flex items-center gap-2 tabular-nums font-bold">
              <span className="rounded-md bg-white border border-emerald-300 px-2 py-0.5 text-emerald-900">
                1지망 배정 {preferenceSatisfaction.firstChoiceRate}% ({preferenceSatisfaction.firstChoiceCount}명)
              </span>
              <span className="rounded-md bg-white border border-emerald-300 px-2 py-0.5 text-emerald-900">
                3지망 이내 {preferenceSatisfaction.top3ChoiceRate}% ({preferenceSatisfaction.top3ChoiceCount}명)
              </span>
            </div>
          </div>
        )}

        {/* Error / Violations */}
        {roleSolveError && (
          <div className="no-print rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-xs font-semibold text-red-800 flex items-center gap-2">
            <AlertOctagon className="h-4 w-4 shrink-0" />
            <span>{roleSolveError}</span>
          </div>
        )}

        {roleVerification.violations.length > 0 && (
          <div className="no-print rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-xs text-red-900 space-y-1">
            {roleVerification.violations.map((v, i) => (
              <p key={i} className="font-semibold">
                · {v.reason}
              </p>
            ))}
          </div>
        )}

        {/* Printable Role Grid */}
        <div className="print-board-wrapper rounded-2xl border border-[#DEDAD0] bg-white p-5 sm:p-6 shadow-xs space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EFECE4] pb-3">
            <div>
              <h2 className="text-base font-bold text-[#18221E]">
                {classNameLabel} 1인 1역할 배정표
              </h2>
              <p className="text-xs text-[#63736C]">
                학생 칩을 두 명 차례로 클릭하면 역할을 맞바꿀 수 있으며, 핀 아이콘으로 역할을 고정한 채 재배정할 수 있습니다.
              </p>
            </div>
            {selectedStudentId !== null && (
              <span className="no-print inline-flex items-center gap-1.5 rounded-full bg-[#1F4A3C] px-3 py-1 text-xs font-semibold text-white">
                <ArrowLeftRight className="h-3.5 w-3.5" />
                {selectedStudentId}번과 역할을 교환할 학생을 클릭하세요
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {roles.map((role) => {
              const members = membersByRole.get(role.id) ?? [];
              return (
                <div
                  key={role.id}
                  className="flex flex-col justify-between rounded-xl border border-[#E2DDD3] bg-[#FCFBF8] p-3.5"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span
                          className={`inline-block rounded border px-1.5 py-0.5 text-[10px] font-bold ${CATEGORY_STYLE[role.category]}`}
                        >
                          {role.category}
                        </span>
                        <h3 className="mt-1 text-sm font-bold text-[#18221E]">{role.name}</h3>
                      </div>
                      <span className="tabular-nums text-[11px] font-semibold text-[#63736C]">
                        {members.length}/{role.capacity}명
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] text-[#6B7B74] leading-snug">
                      {role.description}
                    </p>
                  </div>

                  <div className="mt-3 flex flex-wrap gap-1.5 pt-2.5 border-t border-[#EFECE4]">
                    {members.length === 0 ? (
                      <span className="text-[11px] text-[#98A49E]">배정 대기</span>
                    ) : (
                      members.map((anonId) => {
                        const entry = roster[anonId];
                        const label =
                          showNames && entry?.name?.trim()
                            ? `${anonId}번 ${entry.name.trim()}`
                            : `${anonId}번`;
                        const isSelected = selectedStudentId === anonId;
                        const isPinned = pinnedRoles[anonId] === role.id;
                        const isViolated = violatedStudentIds.has(anonId);

                        return (
                          <div
                            key={anonId}
                            className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-xs font-bold transition ${
                              isViolated
                                ? 'border-red-400 bg-red-50 text-red-900'
                                : isSelected
                                  ? 'border-[#1F4A3C] bg-[#1F4A3C] text-white'
                                  : isPinned
                                    ? 'border-amber-400 bg-amber-50 text-amber-950'
                                    : 'border-[#D4CFC3] bg-white text-[#18221E] hover:border-[#1F4A3C]'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => handleStudentClick(anonId)}
                              className="tabular-nums"
                            >
                              {label}
                            </button>
                            <button
                              type="button"
                              onClick={() => onTogglePinRole(anonId, role.id)}
                              title={isPinned ? '역할 고정 해제' : '이 학생을 현재 역할에 고정'}
                              aria-label={`${anonId}번 역할 고정 토글`}
                              className={`no-print rounded p-0.5 transition ${
                                isSelected
                                  ? 'text-emerald-100 hover:bg-white/20'
                                  : isPinned
                                    ? 'text-amber-700 hover:bg-amber-200/60'
                                    : 'text-[#8A9791] hover:text-[#1F4A3C]'
                              }`}
                            >
                              {isPinned ? (
                                <PinOff className="h-3 w-3" />
                              ) : (
                                <Pin className="h-3 w-3" />
                              )}
                            </button>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Bottom Export & Save Bar */}
        <div className="no-print flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#DEDAD0] bg-white px-4 py-3 shadow-xs">
          <button
            type="button"
            disabled={!hasAssignments}
            onClick={() => onConfirmHistory()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#1F4A3C] px-3.5 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-[#15352B] disabled:opacity-40"
          >
            <BookmarkCheck className="h-4 w-4" />
            <span>이번 달 역할 확정 저장</span>
          </button>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={!hasAssignments || exportingHwpx}
              onClick={handleDownloadHwpx}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#1F4A3C] bg-[#EBF3EF] px-3 py-2 text-xs font-bold text-[#16352B] transition hover:bg-[#DCECE4] disabled:opacity-40"
            >
              {exportingHwpx ? (
                <Download className="h-3.5 w-3.5 animate-bounce" />
              ) : (
                <FileText className="h-3.5 w-3.5" />
              )}
              <span>1인 1역할표 .hwpx</span>
            </button>

            <button
              type="button"
              disabled={!hasAssignments}
              onClick={() =>
                exportRolePng({
                  className: classNameLabel,
                  roles,
                  assignments: roleAssignments,
                  roster,
                  showNames,
                })
              }
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#D4CFC3] bg-[#FAF9F5] px-3 py-2 text-xs font-bold text-[#18221E] transition hover:bg-[#EFECE4] disabled:opacity-40"
            >
              <ImageIcon className="h-3.5 w-3.5" />
              <span>PNG 저장</span>
            </button>

            <button
              type="button"
              disabled={!hasAssignments}
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#D4CFC3] bg-[#FAF9F5] px-3 py-2 text-xs font-bold text-[#18221E] transition hover:bg-[#EFECE4] disabled:opacity-40"
            >
              <Printer className="h-3.5 w-3.5" />
              <span>A4 인쇄</span>
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
