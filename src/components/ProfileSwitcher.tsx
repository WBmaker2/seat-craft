import { useState } from 'react';
import { Copy, FolderKanban, Pencil, Plus, Trash2, Check } from 'lucide-react';
import type { ClassProfileMeta } from '../types/seating';
import { NativeDialog } from './NativeDialog';

interface ProfileSwitcherProps {
  profiles: ClassProfileMeta[];
  activeProfileId: string;
  onSwitch: (profileId: string) => void;
  onCreate: (name: string) => void;
  onDuplicate: (newName: string) => void;
  onRename: (profileId: string, newName: string) => void;
  onDelete: (profileId: string) => void;
}

export function ProfileSwitcher({
  profiles,
  activeProfileId,
  onSwitch,
  onCreate,
  onDuplicate,
  onRename,
  onDelete,
}: ProfileSwitcherProps) {
  const [manageOpen, setManageOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState('');

  const activeProfile = profiles.find((p) => p.id === activeProfileId) ?? profiles[0];

  const handleCreate = () => {
    if (!newName.trim()) return;
    onCreate(newName.trim());
    setNewName('');
  };

  const handleDuplicate = () => {
    const base = activeProfile?.name || '학급';
    onDuplicate(newName.trim() || `${base} 사본`);
    setNewName('');
  };

  const handleRenameSubmit = (id: string) => {
    if (editingText.trim()) {
      onRename(id, editingText.trim());
    }
    setEditingId(null);
    setEditingText('');
  };

  return (
    <>
      <div className="inline-flex items-center gap-1 rounded-lg border border-[#D4CFC3] bg-white px-2 py-1 text-xs">
        <FolderKanban className="h-3.5 w-3.5 shrink-0 text-[#1F4A3C]" />
        <select
          aria-label="학급 프로필 선택"
          value={activeProfileId}
          onChange={(e) => onSwitch(e.target.value)}
          className="max-w-[130px] bg-transparent font-bold text-[#14201C] focus:outline-none cursor-pointer"
        >
          {profiles.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
        <button
          type="button"
          onClick={() => setManageOpen(true)}
          title="다중 학급 프로필 관리"
          aria-label="학급 프로필 관리"
          className="rounded px-1.5 py-0.5 text-[11px] font-bold text-[#1F4A3C] transition hover:bg-[#EBF3EF]"
        >
          관리
        </button>
      </div>

      <NativeDialog
        open={manageOpen}
        onClose={() => setManageOpen(false)}
        title="다중 학급 프로필 관리"
        subtitle="담당 반, 동아리, 방과후 등 여러 학급의 명단·레이아웃·제약·월별 이력을 완전히 분리해 저장합니다."
      >
        <div className="space-y-4">
          {/* Add / Duplicate Bar */}
          <div className="rounded-xl border border-[#DEDAD0] bg-[#FAF8F4] p-3.5 space-y-2.5">
            <label className="block text-xs font-bold text-[#18221E]" htmlFor="new-profile-name">
              새 학급 추가 또는 현재 학급 복제
            </label>
            <div className="flex flex-wrap gap-2">
              <input
                id="new-profile-name"
                type="text"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleCreate();
                }}
                placeholder="예: 5학년 4반, 과학 동아리"
                className="flex-1 min-w-[180px] rounded-lg border border-[#D4CFC3] bg-white px-3 py-1.5 text-xs text-[#18221E]"
              />
              <button
                type="button"
                onClick={handleCreate}
                disabled={!newName.trim()}
                className="inline-flex items-center gap-1 rounded-lg bg-[#1F4A3C] px-3 py-1.5 text-xs font-bold text-white transition hover:bg-[#15352B] disabled:opacity-45"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>빈 학급 생성</span>
              </button>
              <button
                type="button"
                onClick={handleDuplicate}
                className="inline-flex items-center gap-1 rounded-lg border border-[#D4CFC3] bg-white px-3 py-1.5 text-xs font-bold text-[#18221E] transition hover:bg-[#EFECE4]"
              >
                <Copy className="h-3.5 w-3.5" />
                <span>현재 학급 복제</span>
              </button>
            </div>
          </div>

          {/* Profile List */}
          <ul className="space-y-2">
            {profiles.map((prof) => {
              const isActive = prof.id === activeProfileId;
              const isEditing = editingId === prof.id;

              return (
                <li
                  key={prof.id}
                  className={`flex items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-xs transition ${
                    isActive
                      ? 'border-[#1F4A3C] bg-[#EBF3EF]/60'
                      : 'border-[#E2DDD3] bg-white hover:bg-[#FAF9F5]'
                  }`}
                >
                  <div className="flex flex-1 items-center gap-2 min-w-0">
                    {isEditing ? (
                      <div className="flex flex-1 items-center gap-1.5">
                        <input
                          type="text"
                          value={editingText}
                          onChange={(e) => setEditingText(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') handleRenameSubmit(prof.id);
                          }}
                          autoFocus
                          className="w-full rounded border border-[#1F4A3C] bg-white px-2 py-1 text-xs font-bold"
                        />
                        <button
                          type="button"
                          onClick={() => handleRenameSubmit(prof.id)}
                          className="rounded bg-[#1F4A3C] p-1 text-white"
                          aria-label="이름 저장"
                        >
                          <Check className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          onSwitch(prof.id);
                          setManageOpen(false);
                        }}
                        className="flex flex-1 items-center gap-2 text-left min-w-0"
                      >
                        <span className="font-bold text-[#14201C] truncate">{prof.name}</span>
                        {isActive && (
                          <span className="shrink-0 rounded-full bg-[#1F4A3C] px-2 py-0.5 text-[10px] font-bold text-white">
                            사용 중
                          </span>
                        )}
                      </button>
                    )}
                  </div>

                  {!isEditing && (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingId(prof.id);
                          setEditingText(prof.name);
                        }}
                        aria-label={`${prof.name} 이름 변경`}
                        className="rounded p-1.5 text-[#5B6B64] hover:bg-[#EAE6DC] hover:text-[#14201C]"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={profiles.length <= 1}
                        onClick={() => onDelete(prof.id)}
                        aria-label={`${prof.name} 삭제`}
                        className="rounded p-1.5 text-[#5B6B64] hover:bg-red-50 hover:text-red-600 disabled:opacity-30"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      </NativeDialog>
    </>
  );
}
