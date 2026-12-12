import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Dices,
  Eye,
  FlipVertical2,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
  Shuffle,
  Sparkles,
  Timer,
  Users,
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

type DailyBoardMode = 'REVEAL' | 'PICKER' | 'GROUP_TIMER';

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

function formatTimerSeconds(totalSec: number): string {
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

/**
 * Classroom TV / Projector Daily Board Overlay:
 * Mode 1: Seat Reveal (zero sensitive teacher metadata)
 * Mode 2: Random Presenter Picker directly on the classroom grid (tracks already-picked)
 * Mode 3: Group Presentation Order Randomizer & Cooperative Learning Countdown Timer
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
  const [boardMode, setBoardMode] = useState<DailyBoardMode>('REVEAL');
  const [revealMode, setRevealMode] = useState<RevealMode>('BY_ROW');
  const [perspective, setPerspective] = useState<PerspectiveMode>(initialPerspective);
  const [displayMode, setDisplayMode] = useState<DisplayMode>(initialDisplayMode);
  const [soundEnabled, setSoundEnabled] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);

  // Reveal state
  const [revealedSeatIds, setRevealedSeatIds] = useState<Set<string>>(() => new Set());
  const [countdown, setCountdown] = useState<number | null>(null);
  const [lastHighlightedSeatId, setLastHighlightedSeatId] = useState<string | null>(null);

  // Random presenter picker state
  const [pickedSeatId, setPickedSeatId] = useState<string | null>(null);
  const [calledSeatIds, setCalledSeatIds] = useState<Set<string>>(() => new Set());
  const [excludeCalled, setExcludeCalled] = useState(true);

  // Group order & timer state
  const [groupOrder, setGroupOrder] = useState<string[]>([]);
  const [timerSeconds, setTimerSeconds] = useState(300); // default 5 min
  const [timerRunning, setTimerRunning] = useState(false);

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

  // Cooperative timer tick
  useEffect(() => {
    if (!timerRunning) return;
    if (timerSeconds <= 0) {
      setTimerRunning(false);
      playRevealTone('fanfare', soundEnabled);
      return;
    }
    const id = window.setInterval(() => {
      setTimerSeconds((prev) => {
        if (prev <= 1) {
          setTimerRunning(false);
          playRevealTone('fanfare', soundEnabled);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [soundEnabled, timerRunning, timerSeconds]);

  const pickRandomPresenter = useCallback(() => {
    const pool = excludeCalled
      ? occupiedSeatIds.filter((sid) => !calledSeatIds.has(sid))
      : occupiedSeatIds;
    if (pool.length === 0) return;
    const chosen = pool[Math.floor(Math.random() * pool.length)];
    setPickedSeatId(chosen);
    setCalledSeatIds((prev) => {
      const next = new Set(prev);
      next.add(chosen);
      return next;
    });
    playRevealTone('flip', soundEnabled);
  }, [calledSeatIds, excludeCalled, occupiedSeatIds, soundEnabled]);

  const shuffleGroupOrder = useCallback(() => {
    const copy = [...orderedGroupIds];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    setGroupOrder(copy);
    playRevealTone('fanfare', soundEnabled);
  }, [orderedGroupIds, soundEnabled]);

  const revealNextStep = useCallback(() => {
    if (boardMode === 'PICKER') {
      pickRandomPresenter();
      return;
    }
    if (boardMode !== 'REVEAL' || countdown !== null) return;

    if (revealMode === 'ALL') {
      if (revealedSeatIds.size >= occupiedSeatIds.length) {
        resetHidden();
      } else {
        startCountdownReveal();
      }
      return;
    }

    if (revealMode === 'BY_ROW') {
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
    boardMode,
    countdown,
    layout.rows,
    layout.seats,
    occupiedSeatIds,
    orderedGroupIds,
    pickRandomPresenter,
    resetHidden,
    revealMode,
    revealedSeatIds,
    soundEnabled,
    startCountdownReveal,
  ]);

  const toggleSingleSeatReveal = (seatId: string) => {
    if (boardMode === 'PICKER') {
      setPickedSeatId(seatId);
      setCalledSeatIds((prev) => {
        const next = new Set(prev);
        if (next.has(seatId)) next.delete(seatId);
        else next.add(seatId);
        return next;
      });
      return;
    }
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
      // Ignore fullscreen denial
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
        if (boardMode === 'REVEAL') {
          e.preventDefault();
          resetHidden();
        }
      } else if (e.key === 'f' || e.key === 'F') {
        e.preventDefault();
        void toggleFullscreen();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [boardMode, onClose, open, resetHidden, revealNextStep, toggleFullscreen]);

  if (!open) return null;

  const revealedCount = revealedSeatIds.size;
  const totalCount = occupiedSeatIds.length;
  const isAllRevealed = totalCount > 0 && revealedCount >= totalCount;
  const showNames = displayMode !== 'ANON_ONLY';
  const useGroupColors = displayMode === 'GROUP_COLOR' || layout.mode === 'GROUPS';

  const pickedAnonId = pickedSeatId ? assignments[pickedSeatId] : undefined;
  const pickedName =
    typeof pickedAnonId === 'number'
      ? showNames && roster[pickedAnonId]?.name?.trim()
        ? `${pickedAnonId}번 ${roster[pickedAnonId].name.trim()}`
        : `${pickedAnonId}번`
      : null;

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
      aria-label="교실 TV 발표 및 데일리 수업 보드"
      data-testid="seat-reveal-modal"
      className="fixed inset-0 z-50 flex flex-col bg-[#F6F4EE] text-[#18221E] overflow-y-auto"
    >
      {/* Top Bar */}
      <header className="sticky top-0 z-20 flex flex-wrap items-center justify-between gap-3 border-b border-[#DEDAD0] bg-[#FDFCFA]/95 px-5 py-3 backdrop-blur-sm">
        <div className="flex flex-wrap items-center gap-3">
          <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-[#1F4A3C] text-white">
            <Sparkles className="h-5 w-5" />
          </span>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-lg font-extrabold tracking-tight text-[#14201C]">
                {layout.className || '학급'} 교실 보드
              </h2>
              {boardMode === 'REVEAL' && (
                <span className="tabular-nums rounded-full bg-[#EBF3EF] px-2.5 py-0.5 text-xs font-bold text-[#1F4A3C]">
                  공개 {revealedCount} / {totalCount}명
                </span>
              )}
              {boardMode === 'PICKER' && (
                <span className="tabular-nums rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-bold text-amber-900">
                  발표 완료 {calledSeatIds.size} / {totalCount}명
                </span>
              )}
            </div>
            <p className="text-[11px] text-[#5B6B64]">
              발표 전용 화면 · Space: 실행 · F: 전체화면 · Esc: 닫기
            </p>
          </div>

          {/* 3-mode Daily Board Switcher */}
          <div
            role="tablist"
            aria-label="교실 보드 기능 선택"
            className="inline-flex rounded-xl border border-[#DAD5CA] bg-[#F2EFE8] p-1 text-xs font-bold"
          >
            <button
              type="button"
              role="tab"
              aria-selected={boardMode === 'REVEAL'}
              onClick={() => setBoardMode('REVEAL')}
              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 transition ${
                boardMode === 'REVEAL'
                  ? 'bg-white text-[#16352B] shadow-xs'
                  : 'text-[#5B6B64] hover:text-[#18221E]'
              }`}
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>새 자리 공개</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={boardMode === 'PICKER'}
              onClick={() => setBoardMode('PICKER')}
              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 transition ${
                boardMode === 'PICKER'
                  ? 'bg-white text-[#16352B] shadow-xs'
                  : 'text-[#5B6B64] hover:text-[#18221E]'
              }`}
            >
              <Dices className="h-3.5 w-3.5" />
              <span>발표자 추첨</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={boardMode === 'GROUP_TIMER'}
              onClick={() => setBoardMode('GROUP_TIMER')}
              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 transition ${
                boardMode === 'GROUP_TIMER'
                  ? 'bg-white text-[#16352B] shadow-xs'
                  : 'text-[#5B6B64] hover:text-[#18221E]'
              }`}
            >
              <Timer className="h-3.5 w-3.5" />
              <span>모둠 순서·타이머</span>
            </button>
          </div>
        </div>

        {/* Right Controls */}
        <div className="flex flex-wrap items-center gap-2">
          {boardMode === 'REVEAL' && (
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
                  className={`rounded-lg px-2 py-1 transition ${
                    revealMode === item.mode
                      ? 'bg-white text-[#16352B] shadow-xs'
                      : 'text-[#5B6B64] hover:text-[#18221E]'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          )}

          {boardMode !== 'GROUP_TIMER' && (
            <>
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
            </>
          )}

          <button
            type="button"
            onClick={() => setSoundEnabled((v) => !v)}
            aria-label={soundEnabled ? '효과음 끄기' : '효과음 켜기'}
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

      {/* Main Stage */}
      {boardMode === 'GROUP_TIMER' ? (
        <div className="mx-auto grid w-full max-w-5xl flex-1 grid-cols-1 gap-6 px-6 py-8 md:grid-cols-2 items-start">
          {/* Cooperative Learning Countdown Timer */}
          <section className="rounded-2xl border border-[#DEDAD0] bg-white p-6 shadow-sm text-center space-y-5">
            <div className="flex items-center justify-center gap-2 text-sm font-extrabold text-[#1F4A3C]">
              <Timer className="h-5 w-5" />
              <span>협동학습 타이머</span>
            </div>

            <div
              data-testid="classroom-timer-display"
              className={`tabular-nums text-7xl font-black tracking-tight ${
                timerSeconds <= 10 && timerSeconds > 0
                  ? 'text-red-600'
                  : timerSeconds === 0
                    ? 'text-amber-600'
                    : 'text-[#14201C]'
              }`}
            >
              {formatTimerSeconds(timerSeconds)}
            </div>

            <div className="flex flex-wrap items-center justify-center gap-2">
              {[60, 180, 300, 600, 900].map((sec) => (
                <button
                  key={sec}
                  type="button"
                  onClick={() => {
                    setTimerRunning(false);
                    setTimerSeconds(sec);
                  }}
                  className="rounded-lg border border-[#D4CFC3] bg-[#FAF9F5] px-3 py-1.5 text-xs font-bold text-[#18221E] hover:bg-[#EBF3EF]"
                >
                  {sec / 60}분
                </button>
              ))}
            </div>

            <div className="flex items-center justify-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => setTimerRunning((r) => !r)}
                className="inline-flex items-center gap-2 rounded-xl bg-[#1F4A3C] px-6 py-3 text-sm font-extrabold text-white shadow-sm hover:bg-[#15352B]"
              >
                {timerRunning ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4 fill-current" />}
                <span>{timerRunning ? '일시정지' : '타이머 시작'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setTimerRunning(false);
                  setTimerSeconds(300);
                }}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#D4CFC3] bg-white px-4 py-3 text-xs font-bold text-[#2A3933] hover:bg-[#F7F5F0]"
              >
                <RotateCcw className="h-4 w-4" />
                <span>초기화</span>
              </button>
            </div>
          </section>

          {/* Group Presentation Order Randomizer */}
          <section className="rounded-2xl border border-[#DEDAD0] bg-white p-6 shadow-sm space-y-5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-extrabold text-[#1F4A3C]">
                <Users className="h-5 w-5" />
                <span>모둠·분단 발표 순서 추첨</span>
              </div>
              <button
                type="button"
                onClick={shuffleGroupOrder}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#1F4A3C] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#15352B]"
              >
                <Shuffle className="h-3.5 w-3.5" />
                <span>순서 무작위 추첨</span>
              </button>
            </div>

            {groupOrder.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[#D8D3C8] bg-[#FAF9F5] py-12 text-center text-xs text-[#63736C]">
                <strong>[순서 무작위 추첨]</strong>을 누르면 현재 배치된{' '}
                {orderedGroupIds.length}개 모둠·분단의 발표 순서가 공정하게 결정됩니다.
              </div>
            ) : (
              <ol className="space-y-2.5">
                {groupOrder.map((gid, idx) => {
                  const label = gid.startsWith('G')
                    ? `${gid.replace('G', '')}모둠`
                    : `${gid.replace('C', '')}분단`;
                  return (
                    <li
                      key={gid}
                      className="flex items-center gap-3 rounded-xl border border-[#E2DDD3] bg-[#FCFBF8] px-4 py-3"
                    >
                      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#1F4A3C] text-xs font-black text-white tabular-nums">
                        {idx + 1}
                      </span>
                      <span className="text-base font-extrabold text-[#14201C]">{label}</span>
                    </li>
                  );
                })}
              </ol>
            )}
          </section>
        </div>
      ) : (
        <div className="relative mx-auto flex w-full max-w-[1440px] flex-1 flex-col justify-center gap-5 px-6 py-6">
          {/* Countdown Overlay */}
          {boardMode === 'REVEAL' && countdown !== null && (
            <div className="pointer-events-none fixed inset-0 z-30 flex items-center justify-center bg-[#14201C]/35 backdrop-blur-[2px]">
              <div className="reveal-countdown-pop flex h-44 w-44 items-center justify-center rounded-full border-4 border-white bg-[#1F4A3C] text-7xl font-black text-white shadow-2xl tabular-nums">
                {countdown}
              </div>
            </div>
          )}

          {/* Presenter Spotlight Banner */}
          {boardMode === 'PICKER' && pickedName && (
            <div
              data-testid="picked-presenter-banner"
              className="mx-auto flex items-center gap-3 rounded-2xl border-2 border-amber-400 bg-amber-50 px-6 py-3 shadow-sm"
            >
              <Dices className="h-6 w-6 text-amber-700" />
              <span className="text-sm font-bold text-amber-900">당첨 발표자:</span>
              <span className="text-2xl font-black text-[#14201C]">{pickedName}</span>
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
                      const isRevealed =
                        boardMode === 'PICKER' || revealedSeatIds.has(seat.seatId);
                      const isPickedNow = boardMode === 'PICKER' && pickedSeatId === seat.seatId;
                      const isCalled = boardMode === 'PICKER' && calledSeatIds.has(seat.seatId);
                      const isHighlighted =
                        boardMode === 'REVEAL' && lastHighlightedSeatId === seat.seatId;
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
                            isPickedNow
                              ? 'border-amber-500 bg-amber-100 ring-4 ring-amber-400 scale-[1.04] shadow-lg'
                              : isRevealed
                                ? `${
                                    isCalled
                                      ? 'bg-[#EFECE4] border-[#CFCAC0] opacity-55'
                                      : useGroupColors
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
                              {isCalled && !isPickedNow && (
                                <span className="absolute top-1.5 right-2 rounded bg-[#18221E]/10 px-1.5 py-0.5 text-[10px] font-bold text-[#4E5E57]">
                                  발표완료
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
      )}

      {/* Footer Actions */}
      {boardMode === 'REVEAL' && (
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
      )}

      {boardMode === 'PICKER' && (
        <footer className="sticky bottom-0 z-20 flex flex-wrap items-center justify-center gap-3 border-t border-[#DEDAD0] bg-[#FDFCFA]/95 px-5 py-3.5 backdrop-blur-sm">
          <button
            type="button"
            onClick={pickRandomPresenter}
            disabled={excludeCalled && calledSeatIds.size >= occupiedSeatIds.length}
            className="inline-flex items-center gap-2 rounded-xl bg-[#1F4A3C] px-6 py-2.5 text-sm font-extrabold text-white shadow-sm transition hover:bg-[#15352B] disabled:opacity-45"
          >
            <Dices className="h-4 w-4" />
            <span>랜덤 발표자 추첨</span>
          </button>

          <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-[#D4CFC3] bg-white px-3.5 py-2 text-xs font-bold text-[#2A3933]">
            <input
              type="checkbox"
              checked={excludeCalled}
              onChange={(e) => setExcludeCalled(e.target.checked)}
              className="h-4 w-4 accent-[#1F4A3C]"
            />
            <span>기발표 학생 자동 제외</span>
          </label>

          <button
            type="button"
            onClick={() => {
              setPickedSeatId(null);
              setCalledSeatIds(new Set());
            }}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#D4CFC3] bg-white px-4 py-2.5 text-xs font-bold text-[#2A3933] hover:bg-[#F7F5F0]"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>발표 이력 초기화</span>
          </button>
        </footer>
      )}
    </div>
  );
}
