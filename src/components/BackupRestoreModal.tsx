import { useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Download,
  FileJson,
  KeyRound,
  Lock,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import type { SeatCraftBackupPayload } from '../types/seating';
import { parseBackupJson } from '../services/storage/seatStorage';
import {
  decryptBackupPayload,
  isEncryptedBackupText,
} from '../services/storage/encryptedBackup';
import { NativeDialog } from './NativeDialog';

interface BackupRestoreModalProps {
  open: boolean;
  onClose: () => void;
  classNameLabel: string;
  studentCount: number;
  rosterCount: number;
  constraintCount: number;
  seatingHistoryCount: number;
  roleHistoryCount: number;
  onExportBackup: (includeRoster: boolean, encryptionPassword?: string) => Promise<void> | void;
  onRestoreBackup: (payload: SeatCraftBackupPayload) => void;
}

export function BackupRestoreModal({
  open,
  onClose,
  classNameLabel,
  studentCount,
  rosterCount,
  constraintCount,
  seatingHistoryCount,
  roleHistoryCount,
  onExportBackup,
  onRestoreBackup,
}: BackupRestoreModalProps) {
  const [includeRoster, setIncludeRoster] = useState(true);
  const [useEncryption, setUseEncryption] = useState(false);
  const [exportPassword, setExportPassword] = useState('');
  const [exportError, setExportError] = useState<string | null>(null);

  const [parsedPreview, setParsedPreview] = useState<SeatCraftBackupPayload | null>(null);
  const [pendingEncryptedRaw, setPendingEncryptedRaw] = useState<string | null>(null);
  const [decryptPassword, setDecryptPassword] = useState('');
  const [importError, setImportError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleExportClick = async () => {
    setExportError(null);
    if (useEncryption && exportPassword.trim().length < 4) {
      setExportError('암호화 비밀번호는 최소 4자 이상 입력해 주세요.');
      return;
    }
    try {
      await onExportBackup(includeRoster, useEncryption ? exportPassword.trim() : undefined);
      if (useEncryption) setExportPassword('');
    } catch (err) {
      setExportError(err instanceof Error ? err.message : '백업 생성 중 오류가 발생했습니다.');
    }
  };

  const handleFileChange = async (file: File | undefined) => {
    setImportError(null);
    setParsedPreview(null);
    setPendingEncryptedRaw(null);
    setDecryptPassword('');
    if (!file) return;
    try {
      const text = await file.text();
      if (isEncryptedBackupText(text)) {
        setPendingEncryptedRaw(text);
        return;
      }
      const parsed = parseBackupJson(text);
      setParsedPreview(parsed);
    } catch (err) {
      setImportError(
        err instanceof Error
          ? `백업 파일 형식이 올바르지 않습니다: ${err.message}`
          : '올바른 SeatCraft 백업 파일이 아닙니다.',
      );
    }
  };

  const handleDecryptSubmit = async () => {
    if (!pendingEncryptedRaw) return;
    setImportError(null);
    try {
      const payload = await decryptBackupPayload(pendingEncryptedRaw, decryptPassword);
      setParsedPreview(payload);
      setPendingEncryptedRaw(null);
      setDecryptPassword('');
    } catch (err) {
      setImportError(err instanceof Error ? err.message : '복호화에 실패했습니다.');
    }
  };

  const handleApplyRestore = () => {
    if (!parsedPreview) return;
    onRestoreBackup(parsedPreview);
    setParsedPreview(null);
    onClose();
  };

  return (
    <NativeDialog
      open={open}
      onClose={onClose}
      title="학급 데이터 백업 및 복원 (JSON / 암호화)"
      subtitle="교무실 PC ↔ 교실 PC 간 학급 설정·배치 이력·1인 1역할 이력을 안전하게 옮길 수 있습니다."
    >
      <div className="space-y-5">
        <div className="flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50/70 p-3 text-xs text-emerald-950">
          <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-700 mt-0.5" />
          <div>
            <p className="font-bold">100% 브라우저 로컬 백업 · AES-256-GCM 암호화 지원</p>
            <p className="mt-0.5 text-emerald-800 leading-relaxed">
              모든 백업과 암호화/복호화는 이 기기 브라우저 내에서만 처리됩니다.
              보안을 위해 Gemini API 키는 백업 파일에 포함되지 않습니다.
            </p>
          </div>
        </div>

        {/* Export Section */}
        <div className="rounded-xl border border-[#DFDBD2] bg-white p-4 space-y-3">
          <div className="flex items-center gap-2">
            <Download className="h-4 w-4 text-[#1F4A3C]" />
            <h2 className="text-sm font-bold text-[#18221E]">현재 학급 데이터 내보내기</h2>
          </div>

          <div className="grid grid-cols-2 gap-2 rounded-lg bg-[#FAF9F5] border border-[#ECE8DE] p-3 text-xs text-[#4E5E57] tabular-nums">
            <div>
              학급: <strong className="text-[#18221E]">{classNameLabel}</strong> ({studentCount}명)
            </div>
            <div>
              로컬 명단: <strong className="text-[#18221E]">{rosterCount}명</strong>
            </div>
            <div>
              생활지도 제약: <strong className="text-[#18221E]">{constraintCount}건</strong>
            </div>
            <div>
              배치·역할 이력:{' '}
              <strong className="text-[#18221E]">
                좌석 {seatingHistoryCount}건 · 역할 {roleHistoryCount}건
              </strong>
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs font-medium text-[#2A3933] cursor-pointer">
            <input
              type="checkbox"
              checked={includeRoster}
              onChange={(e) => setIncludeRoster(e.target.checked)}
              className="h-4 w-4 rounded accent-[#1F4A3C]"
            />
            <span>로컬 실명 명단(이름·성별·역할·희망구역 태그) 포함하여 내보내기</span>
          </label>

          <label className="flex items-center gap-2 text-xs font-semibold text-[#16352B] cursor-pointer">
            <input
              type="checkbox"
              checked={useEncryption}
              onChange={(e) => {
                setUseEncryption(e.target.checked);
                setExportError(null);
              }}
              className="h-4 w-4 rounded accent-[#1F4A3C]"
            />
            <Lock className="h-3.5 w-3.5 text-[#1F4A3C]" />
            <span>비밀번호 암호화 백업 (.seatcraft.enc · AES-256-GCM)</span>
          </label>

          {useEncryption && (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50/50 p-3 space-y-1.5">
              <label
                htmlFor="export-enc-password"
                className="block text-[11px] font-bold text-emerald-950"
              >
                백업 암호화 비밀번호 (4자 이상)
              </label>
              <input
                id="export-enc-password"
                type="password"
                value={exportPassword}
                onChange={(e) => setExportPassword(e.target.value)}
                placeholder="메일·USB 이동 시 타인이 열 수 없도록 비밀번호 입력"
                className="w-full rounded-lg border border-emerald-300 bg-white px-3 py-1.5 text-xs text-[#18221E]"
              />
            </div>
          )}

          {exportError && (
            <p className="text-xs font-semibold text-red-700">{exportError}</p>
          )}

          <button
            type="button"
            onClick={() => void handleExportClick()}
            className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-[#1F4A3C] px-4 py-2.5 text-xs font-bold text-white transition hover:bg-[#15352B]"
          >
            {useEncryption ? <Lock className="h-4 w-4" /> : <FileJson className="h-4 w-4" />}
            <span>
              {useEncryption
                ? '암호화 백업(.seatcraft.enc) 내려받기'
                : 'JSON 백업 파일 내려받기'}
            </span>
          </button>
        </div>

        {/* Import / Restore Section */}
        <div className="rounded-xl border border-[#DFDBD2] bg-white p-4 space-y-3">
          <div className="flex items-center gap-2">
            <Upload className="h-4 w-4 text-[#1F4A3C]" />
            <h2 className="text-sm font-bold text-[#18221E]">백업 파일에서 복원하기</h2>
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept="application/json,.json,.enc,.seatcraft.enc"
            onChange={(e) => void handleFileChange(e.target.files?.[0])}
            className="hidden"
          />

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="flex w-full flex-col items-center justify-center rounded-xl border border-dashed border-[#C7C1B4] bg-[#FAF9F5] px-4 py-5 text-xs text-[#4E5E57] transition hover:border-[#1F4A3C] hover:bg-[#F1EFE7]"
          >
            <Upload className="h-5 w-5 text-[#1F4A3C] mb-1.5" />
            <span className="font-bold text-[#18221E]">
              SeatCraft 백업 파일 선택 (.json / .seatcraft.enc)
            </span>
            <span className="mt-0.5 text-[11px] text-[#72827B]">
              암호화 파일은 선택 후 비밀번호 입력으로 안전하게 복호화됩니다.
            </span>
          </button>

          {pendingEncryptedRaw && (
            <div className="rounded-xl border border-amber-300 bg-amber-50/70 p-3.5 space-y-2.5 text-xs">
              <div className="flex items-center gap-1.5 font-bold text-amber-950">
                <KeyRound className="h-4 w-4 text-amber-700" />
                <span>암호화된 백업 파일(.seatcraft.enc) 감지 — 복호화 비밀번호 입력</span>
              </div>
              <div className="flex gap-2">
                <input
                  type="password"
                  value={decryptPassword}
                  onChange={(e) => setDecryptPassword(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void handleDecryptSubmit();
                  }}
                  placeholder="백업 시 설정한 비밀번호"
                  aria-label="복호화 비밀번호"
                  className="flex-1 rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-xs"
                />
                <button
                  type="button"
                  onClick={() => void handleDecryptSubmit()}
                  className="rounded-lg bg-[#1F4A3C] px-3.5 py-1.5 text-xs font-bold text-white hover:bg-[#15352B]"
                >
                  복호화 확인
                </button>
              </div>
            </div>
          )}

          {importError && (
            <p className="flex items-start gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{importError}</span>
            </p>
          )}

          {parsedPreview && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5 text-xs space-y-2">
              <p className="font-bold text-emerald-950">백업 파일 검증 완료 — 복원 미리보기</p>
              <ul className="space-y-0.5 text-emerald-900 tabular-nums">
                <li>
                  · 학급: <strong>{parsedPreview.layout.className}</strong> ({parsedPreview.studentCount}명)
                </li>
                <li>
                  · 백업 일시: {new Date(parsedPreview.exportedAt).toLocaleString('ko-KR')}
                </li>
                <li>
                  · 포함 내용: 제약 {parsedPreview.constraints.length}건, 좌석 이력{' '}
                  {parsedPreview.seatingHistory.length}건, 역할 {parsedPreview.roles.length}종,
                  역할 이력 {parsedPreview.roleHistory.length}건
                </li>
                <li>
                  · 로컬 실명 명단:{' '}
                  {parsedPreview.includesRoster ? '포함됨 (덮어쓰기)' : '미포함 (현재 명단 유지)'}
                </li>
              </ul>
              <div className="pt-1 flex justify-end">
                <button
                  type="button"
                  onClick={handleApplyRestore}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#1F4A3C] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#15352B]"
                >
                  <Check className="h-3.5 w-3.5" />
                  <span>이 백업으로 복원 적용</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </NativeDialog>
  );
}
