import { useRef, useState } from 'react';
import { Check, FileSpreadsheet, Lock, Trash2, Upload, UserX } from 'lucide-react';
import type { LocalRosterMap, LocalStudentEntry, SeatZonePreference } from '../types/seating';
import { NativeDialog } from './NativeDialog';

interface LocalRosterModalProps {
  open: boolean;
  onClose: () => void;
  studentCount: number;
  roster: LocalRosterMap;
  onSaveRoster: (next: LocalRosterMap) => void;
}

const ZONE_PREF_OPTIONS: Array<{ value: SeatZonePreference; label: string }> = [
  { value: '', label: '미지정' },
  { value: 'FRONT', label: '앞줄 희망' },
  { value: 'MIDDLE', label: '중간줄' },
  { value: 'BACK', label: '뒷줄 희망' },
  { value: 'WINDOW', label: '창가쪽' },
  { value: 'CENTER', label: '중앙열' },
  { value: 'AISLE', label: '복도쪽' },
];

const PREF_KO_MAP: Record<string, SeatZonePreference> = {
  앞줄: 'FRONT',
  앞: 'FRONT',
  중간: 'MIDDLE',
  뒷줄: 'BACK',
  뒤: 'BACK',
  창가: 'WINDOW',
  중앙: 'CENTER',
  복도: 'AISLE',
};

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
  const [importNote, setImportNote] = useState<string | null>(null);
  const csvInputRef = useRef<HTMLInputElement>(null);

  const getEntry = (anonId: number): LocalStudentEntry =>
    draft[anonId] ??
    roster[anonId] ?? {
      anonId,
      name: '',
      genderTag: '',
      traitTag: '',
      absent: false,
      preferredZone: '',
    };

  const updateEntry = (anonId: number, patch: Partial<LocalStudentEntry>) => {
    setDraft((prev) => ({
      ...prev,
      [anonId]: {
        ...getEntry(anonId),
        ...patch,
      },
    }));
  };

  const parseBulkLines = (raw: string, markGapsAsAbsent = false) => {
    const lines = raw
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    const next: LocalRosterMap = { ...roster, ...draft };
    const seenIds = new Set<number>();
    let maxParsedId = 0;

    lines.forEach((line, idx) => {
      // Skip common NEIS/Excel header lines
      if (idx === 0 && /(?:번호|출석번호|성명|이름)/.test(line) && !/^\d+/.test(line)) {
        return;
      }

      const numPrefix = line.match(/^"?(\d{1,2})"?\s*[.,\t]?\s+(.+)$/) || line.match(/^"?(\d{1,2})"?\s*,\s*(.+)$/);
      const anonId = numPrefix ? Number(numPrefix[1]) : idx + 1;
      if (anonId < 1 || anonId > 40) return;

      seenIds.add(anonId);
      if (anonId > maxParsedId) maxParsedId = anonId;

      const rest = numPrefix ? numPrefix[2] : line;
      const parts = rest
        .split(/[\t,]+|\s+/)
        .map((p) => p.replace(/^"|"$/g, '').trim())
        .filter(Boolean);

      const isAbsent = parts.some((p) => /^(결번|전출|면제|유예|absent)$/i.test(p));
      const genderToken = parts.find((p) => /^(남|여|남자|여자|M|F)$/i.test(p));
      const traitToken = parts.find((p) => /^(리더|도우미|leader|helper)$/i.test(p));
      const prefToken = parts.find((p) => p in PREF_KO_MAP);

      const nameCandidate =
        parts.find(
          (p) =>
            p !== genderToken &&
            p !== traitToken &&
            p !== prefToken &&
            !/^(결번|전출|면제|유예|absent)$/i.test(p),
        ) ?? '';

      next[anonId] = {
        anonId,
        name: isAbsent ? '' : nameCandidate,
        absent: isAbsent,
        genderTag:
          genderToken?.startsWith('남') || genderToken?.toUpperCase() === 'M'
            ? 'M'
            : genderToken?.startsWith('여') || genderToken?.toUpperCase() === 'F'
              ? 'F'
              : next[anonId]?.genderTag ?? '',
        traitTag:
          traitToken === '리더' || traitToken?.toLowerCase() === 'leader'
            ? 'leader'
            : traitToken === '도우미' || traitToken?.toLowerCase() === 'helper'
              ? 'helper'
              : next[anonId]?.traitTag ?? '',
        preferredZone: prefToken ? PREF_KO_MAP[prefToken] : next[anonId]?.preferredZone ?? '',
      };
    });

    // If numbered NEIS CSV has gaps (e.g., #7 transferred out), mark missing numbers <= maxParsedId as absent
    let autoAbsentCount = 0;
    if (markGapsAsAbsent && seenIds.size >= 3 && maxParsedId <= studentCount) {
      for (let id = 1; id <= maxParsedId; id++) {
        if (!seenIds.has(id)) {
          next[id] = {
            ...(next[id] ?? { anonId: id, name: '', genderTag: '', traitTag: '' }),
            absent: true,
          };
          autoAbsentCount++;
        }
      }
    }

    setDraft(next);
    setImportNote(
      autoAbsentCount > 0
        ? `${seenIds.size}명 명단 반영 완료 (비어 있는 번호 ${autoAbsentCount}건 자동 결번 처리됨)`
        : `${seenIds.size}명 명단 반영 완료`,
    );
  };

  const applyBulkPaste = () => {
    parseBulkLines(bulkText, true);
    setBulkText('');
    setShowBulk(false);
  };

  const handleCsvUpload = async (file: File | undefined) => {
    if (!file) return;
    const text = await file.text();
    parseBulkLines(text, true);
  };

  const handleConfirm = () => {
    onSaveRoster({ ...roster, ...draft });
    onClose();
  };

  const handleClearNames = () => {
    const cleared: LocalRosterMap = {};
    for (let i = 1; i <= studentCount; i++) {
      cleared[i] = { anonId: i, name: '', genderTag: '', traitTag: '', absent: false, preferredZone: '' };
    }
    setDraft(cleared);
    setImportNote(null);
  };

  const absentCount = Array.from({ length: studentCount }, (_, i) => i + 1).filter(
    (id) => getEntry(id).absent,
  ).length;

  return (
    <NativeDialog
      open={open}
      onClose={onClose}
      title="로컬 학생 명단 · 결번 · 희망 구역 (브라우저 전용)"
      subtitle="학생 실명은 이 기기의 브라우저(localStorage)에만 보관되며 외부 AI 서버로 단 1글자도 전송되지 않습니다."
    >
      <div className="space-y-4">
        <div className="flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50/70 p-3 text-xs text-emerald-950">
          <Lock className="h-4 w-4 shrink-0 text-emerald-700 mt-0.5" />
          <div>
            <p className="font-bold">Zero-PII 개인정보 보호 · 전출 결번 및 희망 구역 지원</p>
            <p className="mt-0.5 text-emerald-800 leading-relaxed">
              전출 학생은 <strong>[결번]</strong>을 체크하면 번호를 유지한 채 자리·역할 배정에서 자동 제외됩니다.
              나이스(NEIS) 출석부 CSV/TSV를 올리면 건너뛴 번호도 자동으로 결번 처리됩니다.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowBulk((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#D4CFC3] bg-[#F7F5F0] px-3 py-1.5 text-xs font-semibold text-[#18221E] hover:bg-[#ECE8DD]"
            >
              <Upload className="h-3.5 w-3.5" />
              <span>{showBulk ? '붙여넣기 닫기' : '엑셀·줄바꿈 일괄 붙여넣기'}</span>
            </button>

            <input
              ref={csvInputRef}
              type="file"
              accept=".csv,.tsv,.txt,text/csv"
              onChange={(e) => void handleCsvUpload(e.target.files?.[0])}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => csvInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#1F4A3C]/40 bg-[#EBF3EF] px-3 py-1.5 text-xs font-semibold text-[#16352B] hover:bg-[#DCECE4]"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              <span>나이스(NEIS) CSV 불러오기</span>
            </button>
          </div>

          <div className="flex items-center gap-2">
            {absentCount > 0 && (
              <span className="tabular-nums rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-900">
                결번 {absentCount}명
              </span>
            )}
            <button
              type="button"
              onClick={handleClearNames}
              className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium text-[#6B7B74] hover:bg-red-50 hover:text-red-600"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>초기화</span>
            </button>
          </div>
        </div>

        {importNote && (
          <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-900">
            {importNote}
          </p>
        )}

        {showBulk && (
          <div className="rounded-xl border border-[#DEDAD0] bg-[#FAF8F4] p-3 space-y-2">
            <p className="text-xs text-[#4E5E57]">
              한 줄에 한 명씩 붙여넣으세요. 예:{' '}
              <code className="font-mono">1 김하늘 여 리더 앞줄</code> /{' '}
              <code className="font-mono">7 결번</code>
            </p>
            <textarea
              rows={5}
              value={bulkText}
              onChange={(e) => setBulkText(e.target.value)}
              placeholder={`1 김하늘 여 앞줄\n2 이도윤 남 리더 창가\n3 박서연 여\n4 결번`}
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

        <div className="overflow-x-auto rounded-xl border border-[#E2DDD3]">
          <table className="w-full border-collapse text-xs min-w-[560px]">
            <thead>
              <tr className="bg-[#F4F1EA] text-left text-[#4E5E57]">
                <th className="w-14 px-2.5 py-2 font-bold">번호</th>
                <th className="px-2.5 py-2 font-bold">로컬 실명 (미전송)</th>
                <th className="w-20 px-2 py-2 font-bold">성별</th>
                <th className="w-24 px-2 py-2 font-bold">성향</th>
                <th className="w-24 px-2 py-2 font-bold">희망 구역</th>
                <th className="w-16 px-2 py-2 font-bold text-center">결번</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EFECE4] bg-white">
              {Array.from({ length: studentCount }, (_, i) => i + 1).map((anonId) => {
                const entry = getEntry(anonId);
                const isAbsent = Boolean(entry.absent);
                return (
                  <tr
                    key={anonId}
                    className={isAbsent ? 'bg-[#F5F3EE] opacity-60' : 'hover:bg-[#FAF9F5]'}
                  >
                    <td className="tabular-nums px-2.5 py-1.5 font-bold text-[#1F4A3C]">
                      <span className={isAbsent ? 'line-through text-[#8A9791]' : ''}>
                        {anonId}번
                      </span>
                    </td>
                    <td className="px-2.5 py-1.5">
                      <input
                        type="text"
                        disabled={isAbsent}
                        value={entry.name}
                        onChange={(e) => updateEntry(anonId, { name: e.target.value })}
                        placeholder={isAbsent ? '결번(전출)' : '선택 입력'}
                        className="w-full rounded border border-[#E2DDD3] bg-[#FCFBF8] px-2 py-1 text-xs text-[#18221E] focus:border-[#1F4A3C] focus:bg-white disabled:bg-[#EFECE4]"
                      />
                    </td>
                    <td className="px-2 py-1.5">
                      <select
                        disabled={isAbsent}
                        value={entry.genderTag ?? ''}
                        onChange={(e) =>
                          updateEntry(anonId, {
                            genderTag: e.target.value as 'M' | 'F' | '',
                          })
                        }
                        className="w-full rounded border border-[#E2DDD3] bg-[#FCFBF8] px-1 py-1 text-xs"
                      >
                        <option value="">미지정</option>
                        <option value="M">남</option>
                        <option value="F">여</option>
                      </select>
                    </td>
                    <td className="px-2 py-1.5">
                      <select
                        disabled={isAbsent}
                        value={entry.traitTag ?? ''}
                        onChange={(e) =>
                          updateEntry(anonId, {
                            traitTag: e.target.value as 'leader' | 'helper' | '',
                          })
                        }
                        className="w-full rounded border border-[#E2DDD3] bg-[#FCFBF8] px-1 py-1 text-xs"
                      >
                        <option value="">일반</option>
                        <option value="leader">리더</option>
                        <option value="helper">도우미</option>
                      </select>
                    </td>
                    <td className="px-2 py-1.5">
                      <select
                        disabled={isAbsent}
                        aria-label={`${anonId}번 희망 구역`}
                        value={entry.preferredZone ?? ''}
                        onChange={(e) =>
                          updateEntry(anonId, {
                            preferredZone: e.target.value as SeatZonePreference,
                          })
                        }
                        className="w-full rounded border border-[#E2DDD3] bg-[#FCFBF8] px-1 py-1 text-xs"
                      >
                        {ZONE_PREF_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="px-2 py-1.5 text-center">
                      <button
                        type="button"
                        onClick={() => updateEntry(anonId, { absent: !isAbsent })}
                        aria-label={`${anonId}번 결번 토글`}
                        aria-pressed={isAbsent}
                        title={isAbsent ? '결번 해제' : '전출/결번 처리 (배정 제외)'}
                        className={`inline-flex items-center justify-center rounded-md border p-1 transition ${
                          isAbsent
                            ? 'border-amber-400 bg-amber-100 text-amber-900'
                            : 'border-[#E2DDD3] bg-white text-[#8A9791] hover:border-amber-300 hover:text-amber-700'
                        }`}
                      >
                        <UserX className="h-3.5 w-3.5" />
                      </button>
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
