import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpToLine,
  Check,
  Compass,
  History,
  Link2,
  Loader2,
  Pencil,
  Plus,
  Scale,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  Unlink2,
  X,
} from 'lucide-react';
import type {
  ClassroomLayout,
  ConstraintType,
  LocalRosterMap,
  SeatZoneType,
  SeatingConstraint,
} from '../types/seating';
import { anonymizeRuleText } from '../services/privacy/localNameMapper';
import { ZONE_LABEL_KO } from '../services/gemini/localRuleParser';

interface ConstraintInputPanelProps {
  layout: ClassroomLayout;
  studentCount: number;
  roster: LocalRosterMap;
  constraints: SeatingConstraint[];
  ruleInputText: string;
  onChangeRuleInputText: (text: string) => void;
  isParsing: boolean;
  hasApiKey: boolean;
  onParseRules: (text: string) => Promise<unknown>;
  onAddConstraint: (constraint: SeatingConstraint) => void;
  onUpdateConstraint: (id: string, patch: Partial<Omit<SeatingConstraint, 'id'>>) => void;
  onRemoveConstraint: (id: string) => void;
  onTogglePriority: (id: string) => void;
  onToggleEnabled: (id: string) => void;
  onClearAll: () => void;
}

const CONSTRAINT_BADGE: Record<ConstraintType, { label: string; color: string }> = {
  PIN_ROWS: { label: '행 고정', color: 'bg-sky-50 text-sky-800 border-sky-200' },
  PIN_ZONE: { label: '구역 고정', color: 'bg-teal-50 text-teal-800 border-teal-200' },
  SEPARATE_PAIR: { label: '분리', color: 'bg-rose-50 text-rose-800 border-rose-200' },
  PAIR_TOGETHER: { label: '짝·모둠', color: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  NO_REPEAT_PARTNER: { label: '중복 금지', color: 'bg-amber-50 text-amber-800 border-amber-200' },
  BALANCE_GROUP: { label: '균형 배분', color: 'bg-violet-50 text-violet-800 border-violet-200' },
};

export function ConstraintInputPanel({
  layout,
  studentCount,
  roster,
  constraints,
  ruleInputText,
  onChangeRuleInputText,
  isParsing,
  hasApiKey,
  onParseRules,
  onAddConstraint,
  onUpdateConstraint,
  onRemoveConstraint,
  onTogglePriority,
  onToggleEnabled,
  onClearAll,
}: ConstraintInputPanelProps) {
  const [quickForm, setQuickForm] = useState<ConstraintType | null>(null);
  const [studentA, setStudentA] = useState('1');
  const [studentB, setStudentB] = useState('2');
  const [pinRowChoice, setPinRowChoice] = useState<'1' | '1-2' | 'last'>('1-2');
  const [pinZoneChoice, setPinZoneChoice] = useState<SeatZoneType>('WINDOW');
  const [balanceAttr, setBalanceAttr] = useState<'genderTag' | 'traitTag'>('genderTag');
  const [parseError, setParseError] = useState<string | null>(null);

  // Inline constraint edit state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTargetsStr, setEditTargetsStr] = useState('');
  const [editRowsStr, setEditRowsStr] = useState('');
  const [editZone, setEditZone] = useState<SeatZoneType>('WINDOW');

  const startInlineEdit = (c: SeatingConstraint) => {
    setEditingId(c.id);
    setEditTargetsStr(c.targets.join(', '));
    setEditRowsStr((c.params.rows ?? [1]).join(', '));
    setEditZone(c.params.zone ?? 'WINDOW');
  };

  const saveInlineEdit = (c: SeatingConstraint) => {
    const parsedTargets = editTargetsStr
      .split(/[\s,]+/)
      .map((s) => Number(s.replace(/\D/g, '')))
      .filter((n) => Number.isInteger(n) && n >= 1 && n <= studentCount);
    const uniqueTargets = [...new Set(parsedTargets)];

    if (c.type === 'PIN_ROWS') {
      const parsedRows = editRowsStr
        .split(/[\s,~-]+/)
        .map((s) => Number(s.replace(/\D/g, '')))
        .filter((n) => Number.isInteger(n) && n >= 1 && n <= layout.rows);
      const rows = parsedRows.length > 0 ? [...new Set(parsedRows)].sort((a, b) => a - b) : [1];
      const targets = uniqueTargets.length > 0 ? uniqueTargets : c.targets;
      const rowText = rows.length === 1 ? `${rows[0]}행` : `${rows.join('·')}행`;
      onUpdateConstraint(c.id, {
        targets,
        params: { ...c.params, rows },
        label: `${targets.map((n) => `${n}번`).join('·')} ${rowText} 고정`,
      });
    } else if (c.type === 'PIN_ZONE') {
      const targets = uniqueTargets.length > 0 ? uniqueTargets : c.targets;
      onUpdateConstraint(c.id, {
        targets,
        params: { ...c.params, zone: editZone },
        label: `${targets.map((n) => `${n}번`).join('·')} ${ZONE_LABEL_KO[editZone]} 배치`,
      });
    } else if (c.type === 'SEPARATE_PAIR' || c.type === 'PAIR_TOGETHER') {
      const targets = uniqueTargets.length >= 2 ? uniqueTargets : c.targets;
      onUpdateConstraint(c.id, {
        targets,
        label:
          c.type === 'SEPARATE_PAIR'
            ? `${targets.map((n) => `${n}번`).join('·')} 분리 (인접·같은 모둠 금지)`
            : `${targets[0]}번·${targets[1]}번 짝꿍/같은 모둠 배치`,
      });
    }
    setEditingId(null);
  };

  const anonPreview = useMemo(
    () => anonymizeRuleText(ruleInputText, roster),
    [ruleInputText, roster],
  );

  const handleParseClick = async () => {
    setParseError(null);
    if (!ruleInputText.trim()) return;
    if (anonPreview.blocked) {
      setParseError(anonPreview.blockReasons.join(' '));
      return;
    }
    try {
      await onParseRules(ruleInputText);
    } catch (err) {
      setParseError(err instanceof Error ? err.message : '조건 파싱 중 오류가 발생했습니다.');
    }
  };

  const handleQuickAddSubmit = () => {
    if (!quickForm) return;
    const id = `Q_${Date.now().toString(36)}`;
    const a = Math.max(1, Math.min(studentCount, Number(studentA) || 1));
    const b = Math.max(1, Math.min(studentCount, Number(studentB) || 2));

    if (quickForm === 'PIN_ROWS') {
      const rows =
        pinRowChoice === '1'
          ? [1]
          : pinRowChoice === '1-2'
            ? layout.rows >= 2
              ? [1, 2]
              : [1]
            : [layout.rows];
      const rowText = rows.length === 1 ? `${rows[0]}행` : `${rows[0]}~${rows[1]}행`;
      onAddConstraint({
        id,
        type: 'PIN_ROWS',
        priority: 'HARD',
        targets: [a],
        params: { rows },
        label: `${a}번 ${rowText} 고정`,
        enabled: true,
      });
    } else if (quickForm === 'PIN_ZONE') {
      onAddConstraint({
        id,
        type: 'PIN_ZONE',
        priority: 'HARD',
        targets: [a],
        params: { zone: pinZoneChoice },
        label: `${a}번 ${ZONE_LABEL_KO[pinZoneChoice]} 배치`,
        enabled: true,
      });
    } else if (quickForm === 'SEPARATE_PAIR') {
      if (a === b) return;
      onAddConstraint({
        id,
        type: 'SEPARATE_PAIR',
        priority: 'HARD',
        targets: [a, b],
        params: { minDistance: 1, includeDiagonal: true, sameGroupForbidden: true },
        label: `${a}번·${b}번 분리 (인접·대각선·같은 모둠 금지)`,
        enabled: true,
      });
    } else if (quickForm === 'PAIR_TOGETHER') {
      if (a === b) return;
      onAddConstraint({
        id,
        type: 'PAIR_TOGETHER',
        priority: 'HARD',
        targets: [a, b],
        params: {},
        label: `${a}번·${b}번 짝꿍/같은 모둠 배치`,
        enabled: true,
      });
    } else if (quickForm === 'NO_REPEAT_PARTNER') {
      onAddConstraint({
        id,
        type: 'NO_REPEAT_PARTNER',
        priority: 'HARD',
        targets: [],
        params: { lookbackMonths: 1 },
        label: '지난달 짝꿍·모둠원 중복 금지',
        enabled: true,
      });
    } else if (quickForm === 'BALANCE_GROUP') {
      onAddConstraint({
        id,
        type: 'BALANCE_GROUP',
        priority: 'SOFT',
        targets: [],
        params: { attribute: balanceAttr },
        label:
          balanceAttr === 'genderTag'
            ? '모둠·분단별 남녀 성비 균등 배치'
            : '모둠·분단별 리더/도우미 균등 배치',
        enabled: true,
      });
    }
    setQuickForm(null);
  };

  const hardCount = constraints.filter((c) => c.enabled && c.priority === 'HARD').length;
  const softCount = constraints.filter((c) => c.enabled && c.priority === 'SOFT').length;

  return (
    <section className="rounded-xl border border-[#DEDAD0] bg-white p-4 shadow-xs flex flex-col gap-3.5">
      <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-[#EFECE4]">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-[#1F4A3C]" />
          <h2 className="text-sm font-bold text-[#18221E]">생활지도 제약조건</h2>
        </div>
        <span className="tabular-nums text-[11px] font-semibold text-[#51625A]">
          필수 {hardCount} · 선호 {softCount}
        </span>
      </div>

      {/* Natural language rule textarea */}
      <div>
        <label htmlFor="nl-rule-input" className="block text-xs font-semibold text-[#4E5E57] mb-1.5">
          자연어로 조건 입력 (로컬 명단 이름 입력 시 자동 익명 번호 치환)
        </label>
        <textarea
          id="nl-rule-input"
          rows={3}
          value={ruleInputText}
          onChange={(e) => {
            onChangeRuleInputText(e.target.value);
            setParseError(null);
          }}
          placeholder="예: 3번, 11번 앞줄(1~2행) 고정&#10;5번과 14번 반드시 분리&#10;지난달 짝꿍 중복 금지, 성별 균형"
          className="w-full resize-none rounded-lg border border-[#D8D3C8] bg-[#FCFBF8] px-3 py-2 text-xs leading-relaxed text-[#18221E] placeholder:text-[#8E9B95] focus:border-[#1F4A3C] focus:bg-white"
        />

        {/* Real-time Zero-PII anonymization preview */}
        {ruleInputText.trim().length > 0 && (
          <div
            className={`mt-2 rounded-lg border px-2.5 py-2 text-[11px] leading-snug ${
              anonPreview.blocked
                ? 'border-red-300 bg-red-50 text-red-800'
                : anonPreview.replacements.length > 0
                  ? 'border-emerald-200 bg-emerald-50/70 text-emerald-900'
                  : 'border-[#E5E1D8] bg-[#F8F6F1] text-[#4E5E57]'
            }`}
          >
            <div className="flex items-start gap-1.5">
              {anonPreview.blocked ? (
                <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-red-600 mt-0.5" />
              ) : (
                <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-emerald-700 mt-0.5" />
              )}
              <div className="min-w-0 flex-1">
                {anonPreview.blocked ? (
                  <p className="font-semibold">{anonPreview.blockReasons[0]}</p>
                ) : (
                  <>
                    <span className="font-semibold">
                      {anonPreview.replacements.length > 0
                        ? `실명 ${anonPreview.replacements.length}건 자동 익명화됨 · 전송 예정 텍스트:`
                        : '실명 없음 확인 · 익명 전송 준비 완료:'}
                    </span>
                    <p className="mt-0.5 break-words text-[#2A3933] font-medium">
                      {anonPreview.anonymizedText}
                    </p>
                  </>
                )}
              </div>
            </div>
          </div>
        )}

        {parseError && (
          <p className="mt-1.5 flex items-center gap-1 text-xs font-medium text-red-600">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
            <span>{parseError}</span>
          </p>
        )}

        <div className="mt-2 flex items-center justify-between gap-2">
          <span className="text-[11px] text-[#6B7B74]">
            {hasApiKey ? 'Gemini 3.5 Flash-Lite 파싱 연결됨' : '로컬 규칙 파서 대기 (API 키 불필요)'}
          </span>
          <button
            type="button"
            disabled={isParsing || !ruleInputText.trim() || anonPreview.blocked}
            onClick={handleParseClick}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#1F4A3C] px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-[#16362C] disabled:opacity-45 disabled:cursor-not-allowed"
          >
            {isParsing ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Sparkles className="h-3.5 w-3.5" />
            )}
            <span>{isParsing ? '제약 추출 중...' : '조건 파싱 추가'}</span>
          </button>
        </div>
      </div>

      {/* Quick-add constraint chips */}
      <div className="border-t border-[#EFECE4] pt-3">
        <span className="block text-[11px] font-semibold text-[#63736C] mb-1.5">빠른 제약 직접 추가</span>
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => setQuickForm(quickForm === 'PIN_ROWS' ? null : 'PIN_ROWS')}
            className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition ${
              quickForm === 'PIN_ROWS'
                ? 'border-[#1F4A3C] bg-[#1F4A3C] text-white'
                : 'border-[#D8D3C8] bg-[#FAF9F5] text-[#2A3933] hover:bg-[#EFECE4]'
            }`}
          >
            <ArrowUpToLine className="h-3 w-3" />
            앞줄 고정
          </button>
          <button
            type="button"
            onClick={() => setQuickForm(quickForm === 'PIN_ZONE' ? null : 'PIN_ZONE')}
            className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition ${
              quickForm === 'PIN_ZONE'
                ? 'border-[#1F4A3C] bg-[#1F4A3C] text-white'
                : 'border-[#D8D3C8] bg-[#FAF9F5] text-[#2A3933] hover:bg-[#EFECE4]'
            }`}
          >
            <Compass className="h-3 w-3" />
            구역 고정
          </button>
          <button
            type="button"
            onClick={() => setQuickForm(quickForm === 'SEPARATE_PAIR' ? null : 'SEPARATE_PAIR')}
            className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition ${
              quickForm === 'SEPARATE_PAIR'
                ? 'border-[#1F4A3C] bg-[#1F4A3C] text-white'
                : 'border-[#D8D3C8] bg-[#FAF9F5] text-[#2A3933] hover:bg-[#EFECE4]'
            }`}
          >
            <Unlink2 className="h-3 w-3" />
            분리
          </button>
          <button
            type="button"
            onClick={() => setQuickForm(quickForm === 'PAIR_TOGETHER' ? null : 'PAIR_TOGETHER')}
            className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition ${
              quickForm === 'PAIR_TOGETHER'
                ? 'border-[#1F4A3C] bg-[#1F4A3C] text-white'
                : 'border-[#D8D3C8] bg-[#FAF9F5] text-[#2A3933] hover:bg-[#EFECE4]'
            }`}
          >
            <Link2 className="h-3 w-3" />
            짝꿍/모둠
          </button>
          <button
            type="button"
            onClick={() => {
              onAddConstraint({
                id: `Q_${Date.now().toString(36)}`,
                type: 'NO_REPEAT_PARTNER',
                priority: 'HARD',
                targets: [],
                params: { lookbackMonths: 1 },
                label: '지난달 짝꿍·모둠원 중복 금지',
                enabled: true,
              });
            }}
            className="inline-flex items-center gap-1 rounded-full border border-[#D8D3C8] bg-[#FAF9F5] px-2.5 py-1 text-[11px] font-semibold text-[#2A3933] transition hover:bg-[#EFECE4]"
          >
            <History className="h-3 w-3" />
            이전 짝꿍 제외
          </button>
          <button
            type="button"
            onClick={() => setQuickForm(quickForm === 'BALANCE_GROUP' ? null : 'BALANCE_GROUP')}
            className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition ${
              quickForm === 'BALANCE_GROUP'
                ? 'border-[#1F4A3C] bg-[#1F4A3C] text-white'
                : 'border-[#D8D3C8] bg-[#FAF9F5] text-[#2A3933] hover:bg-[#EFECE4]'
            }`}
          >
            <Scale className="h-3 w-3" />
            성별·역할 균형
          </button>
        </div>

        {/* Inline Mini Builder */}
        {quickForm && (
          <div className="mt-2.5 rounded-lg border border-[#D5D0C5] bg-[#F8F6F1] p-2.5 flex flex-wrap items-center gap-2 text-xs">
            {quickForm === 'PIN_ROWS' && (
              <>
                <input
                  type="number"
                  min={1}
                  max={studentCount}
                  value={studentA}
                  onChange={(e) => setStudentA(e.target.value)}
                  aria-label="학생 번호"
                  className="tabular-nums w-14 rounded border border-[#CFCAC0] bg-white px-2 py-1 text-center font-bold"
                />
                <span>번을</span>
                <select
                  value={pinRowChoice}
                  onChange={(e) => setPinRowChoice(e.target.value as '1' | '1-2' | 'last')}
                  className="rounded border border-[#CFCAC0] bg-white px-2 py-1 font-medium"
                >
                  <option value="1">1행(맨 앞줄)</option>
                  <option value="1-2">1~2행(앞쪽)</option>
                  <option value="last">{layout.rows}행(맨 뒷줄)</option>
                </select>
                <span>고정</span>
              </>
            )}

            {quickForm === 'PIN_ZONE' && (
              <>
                <input
                  type="number"
                  min={1}
                  max={studentCount}
                  value={studentA}
                  onChange={(e) => setStudentA(e.target.value)}
                  aria-label="구역 고정 학생 번호"
                  className="tabular-nums w-14 rounded border border-[#CFCAC0] bg-white px-2 py-1 text-center font-bold"
                />
                <span>번을</span>
                <select
                  value={pinZoneChoice}
                  onChange={(e) => setPinZoneChoice(e.target.value as SeatZoneType)}
                  aria-label="교실 구역 선택"
                  className="rounded border border-[#CFCAC0] bg-white px-2 py-1 font-medium"
                >
                  {(Object.keys(ZONE_LABEL_KO) as SeatZoneType[]).map((z) => (
                    <option key={z} value={z}>
                      {ZONE_LABEL_KO[z]}
                    </option>
                  ))}
                </select>
                <span>배치</span>
              </>
            )}

            {(quickForm === 'SEPARATE_PAIR' || quickForm === 'PAIR_TOGETHER') && (
              <>
                <input
                  type="number"
                  min={1}
                  max={studentCount}
                  value={studentA}
                  onChange={(e) => setStudentA(e.target.value)}
                  aria-label="첫 번째 학생 번호"
                  className="tabular-nums w-14 rounded border border-[#CFCAC0] bg-white px-2 py-1 text-center font-bold"
                />
                <span>번과</span>
                <input
                  type="number"
                  min={1}
                  max={studentCount}
                  value={studentB}
                  onChange={(e) => setStudentB(e.target.value)}
                  aria-label="두 번째 학생 번호"
                  className="tabular-nums w-14 rounded border border-[#CFCAC0] bg-white px-2 py-1 text-center font-bold"
                />
                <span>번 {quickForm === 'SEPARATE_PAIR' ? '분리' : '짝꿍/같은 모둠'}</span>
              </>
            )}

            {quickForm === 'BALANCE_GROUP' && (
              <>
                <select
                  value={balanceAttr}
                  onChange={(e) => setBalanceAttr(e.target.value as 'genderTag' | 'traitTag')}
                  className="rounded border border-[#CFCAC0] bg-white px-2 py-1 font-medium"
                >
                  <option value="genderTag">남녀 성비 균형</option>
                  <option value="traitTag">리더/도우미 균형</option>
                </select>
                <span>추가</span>
              </>
            )}

            <button
              type="button"
              onClick={handleQuickAddSubmit}
              className="ml-auto inline-flex items-center gap-1 rounded-md bg-[#1F4A3C] px-2.5 py-1 text-xs font-semibold text-white hover:bg-[#16362C]"
            >
              <Plus className="h-3.5 w-3.5" />
              추가
            </button>
          </div>
        )}
      </div>

      {/* Structured Constraint List */}
      <div className="border-t border-[#EFECE4] pt-3">
        <div className="flex items-center justify-between mb-2">
          <span className="text-xs font-bold text-[#18221E]">
            적용된 제약 목록 ({constraints.length})
          </span>
          {constraints.length > 0 && (
            <button
              type="button"
              onClick={onClearAll}
              className="text-[11px] font-medium text-[#7A8781] hover:text-red-600 transition"
            >
              전체 비우기
            </button>
          )}
        </div>

        {constraints.length === 0 ? (
          <div className="rounded-lg border border-dashed border-[#D8D3C8] bg-[#FAF9F5] px-3 py-4 text-center text-xs text-[#6B7B74]">
            등록된 제약이 없습니다. 위에서 자연어로 입력하거나 빠른 추가 칩을 눌러 조건을 등록하세요.
          </div>
        ) : (
          <ul className="space-y-1.5 max-h-60 overflow-y-auto pr-0.5">
            {constraints.map((c) => {
              const badge = CONSTRAINT_BADGE[c.type];
              const isEditing = editingId === c.id;
              const isEditable =
                c.type === 'PIN_ROWS' ||
                c.type === 'PIN_ZONE' ||
                c.type === 'SEPARATE_PAIR' ||
                c.type === 'PAIR_TOGETHER';

              if (isEditing) {
                return (
                  <li
                    key={c.id}
                    className="rounded-lg border border-[#1F4A3C] bg-[#F4F8F6] p-2.5 text-xs space-y-2"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`rounded border px-1.5 py-0.5 text-[10px] font-bold ${badge.color}`}>
                        {badge.label} 수정
                      </span>
                      <input
                        type="text"
                        value={editTargetsStr}
                        onChange={(e) => setEditTargetsStr(e.target.value)}
                        aria-label="대상 학생 번호 수정"
                        placeholder="예: 3, 11"
                        className="w-24 rounded border border-[#CFCAC0] bg-white px-2 py-1 text-xs font-bold tabular-nums"
                      />
                      {c.type === 'PIN_ROWS' && (
                        <input
                          type="text"
                          value={editRowsStr}
                          onChange={(e) => setEditRowsStr(e.target.value)}
                          aria-label="허용 행 수정"
                          placeholder="행 예: 1, 2"
                          className="w-20 rounded border border-[#CFCAC0] bg-white px-2 py-1 text-xs font-bold tabular-nums"
                        />
                      )}
                      {c.type === 'PIN_ZONE' && (
                        <select
                          value={editZone}
                          onChange={(e) => setEditZone(e.target.value as SeatZoneType)}
                          aria-label="허용 구역 수정"
                          className="rounded border border-[#CFCAC0] bg-white px-2 py-1 text-xs font-medium"
                        >
                          {(Object.keys(ZONE_LABEL_KO) as SeatZoneType[]).map((z) => (
                            <option key={z} value={z}>
                              {ZONE_LABEL_KO[z]}
                            </option>
                          ))}
                        </select>
                      )}
                      <div className="ml-auto flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => saveInlineEdit(c)}
                          aria-label="제약 수정 저장"
                          className="rounded bg-[#1F4A3C] p-1 text-white hover:bg-[#15352B]"
                        >
                          <Check className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingId(null)}
                          aria-label="제약 수정 취소"
                          className="rounded border border-[#CFCAC0] bg-white p-1 text-[#5B6B64]"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  </li>
                );
              }

              return (
                <li
                  key={c.id}
                  className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-2 text-xs transition ${
                    c.enabled
                      ? 'border-[#E2DDD3] bg-[#FCFBF8]'
                      : 'border-[#ECE9E1] bg-[#F5F3EE] opacity-55'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={c.enabled}
                    onChange={() => onToggleEnabled(c.id)}
                    aria-label={`${c.label} 활성화`}
                    className="h-3.5 w-3.5 rounded accent-[#1F4A3C]"
                  />

                  <span
                    className={`shrink-0 rounded border px-1.5 py-0.5 text-[10px] font-bold ${badge.color}`}
                  >
                    {badge.label}
                  </span>

                  <span className="min-w-0 flex-1 truncate font-medium text-[#1C2824]" title={c.label}>
                    {c.label}
                  </span>

                  <button
                    type="button"
                    onClick={() => onTogglePriority(c.id)}
                    title="클릭하여 필수(HARD) ↔ 선호(SOFT) 전환"
                    className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-bold transition ${
                      c.priority === 'HARD'
                        ? 'bg-[#18221E] text-white hover:bg-[#31423B]'
                        : 'bg-amber-100 text-amber-900 hover:bg-amber-200'
                    }`}
                  >
                    {c.priority === 'HARD' ? '필수' : '선호'}
                  </button>

                  {isEditable && (
                    <button
                      type="button"
                      onClick={() => startInlineEdit(c)}
                      aria-label={`${c.label} 수정`}
                      title="인라인 수정"
                      className="shrink-0 rounded p-1 text-[#8A9791] transition hover:bg-[#EAE6DC] hover:text-[#18221E]"
                    >
                      <Pencil className="h-3 w-3" />
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => onRemoveConstraint(c.id)}
                    aria-label={`${c.label} 삭제`}
                    className="shrink-0 rounded p-1 text-[#8A9791] transition hover:bg-red-50 hover:text-red-600"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
