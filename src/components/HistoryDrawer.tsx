import { CalendarClock, RotateCcw, Trash2, Users } from 'lucide-react';
import type { PreviousAssignmentRecord } from '../types/seating';
import { NativeDialog } from './NativeDialog';

interface HistoryDrawerProps {
  open: boolean;
  onClose: () => void;
  history: PreviousAssignmentRecord[];
  onRestore: (record: PreviousAssignmentRecord) => void;
  onDelete: (id: string) => void;
}

export function HistoryDrawer({
  open,
  onClose,
  history,
  onRestore,
  onDelete,
}: HistoryDrawerProps) {
  return (
    <NativeDialog
      open={open}
      onClose={onClose}
      drawer
      title="월별 확정 배치 히스토리"
      subtitle="최근 12개월 확정 이력이 저장되며 [이전 짝꿍·모둠원 중복 금지] 제약에 자동 반영됩니다."
    >
      {history.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-[#D8D3C8] bg-[#FAF9F5] px-5 py-12 text-center">
          <CalendarClock className="h-8 w-8 text-[#9AA6A0] mb-2.5" />
          <p className="text-sm font-bold text-[#18221E]">저장된 배치 이력이 없습니다</p>
          <p className="mt-1 text-xs text-[#63736C] leading-relaxed">
            자리 배정을 완료한 뒤 하단의 <strong>[이번 달 배치 확정 저장]</strong> 버튼을 누르면
            이력이 누적되어 다음 달 짝꿍 중복 방지에 자동 활용됩니다.
          </p>
        </div>
      ) : (
        <ul className="space-y-3">
          {history.map((rec, index) => (
            <li
              key={rec.id}
              className="rounded-xl border border-[#DFDBD2] bg-white p-3.5 shadow-xs space-y-2"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-bold text-[#18221E]">{rec.monthLabel}</span>
                    {index === 0 && (
                      <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                        최근 배치
                      </span>
                    )}
                  </div>
                  <p className="mt-0.5 text-[11px] text-[#63736C]">
                    {rec.className} · {new Date(rec.savedAt).toLocaleDateString('ko-KR')} 저장
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onDelete(rec.id)}
                  aria-label={`${rec.monthLabel} 삭제`}
                  className="rounded p-1 text-[#8A9791] transition hover:bg-red-50 hover:text-red-600"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#4E5E57]">
                <span className="inline-flex items-center gap-1 rounded bg-[#F5F3EE] px-2 py-0.5 font-medium tabular-nums">
                  <Users className="h-3 w-3" />
                  {rec.studentCount}명
                </span>
                <span className="rounded bg-[#F5F3EE] px-2 py-0.5 font-medium tabular-nums">
                  짝 기록 {rec.pairs.length}쌍
                </span>
                {Object.keys(rec.groups).length > 0 && (
                  <span className="rounded bg-[#F5F3EE] px-2 py-0.5 font-medium tabular-nums">
                    모둠 {Object.keys(rec.groups).length}개
                  </span>
                )}
              </div>

              {Object.keys(rec.assignments).length > 0 && (
                <div className="pt-1 flex justify-end">
                  <button
                    type="button"
                    onClick={() => {
                      onRestore(rec);
                      onClose();
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#D4CFC3] bg-[#F7F5F0] px-2.5 py-1 text-xs font-semibold text-[#1F4A3C] transition hover:bg-[#ECE8DD]"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>보드에 불러오기</span>
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </NativeDialog>
  );
}
