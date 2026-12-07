import { useState } from 'react';
import { KeyRound, ShieldCheck, ExternalLink, Trash2, Check } from 'lucide-react';
import { NativeDialog } from './NativeDialog';

interface ApiKeyModalProps {
  open: boolean;
  onClose: () => void;
  apiKey: string;
  onSaveApiKey: (key: string) => void;
}

export function ApiKeyModal({ open, onClose, apiKey, onSaveApiKey }: ApiKeyModalProps) {
  const [draftKey, setDraftKey] = useState(apiKey);

  const handleSave = () => {
    onSaveApiKey(draftKey.trim());
    onClose();
  };

  const handleRemove = () => {
    setDraftKey('');
    onSaveApiKey('');
    onClose();
  };

  return (
    <NativeDialog
      open={open}
      onClose={onClose}
      title="Google AI Studio API 키 설정 (BYOK)"
      subtitle="gemini-3.5-flash-lite 자연어 파싱 및 Python Code Execution CSP 배정에 사용됩니다."
    >
      <div className="space-y-4">
        <div className="rounded-xl border border-[#DFDBD2] bg-[#FAF8F4] p-3.5 text-xs text-[#3C4B44] space-y-2 leading-relaxed">
          <div className="flex items-center gap-2 font-bold text-[#18221E]">
            <ShieldCheck className="h-4 w-4 text-[#1F4A3C]" />
            <span>API 키 없이도 완전 동작합니다 (로컬 솔버 기본 내장)</span>
          </div>
          <p>
            API 키를 입력하지 않아도 브라우저 내장 <strong>로컬 규칙 파서 + 백트래킹 CSP 솔버</strong>로
            모든 좌석 배정과 .hwpx/PNG 출력이 즉시 동작합니다.
          </p>
          <p>
            Google AI Studio 무료 키를 연결하면 복합 자연어 생활지도 문장 해석(Stage 1)과
            <strong> Python Code Execution 기반 제약충족 검증(Stage 2)</strong>이 활성화됩니다.
            입력된 키는 현재 브라우저의 localStorage에만 저장됩니다.
          </p>
        </div>

        <label className="block">
          <span className="flex items-center justify-between text-xs font-bold text-[#18221E] mb-1.5">
            <span className="inline-flex items-center gap-1.5">
              <KeyRound className="h-3.5 w-3.5 text-[#1F4A3C]" />
              Gemini API Key
            </span>
            <a
              href="https://aistudio.google.com/apikey"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#1F4A3C] hover:underline"
            >
              AI Studio 키 발급
              <ExternalLink className="h-3 w-3" />
            </a>
          </span>
          <input
            type="password"
            value={draftKey}
            onChange={(e) => setDraftKey(e.target.value)}
            placeholder="AIza..."
            autoComplete="off"
            className="w-full rounded-lg border border-[#D4CFC3] bg-white px-3 py-2 text-sm font-mono text-[#18221E] focus:border-[#1F4A3C]"
          />
        </label>

        <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#EFECE4]">
          {apiKey ? (
            <button
              type="button"
              onClick={handleRemove}
              className="inline-flex items-center gap-1 rounded-lg px-3 py-2 text-xs font-semibold text-red-600 hover:bg-red-50"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>키 삭제 (로컬 모드 전환)</span>
            </button>
          ) : (
            <span />
          )}

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-[#D4CFC3] bg-white px-4 py-2 text-xs font-semibold text-[#4E5E57] hover:bg-[#F7F5F0]"
            >
              취소
            </button>
            <button
              type="button"
              onClick={handleSave}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#1F4A3C] px-4 py-2 text-xs font-semibold text-white hover:bg-[#16362C]"
            >
              <Check className="h-3.5 w-3.5" />
              <span>저장</span>
            </button>
          </div>
        </div>
      </div>
    </NativeDialog>
  );
}
