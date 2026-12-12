export type LayoutMode = 'PAIR_COLUMNS' | 'GROUPS' | 'U_SHAPE' | 'EXAM' | 'CUSTOM';

export type ConstraintType =
  | 'PIN_ROWS'
  | 'PIN_ZONE'
  | 'SEPARATE_PAIR'
  | 'PAIR_TOGETHER'
  | 'NO_REPEAT_PARTNER'
  | 'BALANCE_GROUP';

export type SeatZoneType = 'WINDOW' | 'AISLE' | 'CENTER' | 'EXCLUDE_WINDOW' | 'FRONT_CENTER';

export type SeatZonePreference = 'FRONT' | 'MIDDLE' | 'BACK' | 'WINDOW' | 'CENTER' | 'AISLE' | '';

export type ExportTheme = 'CLASSIC' | 'PASTEL' | 'MONO';

export type SchoolLevelPreset = 'ELEMENTARY_LOWER' | 'ELEMENTARY_UPPER' | 'MIDDLE_HIGH_EXAM';

export type ConstraintPriority = 'HARD' | 'SOFT';

export type PerspectiveMode = 'STUDENT' | 'TEACHER';

export type PerspectiveExportMode = PerspectiveMode | 'BOTH';

export type RevealMode = 'ALL' | 'BY_ROW' | 'BY_GROUP' | 'MANUAL_FLIP';

export type CustomEditTool = 'DISABLE' | 'GROUP';

export type DisplayMode = 'ANON_ONLY' | 'NAME_AND_ID' | 'GROUP_COLOR';

export type PageOrientation = 'LANDSCAPE' | 'PORTRAIT';

export interface SeatCell {
  seatId: string;
  /** 1-indexed row (1 = front row closest to chalkboard) */
  row: number;
  /** 1-indexed column (left to right in student perspective) */
  col: number;
  /** Pair identifier for PAIR_COLUMNS mode (e.g., "P-1-1") */
  pairId?: string;
  /** Group identifier for GROUPS mode (e.g., "G1", "G2", ...) */
  groupId?: string;
  /** Whether this seat is disabled / empty */
  disabled: boolean;
}

export interface ClassroomLayout {
  mode: LayoutMode;
  rows: number;
  cols: number;
  seats: SeatCell[];
  /** Group size for GROUPS mode (4 or 6) */
  groupSize?: 4 | 6;
  /** Column indices (1-indexed) after which an aisle appears in student perspective */
  aisleAfterCols: number[];
  /** Optional class title shown on print/export (e.g., "5학년 3반") */
  className: string;
}

export interface ConstraintParams {
  /** 1-indexed allowed row numbers for PIN_ROWS */
  rows?: number[];
  /** Zone rule for PIN_ZONE (window/aisle/center/exclude-window/front-center) */
  zone?: SeatZoneType;
  /** Optional explicit 1-indexed allowed column numbers for PIN_ZONE */
  cols?: number[];
  /** Minimum Chebyshev/Manhattan distance for SEPARATE_PAIR (default 1 = not adjacent) */
  minDistance?: number;
  /** Whether diagonal adjacency counts as violation for SEPARATE_PAIR (default true) */
  includeDiagonal?: boolean;
  /** Whether being in the same group is forbidden for SEPARATE_PAIR (default true) */
  sameGroupForbidden?: boolean;
  /** Lookback months for NO_REPEAT_PARTNER (default 1) */
  lookbackMonths?: number;
  /** Attribute to balance across groups for BALANCE_GROUP */
  attribute?: 'genderTag' | 'traitTag';
}

export interface SeatingConstraint {
  id: string;
  type: ConstraintType;
  priority: ConstraintPriority;
  /** Anonymous student numbers (e.g., [3, 11]) */
  targets: number[];
  params: ConstraintParams;
  /** Human-readable description using ONLY anonymous numbers */
  label: string;
  enabled: boolean;
}

export interface LocalStudentEntry {
  anonId: number;
  /** Stored ONLY in browser localStorage. NEVER sent to any external API. */
  name: string;
  /** Anonymous balance tag: 'M' | 'F' | '' */
  genderTag?: 'M' | 'F' | '';
  /** Anonymous trait tag: e.g., 'leader' | 'helper' | '' */
  traitTag?: 'leader' | 'helper' | '';
  /** Whether this student number is absent / transferred out (excluded from solving) */
  absent?: boolean;
  /** Optional anonymous seat zone preference (1st choice) */
  preferredZone?: SeatZonePreference;
}

export type LocalRosterMap = Record<number, LocalStudentEntry>;

/** Anonymized attribute tags safe to pass to solver (zero names/PII) */
export type AnonBalanceTagMap = Record<
  number,
  {
    genderTag?: 'M' | 'F';
    traitTag?: 'leader' | 'helper';
    preferredZone?: Exclude<SeatZonePreference, ''>;
  }
>;

export interface ConstraintViolation {
  constraintId: string;
  type: ConstraintType;
  priority: ConstraintPriority;
  message: string;
  affectedSeatIds: string[];
  affectedAnonIds: number[];
}

export interface VerificationResult {
  hardViolations: ConstraintViolation[];
  softViolations: ConstraintViolation[];
  hardPassed: number;
  hardTotal: number;
  softPassed: number;
  softTotal: number;
  softScore: number;
  isFeasible: boolean;
  summary: string;
}

export interface ConflictResolutionAction {
  type: 'RELAX_TO_SOFT' | 'UNLOCK_SEATS' | 'EXPAND_PIN_ROWS';
  label: string;
  constraintIds?: string[];
  seatIds?: string[];
  targetRows?: number[];
}

export interface ConflictDiagnosis {
  constraintIds: string[];
  reason: string;
  suggestion: string;
  recommendedAction?: ConflictResolutionAction;
}

export interface SeatingCandidate {
  planId: 'A' | 'B' | 'C';
  title: string;
  /** Map of seatId -> anonId */
  assignments: Record<string, number>;
  hardViolations: number;
  softScore: number;
  fairnessSummary: string;
  verification: VerificationResult;
  source: 'gemini-csp' | 'local-fallback';
}

export interface PreviousAssignmentRecord {
  id: string;
  monthLabel: string;
  savedAt: string;
  layoutMode: LayoutMode;
  className: string;
  studentCount: number;
  assignments: Record<string, number>;
  /** Sorted pairs [minId, maxId] who sat as partners */
  pairs: [number, number][];
  /** Group members map (groupId -> sorted anonIds) */
  groups: Record<string, number[]>;
}

export interface PipelineSolveOutput {
  feasible: boolean;
  candidates: SeatingCandidate[];
  conflicts: ConflictDiagnosis[];
  engineUsed: 'gemini-csp' | 'local-fallback' | 'gemini-with-local-repair';
  codeExecutionLog?: string;
  notice?: string;
}

/** Map of seatId -> anonId for seats explicitly locked by the teacher */
export type LockedSeatMap = Record<string, number>;

export interface GroupBalanceStat {
  groupId: string;
  label: string;
  total: number;
  maleCount: number;
  femaleCount: number;
  unassignedGenderCount: number;
  leaderCount: number;
  helperCount: number;
  isGenderBalanced: boolean;
  isLeaderBalanced: boolean;
}

export type RoleCategory = '생활' | '학습' | '환경' | '봉사';

export interface ClassroomRole {
  id: string;
  name: string;
  category: RoleCategory;
  capacity: number;
  description: string;
}

export interface RoleViolation {
  anonId: number;
  roleId: string;
  reason: string;
}

export interface RoleVerificationResult {
  isFeasible: boolean;
  violations: RoleViolation[];
  assignedCount: number;
  totalStudents: number;
  summary: string;
}

export interface RoleHistoryRecord {
  id: string;
  monthLabel: string;
  savedAt: string;
  className: string;
  /** Map of anonId -> roleId */
  assignments: Record<number, string>;
  /** Snapshot of role names for readability even if roles are edited later */
  roleNames: Record<string, string>;
}

export interface SeatCraftBackupPayload {
  version: 2;
  exportedAt: string;
  includesRoster: boolean;
  studentCount: number;
  layout: ClassroomLayout;
  constraints: SeatingConstraint[];
  lockedSeats: LockedSeatMap;
  roster?: LocalRosterMap;
  seatingHistory: PreviousAssignmentRecord[];
  roles: ClassroomRole[];
  roleHistory: RoleHistoryRecord[];
  rolePreferences?: RolePreferenceMap;
}

/** Map of anonId -> ordered list of preferred roleIds ([1st, 2nd, 3rd]) */
export type RolePreferenceMap = Record<number, string[]>;

export interface RolePreferenceSatisfaction {
  totalWithPrefs: number;
  firstChoiceCount: number;
  top3ChoiceCount: number;
  firstChoiceRate: number;
  top3ChoiceRate: number;
}

export interface CandidateComparisonMetric {
  planId: 'A' | 'B' | 'C';
  title: string;
  hardViolations: number;
  softScore: number;
  /** Percentage of students who moved seats compared to most recent saved month (null if no history) */
  seatMoveRate: number | null;
  /** Percentage of current partner pairs that are brand new vs last month (null if no history) */
  newPartnerRate: number | null;
  /** Count of groups meeting gender & leader balance */
  balancedGroupCount: number;
  totalGroupCount: number;
  /** Percentage of students with preferredZone whose zone preference was satisfied (null if none set) */
  zonePrefSatisfactionRate: number | null;
}

export interface PerturbationSolveResult {
  feasible: boolean;
  assignments: Record<string, number>;
  verification: VerificationResult | null;
  unchangedCount: number;
  movedCount: number;
  movedStudentIds: number[];
  conflicts: ConflictDiagnosis[];
  addedConstraints: SeatingConstraint[];
  notice: string;
}

export interface ClassProfileMeta {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
}

export interface ClassProfileIndex {
  activeProfileId: string;
  profiles: ClassProfileMeta[];
}

export interface StudentRowHistoryStat {
  anonId: number;
  totalRecords: number;
  frontCount: number;
  middleCount: number;
  backCount: number;
  /** Average normalized row position (0 = very front, 1 = very back) */
  avgNormalizedRow: number;
  /** Positive score means this student sat in back rows frequently and deserves front priority */
  frontPriorityScore: number;
}

export interface RepeatedPairStat {
  studentA: number;
  studentB: number;
  count: number;
}

export interface SeatingFairnessReport {
  monthsRecorded: number;
  studentStats: StudentRowHistoryStat[];
  /** Map of "minId-maxId" -> count of times paired/grouped together */
  pairCounts: Record<string, number>;
  topRepeatedPairs: RepeatedPairStat[];
  /** Standard deviation of normalized row positions across students (0 = perfectly fair) */
  rowSpreadIndex: number;
}

export interface StudentRoleHistoryStat {
  anonId: number;
  totalAssigned: number;
  uniqueRoleCount: number;
  repeatedRoleNames: string[];
  recentRoleNames: string[];
  unexperiencedRoleCount: number;
}

export interface RoleFairnessReport {
  monthsRecorded: number;
  studentStats: StudentRoleHistoryStat[];
  avgUniqueRoles: number;
}

