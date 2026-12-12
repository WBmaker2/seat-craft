import {
  GraduationCap,
  Grid2X2,
  LayoutGrid,
  SquareDashedMousePointer,
  Users,
  ShieldCheck,
} from 'lucide-react';
import type {
  ClassroomLayout,
  LayoutMode,
  LocalRosterMap,
  SchoolLevelPreset,
} from '../types/seating';

interface LayoutEditorPanelProps {
  layout: ClassroomLayout;
  studentCount: number;
  activeStudentCount: number;
  absentCount: number;
  activeSeatCount: number;
  roster: LocalRosterMap;
  editSeatsMode: boolean;
  onToggleEditSeatsMode: () => void;
  onChangeMode: (mode: LayoutMode, groupSize?: 4 | 6) => void;
  onApplySchoolPreset: (preset: SchoolLevelPreset) => void;
  onChangeStudentCount: (count: number) => void;
  onChangeGridDimensions: (rows: number, cols: number) => void;
  onChangeClassName: (name: string) => void;
  onOpenRosterModal: () => void;
}

const PRESET_OPTIONS: Array<{
  key: string;
  label: string;
  sub: string;
  mode: LayoutMode;
  groupSize?: 4 | 6;
}> = [
  { key: 'PAIR', label: '분단형 (2인짝)', sub: '기본 교실 짝 배치', mode: 'PAIR_COLUMNS' },
  { key: 'G4', label: '4인 모둠형', sub: '협동학습 2×2 모둠', mode: 'GROUPS', groupSize: 4 },
  { key: 'G6', label: '6인 모둠형', sub: '프로젝트 2×3 모둠', mode: 'GROUPS', groupSize: 6 },
  { key: 'U', label: 'ㄷ자 토론형', sub: '중앙 개방 토의 배치', mode: 'U_SHAPE' },
  { key: 'EXAM', label: '시험 대형 (1인)', sub: '중·고등 단독 책상·전열 통로', mode: 'EXAM' },
  { key: 'CUSTOM', label: '직접 설계 (CUSTOM)', sub: '통로·모둠·빈자리 자유 편집', mode: 'CUSTOM' },
];

export function LayoutEditorPanel({
  layout,
  studentCount,
  activeStudentCount,
  absentCount,
  activeSeatCount,
  roster,
  editSeatsMode,
  onToggleEditSeatsMode,
  onChangeMode,
  onApplySchoolPreset,
  onChangeStudentCount,
  onChangeGridDimensions,
  onChangeClassName,
  onOpenRosterModal,
}: LayoutEditorPanelProps) {
  const registeredNameCount = Object.values(roster).filter(
    (entry) => entry.anonId <= studentCount && !entry.absent && entry.name.trim().length > 0,
  ).length;

  const seatShortage = activeSeatCount < activeStudentCount;

  return (
    <section className="rounded-xl border border-[#DEDAD0] bg-white p-4 shadow-xs">
      <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#EFECE4]">
        <div className="flex items-center gap-2">
          <LayoutGrid className="h-4 w-4 text-[#1F4A3C]" />
          <h2 className="text-sm font-bold text-[#18221E]">학급 및 교실 레이아웃</h2>
        </div>
        <button
          type="button"
          onClick={onOpenRosterModal}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[#D4CFC3] bg-[#F7F5F0] px-2.5 py-1 text-xs font-semibold text-[#1F4A3C] transition hover:bg-[#ECE8DD]"
        >
          <ShieldCheck className="h-3.5 w-3.5" />
          <span>로컬 명단</span>
          <span className="tabular-nums rounded bg-[#1F4A3C]/10 px-1.5 py-0.5 text-[11px]">
            {registeredNameCount}/{activeStudentCount}
            {absentCount > 0 ? ` · 결번${absentCount}` : ''}
          </span>
        </button>
      </div>

      <div className="mt-3.5 space-y-3.5">
        {/* Class Name & Student Count */}
        <div className="grid grid-cols-2 gap-3">
          <label className="block">
            <span className="block text-xs font-semibold text-[#4E5E57] mb-1">학급명</span>
            <input
              type="text"
              value={layout.className}
              onChange={(e) => onChangeClassName(e.target.value)}
              placeholder="예: 5학년 3반"
              className="w-full rounded-lg border border-[#D8D3C8] bg-[#FCFBF8] px-2.5 py-1.5 text-sm font-medium text-[#18221E] transition focus:border-[#1F4A3C] focus:bg-white"
            />
          </label>

          <label className="block">
            <span className="flex items-center justify-between text-xs font-semibold text-[#4E5E57] mb-1">
              <span>학급 인원</span>
              <span className="tabular-nums text-[11px] font-medium text-[#6B7B74]">
                활성 좌석 {activeSeatCount}석
              </span>
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => onChangeStudentCount(studentCount - 1)}
                disabled={studentCount <= 4}
                aria-label="인원 감소"
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#D8D3C8] bg-[#F7F5F0] text-sm font-bold text-[#18221E] transition hover:bg-[#ECE8DD] disabled:opacity-40"
              >
                -
              </button>
              <input
                type="number"
                min={4}
                max={40}
                value={studentCount}
                onChange={(e) => onChangeStudentCount(Number(e.target.value) || 4)}
                className="tabular-nums w-full rounded-lg border border-[#D8D3C8] bg-[#FCFBF8] px-2 py-1 text-center text-sm font-bold text-[#18221E]"
              />
              <button
                type="button"
                onClick={() => onChangeStudentCount(studentCount + 1)}
                disabled={studentCount >= 40}
                aria-label="인원 증가"
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#D8D3C8] bg-[#F7F5F0] text-sm font-bold text-[#18221E] transition hover:bg-[#ECE8DD] disabled:opacity-40"
              >
                +
              </button>
            </div>
          </label>
        </div>

        {seatShortage && (
          <p className="rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-xs font-medium text-red-700">
            활성 좌석({activeSeatCount}석)이 재적 학생 수({activeStudentCount}명)보다 부족합니다. 행/열을 늘리거나 빈자리를 활성화해 주세요.
          </p>
        )}

        {/* School-level quick presets */}
        <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-[#EAE6DC] bg-[#FAF8F4] px-2.5 py-2 text-[11px]">
          <GraduationCap className="h-3.5 w-3.5 shrink-0 text-[#1F4A3C]" />
          <span className="font-bold text-[#4E5E57]">학교급 퀵:</span>
          {(
            [
              { id: 'ELEMENTARY_LOWER', label: '초등 저학년(짝)' },
              { id: 'ELEMENTARY_UPPER', label: '초등 고학년(모둠)' },
              { id: 'MIDDLE_HIGH_EXAM', label: '중·고등(시험대형)' },
            ] as const
          ).map((sp) => (
            <button
              key={sp.id}
              type="button"
              onClick={() => onApplySchoolPreset(sp.id)}
              className="rounded border border-[#D4CFC3] bg-white px-2 py-0.5 font-semibold text-[#18221E] transition hover:border-[#1F4A3C] hover:bg-[#EBF3EF]"
            >
              {sp.label}
            </button>
          ))}
        </div>

        {/* Layout Mode Presets */}
        <div>
          <span className="block text-xs font-semibold text-[#4E5E57] mb-1.5">배치 형태 프리셋</span>
          <div className="grid grid-cols-2 gap-2">
            {PRESET_OPTIONS.map((opt) => {
              const isSelected =
                layout.mode === opt.mode &&
                (opt.mode !== 'GROUPS' || (layout.groupSize ?? 4) === opt.groupSize);
              return (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => onChangeMode(opt.mode, opt.groupSize)}
                  className={`rounded-lg border px-2.5 py-2 text-left transition ${
                    isSelected
                      ? 'border-[#1F4A3C] bg-[#1F4A3C] text-white shadow-xs'
                      : 'border-[#DDD8CE] bg-[#FAF9F5] text-[#18221E] hover:border-[#B8B1A3] hover:bg-[#F3F0E8]'
                  }`}
                >
                  <div className="text-xs font-bold leading-tight">{opt.label}</div>
                  <div
                    className={`mt-0.5 text-[11px] ${
                      isSelected ? 'text-emerald-100/90' : 'text-[#63736C]'
                    }`}
                  >
                    {opt.sub}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Fine-tune rows/cols & Empty seat toggle */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-[#EFECE4]">
          <div className="flex items-center gap-2 text-xs text-[#4E5E57]">
            <Grid2X2 className="h-3.5 w-3.5 text-[#63736C]" />
            <label className="flex items-center gap-1">
              <span>행</span>
              <select
                value={layout.rows}
                onChange={(e) => onChangeGridDimensions(Number(e.target.value), layout.cols)}
                className="tabular-nums rounded border border-[#D8D3C8] bg-[#FCFBF8] px-1.5 py-0.5 text-xs font-semibold text-[#18221E]"
              >
                {[2, 3, 4, 5, 6, 7, 8].map((n) => (
                  <option key={n} value={n}>
                    {n}행
                  </option>
                ))}
              </select>
            </label>
            <span className="text-[#B8B1A3]">×</span>
            <label className="flex items-center gap-1">
              <span>열</span>
              <select
                value={layout.cols}
                onChange={(e) => onChangeGridDimensions(layout.rows, Number(e.target.value))}
                className="tabular-nums rounded border border-[#D8D3C8] bg-[#FCFBF8] px-1.5 py-0.5 text-xs font-semibold text-[#18221E]"
              >
                {[2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => (
                  <option key={n} value={n}>
                    {n}열
                  </option>
                ))}
              </select>
            </label>
          </div>

          <button
            type="button"
            onClick={onToggleEditSeatsMode}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${
              editSeatsMode
                ? 'border-amber-600 bg-amber-50 text-amber-800'
                : 'border-[#D8D3C8] bg-white text-[#4E5E57] hover:bg-[#F7F5F0]'
            }`}
          >
            <SquareDashedMousePointer className="h-3.5 w-3.5" />
            <span>{editSeatsMode ? '레이아웃 편집 중' : '좌석·통로·모둠 편집'}</span>
          </button>
        </div>

        <p className="flex items-center gap-1.5 text-[11px] text-[#63736C]">
          <Users className="h-3.5 w-3.5 shrink-0 text-[#1F4A3C]" />
          <span>학생 실명은 브라우저에만 저장되며 AI 요청에는 익명 번호(1~{studentCount}번)만 전송됩니다.</span>
        </p>
      </div>
    </section>
  );
}
