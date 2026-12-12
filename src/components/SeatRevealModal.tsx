import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Eye,
  FlipVertical2,
  Maximize2,
  Minimize2,
  Play,
  RotateCcw,
  Shuffle,
  Sparkles,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type {
  ClassroomLayout,
  DisplayMode,
  LocalRosterMap,
  PerspectiveMode,
  RevealMode,
  SeatCell,
} from '../types/seating';
import { buildVisualGridOrder } from '../services/export/templates/seatingSectionXml';

interface SeatRevealModalProps {
  open: boolean;
  onClose: () => void;
  layout: ClassroomLayout;
  assignments: Record<string, number>;
  roster: LocalRosterMap;
  initialPerspective: PerspectiveMode;
  initialDisplayMode: DisplayMode;
}

const REVEAL_MODE_LABELS: Array<{ mode: RevealMode; label: string; hint: string }> = [
  { mode: 'ALL', label: '카운트다운 전체 공개', hint: '3·2·1 후 한 번에 공개' },
  { mode: 'BY_ROW', label: '줄별 순차 공개', hint: '앞줄부터 한 줄씩 공개' },
  { mode: 'BY_GROUP', label: '모둠·분단별 공개', hint: '모둠/분단 단위로 공개' },
  { mode: 'MANUAL_FLIP', label: '개별·랜덤 뒤집기', hint: '카드 클릭 또는 1명씩 추첨' },
];

const GROUP_CARD_COLORS = [
  'bg-emerald-50 border-emerald-300',
  'bg-sky-50 border-sky-300',
  'bg-amber-50 border-amber-300',
  'bg-rose-50 border-rose-300',
  'bg-violet-50 border-violet-300',
  'bg-cyan-50 border-cyan-300',
  'bg-orange-50 border-orange-300',
  'bg-lime-50 border-lime-300',
];

function groupCardStyle(groupId?: string): string {
  if (!groupId) return 'bg-white border-[#D6D1C6]';
  const num = Number(groupId.replace(/\D/g, '')) || 1;
  return GROUP_CARD_COLORS[(num - 1) % GROUP_CARD_COLORS.length];
}

function playRevealTone(kind: 'tick' | 'flip' | 'fanfare', enabled: boolean) {
  if (!enabled) return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const scheduleNote = (freq: number, startOffset: number, duration: number, gainPeak = 0.08) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = kind === 'fanfare' ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(freq, now + startOffset);
      gain.gain.setValueAtTime(0.0001, now + startOffset);
      gain.gain.exponentialRampToValueAtTime(gainPeak, now + startOffset + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + startOffset + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + startOffset);
      osc.stop(now + startOffset + duration + 0.02);
    };

    if (kind === 'tick') {
      scheduleNote(523.25, 0, 0.09, 0.06);
    } else if (kind === 'flip') {
      scheduleNote(587.33, 0, 0.08, 0.07);
      scheduleNote(880.0, 0.05, 0.12, 0.06);
    } else {
      scheduleNote(523.25, 0, 0.14, 0.07);
      scheduleNote(659.25, 0.09, 0.14, 0.07);
      scheduleNote(783.99, 0.18, 0.16, 0.08);
      scheduleNote(1046.5, 0.28, 0.32, 0.09);
    }

    window.setTimeout(() => {
      ctx.close().catch(() => {});
    }, 800);
  } catch {
    // Ignore audio context restrictions
  }
}

/**
 * Classroom TV / Projector Presentation Overlay for revealing new seating assignments.
 * Strictly strips ALL teacher-only sensitive metadata (no warnings, no gender/leader dots, no locks, no pin badges).
 */
export function SeatRevealModal({
  open,
  onClose,
  layout,
  assignments,
  roster,
  initialPerspective,
  initialDisplayMode,
}: SeatRevealModalProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [revealMode, setRevealMode] = useState<RevealMode>('BY_ROW');
  const [perspective, setPerspective] = useState<PerspectiveMode>(initialPerspective);
  const [displayMode, setDisplayMode] = useState<DisplayMode>(initialDisplayMode);
  const [soundEnabled, setSoundEnabled] = useState(false); // Default OFF per user approval
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [revealedSeatIds, setRevealedSeatIds] = useState<Set<string>>(() => new Set());
  const [countdown, setCountdown] = useState<number | null>(null);
  const [lastHighlightedSeatId, setLastHighlightedSeatId] = useState<string | null>(null);

  const occupiedSeatIds = useMemo(
    () =>
      layout.seats
        .filter((s) => !s.disabled && typeof assignments[s.seatId] === 'number')
        .map((s) => s.seatId),
    [assignments, layout.seats],
  );

  const { rowOrder, colSlots } = useMemo(
    () => buildVisualGridOrder(layout, perspective),
    [layout, perspective],
  );

  const seatLookup = useMemo(
    () => new Map<string, SeatCell>(layout.seats.map((s) => [`${s.row}-${s.col}`, s])),
    [layout.seats],
  );

  const orderedGroupIds = useMemo(() => {
    const groups = new Set<string>();
    for (const s of layout.seats) {
      if (!s.disabled && typeof assignments[s.seatId] === 'number' && s.groupId) {
        groups.add(s.groupId);
      }
    }
    return [...groups].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  }, [assignments, layout.seats]);

  const gridTemplateColumns = useMemo(
    () =>
      colSlots
        .map((slot) => (slot.type === 'AISLE' ? 'minmax(16px, 28px)' : 'minmax(0, 1fr)'))
        .join(' '),
    [colSlots],
  );

  const resetHidden = useCallback(() => {
    setCountdown(null);
    setRevealedSeatIds(new Set());
    setLastHighlightedSeatId(null);
  }, []);

  const revealAllImmediate = useCallback(() => {
    setCountdown(null);
    setRevealedSeatIds(new Set(occupiedSeatIds));
    setLastHighlightedSeatId(null);
    playRevealTone('fanfare', soundEnabled);
  }, [occupiedSeatIds, soundEnabled]);

  const startCountdownReveal = useCallback(() => {
    setRevealedSeatIds(new Set());
    setCountdown(3);
    playRevealTone('tick', soundEnabled);
  }, [soundEnabled]);

  useEffect(() => {
    if (countdown === null) return;
    if (countdown <= 1) {
      const timer = window.setTimeout(() => {
        revealAllImmediate();
      }, 750);
      return () => window.clearTimeout(timer);
    }
    const timer = window.setTimeout(() => {
      setCountdown((prev) => (prev !== null ? prev - 1 : null));
      playRevealTone('tick', soundEnabled);
    }, 750);
    return () => window.clearTimeout(timer);
  }, [countdown, revealAllImmediate, soundEnabled]);

  const revealNextStep = useCallback(() => {
    if (countdown !== null) return;

    if (revealMode === 'ALL') {
      if (revealedSeatIds.size >= occupiedSeatIds.length) {
        resetHidden();
      } else {
        startCountdownReveal();
      }
      return;
    }

    if (revealMode === 'BY_ROW') {
      // Reveal next unrevealed row starting from front (row 1..N)
      for (let r = 1; r <= layout.rows; r++) {
        const rowSeats = layout.seats
          .filter((s) => !s.disabled && s.row === r && typeof assignments[s.seatId] === 'number')
          .map((s) => s.seatId);
        if (rowSeats.some((id) => !revealedSeatIds.has(id))) {
          setRevealedSeatIds((prev) => {
            const next = new Set(prev);
            rowSeats.forEach((id) => next.add(id));
            return next;
          });
          setLastHighlightedSeatId(null);
          const allWillBeDone = occupiedSeatIds.every(
            (id) => revealedSeatIds.has(id) || rowSeats.includes(id),
          );
          playRevealTone(allWillBeDone ? 'fanfare' : 'flip', soundEnabled);
          return;
        }
      }
      return;
    }

    if (revealMode === 'BY_GROUP') {
      for (const gid of orderedGroupIds) {
        const gSeats = layout.seats
          .filter((s) => !s.disabled && s.groupId === gid && typeof assignments[s.seatId] === 'number')
          .map((s) => s.seatId);
        if (gSeats.some((id) => !revealedSeatIds.has(id))) {
          setRevealedSeatIds((prev) => {
            const next = new Set(prev);
            gSeats.forEach((id) => next.add(id));
            return next;
          });
          setLastHighlightedSeatId(null);
          const allWillBeDone = occupiedSeatIds.every(
            (id) => revealedSeatIds.has(id) || gSeats.includes(id),
          );
          playRevealTone(allWillBeDone ? 'fanfare' : 'flip', soundEnabled);
          return;
        }
      }
      return;
    }

    // MANUAL_FLIP: pick 1 random unrevealed seat
    const remaining = occupiedSeatIds.filter((id) => !revealedSeatIds.has(id));
    if (remaining.length === 0) return;
    const pick = remaining[Math.floor(Math.random() * remaining.length)];
    setRevealedSeatIds((prev) => {
      const next = new Set(prev);
      next.add(pick);
      return next;
    });
    setLastHighlightedSeatId(pick);
    playRevealTone(remaining.length === 1 ? 'fanfare' : 'flip', soundEnabled);
  }, [
    assignments,
    countdown,
    layout.rows,
    layout.seats,
    occupiedSeatIds,
    orderedGroupIds,
    resetHidden,
    revealMode,
    revealedSeatIds,
    soundEnabled,
    startCountdownReveal,
  ]);

  const toggleSingleSeatReveal = (seatId: string) => {
    if (typeof assignments[seatId] !== 'number') return;
    setRevealedSeatIds((prev) => {
      const next = new Set(prev);
      if (next.has(seatId)) {
        next.delete(seatId);
      } else {
        next.add(seatId);
        setLastHighlightedSeatId(seatId);
        playRevealTone('flip', soundEnabled);
      }
      return next;
    });
  };

  const toggleFullscreen = useCallback(async () => {
    try {
      if (!document.fullscreenElement && containerRef.current?.requestFullscreen) {
        await containerRef.current.requestFullscreen();
      } else if (document.fullscreenElement && document.exitFullscreen) {
        await document.exitFullscreen();
      }
    } catch {
      // Ignore fullscreen denial in headless/embedded environments
    }
  }, []);

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (document.fullscreenElement) {
          document.exitFullscreen().catch(() => {});
        } else {
          onClose();
        }
      } else if (e.key === ' ' || e.key === 'Enter') {
        if ((e.target as HTMLElement)?.tagName === 'BUTTON') return;
        e.preventDefault();
        revealNextStep();
      } else if (e.key === 'r' || e.key === 'R') {
        e.preventDefault();
        resetHidden();
      } else if (e.key === 'f' || e.key === 'F') {
        e.preventDefault();
        void toggleFullscreen();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, open, resetHidden, revealNextStep, toggleFullscreen]);

  if (!open) return null;

  const revealedCount = revealedSeatIds.size;
  const totalCount = occupiedSeatIds.length;
  const isAllRevealed = totalCount > 0 && revealedCount >= totalCount;
  const showNames = displayMode !== 'ANON_ONLY';
  const useGroupColors = displayMode === 'GROUP_COLOR' || layout.mode === 'GROUPS';

  const nextActionLabel =
    revealMode === 'ALL'
      ? isAllRevealed
        ? '다시 가리기'
        : '3·2·1 전체 공개'
      : revealMode === 'BY_ROW'
        ? isAllRevealed
          ? '모두 공개됨'
          : '다음 줄 공개'
        : revealMode === 'BY_GROUP'
          ? isAllRevealed
            ? '모두 공개됨'
            : '다음 모둠·분단 공개'
          : isAllRevealed
            ? '모두 공개됨'
            : '랜덤 1명 공개';

  const chalkboardBanner = (
    <div className="mx-auto w-full max-w-xl">
      <div className="rounded-2xl border-2 border-[#133127] bg-[#1F4A3C] px-8 py-3 text-center shadow-md">
        <span className="text-lg font-extrabold tracking-[0.4em] text-white">
          {perspective === 'STUDENT' ? '칠 판' : '칠 판 · 교 탁'}
        </span>
        <div className="mx-auto mt-1.5 h-1 w-28 rounded-full bg-[#C69C6D]/85" />
      </div>
    </div>
  );

  return (
    <div
      ref={containerRef}
      role="dialog"
      aria-modal="true"
      aria-label="교실 TV 새 자리 공개 발표 모드"
      data-testid="seat-reveal-modal"
      className="fixed inset-0 z-50 flex flex-col bg-[#F6F4EE] text-[#18221E] overflow-y-auto"
    >
      {/* Clean Classroom Presentation Top Bar */}
      <header className="sticky top-0 z-20 flex flex-wrap items-center justify-between gap-3 border-b border-[#DEDAD0] bg-[#FDFCFA]/95 px-5 py-3 backdrop-blur-sm">
        <div className="flex items-center gap-3">
          <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-[#1F4A3C] text-white">
            <Sparkles className="h-5 w-5" />
          </span>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-lg font-extrabold tracking-tight text-[#14201C]">
                {layout.className || '학급'} 새 자리 발표
              </h2>
              <span className="tabular-nums rounded-full bg-[#EBF3EF] px-2.5 py-0.5 text-xs font-bold text-[#1F4A3C]">
                공개 {revealedCount} / {totalCount}명
              </span>
            </div>
            <p className="text-[11px] text-[#5B6B64]">
              발표 전용 화면 · Space: 다음 공개 · R: 다시 가리기 · F: 전체화면 · Esc: 닫기
            </p>
          </div>
        </div>

        {/* Mode selector */}
        <div className="flex flex-wrap items-center gap-2">
          <div
            role="radiogroup"
            aria-label="공개 연출 방식"
            className="inline-flex rounded-xl border border-[#DAD5CA] bg-[#F2EFE8] p-1 text-xs font-bold"
          >
            {REVEAL_MODE_LABELS.map((item) => (
              <button
                key={item.mode}
                type="button"
                role="radio"
                aria-checked={revealMode === item.mode}
                onClick={() => {
                  setRevealMode(item.mode);
                  resetHidden();
                }}
                title={item.hint}
                className={`rounded-lg px-2.5 py-1.5 transition ${
                  revealMode === item.mode
                    ? 'bg-white text-[#16352B] shadow-xs'
                    : 'text-[#5B6B64] hover:text-[#18221E]'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setPerspective((p) => (p === 'STUDENT' ? 'TEACHER' : 'STUDENT'))}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#D4CFC3] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#18221E] hover:bg-[#F7F5F0]"
          >
            <FlipVertical2 className="h-3.5 w-3.5 text-[#1F4A3C]" />
            <span>{perspective === 'STUDENT' ? '학생 시점' : '교사 시점'}</span>
          </button>

          <button
            type="button"
            onClick={() =>
              setDisplayMode((m) =>
                m === 'NAME_AND_ID'
                  ? 'ANON_ONLY'
                  : m === 'ANON_ONLY'
                    ? 'GROUP_COLOR'
                    : 'NAME_AND_ID',
              )
            }
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#D4CFC3] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#18221E] hover:bg-[#F7F5F0]"
          >
            <Eye className="h-3.5 w-3.5 text-[#1F4A3C]" />
            <span>
              {displayMode === 'ANON_ONLY'
                ? '번호만'
                : displayMode === 'GROUP_COLOR'
                  ? '모둠색'
                  : '이름+번호'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setSoundEnabled((v) => !v)}
            aria-label={soundEnabled ? '효과음 끄기' : '효과음 켜기'}
            title={soundEnabled ? '효과음 켜짐' : '효과음 꺼짐 (음소거)'}
            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition ${
              soundEnabled
                ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                : 'border-[#D4CFC3] bg-white text-[#63736C] hover:bg-[#F7F5F0]'
            }`}
          >
            {soundEnabled ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}
            <span>{soundEnabled ? '소리 ON' : '음소거'}</span>
          </button>

          <button
            type="button"
            onClick={() => void toggleFullscreen()}
            className="inline-flex items-center gap-1 rounded-lg border border-[#D4CFC3] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#18221E] hover:bg-[#F7F5F0]"
          >
            {isFullscreen ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
            <span>{isFullscreen ? '창 모드' : '전체화면'}</span>
          </button>

          <button
            type="button"
            onClick={onClose}
            aria-label="발표 모드 닫기"
            className="inline-flex items-center gap-1 rounded-lg border border-[#D4CFC3] bg-white px-2.5 py-1.5 text-xs font-bold text-[#18221E] hover:bg-red-50 hover:border-red-200 hover:text-red-700"
          >
            <X className="h-4 w-4" />
            <span>닫기</span>
          </button>
        </div>
      </header>

      {/* Main Presentation Stage */}
      <div className="relative mx-auto flex w-full max-w-[1440px] flex-1 flex-col justify-center gap-6 px-6 py-6">
        {/* Countdown Overlay */}
        {countdown !== null && (
          <div className="pointer-events-none fixed inset-0 z-30 flex items-center justify-center bg-[#14201C]/35 backdrop-blur-[2px]">
            <div className="reveal-countdown-pop flex h-44 w-44 items-center justify-center rounded-full border-4 border-white bg-[#1F4A3C] text-7xl font-black text-white shadow-2xl tabular-nums">
              {countdown}
            </div>
          </div>
        )}

        {perspective === 'STUDENT' && chalkboardBanner}

        <div className="w-full overflow-x-auto py-1">
          <div className="min-w-[680px] space-y-3">
            {rowOrder.map((origRow) => (
              <div key={origRow} className="flex items-center gap-3">
                <div className="w-10 shrink-0 text-right text-xs font-bold text-[#6E7D76] tabular-nums">
                  {origRow}행
                </div>
                <div className="grid flex-1 gap-3" style={{ gridTemplateColumns }}>
                  {colSlots.map((slot, slotIdx) => {
                    if (slot.type === 'AISLE') {
                      return (
                        <div
                          key={`aisle-${origRow}-${slotIdx}`}
                          aria-hidden="true"
                          className="flex items-center justify-center"
                        >
                          <div className="h-12 w-px border-r-2 border-dashed border-[#D8D3C8]" />
                        </div>
                      );
                    }

                    const seat = seatLookup.get(`${origRow}-${slot.originalCol}`);
                    if (!seat || seat.disabled) {
                      return (
                        <div
                          key={`empty-${origRow}-${slot.originalCol}`}
                          className="flex h-24 items-center justify-center rounded-2xl border border-dashed border-[#DAD5CA] bg-[#EFECE4]/50 text-xs font-medium text-[#A3AFA9]"
                        >
                          빈자리
                        </div>
                      );
                    }

                    const anonId = assignments[seat.seatId];
                    const isRevealed = revealedSeatIds.has(seat.seatId);
                    const isHighlighted = lastHighlightedSeatId === seat.seatId;
                    const entry = typeof anonId === 'number' ? roster[anonId] : undefined;
                    const hasName = showNames && Boolean(entry?.name?.trim());

                    return (
                      <button
                        key={seat.seatId}
                        type="button"
                        onClick={() => toggleSingleSeatReveal(seat.seatId)}
                        data-testid={`reveal-seat-${seat.seatId}`}
                        data-revealed={isRevealed ? 'true' : 'false'}
                        className={`reveal-card relative flex h-24 flex-col items-center justify-center rounded-2xl border-2 px-3 py-2 text-center transition ${
                          isRevealed
                            ? `${
                                useGroupColors
                                  ? groupCardStyle(seat.groupId)
                                  : 'bg-white border-[#C8C2B5]'
                              } shadow-sm ${isHighlighted ? 'ring-4 ring-emerald-400 scale-[1.03]' : ''}`
                            : 'border-[#1F4A3C]/35 bg-[#1F4A3C] text-white shadow-sm hover:bg-[#183C30]'
                        }`}
                      >
                        {isRevealed ? (
                          <>
                            {(layout.mode === 'GROUPS' || layout.mode === 'CUSTOM') &&
                              seat.groupId?.startsWith('G') && (
                                <span className="absolute top-1.5 left-2.5 text-[11px] font-bold text-[#4E5E57]">
                                  {seat.groupId.replace('G', '')}모둠
                                </span>
                              )}
                            {typeof anonId === 'number' ? (
                              hasName ? (
                                <>
                                  <span className="tabular-nums text-xs font-bold text-[#55665F]">
                                    {anonId}번
                                  </span>
                                  <span className="mt-0.5 text-xl font-black tracking-tight text-[#14201C] truncate max-w-full">
                                    {entry?.name.trim()}
                                  </span>
                                </>
                              ) : (
                                <span className="tabular-nums text-2xl font-black text-[#14201C]">
                                  {anonId}번
                                </span>
                              )
                            ) : (
                              <span className="text-sm text-[#98A49E]">대기</span>
                            )}
                          </>
                        ) : (
                          <div className="flex flex-col items-center justify-center">
                            <span className="text-2xl font-black text-emerald-100/90">?</span>
                            <span className="mt-0.5 text-[11px] font-semibold text-emerald-100/75">
                              클릭하여 공개
                            </span>
                          </div>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>

        {perspective === 'TEACHER' && chalkboardBanner}
      </div>

      {/* Presentation Action Footer */}
      <footer className="sticky bottom-0 z-20 flex flex-wrap items-center justify-center gap-3 border-t border-[#DEDAD0] bg-[#FDFCFA]/95 px-5 py-3.5 backdrop-blur-sm">
        <button
          type="button"
          onClick={revealNextStep}
          disabled={countdown !== null || (revealMode !== 'ALL' && isAllRevealed)}
          className="inline-flex items-center gap-2 rounded-xl bg-[#1F4A3C] px-6 py-2.5 text-sm font-extrabold text-white shadow-sm transition hover:bg-[#15352B] active:scale-[0.99] disabled:opacity-45"
        >
          {revealMode === 'MANUAL_FLIP' ? (
            <Shuffle className="h-4 w-4" />
          ) : (
            <Play className="h-4 w-4 fill-current" />
          )}
          <span>{nextActionLabel}</span>
        </button>

        {!isAllRevealed && (
          <button
            type="button"
            onClick={revealAllImmediate}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#1F4A3C] bg-[#EBF3EF] px-4 py-2.5 text-xs font-bold text-[#16352B] transition hover:bg-[#DCECE4]"
          >
            <Sparkles className="h-4 w-4" />
            <span>즉시 전체 공개</span>
          </button>
        )}

        <button
          type="button"
          onClick={resetHidden}
          className="inline-flex items-center gap-1.5 rounded-xl border border-[#D4CFC3] bg-white px-4 py-2.5 text-xs font-bold text-[#2A3933] transition hover:bg-[#F7F5F0]"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          <span>모두 가리기</span>
        </button>
      </footer>
    </div>
  );
}
