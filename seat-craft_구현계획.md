# 🪑 SeatCraft (`seat-craft`) — 생활지도 제약조건 기반 학급 자리배치·모둠 편성 공정 배정기 구현 계획서

> [!NOTE]
> **프로젝트 개요**: Google AI Studio 무료 API 키(BYOK)와 **`gemini-3.5-flash-lite`** 모델의 **자연어 제약 파싱 + `Code Execution`(Python 제약충족 CSP/백트래킹 알고리즘 실행) + 프론트엔드 결정론적 2차 검증**을 결합하여, 학생 실명을 전송하지 않는 **익명 번호 기반**으로 담임교사의 복잡한 생활지도 조건(시력·분리·고정·이전 짝꿍 중복 금지·모둠 균형)을 **위반 0건**으로 만족하는 자리배치·모둠표를 생성하고 **교실 게시용 `.hwpx` / A4 인쇄 / PNG**로 출력하는 **Vite + React + TypeScript 기반 학급경영 웹앱**입니다.
>
> * **영어 프로젝트명**: `SeatCraft`
> * **권장 프로젝트 폴더명**: `seat-craft`

---

## 1. 기획 목표 및 현장 업무 해결 가치

* **대상 사용자**: 초·중·고등학교 담임교사 (매월 자리 바꾸기, 협동학습·체험학습 모둠 편성, 1인 1역할 공정 배정)
* **해결하는 현장 Pain Point**:
  1. **복합 제약조건 수작업의 한계**: "3·11번 앞줄(1~2열) 고정", "5번과 14번 반드시 떨어뜨리기(인접·같은 모둠 금지)", "지난달 짝꿍·모둠원 중복 금지", "모둠별 남녀·활동 성향 균형"을 제비뽑기나 엑셀로 맞추면 꼭 조건 하나씩 어긋남.
  2. **모순된 조건 발견의 어려움**: 앞줄 고정 학생이 8명인데 앞줄 자리가 6석뿐이거나 분리 조건이 과도해 해가 존재하지 않을 때, **어느 조건끼리 충돌하는지** 빠르게 파악하기 어려움.
  3. **학생 개인정보 보호**: 학생 실명과 생활지도 특이사항(갈등 관계, 시력, 지원 필요 등)을 외부 AI에 실명 그대로 입력할 수 없으므로 **100% 익명 번호(`1~30번`) 전송 + 로컬 브라우저 실명 매핑** 구조가 필수.

---

## 2. 시스템 아키텍처 및 기술 스택 (Vite + React + TypeScript)

```mermaid
flowchart TD
    subgraph Client["🖥️ seat-craft (Vite + React + TypeScript BYOK SPA)"]
        Layout["🏫 교실 레이아웃 에디터<br/>분단형(2인짝) · 4~6인 모둠형 · ㄷ자형 · 빈자리 토글"]
        LocalMap["🔐 로컬 실명 매핑표 (브라우저 전용)<br/>익명 번호(1~30번) ↔ 실명 (절대 API 미전송!)"]
        RuleIn["💬 자연어 생활지도 조건 + 이전 배치 히스토리<br/>'3번·11번 앞줄, 5번·14번 분리, 지난달 짝꿍 금지'"]
        Verify["✅ 결정론적 2차 검증기 (constraintVerifier.ts)<br/>모든 하드/소프트 제약 100% 코드 검산 · 모순 원인 진단"]
        Board["🎯 인터랙티브 좌석·모둠 보드<br/>칠판 기준 ↔ 교사 시점 반전 · 드래그 수동 교환(실시간 제약 재검증)"]
        Export["📦 교실 게시 출력 엔진<br/>좌석표·모둠표 .hwpx · 고해상도 PNG · A4 인쇄/PDF"]
    end

    subgraph Gemini["⚡ Gemini 3.5 Flash-Lite 2단계 제약 파싱 & CSP 배정 파이프라인"]
        S1["Stage 1: 자연어 조건 → 구조화 제약 JSON 변환<br/>response_format: JSON Schema · thinking: minimal<br/>하드 제약(필수) vs 소프트 제약(선호) 분류"]
        S2["Stage 2: 제약충족(CSP) Python 알고리즘 실행<br/>tools: code_execution · thinking: medium/high<br/>조건 위반 0건 후보안 3종 산출 & 모순 시 완화안 제안"]
    end

    Layout --> S2
    RuleIn -->|"익명 번호만 전송 (PII 가드)"| S1
    S1 -->|"교사 확인된 Constraint JSON"| S2
    S2 -->|"후보안 3종 JSON"| Verify --> Board
    LocalMap -.->|"화면 표시·인쇄 시에만 로컬 결합"| Board
    Board --> Export
```

### 핵심 기술 스택

| 영역 | 기술 / 라이브러리 | 선정 이유 |
| :--- | :--- | :--- |
| **프레임워크 / 빌드** | **Vite 6 + React 19 + TypeScript** | 드래그 앤 드롭 좌석 보드, 엄격한 제약 타입 검증, GitHub Pages 배포 |
| **스타일링** | **Tailwind CSS v4** + `lucide-react` | 직관적인 교실 책상 그리드, 충돌/정상 시각화 배지, A4 가로/세로 인쇄 |
| **Gemini API 연동** | **`@google/genai` (최신 Interactions API)** | `gemini-3.5-flash-lite` `code_execution` CSP 풀이 + `response_format` JSON |
| **스키마 검증** | **Zod** | 자연어에서 추출된 제약조건 및 좌석 배정 매트릭스 무결성 검증 |
| **로컬 솔버 폴백** | **TypeScript 내장 백트래킹/시뮬레이티드 어닐링 폴백** | 오프라인이거나 API 한도 초과 시에도 확정된 JSON 제약으로 브라우저 로컬 배정 가능 |
| **출력 엔진** | **`jszip`** (OWPML `.hwpx` 좌석표) + **HTML5 Canvas PNG 렌더러** | 교실 게시판 부착용 `.hwpx` 표·고해상도 PNG·A4 인쇄 지원 |
| **테스트** | **Vitest** + **Playwright** | 모든 제약 규칙 검증기, 인접/분리 거리 계산, HWPX 좌석표 빌더 단위/E2E 테스트 |

---

## 3. `gemini-3.5-flash-lite` 2단계 제약 파싱 & CSP 배정 파이프라인

> [!IMPORTANT]
> **개인정보 제로(Zero-PII) & 조건 위반 0% 보장 아키텍처**
> 1. **실명 전송 원천 차단**: 사용자가 자연어 입력창에 로컬 명단의 학생 이름(예: `"김민수랑 이지훈 떨어뜨려줘"`)을 적더라도, API 전송 직전 클라이언트 치환기(`nameToAnonId`)가 자동으로 `"5번과 14번 분리"`로 치환하고, 미등록 한글 실명·연락처 패턴이 감지되면 전송을 차단합니다.
> 2. **이중 검증(AI `code_execution` + Client TS Verifier)**: LLM이 텍스트로 자리를 배치하면 조건을 슬쩍 어기는 경우가 잦으므로, Stage 2는 반드시 **`code_execution`으로 Python 제약충족(백트래킹/랜덤 재시작 탐색) 코드를 실행해 검증된 해 3개**를 반환하고, 프론트엔드 `constraintVerifier.ts`가 한 번 더 모든 셀의 좌표와 제약조건을 100% 검산합니다.
> 3. **구형 파라미터 제거**: `temperature`, `top_p`, `top_k`를 제거하고 `generation_config.thinking_level`만 단계별로 제어합니다.

### 3.1. 단계별 API 호출 흐름

```mermaid
sequenceDiagram
    autonumber
    actor Teacher as 담임교사
    participant App as seat-craft 앱 (로컬 실명 보호)
    participant S1 as Stage 1: 자연어 제약 파싱<br/>(minimal + JSON)
    participant S2 as Stage 2: CSP 코드 배정<br/>(code_execution + medium/high)

    Teacher->>App: 교실 좌석 형태 설정 + 자연어 조건 입력 (실명 입력 시 자동 번호 치환)
    App->>S1: 익명 번호 기반 조건 텍스트 전달 → 구조화 Constraint JSON 추출
    S1-->>App: 하드/소프트 제약 목록 JSON
    App-->>Teacher: 추출된 제약 칩 표시 (교사 확인·수정·우선순위 조정)
    Teacher->>App: [⚡ 공정 배정 실행] 클릭
    App->>S2: 좌석 격자 좌표 + 확정 제약 JSON + 이전 배치 히스토리 + code_execution
    S2-->>App: 위반 0건 후보안 3종 JSON (불가 시 충돌 제약 쌍 & 완화 제안)
    App->>App: constraintVerifier.ts 100% 결정론적 재검증
    App-->>Teacher: 후보안 A/B/C 비교 보드 (로컬 실명 표시 토글 + 드래그 미세조정)
```

### 3.2. 핵심 Interactions API 요청 코드 스니펫

```typescript
// Stage 1: 자연어 생활지도 조건 → 구조화 Constraint JSON (thinking_level: minimal)
const stage1Response = await ai.interactions.create({
  model: "gemini-3.5-flash-lite",
  input: `학급 학생 번호 목록: ${studentIds.join(", ")} (총 ${studentIds.length}명)
교실 배치 형태: ${layout.mode} (${layout.rows}행 × ${layout.cols}열, 활성 좌석 ${activeSeats.length}석)

아래 담임교사의 자연어 조건을 구조화 제약 JSON으로 변환해줘.
지원 제약 유형:
- PIN_ROWS: 특정 번호를 지정 행(예: 앞줄 1~2행)에 배치
- SEPARATE_PAIR: 두 번호를 상하좌우·대각선 인접 및 같은 모둠 금지
- PAIR_TOGETHER: 두 번호를 짝꿍 또는 같은 모둠으로 배치
- NO_REPEAT_PARTNER: 이전 배치 히스토리와 짝꿍/같은 모둠 중복 금지
- BALANCE_GROUP: 모둠별 속성(예: A/B 그룹, 리더 1명) 균등 분배

교사 입력 조건(익명화 완료):
"${anonymizedRuleText}"`,
  response_format: {
    type: "text",
    mime_type: "application/json",
    schema: constraintSetJsonSchema,
  },
  generation_config: { thinking_level: "minimal" },
});
```

```typescript
// Stage 2: Python Code Execution 기반 제약충족(CSP) 3종 후보안 생성
const stage2Response = await ai.interactions.create({
  model: "gemini-3.5-flash-lite",
  input: `반드시 Python code_execution으로 제약충족(백트래킹 또는 다중 시드 탐색) 알고리즘을 실행하여
아래 좌석 좌표와 모든 HARD 제약을 위반 0건으로 만족하는 서로 다른 후보안 3개(planA, planB, planC)를 생성하고,
실행 코드 내에서 직접 모든 제약 위반 건수가 0인지 assert 검증한 결과를 JSON으로 반환해줘.
만약 모든 HARD 제약을 동시에 만족하는 해가 수학적으로 불가능하다면 feasible: false와 충돌하는 제약 ID 쌍 및 최소 완화안을 반환해줘.

입력 데이터:
${JSON.stringify({ layout, studentIds, constraints, previousAssignments })}`,
  tools: [{ type: "code_execution" }],
  response_format: {
    type: "text",
    mime_type: "application/json",
    schema: seatingSolutionsJsonSchema,
  },
  generation_config: { thinking_level: "medium" },
});
```

---

## 4. 핵심 데이터 모델 및 결정론적 검증기 (`constraintVerifier.ts`)

| 데이터 모델 | 주요 필드 | 역할 |
| :--- | :--- | :--- |
| **`ClassroomLayout`** | `mode`(`"PAIR_COLUMNS"` \| `"GROUPS"` \| `"U_SHAPE"` \| `"CUSTOM"`), `rows`, `cols`, `seats[]`(`seatId`, `row`, `col`, `groupId?`, `pairId?`, `disabled`) | 교실 실제 책상 배치 좌표 정의 |
| **`SeatingConstraint`** | `id`, `type`(`PIN_ROWS` \| `SEPARATE_PAIR` \| `PAIR_TOGETHER` \| `NO_REPEAT_PARTNER` \| `BALANCE_GROUP`), `priority`(`"HARD"` \| `"SOFT"`), `targets[]`, `params` | 교사 확인·토글 가능한 구조화 제약 |
| **`SeatingCandidate`** | `planId`, `assignments: Record<seatId, anonId>`, `hardViolations`, `softScore`, `fairnessSummary` | 후보안 A/B/C 비교 및 선택 |
| **`LocalRosterMap`** | `Record<anonId, { name, genderTag?, traitTag? }>` | **오직 브라우저 로컬(`localStorage`)에만 저장**, API 요청에 절대 미포함 |

### 실시간 드래그 교환 & 결정론적 검증
* 교사가 후보안 보드에서 학생 A와 학생 B의 자리를 마우스로 드래그해 맞바꿀 때마다 `constraintVerifier.ts`가 즉시 실행되어 **"⚠️ 5번과 14번 분리 조건 위반!"** 여부를 0.001초 만에 시각적으로 경고합니다.

---

## 5. 클라이언트 `.hwpx` 좌석표·모둠표 & PNG 출력 엔진

* **교실 게시용 `.hwpx` 좌석표 (`seatingHwpxBuilder.ts`)**: `JSZip` + `mimetype` 무압축(`STORE`), A4 가로/세로 선택, 상단/하단 **[ 칠 판 ]** 배너 셀과 실제 분단 통로(여백 열)가 반영된 `<hp:tbl>` 좌석표 및 모둠별 역할 기입란 표 생성.
* **교사 시점 ↔ 학생(칠판) 시점 원클릭 반전**: 교실 뒤 게시판에 붙이는 **학생 시점(칠판이 위)**과 교탁에 두는 **교사 시점(칠판이 아래, 좌우 반전)** 2종을 버튼 하나로 전환해 `.hwpx` / PNG / A4 인쇄로 각각 출력할 수 있습니다.
* **배치 이력 자동 저장**: 확정된 배치를 `[💾 이번 달 배치 확정 저장]`하면 다음 달 배정 시 `NO_REPEAT_PARTNER`(지난달 짝꿍·모둠원 중복 금지) 조건에 자동 반영됩니다.

---

## 6. UI/UX 화면 구성 명세

* **좌측 컨트롤 패널 (35%)**:
  * 학급 인원 & 로컬 명단 관리(번호만 사용 / 로컬 실명 등록 토글)
  * 교실 레이아웃 프리셋 선택 + 빈자리 클릭 비활성화
  * 자연어 제약 입력창 + 빠른 제약 추가 칩(`앞줄 고정`, `분리`, `이전 짝꿍 제외`, `성별 균형`)
  * 파싱된 제약 리스트(하드/소프트 스위치 + 삭제)
* **우측 인터랙티브 교실 보드 (65%)**:
  * 후보안 A / B / C 전환 탭 + 제약 충족 배지(`필수 제약 12/12 충족 · 선호 점수 96점`)
  * 시점 전환 토글(`학생 시점: 칠판 위` ↔ `교사 시점: 칠판 아래`), 표시 모드(`번호만` / `번호+이름` / `모둠 색상`)
  * 드래그 앤 드롭 수동 자리 교환(실시간 충돌 하이라이트) + `[📥 좌석표 .hwpx]` · `[🖼️ PNG 저장]` · `[🖨️ A4 인쇄]`

---

## 7. 프로젝트 디렉토리 및 모듈 구조 (`seat-craft/`)

```text
seat-craft/
├── index.html
├── package.json                        # react, vite, tailwindcss, @google/genai, zod, jszip, lucide-react, vitest
├── vite.config.ts
├── tsconfig.json
└── src/
    ├── main.tsx
    ├── App.tsx
    ├── types/
    │   └── seating.ts                  # ClassroomLayout, SeatingConstraint, SeatingCandidate, LocalRosterMap
    ├── schemas/
    │   └── seatingSchemas.ts           # Stage 1·2 JSON Schema & Zod 검증기
    ├── services/
    │   ├── privacy/
    │   │   └── localNameMapper.ts      # 자연어 속 로컬 명단 이름 → 익명 번호 자동 치환 & PII 차단 가드
    │   ├── solver/
    │   │   ├── constraintVerifier.ts   # 모든 하드/소프트 제약 100% 결정론적 검증 & 충돌 원인 리포트
    │   │   └── localFallbackSolver.ts  # 오프라인/429 시 브라우저 내장 백트래킹 폴백 솔버
    │   ├── gemini/
    │   │   ├── geminiClient.ts         # @google/genai 래퍼
    │   │   └── seatingPipeline.ts      # Stage 1 자연어 제약 파싱 → Stage 2 code_execution CSP 배정
    │   ├── export/
    │   │   ├── seatingHwpxBuilder.ts   # 교실 게시용 좌석표·모둠표 .hwpx 빌더 (mimetype STORE)
    │   │   ├── canvasPngExporter.ts    # 고해상도 PNG 좌석표 이미지 렌더러
    │   │   └── templates/              # containerXml.ts, contentHpf.ts, headerXml.ts, seatingSectionXml.ts
    │   └── storage/
    │       └── seatStorage.ts          # localStorage 로컬 명단·배치 히스토리(최근 12개월)·레이아웃 저장
    ├── hooks/
    │   └── useSeatingBoard.ts          # 후보안 전환, 드래그 교환, 실시간 제약 검증, 시점 반전 훅
    ├── components/
    │   ├── LayoutEditorPanel.tsx       # 좌석 형태·분단/모둠 설정 및 빈자리 토글
    │   ├── ConstraintInputPanel.tsx    # 자연어 조건 입력, 자동 익명화 미리보기, 제약 칩 관리
    │   ├── LocalRosterModal.tsx        # 브라우저 전용 번호-실명 매핑 모달 (API 미전송 고지)
    │   ├── ClassroomBoard.tsx          # 드래그 교환 좌석 보드 + 시점 반전 + 위반 실시간 경고
    │   └── HistoryDrawer.tsx           # 월별 확정 배치 히스토리 조회·복원
    └── __tests__/
        ├── localNameMapper.test.ts     # 실명 → 번호 치환 및 미등록 실명 차단 단위 테스트
        ├── constraintVerifier.test.ts  # 5종 제약(앞줄·분리·짝·중복·균형) 및 모순 탐지 테스트
        ├── localFallbackSolver.test.ts # 로컬 백트래킹 폴백 해 생성 검증 테스트
        └── seatingHwpxBuilder.test.ts  # .hwpx ZIP 구조(mimetype STORE) 및 교사/학생 시점 반전 테스트
```

---

## 8. 단계별 개발 로드맵 및 검증 체크리스트

```mermaid
flowchart LR
    P1["Phase 1<br/>레이아웃 에디터 · 로컬명단 &<br/>결정론적 검증기"] --> P2["Phase 2<br/>Stage 1 자연어 제약 파싱 &<br/>익명 치환 가드"]
    P2 --> P3["Phase 3<br/>Stage 2 code_execution CSP &<br/>로컬 폴백 솔버"]
    P3 --> P4["Phase 4<br/>드래그 보드 · 시점 반전 &<br/>.hwpx/PNG 출력"]
    P4 --> P5["Phase 5<br/>Vitest/Playwright 검증 &<br/>배포"]
```

* **자동화 검증 (`npx vitest run` / Playwright)**:
  * `localNameMapper`: API 요청 페이로드 문자열에 로컬 명단 실명이 단 1글자도 포함되지 않음을 단언(assert) 검증.
  * `constraintVerifier`: 인접 대각선 분리(`SEPARATE_PAIR`), 앞줄 고정(`PIN_ROWS`), 전월 짝꿍 중복(`NO_REPEAT_PARTNER`) 위반 탐지 정확도 100% 검증.
  * `seatingHwpxBuilder`: 분단형·모둠형 `.hwpx` 생성 및 `mimetype` STORE 무압축 규격 검증.
* **수동 실사용 검증**: 28명 4분단 교실에서 복합 제약 10개(앞줄 4명, 분리 4쌍, 전월 짝꿍 금지, 모둠 성비 균형)를 입력해 ① 위반 0건 후보안 3종이 생성되는지, ② 의도적 모순(앞줄 4석에 6명 고정) 입력 시 모순 원인이 정확히 안내되는지, ③ 한컴 한글에서 교사 시점/학생 시점 좌석표 `.hwpx`가 깔끔하게 열리는지 확인.
