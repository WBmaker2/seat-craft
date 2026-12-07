import { useState } from 'react';
import { Lock, Upload, Trash2, Check } from 'lucide-react';
import type { LocalRosterMap, LocalStudentEntry } from '../types/seating';
import { NativeDialog } from './NativeDialog';

interface LocalRosterModalProps {
  open: boolean;
  onClose: () => void;
  studentCount: number;
  roster: LocalRosterMap;
  onSaveRoster: (next: LocalRosterMap) => void;
}

export function LocalRosterModal({
  open,
  onClose,
  studentCount,
  roster,
  onSaveRoster,
}: LocalRosterModalProps) {
  const [draft, setDraft] = useState<LocalRosterMap>(roster);
  const [bulkText, setBulkText] = useState('');
  const [showBulk, setShowBulk] = useState(false);

  // Sync draft when modal opens via key or fresh initialization
  const getEntry = (anonId: number): LocalStudentEntry =>
    draft[anonId] ?? roster[anonId] ?? { anonId, name: '', genderTag: '', traitTag: '' };

  const updateEntry = (anonId: number, patch: Partial<LocalStudentEntry>) => {
    setDraft((prev) => ({
      ...prev,
      [anonId]: {
        ...getEntry(anonId),
        ...patch,
      },
    }));
  };

  const applyBulkPaste = () => {
    const lines = bulkText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    const next: LocalRosterMap = { ...roster, ...draft };

    lines.forEach((line, idx) => {
      // Accepts "1 김하늘 남 리더" or just "김하늘" per line
      const numPrefix = line.match(/^(\d{1,2})\s*[.,\t]?\s+(.+)$/);
      const anonId = numPrefix ? Number(numPrefix[1]) : idx + 1;
      if (anonId < 1 || anonId > 40) return;

      const rest = numPrefix ? numPrefix[2] : line;
      const parts = rest.split(/[\t,\s]+/).filter(Boolean);
      const name = parts[0] ?? '';
      const genderToken = parts.find((p) => /^(남|여|M|F)$/i.test(p));
      const traitToken = parts.find((p) => /^(리더|도우미|leader|helper)$/i.test(p));

      next[anonId] = {
        anonId,
        name,
        genderTag:
          genderToken === '남' || genderToken?.toUpperCase() === 'M'
            ? 'M'
            : genderToken === '여' || genderToken?.toUpperCase() === 'F'
              ? 'F'
              : next[anonId]?.genderTag ?? '',
        traitTag:
          traitToken === '리더' || traitToken?.toLowerCase() === 'leader'
            ? 'leader'
            : traitToken === '도우미' || traitToken?.toLowerCase() === 'helper'
              ? 'helper'
              : next[anonId]?.traitTag ?? '',
      };
    });

    setDraft(next);
    setBulkText('');
    setShowBulk(false);
  };

  const handleConfirm = () => {
    onSaveRoster({ ...roster, ...draft });
    onClose();
  };

  const handleClearNames = () => {
    const cleared: LocalRosterMap = {};
    for (let i = 1; i <= studentCount; i++) {
      cleared[i] = { anonId: i, name: '', genderTag: '', traitTag: '' };
    }
    setDraft(cleared);
  };

  return (
    <NativeDialog
      open={open}
      onClose={onClose}
      title="로컬 학생 명단 매핑 (브라우저 전용)"
      subtitle="학생 실명은 이 기기의 브라우저(localStorage)에만 보관되며 외부 AI 서버로 단 1글자도 전송되지 않습니다."
    >
      <div className="space-y-4">
        <div className="flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50/70 p-3 text-xs text-emerald-950">
          <Lock className="h-4 w-4 shrink-0 text-emerald-700 mt-0.5" />
          <div>
            <p className="font-bold">Zero-PII 개인정보 원천 보호 구조</p>
            <p className="mt-0.5 text-emerald-800 leading-relaxed">
              자연어 입력창에 등록된 실명을 적더라도 전송 직전 자동으로 익명 번호(예: 5번)로 치환되며,
              실명은 오직 화면 표시와 교실 게시용 .hwpx / PNG / 인쇄 출력 시에만 결합됩니다.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setShowBulk((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#D4CFC3] bg-[#F7F5F0] px-3 py-1.5 text-xs font-semibold text-[#18221E] hover:bg-[#ECE8DD]"
          >
            <Upload className="h-3.5 w-3.5" />
            <span>{showBulk ? '일괄 붙여넣기 닫기' : '엑셀·줄바꿈 일괄 붙여넣기'}</span>
          </button>

          <button
            type="button"
            onClick={handleClearNames}
            className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium text-[#6B7B74] hover:bg-red-50 hover:text-red-600"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>명단 초기화</span>
          </button>
        </div>

        {showBulk && (
          <div className="rounded-xl border border-[#DEDAD0] bg-[#FAF8F4] p-3 space-y-2">
            <p className="text-xs text-[#4E5E57]">
              한 줄에 한 명씩 붙여넣으세요. 예: <code className="font-mono">1 김하늘 남 리더</code> 또는 이름만 순서대로 입력
            </p>
            <textarea
              rows={5}
              value={bulkText}
              onChange={(e) => setBulkText(e.target.value)}
              placeholder={`1 김하늘 여\n2 이도윤 남 리더\n3 박서연 여`}
              className="w-full rounded-lg border border-[#D4CFC3] bg-white p-2.5 text-xs"
            />
            <div className="flex justify-end">
              <button
                type="button"
                onClick={applyBulkPaste}
                className="rounded-lg bg-[#1F4A3C] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#16362C]"
              >
                붙여넣기 적용
              </button>
            </div>
          </div>
        )}

        <div className="overflow-hidden rounded-xl border border-[#E2DDD3]">
          <table className="w-full border-collapse text-xs">
            <thead>
              <tr className="bg-[#F4F1EA] text-left text-[#4E5E57]">
                <th className="w-16 px-3 py-2 font-bold">번호</th>
                <th className="px-3 py-2 font-bold">로컬 실명 (미전송)</th>
                <th className="w-24 px-3 py-2 font-bold">성별 태그</th>
                <th className="w-28 px-3 py-2 font-bold">역할/성향</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EFECE4] bg-white">
              {Array.from({ length: studentCount }, (_, i) => i + 1).map((anonId) => {
                const entry = getEntry(anonId);
                return (
                  <tr key={anonId} className="hover:bg-[#FAF9F5]">
                    <td className="tabular-nums px-3 py-1.5 font-bold text-[#1F4A3C]">
                      {anonId}번
                    </td>
                    <td className="px-3 py-1.5">
                      <input
                        type="text"
                        value={entry.name}
                        onChange={(e) => updateEntry(anonId, { name: e.target.value })}
                        placeholder="선택 입력"
                        className="w-full rounded border border-[#E2DDD3] bg-[#FCFBF8] px-2 py-1 text-xs text-[#18221E] focus:border-[#1F4A3C] focus:bg-white"
                      />
                    </td>
                    <td className="px-3 py-1.5">
                      <select
                        value={entry.genderTag ?? ''}
                        onChange={(e) =>
                          updateEntry(anonId, {
                            genderTag: e.target.value as 'M' | 'F' | '',
                          })
                        }
                        className="w-full rounded border border-[#E2DDD3] bg-[#FCFBF8] px-1.5 py-1 text-xs"
                      >
                        <option value="">미지정</option>
                        <option value="M">남 (M)</option>
                        <option value="F">여 (F)</option>
                      </select>
                    </td>
                    <td className="px-3 py-1.5">
                      <select
                        value={entry.traitTag ?? ''}
                        onChange={(e) =>
                          updateEntry(anonId, {
                            traitTag: e.target.value as 'leader' | 'helper' | '',
                          })
                        }
                        className="w-full rounded border border-[#E2DDD3] bg-[#FCFBF8] px-1.5 py-1 text-xs"
                      >
                        <option value="">일반</option>
                        <option value="leader">리더</option>
                        <option value="helper">학습 도우미</option>
                      </select>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="flex justify-end gap-2 pt-2 border-t border-[#EFECE4]">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-[#D4CFC3] bg-white px-4 py-2 text-xs font-semibold text-[#4E5E57] hover:bg-[#F7F5F0]"
          >
            취소
          </button>
          <button
            type="button"
            onClick={handleConfirm}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#1F4A3C] px-4 py-2 text-xs font-semibold text-white hover:bg-[#16362C]"
          >
            <Check className="h-3.5 w-3.5" />
            <span>브라우저 로컬 저장</span>
          </button>
        </div>
      </div>
    </NativeDialog>
  );
}
