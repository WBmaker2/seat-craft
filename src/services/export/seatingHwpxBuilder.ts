import JSZip from 'jszip';
import type {
  ClassroomLayout,
  ExportTheme,
  LocalRosterMap,
  PageOrientation,
  PerspectiveExportMode,
} from '../../types/seating';
import { buildContainerXml, buildSettingsXml, buildVersionXml } from './templates/containerXml';
import { buildContentHpf } from './templates/contentHpf';
import { buildHeaderXml } from './templates/headerXml';
import { buildSeatingSectionXml } from './templates/seatingSectionXml';

export interface BuildHwpxOptions {
  layout: ClassroomLayout;
  assignments: Record<string, number>;
  roster: LocalRosterMap;
  perspective: PerspectiveExportMode;
  orientation?: PageOrientation;
  showNames?: boolean;
  subtitle?: string;
  theme?: ExportTheme;
  roleLabelsByStudent?: Record<number, string>;
}

/**
 * Generates an OWPML-compliant `.hwpx` archive (Uint8Array) for classroom posting.
 * Guarantees `mimetype` is added first with uncompressed `STORE` compression.
 */
export async function buildSeatingHwpxBytes(options: BuildHwpxOptions): Promise<Uint8Array> {
  const orientation = options.orientation ?? 'LANDSCAPE';
  const showNames = options.showNames ?? true;
  const nowIso = new Date().toISOString();
  const perspectiveTag =
    options.perspective === 'BOTH'
      ? '학생+교사 합본'
      : options.perspective === 'STUDENT'
        ? '학생시점'
        : '교사시점';
  const title = `${options.layout.className || '학급'} 좌석배치표 (${perspectiveTag})`;

  const zip = new JSZip();

  // MUST be first entry and uncompressed (STORE) per OCF/OWPML specification
  zip.file('mimetype', 'application/hwp+zip', { compression: 'STORE' });
  zip.file('version.xml', buildVersionXml(), { compression: 'DEFLATE' });
  zip.file('settings.xml', buildSettingsXml(), { compression: 'DEFLATE' });
  zip.file('META-INF/container.xml', buildContainerXml(), { compression: 'DEFLATE' });
  zip.file('Contents/content.hpf', buildContentHpf(title, nowIso), { compression: 'DEFLATE' });
  zip.file('Contents/header.xml', buildHeaderXml(options.theme ?? 'CLASSIC'), {
    compression: 'DEFLATE',
  });
  zip.file(
    'Contents/section0.xml',
    buildSeatingSectionXml({
      layout: options.layout,
      assignments: options.assignments,
      roster: options.roster,
      perspective: options.perspective,
      orientation,
      showNames,
      subtitle: options.subtitle,
      roleLabelsByStudent: options.roleLabelsByStudent,
    }),
    { compression: 'DEFLATE' },
  );

  return zip.generateAsync({
    type: 'uint8array',
    mimeType: 'application/hwp+zip',
  });
}

export async function downloadSeatingHwpx(options: BuildHwpxOptions): Promise<void> {
  const bytes = await buildSeatingHwpxBytes(options);
  const blob = new Blob([bytes as BlobPart], { type: 'application/hwp+zip' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const viewTag =
    options.perspective === 'BOTH'
      ? '합본_학생교사2p'
      : options.perspective === 'STUDENT'
        ? '학생시점'
        : '교사시점';
  const orientTag = (options.orientation ?? 'LANDSCAPE') === 'LANDSCAPE' ? '가로' : '세로';
  const safeClass = (options.layout.className || '학급').replace(/[^\w가-힣-]/g, '_');
  a.href = url;
  a.download = `${safeClass}_좌석표_${viewTag}_${orientTag}.hwpx`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
