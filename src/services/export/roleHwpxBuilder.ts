import JSZip from 'jszip';
import type { ClassroomRole, LocalRosterMap } from '../../types/seating';
import { formatStudentLocalLabel } from '../privacy/localNameMapper';
import { buildContainerXml, buildSettingsXml, buildVersionXml } from './templates/containerXml';
import { buildContentHpf, escapeXml } from './templates/contentHpf';
import { buildHeaderXml } from './templates/headerXml';

export interface BuildRoleHwpxOptions {
  className: string;
  roles: ClassroomRole[];
  /** Map of anonId -> roleId */
  assignments: Record<number, string>;
  roster: LocalRosterMap;
  showNames?: boolean;
  subtitle?: string;
}

function buildRoleCellXml(params: {
  colAddr: number;
  rowAddr: number;
  width: number;
  height: number;
  borderFillId: number;
  text: string;
  charPrId: number;
  paraPrId: number;
}): string {
  return `        <hp:tc name="" header="0" hasMargin="1" protect="0" editable="0" dirty="0" borderFillIDRef="${params.borderFillId}">
          <hp:subList id="" textDirection="HORIZONTAL" lineWrap="BREAK" vertAlign="CENTER" linkListIDRef="0" linkListNextIDRef="0" textWidth="0" textHeight="0" hasTextRef="0" hasNumRef="0">
            <hp:p paraPrIDRef="${params.paraPrId}" styleIDRef="0" pageBreak="0" columnBreak="0" merged="0">
              <hp:run charPrIDRef="${params.charPrId}">
                <hp:t>${escapeXml(params.text)}</hp:t>
              </hp:run>
            </hp:p>
          </hp:subList>
          <hp:cellAddr colAddr="${params.colAddr}" rowAddr="${params.rowAddr}"/>
          <hp:cellSpan colSpan="1" rowSpan="1"/>
          <hp:cellSz width="${params.width}" height="${params.height}"/>
          <hp:cellMargin left="140" right="140" top="100" bottom="100"/>
        </hp:tc>`;
}

function buildRoleSectionXml(options: BuildRoleHwpxOptions): string {
  const { className, roles, assignments, roster, showNames = true, subtitle } = options;

  // A4 Portrait
  const pageWidth = 59528;
  const pageHeight = 84188;
  const marginX = 4252;
  const marginY = 3968;
  const contentWidth = pageWidth - marginX * 2;

  const colWidths = [
    Math.round(contentWidth * 0.11), // 영역
    Math.round(contentWidth * 0.22), // 역할명
    Math.round(contentWidth * 0.27), // 담당 학생
    contentWidth -
      Math.round(contentWidth * 0.11) -
      Math.round(contentWidth * 0.22) -
      Math.round(contentWidth * 0.27), // 주요 활동 내용
  ];

  // Group assigned students by roleId
  const membersByRole = new Map<string, number[]>();
  for (const [idStr, roleId] of Object.entries(assignments)) {
    const id = Number(idStr);
    const list = membersByRole.get(roleId) ?? [];
    list.push(id);
    membersByRole.set(roleId, list);
  }

  const headers = ['영역', '역할명', '담당 학생', '주요 활동 내용'];
  const headerRowXml = `          <hp:tr>\n${headers
    .map((h, idx) =>
      buildRoleCellXml({
        colAddr: idx,
        rowAddr: 0,
        width: colWidths[idx],
        height: 2200,
        borderFillId: 5,
        text: h,
        charPrId: 3,
        paraPrId: 1,
      }),
    )
    .join('\n')}\n          </hp:tr>`;

  const rowHeight = Math.max(1900, Math.min(2800, Math.floor(54000 / Math.max(1, roles.length + 1))));

  const dataRowsXml = roles
    .map((role, rIdx) => {
      const members = (membersByRole.get(role.id) ?? []).sort((a, b) => a - b);
      const memberLabel =
        members.length > 0
          ? members.map((id) => formatStudentLocalLabel(id, roster, showNames)).join(', ')
          : '미배정';

      const cells = [
        buildRoleCellXml({
          colAddr: 0,
          rowAddr: rIdx + 1,
          width: colWidths[0],
          height: rowHeight,
          borderFillId: 5,
          text: role.category,
          charPrId: 3,
          paraPrId: 1,
        }),
        buildRoleCellXml({
          colAddr: 1,
          rowAddr: rIdx + 1,
          width: colWidths[1],
          height: rowHeight,
          borderFillId: 2,
          text: `${role.name} (${role.capacity}명)`,
          charPrId: 3,
          paraPrId: 1,
        }),
        buildRoleCellXml({
          colAddr: 2,
          rowAddr: rIdx + 1,
          width: colWidths[2],
          height: rowHeight,
          borderFillId: 2,
          text: memberLabel,
          charPrId: 0,
          paraPrId: 0,
        }),
        buildRoleCellXml({
          colAddr: 3,
          rowAddr: rIdx + 1,
          width: colWidths[3],
          height: rowHeight,
          borderFillId: 2,
          text: role.description,
          charPrId: 4,
          paraPrId: 0,
        }),
      ].join('\n');

      return `          <hp:tr>\n${cells}\n          </hp:tr>`;
    })
    .join('\n');

  const titleText = `${className || '학급'} 1인 1역할 배정표`;
  const metaText =
    subtitle || `${new Date().getFullYear()}년 ${new Date().getMonth() + 1}월 · SeatCraft 공정 배정`;

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<hs:sec xmlns:ha="http://www.hancom.co.kr/hwpml/2011/app" xmlns:hp="http://www.hancom.co.kr/hwpml/2011/paragraph" xmlns:hs="http://www.hancom.co.kr/hwpml/2011/section" xmlns:hc="http://www.hancom.co.kr/hwpml/2011/core">
  <hp:p paraPrIDRef="1" styleIDRef="0" pageBreak="0" columnBreak="0" merged="0">
    <hp:run charPrIDRef="1">
      <hp:secPr id="" textDirection="HORIZONTAL" spaceColumns="1134" tabStop="8000" outlineShapeIDRef="0" memoShapeIDRef="0" textVerticalWidthHead="0" masterPageCnt="0">
        <hp:pagePr landscape="NARROWLY" width="${pageWidth}" height="${pageHeight}" gutterType="LEFT_ONLY">
          <hp:margin header="0" footer="0" gutter="0" left="${marginX}" right="${marginX}" top="${marginY}" bottom="${marginY}"/>
        </hp:pagePr>
      </hp:secPr>
      <hp:t>${escapeXml(titleText)}</hp:t>
    </hp:run>
  </hp:p>
  <hp:p paraPrIDRef="1" styleIDRef="0" pageBreak="0" columnBreak="0" merged="0">
    <hp:run charPrIDRef="4">
      <hp:t>${escapeXml(metaText)}</hp:t>
    </hp:run>
  </hp:p>
  <hp:p paraPrIDRef="1" styleIDRef="0" pageBreak="0" columnBreak="0" merged="0">
    <hp:run charPrIDRef="0">
      <hp:tbl id="201" zOrder="0" numberingType="TABLE" textWrap="TOP_AND_BOTTOM" textFlow="BOTH_SIDES" lock="0" dropcapstyle="None" pageBreak="CELL" repeatHeader="1" rowCnt="${roles.length + 1}" colCnt="4" cellSpacing="0" borderFillIDRef="1" noAdjust="0">
        <hp:sz width="${contentWidth}" widthRelTo="ABSOLUTE" height="${2200 + rowHeight * roles.length}" heightRelTo="ABSOLUTE" protect="0"/>
        <hp:pos treatAsChar="1" affectLSpacing="0" flowWithText="1" allowOverlap="0" holdAnchorAndSO="0" vertRelTo="PARA" horzRelTo="COLUMN" vertAlign="TOP" horzAlign="CENTER" vertOffset="0" horzOffset="0"/>
        <hp:outMargin left="0" right="0" top="260" bottom="260"/>
        <hp:inMargin left="100" right="100" top="80" bottom="80"/>
${headerRowXml}
${dataRowsXml}
      </hp:tbl>
    </hp:run>
  </hp:p>
</hs:sec>
`;
}

/**
 * Generates an OWPML-compliant `.hwpx` archive for 1-student-1-role classroom posting.
 * `mimetype` is added first with uncompressed `STORE` compression.
 */
export async function buildRoleHwpxBytes(options: BuildRoleHwpxOptions): Promise<Uint8Array> {
  const zip = new JSZip();
  const title = `${options.className || '학급'} 1인 1역할표`;

  zip.file('mimetype', 'application/hwp+zip', { compression: 'STORE' });
  zip.file('version.xml', buildVersionXml(), { compression: 'DEFLATE' });
  zip.file('settings.xml', buildSettingsXml(), { compression: 'DEFLATE' });
  zip.file('META-INF/container.xml', buildContainerXml(), { compression: 'DEFLATE' });
  zip.file('Contents/content.hpf', buildContentHpf(title, new Date().toISOString()), {
    compression: 'DEFLATE',
  });
  zip.file('Contents/header.xml', buildHeaderXml(), { compression: 'DEFLATE' });
  zip.file('Contents/section0.xml', buildRoleSectionXml(options), { compression: 'DEFLATE' });

  return zip.generateAsync({
    type: 'uint8array',
    mimeType: 'application/hwp+zip',
  });
}

export async function downloadRoleHwpx(options: BuildRoleHwpxOptions): Promise<void> {
  const bytes = await buildRoleHwpxBytes(options);
  const blob = new Blob([bytes as BlobPart], { type: 'application/hwp+zip' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const safeClass = (options.className || '학급').replace(/[^\w가-힣-]/g, '_');
  a.href = url;
  a.download = `${safeClass}_1인1역할표.hwpx`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
