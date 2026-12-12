import type {
  ClassroomLayout,
  DisplayMode,
  ExportTheme,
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
  theme?: ExportTheme;
  roleLabelsByStudent?: Record<number, string>;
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
  const {
    layout,
    assignments,
    roster,
    perspective,
    displayMode,
    subtitle,
    theme = 'CLASSIC',
    roleLabelsByStudent,
  } = options;
  const { rowOrder, colSlots } = buildVisualGridOrder(layout, perspective);
  const seatLookup = new Map<string, SeatCell>(
    layout.seats.map((s) => [`${s.row}-${s.col}`, s]),
  );

  const hasAnyRoles = Boolean(roleLabelsByStudent && Object.keys(roleLabelsByStudent).length > 0);
  const themeColors =
    theme === 'MONO'
      ? {
          paper: '#FFFFFF',
          accent: '#111111',
          boardBg: '#FFFFFF',
          boardBorder: '#111111',
          boardText: '#111111',
          cardBg: '#FFFFFF',
          cardBorder: '#1E293B',
          emptyBg: '#FAFAFA',
          roleText: '#333333',
        }
      : theme === 'PASTEL'
        ? {
            paper: '#F6F8FE',
            accent: '#5B76B2',
            boardBg: '#5B76B2',
            boardBorder: '#435E99',
            boardText: '#FFFFFF',
            cardBg: '#FFFFFF',
            cardBorder: '#B7C6E6',
            emptyBg: '#EEF2FA',
            roleText: '#3B5591',
          }
        : {
            paper: '#F7F5F0',
            accent: '#1F4A3C',
            boardBg: '#1F4A3C',
            boardBorder: '#133127',
            boardText: '#FFFFFF',
            cardBg: '#FFFFFF',
            cardBorder: '#CBD5E1',
            emptyBg: '#ECEAE4',
            roleText: '#1F4A3C',
          };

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
  const seatH = hasAnyRoles ? 120 : 104;
  const gridHeight = rowOrder.length * seatH + Math.max(0, rowOrder.length - 1) * gap;
  const height = headerHeight + boardHeight + gridHeight + 170;

  const canvas = document.createElement('canvas');
  canvas.width = width * scale;
  canvas.height = height * scale;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.scale(scale, scale);

  // Background paper
  ctx.fillStyle = themeColors.paper;
  ctx.fillRect(0, 0, width, height);

  // Subtle top bar accent
  ctx.fillStyle = themeColors.accent;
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
    ctx.fillStyle = themeColors.boardBg;
    ctx.fill();
    ctx.strokeStyle = themeColors.boardBorder;
    ctx.lineWidth = 3;
    ctx.stroke();

    ctx.fillStyle = themeColors.boardText;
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
  const useGroupColors =
    theme !== 'MONO' && (displayMode === 'GROUP_COLOR' || layout.mode === 'GROUPS');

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
        ctx.fillStyle = themeColors.emptyBg;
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
        ctx.fillStyle = palette ? palette.bg : themeColors.cardBg;
        ctx.fill();
        ctx.strokeStyle = palette ? palette.border : themeColors.cardBorder;
        ctx.lineWidth = 2;
        ctx.stroke();

        // Group / row top micro-label
        if (seat.groupId && (layout.mode === 'GROUPS' || (layout.mode === 'CUSTOM' && seat.groupId.startsWith('G')))) {
          ctx.fillStyle = palette ? palette.badge : '#475569';
          ctx.font = '600 13px "Pretendard Variable", "Apple SD Gothic Neo", sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'top';
          ctx.fillText(`${seat.groupId.replace('G', '')}모둠`, cursorX + seatW / 2, y + 10);
        }

        if (typeof anonId === 'number') {
          const entry = roster[anonId];
          const cleanName = entry?.name?.trim() ?? '';
          const hasName = showNames && cleanName.length > 0;
          const roleLabel = roleLabelsByStudent?.[anonId];
          ctx.fillStyle = '#14201C';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';

          if (hasName) {
            const nameFontSize = cleanName.length >= 4 || seatW < 140 ? 19 : 23;
            ctx.font = '700 15px "Pretendard Variable", "Apple SD Gothic Neo", sans-serif';
            ctx.fillStyle = '#475569';
            ctx.fillText(`${anonId}번`, cursorX + seatW / 2, y + (hasAnyRoles ? 38 : layout.mode === 'GROUPS' ? 44 : 36));
            ctx.fillStyle = '#0F172A';
            ctx.font = `700 ${nameFontSize}px "Pretendard Variable", "Apple SD Gothic Neo", sans-serif`;
            ctx.fillText(cleanName, cursorX + seatW / 2, y + (hasAnyRoles ? 66 : layout.mode === 'GROUPS' ? 74 : 68), seatW - 14);
          } else {
            ctx.font = '700 25px "Pretendard Variable", "Apple SD Gothic Neo", sans-serif';
            ctx.fillText(
              formatStudentLocalLabel(anonId, roster, false),
              cursorX + seatW / 2,
              y + (hasAnyRoles ? 52 : layout.mode === 'GROUPS' ? 60 : 54),
            );
          }

          if (roleLabel) {
            ctx.fillStyle = themeColors.roleText;
            ctx.font = '600 13px "Pretendard Variable", "Apple SD Gothic Neo", sans-serif';
            ctx.fillText(`[${roleLabel}]`, cursorX + seatW / 2, y + seatH - 18, seatW - 14);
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
