import type { ClassroomLayout, SeatZoneType, SeatingConstraint } from '../../types/seating';

export const ZONE_LABEL_KO: Record<SeatZoneType, string> = {
  WINDOW: '창가쪽 (1열)',
  AISLE: '복도쪽 (끝열)',
  CENTER: '중앙열',
  EXCLUDE_WINDOW: '창가 제외',
  FRONT_CENTER: '앞줄 중앙 (1~2행 중앙열)',
};

/**
 * Deterministic local Korean rule parser for offline / no-API-key mode.
 * Parses clauses separated by newlines, semicolons, or commas into structured SeatingConstraint[].
 */
export function parseConstraintsLocally(
  anonymizedText: string,
  validStudentIds: number[],
  layout: ClassroomLayout,
): SeatingConstraint[] {
  const validSet = new Set(validStudentIds);
  const clauses = anonymizedText
    .split(/[\n;]+|(?<=고정|분리|금지|제외|균형|배치|짝꿍|모둠)\s*,\s*/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);

  const results: SeatingConstraint[] = [];
  let seq = 1;

  const nextId = () => `L${Date.now().toString(36).slice(-3)}_${seq++}`;

  const extractStudentNumbers = (clause: string): number[] => {
    // Remove row/month expressions like "1~2행", "3열", "1줄" before grabbing student numbers
    const withoutRows = clause.replace(/\d+(?:\s*[~-]\s*\d+)?\s*(?:행|열|줄|개월|달|칸|분단|모둠)/g, ' ');
    const nums: number[] = [];

    // Expand student number ranges like "1번~5번" or "1~4번"
    const rangeExpanded = withoutRows.replace(
      /(\d{1,2})\s*번?\s*(?:~|-|부터)\s*(\d{1,2})\s*번(?:\s*까지)?/g,
      (_m, s1: string, s2: string) => {
        const start = Number(s1);
        const end = Number(s2);
        const expanded: number[] = [];
        for (let k = Math.min(start, end); k <= Math.max(start, end); k++) {
          expanded.push(k);
        }
        return ` ${expanded.map((n) => `${n}번`).join(' ')} `;
      },
    );

    const matches = rangeExpanded.matchAll(/(\d{1,2})\s*(?:번)?/g);
    for (const m of matches) {
      const n = Number(m[1]);
      if (validSet.has(n) && !nums.includes(n)) {
        nums.push(n);
      }
    }
    return nums;
  };

  for (const clause of clauses) {
    const isSoft = /가능하면|되도록|선호|권장|가급적|soft/i.test(clause);
    const priority: 'HARD' | 'SOFT' = isSoft ? 'SOFT' : 'HARD';

    // 1. NO_REPEAT_PARTNER
    if (/지난달|전월|이전|중복\s*(?:금지|제외|방지)|같은\s*짝\s*금지|짝꿍\s*중복/.test(clause)) {
      const monthMatch = clause.match(/(\d+)\s*(?:개월|달)/);
      const lookbackMonths = monthMatch ? Math.max(1, Math.min(12, Number(monthMatch[1]))) : 1;
      results.push({
        id: nextId(),
        type: 'NO_REPEAT_PARTNER',
        priority,
        targets: [],
        params: { lookbackMonths },
        label: `이전 ${lookbackMonths}개월 짝꿍·모둠원 중복 금지`,
        enabled: true,
      });
      continue;
    }

    // 2. BALANCE_GROUP
    if (/균형|성비|남녀|성별|리더|역할|고르게|골고루/.test(clause)) {
      const isTrait = /리더|도우미|성향|활동|역할/.test(clause) && !/남녀|성별|성비/.test(clause);
      const attribute = isTrait ? 'traitTag' : 'genderTag';
      results.push({
        id: nextId(),
        type: 'BALANCE_GROUP',
        priority: isSoft || !/반드시|필수/.test(clause) ? 'SOFT' : 'HARD',
        targets: [],
        params: { attribute },
        label:
          attribute === 'genderTag'
            ? '모둠·분단별 남녀 성비 균등 배치'
            : '모둠·분단별 리더/활동 성향 균등 배치',
        enabled: true,
      });
      continue;
    }

    const targets = extractStudentNumbers(clause);

    // 3. SEPARATE_PAIR
    if (/분리|떨어뜨|떨어져|멀리|인접\s*금지|붙이지\s*말|같은\s*모둠\s*금지|따로/.test(clause)) {
      if (targets.length >= 2) {
        const distMatch = clause.match(/(\d+)\s*칸/);
        const minDistance = distMatch ? Math.max(1, Math.min(4, Number(distMatch[1]))) : 1;
        results.push({
          id: nextId(),
          type: 'SEPARATE_PAIR',
          priority,
          targets,
          params: {
            minDistance,
            includeDiagonal: true,
            sameGroupForbidden: true,
          },
          label: `${targets.map((n) => `${n}번`).join('·')} 분리 (인접·같은 모둠 금지)`,
          enabled: true,
        });
      }
      continue;
    }

    // 4. PAIR_TOGETHER
    if (/짝꿍|짝으로|같은\s*모둠|붙여|함께|같이\s*앉/.test(clause)) {
      if (targets.length >= 2) {
        results.push({
          id: nextId(),
          type: 'PAIR_TOGETHER',
          priority,
          targets: targets.slice(0, 2),
          params: {},
          label: `${targets[0]}번·${targets[1]}번 짝꿍/같은 모둠 배치`,
          enabled: true,
        });
      }
      continue;
    }

    // 5. PIN_ZONE (window / aisle / center / exclude-window / front-center)
    if (/창가|복도|중앙|가운데/.test(clause)) {
      if (targets.length >= 1) {
        let zone: SeatZoneType = 'CENTER';
        if (/창가\s*(?:제외|금지|말고|피해|안\s*되)/.test(clause)) {
          zone = 'EXCLUDE_WINDOW';
        } else if (/(?:앞줄|앞쪽|맨\s*앞|시력).*(?:중앙|가운데)|(?:중앙|가운데).*(?:앞줄|앞쪽)/.test(clause)) {
          zone = 'FRONT_CENTER';
        } else if (/창가/.test(clause)) {
          zone = 'WINDOW';
        } else if (/복도/.test(clause)) {
          zone = 'AISLE';
        } else {
          zone = 'CENTER';
        }

        results.push({
          id: nextId(),
          type: 'PIN_ZONE',
          priority,
          targets,
          params: { zone },
          label: `${targets.map((n) => `${n}번`).join('·')} ${ZONE_LABEL_KO[zone]} 배치`,
          enabled: true,
        });
      }
      continue;
    }

    // 6. PIN_ROWS
    if (/앞줄|뒷줄|맨\s*앞|맨\s*뒤|행|열|줄|시력|칠판\s*앞|교탁\s*앞|고정/.test(clause)) {
      if (targets.length >= 1) {
        let rows: number[] = [1];
        const rangeMatch = clause.match(/(\d+)\s*[~-]\s*(\d+)\s*(?:행|열|줄)/);
        const singleMatch = clause.match(/(\d+)\s*(?:행|열|줄)/);

        if (rangeMatch) {
          const start = Math.max(1, Number(rangeMatch[1]));
          const end = Math.min(layout.rows, Number(rangeMatch[2]));
          rows = [];
          for (let r = Math.min(start, end); r <= Math.max(start, end); r++) {
            rows.push(r);
          }
        } else if (singleMatch) {
          const r = Math.max(1, Math.min(layout.rows, Number(singleMatch[1])));
          rows = [r];
        } else if (/맨\s*뒤|뒷줄/.test(clause)) {
          rows = [layout.rows];
        } else if (/맨\s*앞/.test(clause)) {
          rows = [1];
        } else if (/앞줄|시력|칠판|교탁/.test(clause)) {
          rows = layout.rows >= 2 ? [1, 2] : [1];
        }

        const rowLabel =
          rows.length === 1 ? `${rows[0]}행` : `${rows[0]}~${rows[rows.length - 1]}행`;
        results.push({
          id: nextId(),
          type: 'PIN_ROWS',
          priority,
          targets,
          params: { rows },
          label: `${targets.map((n) => `${n}번`).join('·')} ${rowLabel} 고정`,
          enabled: true,
        });
      }
    }
  }

  return results;
}
