import type { ClassroomRole, LocalRosterMap, RoleCategory } from '../../types/seating';
import { formatStudentLocalLabel } from '../privacy/localNameMapper';

export interface ExportRolePngOptions {
  className: string;
  roles: ClassroomRole[];
  /** Map of anonId -> roleId */
  assignments: Record<number, string>;
  roster: LocalRosterMap;
  showNames: boolean;
  subtitle?: string;
}

const CATEGORY_COLORS: Record<RoleCategory, { bg: string; border: string; badgeBg: string; badgeText: string }> = {
  학습: { bg: '#F0F9FF', border: '#7DD3FC', badgeBg: '#E0F2FE', badgeText: '#075985' },
  생활: { bg: '#ECFDF5', border: '#6EE7B7', badgeBg: '#D1FAE5', badgeText: '#065F46' },
  환경: { bg: '#FFFBEB', border: '#FCD34D', badgeBg: '#FEF3C7', badgeText: '#92400E' },
  봉사: { bg: '#F5F3FF', border: '#C4B5FD', badgeBg: '#EDE9FE', badgeText: '#5B21B6' },
};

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
 * Renders a crisp high-DPI 1-student-1-role assignment poster PNG using HTML5 Canvas.
 */
export function exportRolePng(options: ExportRolePngOptions): void {
  const { className, roles, assignments, roster, showNames, subtitle } = options;

  const membersByRole = new Map<string, number[]>();
  for (const [idStr, roleId] of Object.entries(assignments)) {
    const id = Number(idStr);
    const list = membersByRole.get(roleId) ?? [];
    list.push(id);
    membersByRole.set(roleId, list);
  }
  for (const list of membersByRole.values()) {
    list.sort((a, b) => a - b);
  }

  const scale = 2;
  const width = 1600;
  const paddingX = 72;
  const headerHeight = 132;
  const gap = 20;
  const cols = 2;
  const cardW = Math.floor((width - paddingX * 2 - gap * (cols - 1)) / cols);
  const cardH = 148;
  const rowsCount = Math.max(1, Math.ceil(roles.length / cols));
  const contentHeight = rowsCount * cardH + Math.max(0, rowsCount - 1) * gap;
  const height = headerHeight + contentHeight + 92;

  const canvas = document.createElement('canvas');
  canvas.width = width * scale;
  canvas.height = height * scale;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.scale(scale, scale);

  // Paper background
  ctx.fillStyle = '#F7F5F0';
  ctx.fillRect(0, 0, width, height);

  // Top emerald accent bar
  ctx.fillStyle = '#1F4A3C';
  ctx.fillRect(0, 0, width, 10);

  // Header
  ctx.fillStyle = '#14201C';
  ctx.font = '700 34px "Pretendard Variable", "Apple SD Gothic Neo", "Malgun Gothic", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(`${className || '학급'} 1인 1역할 배정표`, width / 2, 60);

  ctx.fillStyle = '#55665F';
  ctx.font = '500 18px "Pretendard Variable", "Apple SD Gothic Neo", "Malgun Gothic", sans-serif';
  const dateStr = new Date().toLocaleDateString('ko-KR');
  ctx.fillText(subtitle || `공정 순환 배정 · ${dateStr} · SeatCraft`, width / 2, 98);

  // Role cards
  roles.forEach((role, idx) => {
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const x = paddingX + col * (cardW + gap);
    const y = headerHeight + row * (cardH + gap);
    const palette = CATEGORY_COLORS[role.category] ?? CATEGORY_COLORS['생활'];

    drawRoundedRect(ctx, x, y, cardW, cardH, 16);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    ctx.strokeStyle = palette.border;
    ctx.lineWidth = 2;
    ctx.stroke();

    // Category pill
    drawRoundedRect(ctx, x + 20, y + 18, 56, 26, 8);
    ctx.fillStyle = palette.badgeBg;
    ctx.fill();
    ctx.fillStyle = palette.badgeText;
    ctx.font = '700 14px "Pretendard Variable", "Apple SD Gothic Neo", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(role.category, x + 48, y + 31);

    // Role title + capacity
    ctx.fillStyle = '#14201C';
    ctx.font = '700 22px "Pretendard Variable", "Apple SD Gothic Neo", sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(role.name, x + 88, y + 31);

    ctx.fillStyle = '#63736C';
    ctx.font = '600 14px "Pretendard Variable", "Apple SD Gothic Neo", sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(`정원 ${role.capacity}명`, x + cardW - 22, y + 31);

    // Description
    ctx.fillStyle = '#5B6B64';
    ctx.font = '500 14px "Pretendard Variable", "Apple SD Gothic Neo", sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(role.description, x + 22, y + 64, cardW - 44);

    // Divider
    ctx.strokeStyle = '#EFECE4';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x + 20, y + 84);
    ctx.lineTo(x + cardW - 20, y + 84);
    ctx.stroke();

    // Assigned students chips
    const members = membersByRole.get(role.id) ?? [];
    if (members.length === 0) {
      ctx.fillStyle = '#94A3B8';
      ctx.font = '500 16px "Pretendard Variable", "Apple SD Gothic Neo", sans-serif';
      ctx.fillText('미배정', x + 22, y + 114);
    } else {
      let chipX = x + 20;
      const chipY = y + 96;
      const chipH = 34;
      ctx.font = '700 16px "Pretendard Variable", "Apple SD Gothic Neo", sans-serif';
      for (const anonId of members) {
        const label = formatStudentLocalLabel(anonId, roster, showNames);
        const textW = ctx.measureText(label).width;
        const chipW = Math.min(200, Math.ceil(textW) + 24);
        if (chipX + chipW > x + cardW - 18) break;

        drawRoundedRect(ctx, chipX, chipY, chipW, chipH, 10);
        ctx.fillStyle = palette.bg;
        ctx.fill();
        ctx.strokeStyle = palette.border;
        ctx.lineWidth = 1.5;
        ctx.stroke();

        ctx.fillStyle = '#14201C';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(label, chipX + chipW / 2, chipY + chipH / 2);

        chipX += chipW + 10;
      }
    }
  });

  // Footer stamp
  ctx.fillStyle = '#788781';
  ctx.font = '500 14px "Pretendard Variable", "Apple SD Gothic Neo", sans-serif';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'bottom';
  ctx.fillText(`SeatCraft 1인 1역할 공정 배정 · ${dateStr}`, width - paddingX, height - 24);

  const link = document.createElement('a');
  const safeClass = (className || '학급').replace(/[^\w가-힣-]/g, '_');
  link.download = `${safeClass}_1인1역할_배정표.png`;
  link.href = canvas.toDataURL('image/png');
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}
