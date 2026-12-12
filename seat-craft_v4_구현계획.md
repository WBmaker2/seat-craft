# SeatCraft v4 전체 고도화 구현 계획서

> [!NOTE]
> 본 문서는 SeatCraft v3 배포 이후 도출된 **단기·중기·장기 발전 방향 전 항목**을 한 번에 통합 구현하기 위한 상세 설계 및 구현 계획서입니다. 모든 신규 기능은 기존 **Zero-PII(학생 실명 외부 API 미전송)** 원칙과 **100% 클라이언트 결정론적 검산** 아키텍처를 그대로 준수합니다.

---

## 1. 구현 범위 요약 (10대 고도화 모듈)

| 구분 | 모듈 | 핵심 기능 |
| :--- | :--- | :--- |
| **단기 1** | **전출·전입 결번 & 나이스 명단 연동** | 개별 학생 결번(`absent`) 토글, 비연속 활성 번호 처리, 나이스(NEIS) CSV/TSV 파일 업로드 & 일괄 파싱 |
| **단기 2** | **구역(열) 제약(`PIN_ZONE`) & 제약 인라인 편집** | 창가·복도·중앙·창가 제외·앞줄 중앙 제약 추가(로컬 파서+Gemini+솔버+검증기), 제약 칩 직접 수정 UI |
| **단기 3** | **스마트 교환 & 터치 UX** | 학생 선택 시 위반 0건 안전 좌석 실시간 하이라이트, 터치 기기용 선택 좌석 미니 액션바(잠금·교환) |
| **단기 4** | **출력 테마·역할 통합 표기 & CI 업그레이드** | 출력 테마 3종(`클래식`/`파스텔`/`흑백 절약`), 좌석표 내 1인 1역할 배지 동시 출력, 긴 이름 폰트 축소, CI Playwright E2E 연동 |
| **중기 5** | **희망 지망(1·2·3지망) 반영 공정 배정** | 1인 1역할 1~3지망 가중치 배정 + 만족도 KPI, 좌석 희망 구역(앞/중/뒤·창가/복도/중앙) 소프트 최적화 |
| **중기 6** | **교실 데일리 수업 보드** | 발표 모드 확장: ① 새 자리 공개 ② 랜덤 발표자 추첨(기발표 제외) ③ 모둠 발표 순서 추첨 & 카운트다운 타이머 |
| **중기 7** | **후보안 A/B/C 비교 매트릭스 & 전월 Diff** | 후보안 3종의 이동률·새 짝꿍 비율·균형 달성·지망 만족도 한눈에 비교 |
| **장기 8** | **대화형 부분 재최적화 (Minimal Perturbation CSP)** | 현재 배치 유지율을 최대화하면서 자연어 후속 요청만 반영해 최소 인원만 이동 재탐색 |
| **장기 9** | **비밀번호 암호화 백업 (`.seatcraft.enc`)** | 브라우저 Web Crypto API(`PBKDF2` + `AES-256-GCM`) 기반 암호화 내보내기·복원 |
| **장기 10** | **학교급별 특화 프리셋** | 초등 저학년(2인짝) · 초등 고학년(4인 모둠) · 중·고등 시험대형(`EXAM` 1인 책상) 원클릭 템플릿 |

---

## 2. 아키텍처 및 데이터 흐름

```mermaid
flowchart TD
    Roster["로컬 명단 + 결번(absent) + 희망구역<br/>(나이스 CSV/TSV 업로드 지원)"] --> ActiveIds["활성 익명 번호 목록<br/>(결번 자동 제외)"]
    ZoneRules["자연어/인라인 제약<br/>(PIN_ROWS + PIN_ZONE + SEPARATE...)"] --> Verifier["결정론적 검증기<br/>constraintVerifier.ts"]
    ActiveIds --> Solver["CSP + 지망 가중치 +<br/>최소 교란 부분 재최적화 솔버"]
    ZoneRules --> Solver
    Solver --> Compare["후보안 A/B/C 비교 매트릭스<br/>+ 스마트 안전 좌석 하이라이트"]
    Compare --> DailyBoard["교실 데일리 보드<br/>(새 자리 공개 · 발표자 추첨 · 모둠 타이머)"]
    Compare --> Export["테마별 출력 엔진<br/>(클래식/파스텔/흑백 · 역할 동시표기 · 2p HWPX)"]
    Roster -.-> Crypto["Web Crypto AES-GCM<br/>암호화 백업 (.seatcraft.enc)"]
```

---

## 3. 모듈별 변경 파일 설계

### 3.1. 타입 · 스키마 · 규칙 파서
- **[MODIFY] `src/types/seating.ts`**:
  - `LayoutMode`: `'EXAM'` 추가 (1인 시험 대형, 전 열 통로)
  - `ConstraintType`: `'PIN_ZONE'` 추가
  - `SeatZoneType`: `'WINDOW' | 'AISLE' | 'CENTER' | 'EXCLUDE_WINDOW' | 'FRONT_CENTER'`
  - `ExportTheme`: `'CLASSIC' | 'PASTEL' | 'MONO'`
  - `LocalStudentEntry`: `absent?: boolean`, `preferredZone?: 'FRONT' | 'MIDDLE' | 'BACK' | 'WINDOW' | 'CENTER' | 'AISLE' | ''`
  - `CandidateComparisonMetric`, `PerturbationSolveResult`, `RolePreferenceMap` 타입 추가
- **[MODIFY] `src/schemas/seatingSchemas.ts`**: `PIN_ZONE` 및 `zone`/`cols` 파라미터 Zod·JSON Schema 반영
- **[MODIFY] `src/services/gemini/localRuleParser.ts`**:
  - `창가`, `복도`, `중앙`, `창가 제외`, `앞줄 중앙` 자연어 파싱 및 `1번~5번` 범위 번호 확장 파싱 추가

### 3.2. 솔버 · 검증기 · 스마트 교환 · 최소 교란 재최적화
- **[MODIFY] `src/services/solver/constraintVerifier.ts`**:
  - `seatMatchesZone(seat, layout, zone)` 결정론적 구역 판정 함수 (`WINDOW`: 1열 또는 마지막 열 중 좌측 창가 `col === 1`, `AISLE`: 복도/통로 인접 또는 끝열 `col === cols`, `CENTER`: 중앙 열)
  - `verifySeating()`에 `PIN_ZONE` 검증 통합
  - `computeSafeSwapSeatIds()` 추가: 선택 좌석과 교환 시 HARD 위반이 0건인 안전 좌석 집합 및 위반 사유 맵 반환
  - `computeCandidateComparisonMetrics()` 추가: 전월 대비 자리 이동률, 새 짝꿍 비율, 희망 구역 만족률, 모둠 균형 달성률 집계
- **[MODIFY] `src/services/solver/localFallbackSolver.ts`**:
  - `PIN_ZONE` 하드/소프트 제약 컴파일 및 탐색 지원
  - `preferredZoneMap` 소프트 만족도 보너스 반영
  - `solveMinimalPerturbation()` 추가: 기존 `currentAssignments`를 기준으로 미이동 좌석 수(`unchangedCount`)를 최대화하는 최소 교란 백트래킹 + 2-opt 재최적화
- **[MODIFY] `src/services/solver/roleSolver.ts`**:
  - `preferences?: Record<number, string[]>` (1·2·3지망 역할 ID 배열) 지원
  - 1지망(+100), 2지망(+60), 3지망(+30) 점수 최대화 2-opt 스왑 최적화 + `preferenceStats` (`firstChoiceRate`, `top3ChoiceRate`) 산출
- **[MODIFY] `src/services/gemini/seatingPipeline.ts`**:
  - Stage 1/2 프롬프트에 `PIN_ZONE` 및 익명 `preferredZones` 반영
  - `refineSeatingWithInstruction()` 파이프라인 추가 (Zero-PII 치환 → 추가 제약 파싱 → `solveMinimalPerturbation` 실행)

### 3.3. 암호화 백업 · 레이아웃 프리셋 · 테마 출력 엔진
- **[NEW] `src/services/storage/encryptedBackup.ts`**:
  - `encryptBackupPayload(payload, password)` → `PBKDF2(150,000, SHA-256)` + `AES-GCM(256)` 암호화 `.seatcraft.enc` JSON 생성 및 다운로드
  - `decryptBackupPayload(rawText, password)` → 복호화 후 `parseBackupJson()` 검증
  - `isEncryptedBackupText(rawText)` 자동 판별 헬퍼
- **[MODIFY] `src/services/layout/layoutPresets.ts`**:
  - `EXAM` 모드(시험 대형: 1인 책상, 모든 열 사이 통로, `pairId` 없음) 생성
  - 학교급별 원클릭 프리셋(`ELEMENTARY_LOWER`, `ELEMENTARY_UPPER`, `MIDDLE_HIGH_EXAM`) 제공
- **[MODIFY] `src/services/export/canvasPngExporter.ts` & `templates/headerXml.ts` & `templates/seatingSectionXml.ts` & `seatingHwpxBuilder.ts`**:
  - `theme: 'CLASSIC' | 'PASTEL' | 'MONO'` 3종 테마 지원
  - `roleLabelsByStudent?: Record<number, string>` 전달 시 좌석 카드/HWPX 셀 하단에 역할명 동시 표기
  - 4글자 이상 긴 이름 자동 폰트 축소 처리

### 3.4. 상태 훅 & UI 컴포넌트
- **[MODIFY] `src/hooks/useSeatingBoard.ts`**:
  - 결번 제외 `activeStudentIds` 일관 적용
  - `updateConstraint(id, patch)` 인라인 수정 액션
  - `rolePreferences` (프로필별 저장) 및 지망 기반 역할 배정 + 만족도 통계
  - `refineCurrentSeating(instructionText)` 대화형 최소 이동 재탐색 액션
  - `exportTheme`, `includeRolesOnExport` 상태 및 암호화 백업/복원 연동
- **[MODIFY] `src/components/LocalRosterModal.tsx`**:
  - 개별 학생 `결번` 토글, `희망 구역` 드롭다운, 나이스(NEIS) CSV/TSV 파일 업로드 & 결번 자동 감지 파서
- **[MODIFY] `src/components/ConstraintInputPanel.tsx`**:
  - `구역 고정(창가·복도·중앙)` 빠른 추가 폼 + 기존 제약 칩 인라인 수정 UI
- **[NEW] `src/components/CandidateComparisonPanel.tsx`**:
  - 후보안 A/B/C 비교 매트릭스 UI
- **[MODIFY] `src/components/ClassroomBoard.tsx`**:
  - 스마트 교환(안전 좌석 초록 하이라이트 + 위반 예정 좌석 경고 표시) + 터치 친화 선택 좌석 액션바(잠금/해제·교환 안내)
  - 대화형 최소 이동 미세조정 입력바 + 결과 요약 배지
  - 출력 테마 선택기(`클래식`/`파스텔`/`흑백`) + `역할 동시 표기` 토글
- **[MODIFY] `src/components/SeatRevealModal.tsx`**:
  - 3모드 교실 데일리 보드: `새 자리 공개` | `랜덤 발표자 추첨` | `모둠 순서 · 타이머`
- **[MODIFY] `src/components/RoleAssignmentBoard.tsx`**:
  - 1·2·3지망 일괄 붙여넣기/편집 패널 + 지망 만족도 배지(`1지망 X% · 3지망 이내 Y%`)
- **[MODIFY] `src/components/BackupRestoreModal.tsx`**:
  - 비밀번호 암호화(`.seatcraft.enc`) 내보내기 토글 및 암호화 파일 복호화 비밀번호 입력 UI
- **[MODIFY] `.github/workflows/deploy.yml`**:
  - Node 24 호환 최신 액션 + Playwright Chromium E2E 테스트 잡 추가

---

## 4. 검증 계획
1. **단위 테스트 (`npm test`)**: 신규 `src/__tests__/v4Features.test.ts` 추가
   - 결번 학생 제외 배정, `PIN_ZONE` 창가/복도/중앙 검증 및 솔버, `computeSafeSwapSeatIds` 정확도, 1~3지망 역할 만족도 최적화, `solveMinimalPerturbation` 최소 이동 유지율, Web Crypto `AES-GCM` 암호화·복호화 라운드트립 및 오비밀번호 거부, `EXAM` 프리셋 및 테마/역할 통합 HWPX 생성 검증.
2. **타입 검사 및 빌드 (`npm run build`)**: 0 에러 확인.
3. **E2E 테스트 (`npm run test:e2e`)**: 기존 7개 + v4 신규 E2E 시나리오(구역 제약+인라인 수정, 스마트 교환 안전 하이라이트, 대화형 최소 이동 재탐색, 데일리 보드 발표자 추첨·타이머, 역할 지망 배정, 암호화 백업 라운드트립) 전량 통과 확인.
4. **배포 검증**: `main` 커밋·푸시 후 GitHub Actions(`unit + build + E2E + deploy`) 전체 성공 확인.
