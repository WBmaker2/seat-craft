import type { AnonBalanceTagMap, LocalRosterMap } from '../../types/seating';

export interface NameReplacement {
  original: string;
  anonId: number;
  replacedWith: string;
}

export interface AnonymizationResult {
  anonymizedText: string;
  replacements: NameReplacement[];
  blocked: boolean;
  blockReasons: string[];
  warnings: string[];
}

// Common Korean surnames for heuristic detection of unregistered real names
const KOREAN_SURNAMES = new Set(
  '김이박최정강조윤장임한오서신권황안송전홍유고문양손배백허남심노하곽성차주우구민진엄원채천방공현변염여추도소석선설마길연위표명기반라왕금옥육인맹제탁국어은편'.split(
    '',
  ),
);

// Common 3-syllable classroom / seating Korean words that start with a surname character
const SAFE_CLASSROOM_WORDS = new Set([
  '앞줄에', '뒷줄에', '중간줄', '모둠별', '모둠원', '분단별', '짝꿍은', '짝꿍을', '짝꿍이', '짝꿍과', '짝꿍랑',
  '성별로', '성별을', '성별이', '남녀별', '남녀를', '남녀가', '지난달', '이번달', '다음달', '이전달', '전월과',
  '반드시', '절대로', '가능한', '최대한', '최소한', '서로간', '서로는', '서로를', '서로가', '선생님', '학생은',
  '학생을', '학생이', '학생들', '번호는', '번호를', '번호가', '자리에', '자리를', '자리가', '자리는', '교탁앞',
  '칠판앞', '창가쪽', '복도쪽', '대각선', '인접한', '인접을', '떨어뜨', '떨어져', '붙여서', '고정해', '고정을',
  '배치해', '배치를', '배정이', '배정을', '균형있', '균형을', '리더는', '리더를', '리더가', '도우미', '학습지',
  '시력이', '시력을', '시력은', '안경을', '안경쓴', '집중력', '활동적', '조용한', '가까운', '가깝게', '멀리서',
  '중복은', '중복을', '중복이', '제외해', '제외하', '금지해', '금지하', '피해서', '되도록', '원하는', '희망하',
  '한명씩', '두명씩', '한모둠', '같은반', '고르게', '골고루', '나누어', '나눠서', '안되게', '안됨요', '부탁해',
  '이웃한', '이웃을', '이웃이', '양옆에', '앞뒤로', '양쪽에', '우측에', '좌측에', '오른쪽', '왼쪽에', '중앙에',
  '전부다', '모두다', '하드로', '소프트', '필수로', '선호로', '조건은', '조건을', '조건이', '규칙은', '규칙을',
]);

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Replaces registered real student names with anonymous IDs (`N번`)
 * and blocks transmission if unregistered personal information (real names, phone numbers, emails, RRN) is detected.
 */
export function anonymizeRuleText(
  rawText: string,
  roster: LocalRosterMap,
): AnonymizationResult {
  let anonymizedText = rawText;
  const replacements: NameReplacement[] = [];
  const blockReasons: string[] = [];
  const warnings: string[] = [];

  // 1. Sort roster entries by name length descending so longer names match first
  const entries = Object.values(roster)
    .filter((entry) => entry.name.trim().length >= 2)
    .sort((a, b) => b.name.trim().length - a.name.trim().length);

  for (const entry of entries) {
    const cleanName = entry.name.trim();
    const pattern = new RegExp(escapeRegExp(cleanName), 'g');
    if (pattern.test(anonymizedText)) {
      const replacedWith = `${entry.anonId}번`;
      anonymizedText = anonymizedText.replace(pattern, replacedWith);
      replacements.push({
        original: cleanName,
        anonId: entry.anonId,
        replacedWith,
      });
    }
  }

  // 2. Check for sensitive contact/ID patterns (phone, RRN, email)
  if (/01[016789][-\s]?\d{3,4}[-\s]?\d{4}/.test(anonymizedText)) {
    blockReasons.push('휴대전화 번호 패턴이 감지되었습니다. 연락처를 제거해 주세요.');
  }
  if (/\b\d{6}[-\s]?[1-4]\d{6}\b/.test(anonymizedText)) {
    blockReasons.push('주민등록번호 형식의 민감정보가 감지되었습니다.');
  }
  if (/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/.test(anonymizedText)) {
    blockReasons.push('이메일 주소가 감지되었습니다. 개인정보를 제거해 주세요.');
  }

  // 3. Heuristic check for unregistered Korean 3-character names followed by particles or separators
  // Matches tokens like "김철수랑", "박영희는", "최민준, 이서연", "정우성 학생"
  const nameCandidateRegex =
    /(?<![가-힣])([가-힣]{3})(?=(?:이랑|랑|하고|과|와|은|는|이|가|을|를|도|의|씨|군|양|\s*학생|\s*친구|\s*[,/&]))/g;

  const detectedUnregistered = new Set<string>();
  let match: RegExpExecArray | null;
  while ((match = nameCandidateRegex.exec(anonymizedText)) !== null) {
    const token = match[1];
    if (SAFE_CLASSROOM_WORDS.has(token)) continue;
    if (KOREAN_SURNAMES.has(token[0])) {
      detectedUnregistered.add(token);
    }
  }

  if (detectedUnregistered.size > 0) {
    const list = Array.from(detectedUnregistered).join(', ');
    blockReasons.push(
      `로컬 명단에 등록되지 않은 실명 의심 표현(${list})이 감지되어 전송을 차단했습니다. 로컬 명단에 등록하거나 번호(예: 5번)로 입력해 주세요.`,
    );
  }

  // 4. Final safety verification: no registered name may remain
  for (const entry of entries) {
    const cleanName = entry.name.trim();
    if (anonymizedText.includes(cleanName)) {
      blockReasons.push(`등록된 학생 실명이 치환되지 않았습니다.`);
      break;
    }
  }

  if (replacements.length > 0 && blockReasons.length === 0) {
    warnings.push(
      `실명 ${replacements.length}건을 익명 번호(${replacements.map((r) => r.replacedWith).join(', ')})로 자동 치환했습니다.`,
    );
  }

  return {
    anonymizedText,
    replacements,
    blocked: blockReasons.length > 0,
    blockReasons,
    warnings,
  };
}

/**
 * Hard guard executed immediately before ANY external API request.
 * Throws if any registered student real name appears anywhere inside the serialized payload.
 */
export function assertNoRealNamesInPayload(
  payload: unknown,
  roster: LocalRosterMap,
): void {
  const serialized = typeof payload === 'string' ? payload : JSON.stringify(payload);
  for (const entry of Object.values(roster)) {
    const cleanName = entry.name.trim();
    if (cleanName.length >= 2 && serialized.includes(cleanName)) {
      throw new Error(
        `[Zero-PII Guard] API 요청 페이로드에 로컬 명단 실명(번호 ${entry.anonId}번)이 포함되어 전송을 차단했습니다.`,
      );
    }
  }
}

/**
 * Extracts strictly anonymous balance tags (genderTag / traitTag only, NEVER names)
 * for BALANCE_GROUP verification and solving.
 */
export function extractAnonBalanceTags(roster: LocalRosterMap): AnonBalanceTagMap {
  const tags: AnonBalanceTagMap = {};
  for (const entry of Object.values(roster)) {
    if (entry.absent) continue;
    const g = entry.genderTag === 'M' || entry.genderTag === 'F' ? entry.genderTag : undefined;
    const t =
      entry.traitTag === 'leader' || entry.traitTag === 'helper' ? entry.traitTag : undefined;
    const z =
      entry.preferredZone && entry.preferredZone.length > 0 ? entry.preferredZone : undefined;
    if (g || t || z) {
      tags[entry.anonId] = {
        ...(g ? { genderTag: g } : {}),
        ...(t ? { traitTag: t } : {}),
        ...(z ? { preferredZone: z } : {}),
      };
    }
  }
  return tags;
}

/**
 * Formats a student display label strictly in local UI / local export.
 */
export function formatStudentLocalLabel(
  anonId: number,
  roster: LocalRosterMap,
  showName: boolean,
): string {
  const entry = roster[anonId];
  if (showName && entry?.name?.trim()) {
    return `${anonId}번 ${entry.name.trim()}`;
  }
  return `${anonId}번`;
}
