import { describe, expect, it } from 'vitest';
import type { LocalRosterMap } from '../types/seating';
import {
  anonymizeRuleText,
  assertNoRealNamesInPayload,
  extractAnonBalanceTags,
} from '../services/privacy/localNameMapper';

const SAMPLE_ROSTER: LocalRosterMap = {
  3: { anonId: 3, name: '김서연', genderTag: 'F', traitTag: 'leader' },
  5: { anonId: 5, name: '김민수', genderTag: 'M', traitTag: '' },
  11: { anonId: 11, name: '박지우', genderTag: 'F', traitTag: '' },
  14: { anonId: 14, name: '이지훈', genderTag: 'M', traitTag: 'helper' },
};

describe('localNameMapper (Zero-PII Guard)', () => {
  it('replaces registered student real names with anonymous numbers', () => {
    const raw = '김서연과 박지우는 앞줄 고정, 김민수랑 이지훈 반드시 떨어뜨려줘.';
    const res = anonymizeRuleText(raw, SAMPLE_ROSTER);

    expect(res.blocked).toBe(false);
    expect(res.replacements).toHaveLength(4);
    expect(res.anonymizedText).toContain('3번');
    expect(res.anonymizedText).toContain('11번');
    expect(res.anonymizedText).toContain('5번');
    expect(res.anonymizedText).toContain('14번');

    // Assert zero registered real names remain
    for (const entry of Object.values(SAMPLE_ROSTER)) {
      expect(res.anonymizedText).not.toContain(entry.name);
    }
    expect(() => assertNoRealNamesInPayload(res.anonymizedText, SAMPLE_ROSTER)).not.toThrow();
  });

  it('blocks unregistered Korean full names and sensitive PII patterns', () => {
    const withUnregisteredName = '최현우랑 5번 떨어뜨려줘';
    const res1 = anonymizeRuleText(withUnregisteredName, SAMPLE_ROSTER);
    expect(res1.blocked).toBe(true);
    expect(res1.blockReasons.some((r) => r.includes('최현우'))).toBe(true);

    const withPhone = '3번 앞줄 고정, 연락처 010-1234-5678';
    const res2 = anonymizeRuleText(withPhone, SAMPLE_ROSTER);
    expect(res2.blocked).toBe(true);
    expect(res2.blockReasons.some((r) => r.includes('휴대전화'))).toBe(true);
  });

  it('does not falsely block normal Korean classroom keywords', () => {
    const normal =
      '3번, 11번 앞줄(1~2행) 고정, 5번과 14번 반드시 분리, 지난달 짝꿍 중복 금지, 모둠별 성별 균형';
    const res = anonymizeRuleText(normal, SAMPLE_ROSTER);
    expect(res.blocked).toBe(false);
    expect(res.blockReasons).toHaveLength(0);
  });

  it('throws immediately if any registered real name leaks into API payload', () => {
    const leakyPayload = {
      studentIds: [3, 5, 11, 14],
      note: '김민수 학생은 창가 쪽으로',
    };
    expect(() => assertNoRealNamesInPayload(leakyPayload, SAMPLE_ROSTER)).toThrow(/Zero-PII Guard/);

    const safePayload = {
      studentIds: [3, 5, 11, 14],
      anonTags: extractAnonBalanceTags(SAMPLE_ROSTER),
    };
    expect(() => assertNoRealNamesInPayload(safePayload, SAMPLE_ROSTER)).not.toThrow();
    expect(JSON.stringify(safePayload)).not.toContain('김민수');
    expect(JSON.stringify(safePayload)).not.toContain('이지훈');
  });
});
