import type {
  ClassroomLayout,
  DisplayMode,
  LocalRosterMap,
  PerspectiveMode,
  SeatCell,
} from '../../types/seating';
import { formatStudentLocalLabel } from '../privacy/localNameMapper';
import { buildVisualGridOrder } from './templates/seatingSectionXml';

export interface ExportPngOptions {
  layout: ClassroomLayout;
  assignments: Record<string, number>;
  roster: LocalRosterMap;
  perspective: PerspectiveMode;
  displayMode: DisplayMode;
  subtitle?: string;
}

const GROUP_PALETTE = [
  { bg: '#ECFDF5', border: '#10B981', badge: '#047857' },
  { bg: '#EFF6FF', border: '#3B82F6', badge: '#1D4ED8' },
  { bg: '#FFFBEB', border: '#F59E0B', badge: '#B45309' },
  { bg: '#FDF2F8', border: '#EC4899', badge: '#BE185D' },
  { bg: '#F5F3FF', border: '#8B5CF6', badge: '#6D28D9' },
  { bg: '#ECFEFF', border: '#06B6D4', badge: '#0E7490' },
  { bg: '#FFF7ED', border: '#F97316', badge: '#C2410C' },
  { bg: '#F0FDF4', border: '#22C55E', badge: '#15803D' },
  { bg: '#FEF2F2', border: '#EF4444', badge: '#B91C1C' },
];

function groupColorFor(groupId?: string) {
  if (!groupId) return GROUP_PALETTE[0];
  const num = Number(groupId.replace(/\D/g, '')) || 1;
  return GROUP_PALETTE[(num - 1) % GROUP_PALETTE.length];
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/**
 * Renders a crisp high-DPI classroom seating chart PNG using HTML5 Canvas and triggers download.
 */
export function exportSeatingPng(options: ExportPngOptions): void {
  const { layout, assignments, roster, perspective, displayMode, subtitle } = options;
  const { rowOrder, colSlots } = buildVisualGridOrder(layout, perspective);
  const seatLookup = new Map<string, SeatCell>(
    layout.seats.map((s) => [`${s.row}-${s.col}`, s]),
  );

  const scale = 2;
  const width = 1600;
  const paddingX = 72;
  const headerHeight = 120;
  const boardHeight = 64;
  const gap = 14;
  const aisleWidth = 34;

  const seatColCount = colSlots.filter((s) => s.type === 'SEAT').length;
  const aisleCount = colSlots.filter((s) => s.type === 'AISLE').length;
  const gridWidth = width - paddingX * 2;
  const totalGaps = Math.max(0, colSlots.length - 1) * gap;
  const seatW = Math.floor((gridWidth - aisleCount * aisleWidth - totalGaps) / Math.max(1, seatColCount));
  const seatH = 104;
  const gridHeight = rowOrder.length * seatH + Math.max(0, rowOrder.length - 1) * gap;
  const height = headerHeight + boardHeight + gridHeight + 170;

  const canvas = document.createElement('canvas');
  canvas.width = width * scale;
  canvas.height = height * scale;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.scale(scale, scale);

  // Background paper
  ctx.fillStyle = '#F7F5F0';
  ctx.fillRect(0, 0, width, height);

  // Subtle top bar accent
  ctx.fillStyle = '#1F4A3C';
  ctx.fillRect(0, 0, width, 10);

  // Title & subtitle
  ctx.fillStyle = '#14201C';
  ctx.font = '700 34px "Pretendard Variable", "Apple SD Gothic Neo", "Malgun Gothic", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(`${layout.className || '학급'} 자리 배치표`, width / 2, 58);

  const viewText =
    perspective === 'STUDENT' ? '학생 시점 (칠판 위)' : '교사 시점 (교탁 기준 · 좌우 반전)';
  ctx.fillStyle = '#55665F';
  ctx.font = '500 18px "Pretendard Variable", "Apple SD Gothic Neo", "Malgun Gothic", sans-serif';
  ctx.fillText(subtitle ? `${viewText} · ${subtitle}` : viewText, width / 2, 96);

  const drawChalkboard = (y: number) => {
    const bw = Math.min(720, gridWidth * 0.6);
    const bx = (width - bw) / 2;
    drawRoundedRect(ctx, bx, y, bw, boardHeight, 12);
    ctx.fillStyle = '#1F4A3C';
    ctx.fill();
    ctx.strokeStyle = '#133127';
    ctx.lineWidth = 3;
    ctx.stroke();

    ctx.fillStyle = '#FFFFFF';
    ctx.font = '700 24px "Pretendard Variable", "Apple SD Gothic Neo", "Malgun Gothic", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(perspective === 'STUDENT' ? '칠   판' : '칠   판  (교 탁)', width / 2, y + boardHeight / 2);
  };

  const gridStartY = perspective === 'STUDENT' ? headerHeight + boardHeight + 40 : headerHeight + 24;
  if (perspective === 'STUDENT') {
    drawChalkboard(headerHeight + 8);
  }

  // Draw seats
  const showNames = displayMode !== 'ANON_ONLY';
  const useGroupColors = displayMode === 'GROUP_COLOR' || layout.mode === 'GROUPS';

  rowOrder.forEach((origRow, rIdx) => {
    const y = gridStartY + rIdx * (seatH + gap);
    let cursorX = paddingX;

    colSlots.forEach((slot) => {
      if (slot.type === 'AISLE') {
        cursorX += aisleWidth + gap;
        return;
      }

      const seat = seatLookup.get(`${origRow}-${slot.originalCol}`);
      if (!seat || seat.disabled) {
        drawRoundedRect(ctx, cursorX, y, seatW, seatH, 12);
        ctx.fillStyle = '#ECEAE4';
        ctx.fill();
        ctx.setLineDash([6, 6]);
        ctx.strokeStyle = '#CBD5E1';
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.fillStyle = '#94A3B8';
        ctx.font = '500 16px "Pretendard Variable", "Apple SD Gothic Neo", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('빈자리', cursorX + seatW / 2, y + seatH / 2);
      } else {
        const anonId = assignments[seat.seatId];
        const palette = useGroupColors ? groupColorFor(seat.groupId) : null;

        drawRoundedRect(ctx, cursorX, y, seatW, seatH, 12);
        ctx.fillStyle = palette ? palette.bg : '#FFFFFF';
        ctx.fill();
        ctx.strokeStyle = palette ? palette.border : '#CBD5E1';
        ctx.lineWidth = 2;
        ctx.stroke();

        // Group / row top micro-label
        if (seat.groupId && layout.mode === 'GROUPS') {
          ctx.fillStyle = palette ? palette.badge : '#475569';
          ctx.font = '600 13px "Pretendard Variable", "Apple SD Gothic Neo", sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'top';
          ctx.fillText(`${seat.groupId.replace('G', '')}모둠`, cursorX + seatW / 2, y + 12);
        }

        if (typeof anonId === 'number') {
          const entry = roster[anonId];
          const hasName = showNames && Boolean(entry?.name?.trim());
          ctx.fillStyle = '#14201C';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';

          if (hasName) {
            ctx.font = '700 16px "Pretendard Variable", "Apple SD Gothic Neo", sans-serif';
            ctx.fillStyle = '#475569';
            ctx.fillText(`${anonId}번`, cursorX + seatW / 2, y + (layout.mode === 'GROUPS' ? 46 : 36));
            ctx.fillStyle = '#0F172A';
            ctx.font = '700 24px "Pretendard Variable", "Apple SD Gothic Neo", sans-serif';
            ctx.fillText(entry.name.trim(), cursorX + seatW / 2, y + (layout.mode === 'GROUPS' ? 76 : 68));
          } else {
            ctx.font = '700 26px "Pretendard Variable", "Apple SD Gothic Neo", sans-serif';
            ctx.fillText(
              formatStudentLocalLabel(anonId, roster, false),
              cursorX + seatW / 2,
              y + (layout.mode === 'GROUPS' ? 60 : 54),
            );
          }
        } else {
          ctx.fillStyle = '#94A3B8';
          ctx.font = '500 16px "Pretendard Variable", "Apple SD Gothic Neo", sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText('미배정', cursorX + seatW / 2, y + seatH / 2);
        }
      }

      cursorX += seatW + gap;
    });
  });

  if (perspective === 'TEACHER') {
    drawChalkboard(gridStartY + gridHeight + 36);
  }

  // Footer stamp
  ctx.fillStyle = '#788781';
  ctx.font = '500 14px "Pretendard Variable", "Apple SD Gothic Neo", sans-serif';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'bottom';
  const dateStr = new Date().toLocaleDateString('ko-KR');
  ctx.fillText(`SeatCraft 공정 배정 · ${dateStr}`, width - paddingX, height - 22);

  // Trigger download
  const link = document.createElement('a');
  const viewTag = perspective === 'STUDENT' ? '학생시점' : '교사시점';
  const safeClass = (layout.className || '학급').replace(/[^\w가-힣-]/g, '_');
  link.download = `${safeClass}_좌석표_${viewTag}.png`;
  link.href = canvas.toDataURL('image/png');
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}
