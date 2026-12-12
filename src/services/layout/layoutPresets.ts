import type {
  ClassroomLayout,
  LayoutMode,
  SchoolLevelPreset,
  SeatCell,
} from '../../types/seating';

export function makeSeatId(row: number, col: number): string {
  return `R${row}C${col}`;
}

export function getActiveSeats(layout: ClassroomLayout): SeatCell[] {
  return layout.seats.filter((s) => !s.disabled);
}

/**
 * Generates a classroom layout preset tailored to a target student count.
 */
export function createPresetLayout(
  mode: LayoutMode,
  studentCount: number,
  options?: { groupSize?: 4 | 6; className?: string },
): ClassroomLayout {
  const className = options?.className ?? '5학년 3반';
  const count = Math.max(4, Math.min(40, studentCount));

  if (mode === 'PAIR_COLUMNS') {
    // 3 or 4 columns of 2-student pairs (6 or 8 cols)
    const pairCols = count <= 20 ? 3 : 4;
    const cols = pairCols * 2;
    const rows = Math.max(3, Math.ceil(count / cols));
    const totalCells = rows * cols;
    const seats: SeatCell[] = [];

    for (let r = 1; r <= rows; r++) {
      for (let c = 1; c <= cols; c++) {
        const pairGroupIdx = Math.ceil(c / 2);
        seats.push({
          seatId: makeSeatId(r, c),
          row: r,
          col: c,
          pairId: `P-${r}-${pairGroupIdx}`,
          groupId: `C${pairGroupIdx}`,
          disabled: false,
        });
      }
    }

    // Disable trailing seats in the back row if there are excess seats
    let excess = totalCells - count;
    if (excess > 0) {
      // Disable symmetrically from back-row edges inward
      const backRowSeats = seats.filter((s) => s.row === rows);
      let left = 0;
      let right = backRowSeats.length - 1;
      let pickRight = true;
      while (excess > 0 && left <= right) {
        const target = pickRight ? backRowSeats[right--] : backRowSeats[left++];
        target.disabled = true;
        excess--;
        pickRight = !pickRight;
      }
    }

    const aisleAfterCols: number[] = [];
    for (let c = 2; c < cols; c += 2) {
      aisleAfterCols.push(c);
    }

    return {
      mode: 'PAIR_COLUMNS',
      rows,
      cols,
      seats,
      aisleAfterCols,
      className,
    };
  }

  if (mode === 'GROUPS') {
    const groupSize: 4 | 6 = options?.groupSize ?? 4;
    // Arrange clusters of 2x2 (4-person) or 2x3 (6-person)
    const cols = 6; // 3 clusters across (2 cols each)
    const clusterHeight = groupSize === 4 ? 2 : 3;
    const clustersNeeded = Math.ceil(count / groupSize);
    const clusterRows = Math.max(2, Math.ceil(clustersNeeded / 3));
    const rows = clusterRows * clusterHeight;
    const seats: SeatCell[] = [];

    for (let r = 1; r <= rows; r++) {
      for (let c = 1; c <= cols; c++) {
        const clusterCol = Math.ceil(c / 2); // 1..3
        const clusterRow = Math.ceil(r / clusterHeight); // 1..clusterRows
        const groupNum = (clusterRow - 1) * 3 + clusterCol;
        seats.push({
          seatId: makeSeatId(r, c),
          row: r,
          col: c,
          groupId: `G${groupNum}`,
          pairId: `P-${r}-${clusterCol}`,
          disabled: false,
        });
      }
    }

    // Balance excess disabled seats starting from the last group backwards
    let excess = rows * cols - count;
    if (excess > 0) {
      // First disable whole unused trailing groups, then 1 seat from back groups
      const maxGroup = clusterRows * 3;
      for (let g = maxGroup; g >= 1 && excess >= groupSize; g--) {
        const gSeats = seats.filter((s) => s.groupId === `G${g}`);
        gSeats.forEach((s) => {
          s.disabled = true;
        });
        excess -= gSeats.length;
      }
      // Remaining excess: disable bottom-right seat of each active group from back
      for (let g = maxGroup; g >= 1 && excess > 0; g--) {
        const activeG = seats.filter((s) => s.groupId === `G${g}` && !s.disabled);
        if (activeG.length > 2) {
          activeG[activeG.length - 1].disabled = true;
          excess--;
        }
      }
      // If still excess, disable remaining from back
      for (let i = seats.length - 1; i >= 0 && excess > 0; i--) {
        if (!seats[i].disabled) {
          seats[i].disabled = true;
          excess--;
        }
      }
    }

    return {
      mode: 'GROUPS',
      rows,
      cols,
      seats,
      groupSize,
      aisleAfterCols: [2, 4],
      className,
    };
  }

  if (mode === 'U_SHAPE') {
    // Perimeter U-shape (left wing, right wing, back row, open front-center)
    const cols = 8;
    const rows = Math.max(5, Math.ceil((count - cols) / 4) + 2);
    const seats: SeatCell[] = [];

    for (let r = 1; r <= rows; r++) {
      for (let c = 1; c <= cols; c++) {
        const isLeftWing = c <= 2;
        const isRightWing = c >= cols - 1;
        const isBackRow = r === rows;
        const isSecondBackRow = r === rows - 1 && count > (rows - 1) * 4 + cols;
        const active = isLeftWing || isRightWing || isBackRow || isSecondBackRow;

        let groupId = 'G3';
        if (isLeftWing && !isBackRow) groupId = 'G1';
        else if (isRightWing && !isBackRow) groupId = 'G2';

        seats.push({
          seatId: makeSeatId(r, c),
          row: r,
          col: c,
          groupId,
          pairId: isLeftWing ? `P-${r}-L` : isRightWing ? `P-${r}-R` : `P-${r}-${Math.ceil(c / 2)}`,
          disabled: !active,
        });
      }
    }

    // Trim extra active seats if more than count
    let activeList = seats.filter((s) => !s.disabled);
    let excess = activeList.length - count;
    if (excess > 0) {
      // Trim from inner columns of row 1 downward
      const trimOrder = activeList
        .slice()
        .sort((a, b) => {
          const aInner = a.col === 2 || a.col === cols - 1 ? 0 : 1;
          const bInner = b.col === 2 || b.col === cols - 1 ? 0 : 1;
          if (aInner !== bInner) return aInner - bInner;
          return a.row - b.row;
        });
      for (const s of trimOrder) {
        if (excess <= 0) break;
        s.disabled = true;
        excess--;
      }
    } else if (excess < 0) {
      // Enable inner seats from back row forward to fit count
      let deficit = -excess;
      for (let r = rows - 1; r >= 1 && deficit > 0; r--) {
        for (let c = 3; c <= cols - 2 && deficit > 0; c++) {
          const seat = seats.find((s) => s.row === r && s.col === c);
          if (seat && seat.disabled) {
            seat.disabled = false;
            deficit--;
          }
        }
      }
    }

    return {
      mode: 'U_SHAPE',
      rows,
      cols,
      seats,
      aisleAfterCols: [2, 6],
      className,
    };
  }

  if (mode === 'EXAM') {
    // 1-student solo desk exam layout (aisle between every single column, no pairId)
    const cols = count <= 18 ? 4 : count <= 25 ? 5 : 6;
    const rows = Math.max(4, Math.ceil(count / cols));
    const seats: SeatCell[] = [];
    for (let r = 1; r <= rows; r++) {
      for (let c = 1; c <= cols; c++) {
        seats.push({
          seatId: makeSeatId(r, c),
          row: r,
          col: c,
          groupId: `C${c}`,
          disabled: false,
        });
      }
    }
    let excess = rows * cols - count;
    for (let i = seats.length - 1; i >= 0 && excess > 0; i--) {
      seats[i].disabled = true;
      excess--;
    }
    const aisleAfterCols: number[] = [];
    for (let c = 1; c < cols; c++) {
      aisleAfterCols.push(c);
    }
    return {
      mode: 'EXAM',
      rows,
      cols,
      seats,
      aisleAfterCols,
      className,
    };
  }

  // CUSTOM: simple grid
  const cols = 6;
  const rows = Math.max(4, Math.ceil(count / cols));
  const seats: SeatCell[] = [];
  for (let r = 1; r <= rows; r++) {
    for (let c = 1; c <= cols; c++) {
      seats.push({
        seatId: makeSeatId(r, c),
        row: r,
        col: c,
        pairId: `P-${r}-${Math.ceil(c / 2)}`,
        groupId: `G${Math.ceil(c / 2)}`,
        disabled: (r - 1) * cols + c > count,
      });
    }
  }

  return {
    mode: 'CUSTOM',
    rows,
    cols,
    seats,
    aisleAfterCols: [2, 4],
    className,
  };
}

/**
 * Resizes layout grid (rows/cols) while preserving mode conventions.
 */
export function resizeLayoutGrid(
  layout: ClassroomLayout,
  newRows: number,
  newCols: number,
): ClassroomLayout {
  const rows = Math.max(2, Math.min(8, newRows));
  const cols = Math.max(2, Math.min(10, newCols));
  const existingMap = new Map(layout.seats.map((s) => [s.seatId, s]));
  const seats: SeatCell[] = [];
  const clusterHeight = layout.groupSize === 6 ? 3 : 2;
  const groupsPerRow = Math.ceil(cols / 2);

  for (let r = 1; r <= rows; r++) {
    for (let c = 1; c <= cols; c++) {
      const seatId = makeSeatId(r, c);
      const prev = existingMap.get(seatId);
      const pairCol = Math.ceil(c / 2);
      const groupNum = (Math.ceil(r / clusterHeight) - 1) * groupsPerRow + pairCol;

      seats.push({
        seatId,
        row: r,
        col: c,
        pairId: `P-${r}-${pairCol}`,
        groupId:
          layout.mode === 'CUSTOM' && prev?.groupId
            ? prev.groupId
            : layout.mode === 'GROUPS' || layout.mode === 'CUSTOM'
              ? `G${groupNum}`
              : `C${pairCol}`,
        disabled: prev ? prev.disabled : false,
      });
    }
  }

  let aisleAfterCols: number[];
  if (layout.mode === 'CUSTOM') {
    aisleAfterCols = layout.aisleAfterCols.filter((c) => c >= 1 && c < cols);
  } else if (layout.mode === 'EXAM') {
    aisleAfterCols = [];
    for (let c = 1; c < cols; c++) {
      aisleAfterCols.push(c);
    }
  } else {
    aisleAfterCols = [];
    for (let c = 2; c < cols; c += 2) {
      aisleAfterCols.push(c);
    }
  }

  return {
    ...layout,
    rows,
    cols,
    seats,
    aisleAfterCols,
  };
}

/**
 * Toggles an aisle separator after a given 1-indexed column (student perspective).
 * Switches layout mode to CUSTOM when user customizes aisles.
 */
export function toggleLayoutAisle(layout: ClassroomLayout, afterCol: number): ClassroomLayout {
  if (afterCol < 1 || afterCol >= layout.cols) return layout;
  const exists = layout.aisleAfterCols.includes(afterCol);
  const nextAisles = exists
    ? layout.aisleAfterCols.filter((c) => c !== afterCol)
    : [...layout.aisleAfterCols, afterCol].sort((a, b) => a - b);

  return {
    ...layout,
    aisleAfterCols: nextAisles,
  };
}

/**
 * Paints a specific seat with a custom group ID (e.g., "G1".."G8") or clears it.
 */
export function paintSeatGroup(
  layout: ClassroomLayout,
  seatId: string,
  groupId: string | undefined,
): ClassroomLayout {
  return {
    ...layout,
    seats: layout.seats.map((s) =>
      s.seatId === seatId
        ? {
            ...s,
            groupId,
          }
        : s,
    ),
  };
}

export function createSchoolLevelLayout(
  preset: SchoolLevelPreset,
  studentCount: number,
  className: string,
): ClassroomLayout {
  if (preset === 'ELEMENTARY_LOWER') {
    return createPresetLayout('PAIR_COLUMNS', studentCount, { className });
  }
  if (preset === 'ELEMENTARY_UPPER') {
    return createPresetLayout('GROUPS', studentCount, { groupSize: 4, className });
  }
  return createPresetLayout('EXAM', studentCount, { className });
}

/**
 * Extracts active partner pairs and group memberships from an assignment map.
 */
export function extractPartnersAndGroups(
  layout: ClassroomLayout,
  assignments: Record<string, number>,
): { pairs: [number, number][]; groups: Record<string, number[]> } {
  const pairBuckets = new Map<string, number[]>();
  const groupBuckets = new Map<string, number[]>();

  for (const seat of layout.seats) {
    if (seat.disabled) continue;
    const anonId = assignments[seat.seatId];
    if (typeof anonId !== 'number') continue;

    if (seat.pairId) {
      const arr = pairBuckets.get(seat.pairId) ?? [];
      arr.push(anonId);
      pairBuckets.set(seat.pairId, arr);
    }
    if (seat.groupId) {
      const arr = groupBuckets.get(seat.groupId) ?? [];
      arr.push(anonId);
      groupBuckets.set(seat.groupId, arr);
    }
  }

  const pairs: [number, number][] = [];
  for (const members of pairBuckets.values()) {
    for (let i = 0; i < members.length; i++) {
      for (let j = i + 1; j < members.length; j++) {
        const a = Math.min(members[i], members[j]);
        const b = Math.max(members[i], members[j]);
        pairs.push([a, b]);
      }
    }
  }

  const groups: Record<string, number[]> = {};
  for (const [gid, members] of groupBuckets.entries()) {
    groups[gid] = [...members].sort((a, b) => a - b);
  }

  return { pairs, groups };
}
