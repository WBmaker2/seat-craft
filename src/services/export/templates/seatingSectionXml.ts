import type {
  ClassroomLayout,
  LocalRosterMap,
  PageOrientation,
  PerspectiveExportMode,
  PerspectiveMode,
  SeatCell,
} from '../../../types/seating';
import { extractPartnersAndGroups } from '../../layout/layoutPresets';
import { formatStudentLocalLabel } from '../../privacy/localNameMapper';
import { escapeXml } from './contentHpf';

export interface SeatingSectionOptions {
  layout: ClassroomLayout;
  assignments: Record<string, number>;
  roster: LocalRosterMap;
  perspective: PerspectiveExportMode;
  orientation: PageOrientation;
  showNames: boolean;
  subtitle?: string;
  roleLabelsByStudent?: Record<number, string>;
}

interface GridColumnSlot {
  type: 'SEAT' | 'AISLE';
  originalCol?: number;
}

function buildParagraphXml(text: string, paraPrId: number, charPrId: number): string {
  return `    <hp:p paraPrIDRef="${paraPrId}" styleIDRef="0" pageBreak="0" columnBreak="0" merged="0">
      <hp:run charPrIDRef="${charPrId}">
        <hp:t>${escapeXml(text)}</hp:t>
      </hp:run>
    </hp:p>`;
}

function buildCellXml(params: {
  colAddr: number;
  rowAddr: number;
  width: number;
  height: number;
  borderFillId: number;
  lines: Array<{ text: string; charPrId: number; paraPrId?: number }>;
}): string {
  const paragraphs = params.lines
    .map(
      (line) => `            <hp:p paraPrIDRef="${line.paraPrId ?? 1}" styleIDRef="0" pageBreak="0" columnBreak="0" merged="0">
              <hp:run charPrIDRef="${line.charPrId}">
                <hp:t>${escapeXml(line.text)}</hp:t>
              </hp:run>
            </hp:p>`,
    )
    .join('\n');

  return `        <hp:tc name="" header="0" hasMargin="1" protect="0" editable="0" dirty="0" borderFillIDRef="${params.borderFillId}">
          <hp:subList id="" textDirection="HORIZONTAL" lineWrap="BREAK" vertAlign="CENTER" linkListIDRef="0" linkListNextIDRef="0" textWidth="0" textHeight="0" hasTextRef="0" hasNumRef="0">
${paragraphs}
          </hp:subList>
          <hp:cellAddr colAddr="${params.colAddr}" rowAddr="${params.rowAddr}"/>
          <hp:cellSpan colSpan="1" rowSpan="1"/>
          <hp:cellSz width="${params.width}" height="${params.height}"/>
          <hp:cellMargin left="140" right="140" top="120" bottom="120"/>
        </hp:tc>`;
}

/**
 * Generates visual column order including aisle spacer columns.
 * In TEACHER perspective, both rows and columns are mirrored (180° flip) so it matches the podium view.
 */
export function buildVisualGridOrder(
  layout: ClassroomLayout,
  perspective: PerspectiveMode,
): { rowOrder: number[]; colSlots: GridColumnSlot[] } {
  const rowOrder: number[] = [];
  if (perspective === 'STUDENT') {
    for (let r = 1; r <= layout.rows; r++) rowOrder.push(r);
  } else {
    for (let r = layout.rows; r >= 1; r--) rowOrder.push(r);
  }

  const rawCols: number[] = [];
  if (perspective === 'STUDENT') {
    for (let c = 1; c <= layout.cols; c++) rawCols.push(c);
  } else {
    for (let c = layout.cols; c >= 1; c--) rawCols.push(c);
  }

  const aisleSet = new Set(layout.aisleAfterCols);
  const colSlots: GridColumnSlot[] = [];

  for (let i = 0; i < rawCols.length; i++) {
    const c = rawCols[i];
    colSlots.push({ type: 'SEAT', originalCol: c });

    if (i < rawCols.length - 1) {
      // In student view, aisle appears after column `c` if c is in aisleSet.
      // In teacher view (reversed cols), aisle between c and nextCol (c-1) corresponds to aisleAfter (c-1).
      const boundaryCol = perspective === 'STUDENT' ? c : c - 1;
      if (aisleSet.has(boundaryCol)) {
        colSlots.push({ type: 'AISLE' });
      }
    }
  }

  return { rowOrder, colSlots };
}

function buildPerspectiveBodyXml(params: {
  layout: ClassroomLayout;
  assignments: Record<string, number>;
  roster: LocalRosterMap;
  perspective: PerspectiveMode;
  contentWidth: number;
  isLandscape: boolean;
  showNames: boolean;
  tableIdBase: number;
  roleLabelsByStudent?: Record<number, string>;
}): { bodyBlocks: string; totalTableWidth: number } {
  const {
    layout,
    assignments,
    roster,
    perspective,
    contentWidth,
    isLandscape,
    showNames,
    tableIdBase,
    roleLabelsByStudent,
  } = params;

  const { rowOrder, colSlots } = buildVisualGridOrder(layout, perspective);
  const seatLookup = new Map<string, SeatCell>(
    layout.seats.map((s) => [`${s.row}-${s.col}`, s]),
  );

  // Compute column widths
  const aisleCount = colSlots.filter((s) => s.type === 'AISLE').length;
  const seatColCount = colSlots.filter((s) => s.type === 'SEAT').length;
  const aisleWidth = Math.round(Math.min(2200, contentWidth * 0.032));
  const seatWidth = Math.floor(
    (contentWidth - aisleCount * aisleWidth) / Math.max(1, seatColCount),
  );
  const totalTableWidth = seatColCount * seatWidth + aisleCount * aisleWidth;
  const seatRowHeight = isLandscape
    ? Math.max(3200, Math.min(5400, Math.floor(33000 / Math.max(1, layout.rows))))
    : Math.max(3600, Math.min(6200, Math.floor(42000 / Math.max(1, layout.rows))));

  // Chalkboard banner table
  const chalkboardWidth = Math.round(totalTableWidth * 0.56);
  const chalkboardBannerXml = `    <hp:p paraPrIDRef="1" styleIDRef="0" pageBreak="0" columnBreak="0" merged="0">
      <hp:run charPrIDRef="0">
        <hp:tbl id="${tableIdBase + 1}" zOrder="0" numberingType="TABLE" textWrap="TOP_AND_BOTTOM" textFlow="BOTH_SIDES" lock="0" dropcapstyle="None" pageBreak="CELL" repeatHeader="0" rowCnt="1" colCnt="1" cellSpacing="0" borderFillIDRef="1" noAdjust="0">
          <hp:sz width="${chalkboardWidth}" widthRelTo="ABSOLUTE" height="2400" heightRelTo="ABSOLUTE" protect="0"/>
          <hp:pos treatAsChar="1" affectLSpacing="0" flowWithText="1" allowOverlap="0" holdAnchorAndSO="0" vertRelTo="PARA" horzRelTo="COLUMN" vertAlign="TOP" horzAlign="CENTER" vertOffset="0" horzOffset="0"/>
          <hp:outMargin left="0" right="0" top="200" bottom="200"/>
          <hp:inMargin left="140" right="140" top="100" bottom="100"/>
          <hp:tr>
${buildCellXml({
  colAddr: 0,
  rowAddr: 0,
  width: chalkboardWidth,
  height: 2400,
  borderFillId: 3,
  lines: [
    {
      text: perspective === 'STUDENT' ? '[ 칠  판 ]' : '[ 칠  판 · 교  탁 ]',
      charPrId: 2,
    },
  ],
})}
          </hp:tr>
        </hp:tbl>
      </hp:run>
    </hp:p>`;

  // Seating Grid Table
  const gridRowsXml = rowOrder
    .map((origRow, rIdx) => {
      const cellsXml = colSlots
        .map((slot, cIdx) => {
          if (slot.type === 'AISLE') {
            return buildCellXml({
              colAddr: cIdx,
              rowAddr: rIdx,
              width: aisleWidth,
              height: seatRowHeight,
              borderFillId: 1,
              lines: [{ text: '', charPrId: 0 }],
            });
          }

          const seat = seatLookup.get(`${origRow}-${slot.originalCol}`);
          if (!seat || seat.disabled) {
            return buildCellXml({
              colAddr: cIdx,
              rowAddr: rIdx,
              width: seatWidth,
              height: seatRowHeight,
              borderFillId: 4,
              lines: [{ text: '빈자리', charPrId: 5 }],
            });
          }

          const anonId = assignments[seat.seatId];
          if (typeof anonId !== 'number') {
            return buildCellXml({
              colAddr: cIdx,
              rowAddr: rIdx,
              width: seatWidth,
              height: seatRowHeight,
              borderFillId: 2,
              lines: [{ text: '미배정', charPrId: 5 }],
            });
          }

          const label = formatStudentLocalLabel(anonId, roster, showNames);
          const rawNameLen = roster[anonId]?.name?.trim().length ?? 0;
          const lines: Array<{ text: string; charPrId: number }> = [];
          if ((layout.mode === 'GROUPS' || layout.mode === 'CUSTOM') && seat.groupId?.startsWith('G')) {
            lines.push({ text: `${seat.groupId.replace('G', '')}모둠`, charPrId: 4 });
          }
          // Auto-shrink font for 4+ character names or wide 8+ col grids
          const nameCharPrId = rawNameLen >= 4 || layout.cols >= 9 ? 6 : 3;
          lines.push({ text: label, charPrId: nameCharPrId });
          const roleLabel = roleLabelsByStudent?.[anonId];
          if (roleLabel) {
            lines.push({ text: `[${roleLabel}]`, charPrId: 7 });
          }

          return buildCellXml({
            colAddr: cIdx,
            rowAddr: rIdx,
            width: seatWidth,
            height: seatRowHeight,
            borderFillId: 2,
            lines,
          });
        })
        .join('\n');

      return `          <hp:tr>\n${cellsXml}\n          </hp:tr>`;
    })
    .join('\n');

  const seatingTableXml = `    <hp:p paraPrIDRef="1" styleIDRef="0" pageBreak="0" columnBreak="0" merged="0">
      <hp:run charPrIDRef="0">
        <hp:tbl id="${tableIdBase + 2}" zOrder="0" numberingType="TABLE" textWrap="TOP_AND_BOTTOM" textFlow="BOTH_SIDES" lock="0" dropcapstyle="None" pageBreak="CELL" repeatHeader="0" rowCnt="${rowOrder.length}" colCnt="${colSlots.length}" cellSpacing="0" borderFillIDRef="1" noAdjust="0">
          <hp:sz width="${totalTableWidth}" widthRelTo="ABSOLUTE" height="${seatRowHeight * rowOrder.length}" heightRelTo="ABSOLUTE" protect="0"/>
          <hp:pos treatAsChar="1" affectLSpacing="0" flowWithText="1" allowOverlap="0" holdAnchorAndSO="0" vertRelTo="PARA" horzRelTo="COLUMN" vertAlign="TOP" horzAlign="CENTER" vertOffset="0" horzOffset="0"/>
          <hp:outMargin left="0" right="0" top="260" bottom="260"/>
          <hp:inMargin left="100" right="100" top="80" bottom="80"/>
${gridRowsXml}
        </hp:tbl>
      </hp:run>
    </hp:p>`;

  const bodyBlocks =
    perspective === 'STUDENT'
      ? `${chalkboardBannerXml}\n${seatingTableXml}`
      : `${seatingTableXml}\n${chalkboardBannerXml}`;

  return { bodyBlocks, totalTableWidth };
}

export function buildSeatingSectionXml(options: SeatingSectionOptions): string {
  const {
    layout,
    assignments,
    roster,
    perspective,
    orientation,
    showNames,
    subtitle,
    roleLabelsByStudent,
  } = options;

  // A4 dimensions in HWPUNIT (1 mm ≈ 283.465 HWPUNIT)
  const isLandscape = orientation === 'LANDSCAPE';
  const pageWidth = isLandscape ? 84188 : 59528;
  const pageHeight = isLandscape ? 59528 : 84188;
  const marginX = 4252; // 15mm
  const marginY = 3685; // 13mm
  const contentWidth = pageWidth - marginX * 2;

  const titleText = `${layout.className || '학급'} 자리 배치표`;
  const isCombined = perspective === 'BOTH';
  const firstPerspective: PerspectiveMode = isCombined ? 'STUDENT' : perspective;

  const firstLabel =
    firstPerspective === 'STUDENT'
      ? '학생 시점 (칠판 위 · 게시판 부착용)'
      : '교사 시점 (교탁 기준 · 좌우 반전)';
  const firstMeta = subtitle || `${firstLabel} · SeatCraft`;

  const firstPage = buildPerspectiveBodyXml({
    layout,
    assignments,
    roster,
    perspective: firstPerspective,
    contentWidth,
    isLandscape,
    showNames,
    tableIdBase: 100,
    roleLabelsByStudent,
  });

  let secondPageXml = '';
  if (isCombined) {
    const secondPage = buildPerspectiveBodyXml({
      layout,
      assignments,
      roster,
      perspective: 'TEACHER',
      contentWidth,
      isLandscape,
      showNames,
      tableIdBase: 200,
      roleLabelsByStudent,
    });
    const secondMeta = '교사 시점 (교탁 기준 · 좌우·상하 반전) · SeatCraft';
    secondPageXml = `
    <hp:p paraPrIDRef="1" styleIDRef="0" pageBreak="1" columnBreak="0" merged="0">
      <hp:run charPrIDRef="1">
        <hp:t>${escapeXml(titleText)}</hp:t>
      </hp:run>
    </hp:p>
${buildParagraphXml(secondMeta, 1, 4)}
${secondPage.bodyBlocks}`;
  }

  const totalTableWidth = firstPage.totalTableWidth;

  // Optional Group Roles table for GROUPS / CUSTOM-grouped mode
  let groupRolesTableXml = '';
  const hasGroupClusters =
    layout.mode === 'GROUPS' ||
    (layout.mode === 'CUSTOM' && layout.seats.some((s) => !s.disabled && s.groupId?.startsWith('G')));

  if (hasGroupClusters) {
    const { groups } = extractPartnersAndGroups(layout, assignments);
    const sortedGroups = Object.entries(groups)
      .filter(([gid, members]) => members.length > 0 && gid.startsWith('G'))
      .sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true }));

    if (sortedGroups.length > 0) {
      const colWidths = [
        Math.round(totalTableWidth * 0.12),
        Math.round(totalTableWidth * 0.36),
        Math.round(totalTableWidth * 0.13),
        Math.round(totalTableWidth * 0.13),
        Math.round(totalTableWidth * 0.13),
        totalTableWidth -
          (Math.round(totalTableWidth * 0.12) +
            Math.round(totalTableWidth * 0.36) +
            Math.round(totalTableWidth * 0.13) * 3),
      ];
      const headers = ['모둠', '구성원', '모둠장', '기록', '발표', '배려/정리'];
      const headerCells = headers
        .map((h, idx) =>
          buildCellXml({
            colAddr: idx,
            rowAddr: 0,
            width: colWidths[idx],
            height: 2000,
            borderFillId: 5,
            lines: [{ text: h, charPrId: 3 }],
          }),
        )
        .join('\n');

      const dataRows = sortedGroups
        .map(([gid, members], idx) => {
          const memberText = members
            .map((id) => formatStudentLocalLabel(id, roster, showNames))
            .join(', ');
          const cells = [
            buildCellXml({
              colAddr: 0,
              rowAddr: idx + 1,
              width: colWidths[0],
              height: 2000,
              borderFillId: 5,
              lines: [{ text: `${gid.replace('G', '')}모둠`, charPrId: 3 }],
            }),
            buildCellXml({
              colAddr: 1,
              rowAddr: idx + 1,
              width: colWidths[1],
              height: 2000,
              borderFillId: 2,
              lines: [{ text: memberText, charPrId: 0, paraPrId: 0 }],
            }),
            ...([2, 3, 4, 5] as const).map((colIdx) =>
              buildCellXml({
                colAddr: colIdx,
                rowAddr: idx + 1,
                width: colWidths[colIdx],
                height: 2000,
                borderFillId: 2,
                lines: [{ text: '', charPrId: 0 }],
              }),
            ),
          ].join('\n');
          return `          <hp:tr>\n${cells}\n          </hp:tr>`;
        })
        .join('\n');

      groupRolesTableXml = `
${buildParagraphXml('모둠별 역할 기입표', 0, 3)}
    <hp:p paraPrIDRef="1" styleIDRef="0" pageBreak="0" columnBreak="0" merged="0">
      <hp:run charPrIDRef="0">
        <hp:tbl id="303" zOrder="0" numberingType="TABLE" textWrap="TOP_AND_BOTTOM" textFlow="BOTH_SIDES" lock="0" dropcapstyle="None" pageBreak="CELL" repeatHeader="1" rowCnt="${sortedGroups.length + 1}" colCnt="6" cellSpacing="0" borderFillIDRef="1" noAdjust="0">
          <hp:sz width="${totalTableWidth}" widthRelTo="ABSOLUTE" height="${2000 * (sortedGroups.length + 1)}" heightRelTo="ABSOLUTE" protect="0"/>
          <hp:pos treatAsChar="1" affectLSpacing="0" flowWithText="1" allowOverlap="0" holdAnchorAndSO="0" vertRelTo="PARA" horzRelTo="COLUMN" vertAlign="TOP" horzAlign="CENTER" vertOffset="0" horzOffset="0"/>
          <hp:outMargin left="0" right="0" top="140" bottom="140"/>
          <hp:inMargin left="100" right="100" top="60" bottom="60"/>
          <hp:tr>
${headerCells}
          </hp:tr>
${dataRows}
        </hp:tbl>
      </hp:run>
    </hp:p>`;
    }
  }

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<hs:sec xmlns:ha="http://www.hancom.co.kr/hwpml/2011/app" xmlns:hp="http://www.hancom.co.kr/hwpml/2011/paragraph" xmlns:hs="http://www.hancom.co.kr/hwpml/2011/section" xmlns:hc="http://www.hancom.co.kr/hwpml/2011/core">
  <hp:p paraPrIDRef="1" styleIDRef="0" pageBreak="0" columnBreak="0" merged="0">
    <hp:run charPrIDRef="1">
      <hp:secPr id="" textDirection="HORIZONTAL" spaceColumns="1134" tabStop="8000" outlineShapeIDRef="0" memoShapeIDRef="0" textVerticalWidthHead="0" masterPageCnt="0">
        <hp:pagePr landscape="${isLandscape ? 'WIDELY' : 'NARROWLY'}" width="${pageWidth}" height="${pageHeight}" gutterType="LEFT_ONLY">
          <hp:margin header="0" footer="0" gutter="0" left="${marginX}" right="${marginX}" top="${marginY}" bottom="${marginY}"/>
        </hp:pagePr>
      </hp:secPr>
      <hp:t>${escapeXml(titleText)}</hp:t>
    </hp:run>
  </hp:p>
${buildParagraphXml(firstMeta, 1, 4)}
${firstPage.bodyBlocks}${secondPageXml}
${groupRolesTableXml}
</hs:sec>
`;
}
