import { describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import type { LocalRosterMap } from '../types/seating';
import { createPresetLayout } from '../services/layout/layoutPresets';
import { buildSeatingHwpxBytes } from '../services/export/seatingHwpxBuilder';
import { buildVisualGridOrder } from '../services/export/templates/seatingSectionXml';

const ROSTER: LocalRosterMap = {
  1: { anonId: 1, name: '김하늘', genderTag: 'F', traitTag: '' },
  2: { anonId: 2, name: '이도윤', genderTag: 'M', traitTag: '' },
  3: { anonId: 3, name: '박서준', genderTag: 'M', traitTag: '' },
  4: { anonId: 4, name: '최지민', genderTag: 'F', traitTag: '' },
};

describe('seatingHwpxBuilder', () => {
  it('writes mimetype as the very first ZIP entry using STORE (compression method 0)', async () => {
    const layout = createPresetLayout('PAIR_COLUMNS', 16);
    const assignments: Record<string, number> = {
      R1C1: 1,
      R1C2: 2,
      R1C3: 3,
      R1C4: 4,
    };

    const bytes = await buildSeatingHwpxBytes({
      layout,
      assignments,
      roster: ROSTER,
      perspective: 'STUDENT',
      orientation: 'LANDSCAPE',
      showNames: true,
    });

    // Verify raw ZIP local file header: signature PK\x03\x04, compression method at offset 8..9 == 0 (STORE), filename == 'mimetype'
    expect(bytes[0]).toBe(0x50); // P
    expect(bytes[1]).toBe(0x4b); // K
    expect(bytes[2]).toBe(0x03);
    expect(bytes[3]).toBe(0x04);
    const compressionMethod = bytes[8] | (bytes[9] << 8);
    expect(compressionMethod).toBe(0); // STORE

    const fnameLen = bytes[26] | (bytes[27] << 8);
    const firstFilename = new TextDecoder().decode(bytes.slice(30, 30 + fnameLen));
    expect(firstFilename).toBe('mimetype');

    // Verify all OWPML files exist inside archive
    const loaded = await JSZip.loadAsync(bytes);
    expect(await loaded.file('mimetype')?.async('string')).toBe('application/hwp+zip');
    expect(loaded.file('META-INF/container.xml')).not.toBeNull();
    expect(loaded.file('Contents/content.hpf')).not.toBeNull();
    expect(loaded.file('Contents/header.xml')).not.toBeNull();

    const sectionXml = await loaded.file('Contents/section0.xml')?.async('string');
    expect(sectionXml).toContain('1번 김하늘');
    expect(sectionXml).toContain('[ 칠  판 ]');
    expect(sectionXml).toContain('landscape="WIDELY"');
  });

  it('reverses rows and columns in TEACHER perspective and places chalkboard after seating table', async () => {
    const layout = createPresetLayout('GROUPS', 24, { groupSize: 4 });
    const studentOrder = buildVisualGridOrder(layout, 'STUDENT');
    const teacherOrder = buildVisualGridOrder(layout, 'TEACHER');

    expect(teacherOrder.rowOrder).toEqual([...studentOrder.rowOrder].reverse());
    const studentSeatCols = studentOrder.colSlots
      .filter((s) => s.type === 'SEAT')
      .map((s) => s.originalCol);
    const teacherSeatCols = teacherOrder.colSlots
      .filter((s) => s.type === 'SEAT')
      .map((s) => s.originalCol);
    expect(teacherSeatCols).toEqual([...studentSeatCols].reverse());

    const bytes = await buildSeatingHwpxBytes({
      layout,
      assignments: { R1C1: 1, R1C2: 2, R2C1: 3, R2C2: 4 },
      roster: ROSTER,
      perspective: 'TEACHER',
      orientation: 'PORTRAIT',
      showNames: true,
    });

    const loaded = await JSZip.loadAsync(bytes);
    const sectionXml = (await loaded.file('Contents/section0.xml')?.async('string')) ?? '';
    expect(sectionXml).toContain('landscape="NARROWLY"');
    expect(sectionXml).toContain('모둠별 역할 기입표');

    // In TEACHER perspective, seating table (id="102") precedes chalkboard banner (id="101")
    const seatTableIdx = sectionXml.indexOf('id="102"');
    const chalkboardIdx = sectionXml.indexOf('id="101"');
    expect(seatTableIdx).toBeGreaterThan(-1);
    expect(chalkboardIdx).toBeGreaterThan(seatTableIdx);
  });
});
