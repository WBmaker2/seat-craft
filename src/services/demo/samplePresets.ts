import type {
  ClassroomLayout,
  LocalRosterMap,
  PreviousAssignmentRecord,
  SeatingConstraint,
} from '../../types/seating';
import { createPresetLayout } from '../layout/layoutPresets';

const SAMPLE_NAMES = [
  '김하늘', '이도윤', '박서연', '최준우', '정민수', '강지우', '조예은',
  '윤시우', '장서현', '임건우', '한수아', '오지호', '서채원', '신지훈',
  '권하은', '황유준', '안다은', '송현우', '전소율', '홍은우', '유지민',
  '고도현', '문아린', '양준서', '손예린', '배태윤', '백수빈', '허시현',
];

export interface DemoScenario {
  studentCount: number;
  layout: ClassroomLayout;
  roster: LocalRosterMap;
  constraints: SeatingConstraint[];
  history: PreviousAssignmentRecord[];
  sampleRuleText: string;
}

/**
 * Realistic 28-student 4-column classroom demo with 10 complex constraints and last month's pairs.
 */
export function buildComplex28Demo(): DemoScenario {
  const studentCount = 28;
  const layout = createPresetLayout('PAIR_COLUMNS', studentCount, {
    className: '5학년 3반',
  });

  const roster: LocalRosterMap = {};
  for (let i = 1; i <= studentCount; i++) {
    roster[i] = {
      anonId: i,
      name: SAMPLE_NAMES[i - 1] ?? `학생${i}`,
      genderTag: i % 2 === 1 ? 'M' : 'F',
      traitTag: i === 3 || i === 10 || i === 18 || i === 25 ? 'leader' : i % 8 === 0 ? 'helper' : '',
    };
  }

  const prevPairs: [number, number][] = [];
  for (let i = 1; i <= studentCount; i += 2) {
    prevPairs.push([i, i + 1]);
  }

  const history: PreviousAssignmentRecord[] = [
    {
      id: 'DEMO_2026_11',
      monthLabel: '2026년 11월 배치',
      savedAt: '2026-11-02T09:00:00.000Z',
      layoutMode: 'PAIR_COLUMNS',
      className: '5학년 3반',
      studentCount: 28,
      assignments: {},
      pairs: prevPairs,
      groups: {},
    },
  ];

  const constraints: SeatingConstraint[] = [
    {
      id: 'D1',
      type: 'PIN_ROWS',
      priority: 'HARD',
      targets: [3, 11],
      params: { rows: [1] },
      label: '3번·11번 앞줄(1행) 고정 (시력 배려)',
      enabled: true,
    },
    {
      id: 'D2',
      type: 'PIN_ROWS',
      priority: 'HARD',
      targets: [1, 19],
      params: { rows: [1, 2] },
      label: '1번·19번 앞쪽(1~2행) 고정',
      enabled: true,
    },
    {
      id: 'D3',
      type: 'SEPARATE_PAIR',
      priority: 'HARD',
      targets: [5, 14],
      params: { minDistance: 1, includeDiagonal: true, sameGroupForbidden: true },
      label: '5번·14번 반드시 분리 (인접·대각선 금지)',
      enabled: true,
    },
    {
      id: 'D4',
      type: 'SEPARATE_PAIR',
      priority: 'HARD',
      targets: [2, 9],
      params: { minDistance: 1, includeDiagonal: true, sameGroupForbidden: true },
      label: '2번·9번 분리',
      enabled: true,
    },
    {
      id: 'D5',
      type: 'SEPARATE_PAIR',
      priority: 'HARD',
      targets: [17, 24],
      params: { minDistance: 1, includeDiagonal: true, sameGroupForbidden: true },
      label: '17번·24번 분리',
      enabled: true,
    },
    {
      id: 'D6',
      type: 'SEPARATE_PAIR',
      priority: 'HARD',
      targets: [6, 20],
      params: { minDistance: 1, includeDiagonal: true, sameGroupForbidden: true },
      label: '6번·20번 분리',
      enabled: true,
    },
    {
      id: 'D7',
      type: 'PAIR_TOGETHER',
      priority: 'HARD',
      targets: [15, 22],
      params: {},
      label: '15번·22번 짝꿍 배치 (학습 도우미)',
      enabled: true,
    },
    {
      id: 'D8',
      type: 'NO_REPEAT_PARTNER',
      priority: 'HARD',
      targets: [],
      params: { lookbackMonths: 1 },
      label: '지난달 짝꿍 중복 금지',
      enabled: true,
    },
    {
      id: 'D9',
      type: 'BALANCE_GROUP',
      priority: 'SOFT',
      targets: [],
      params: { attribute: 'genderTag' },
      label: '분단별 남녀 성비 균등 배치',
      enabled: true,
    },
    {
      id: 'D10',
      type: 'BALANCE_GROUP',
      priority: 'SOFT',
      targets: [],
      params: { attribute: 'traitTag' },
      label: '분단별 리더 역할 균등 배치',
      enabled: true,
    },
  ];

  return {
    studentCount,
    layout,
    roster,
    constraints,
    history,
    sampleRuleText:
      '박서연, 한수아는 시력 때문에 1행 고정.\n정민수랑 신지훈은 반드시 떨어뜨려줘.\n지난달 짝꿍 중복 금지, 분단별 성별 균형 맞춰줘.',
  };
}

/**
 * Intentional conflict demo: 6 students pinned to Row 1 when Row 1 only has 4 active seats.
 */
export function buildConflictTestDemo(): DemoScenario {
  const base = buildComplex28Demo();
  const layout = createPresetLayout('PAIR_COLUMNS', 16, { className: '모순 진단 테스트반' });
  // Leave only 4 active seats in Row 1 (cols 1..4)
  layout.seats.forEach((s) => {
    if (s.row === 1 && s.col >= 5) {
      s.disabled = true;
    }
  });

  return {
    ...base,
    studentCount: 14,
    layout,
    constraints: [
      {
        id: 'CONF_1',
        type: 'PIN_ROWS',
        priority: 'HARD',
        targets: [1, 2, 3, 4, 5, 6],
        params: { rows: [1] },
        label: '1~6번 1행(앞줄) 필수 고정 (앞줄 4석 초과 모순)',
        enabled: true,
      },
      {
        id: 'CONF_2',
        type: 'SEPARATE_PAIR',
        priority: 'HARD',
        targets: [5, 14],
        params: { minDistance: 1, includeDiagonal: true },
        label: '5번·14번 분리',
        enabled: true,
      },
    ],
    sampleRuleText: '1번, 2번, 3번, 4번, 5번, 6번 모두 1행 앞줄 고정',
  };
}
