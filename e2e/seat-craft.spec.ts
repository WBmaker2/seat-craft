import { test, expect } from '@playwright/test';

test.describe('SeatCraft End-to-End Suite', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
    await page.evaluate(() => localStorage.clear());
    await page.reload();
  });

  test('1. 28명 복합 데모 공정 배정 → 위반 0건 후보안 A/B/C 생성 및 합본 2p HWPX 다운로드', async ({
    page,
  }) => {
    await page.getByRole('button', { name: '28명 복합 데모' }).click();
    await page.getByRole('button', { name: /공정 배정 실행/ }).click();

    await expect(page.getByRole('tab', { name: /후보안 A/ })).toBeVisible();
    await expect(page.getByRole('tab', { name: /후보안 B/ })).toBeVisible();
    await expect(page.getByRole('tab', { name: /후보안 C/ })).toBeVisible();
    await expect(page.getByText(/필수 제약 \d+\/\d+ 충족/)).toBeVisible();

    // Verify combined 2-page HWPX download
    const downloadPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: /합본 \.hwpx/ }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toContain('합본_학생교사2p');
    expect(download.suggestedFilename()).toMatch(/\.hwpx$/);
  });

  test('2. 수동 좌석 클릭 교환 + Undo/Redo 복원 + 좌석 잠금 후 재배정 유지', async ({ page }) => {
    await page.getByRole('button', { name: '28명 복합 데모' }).click();
    await page.getByRole('button', { name: /공정 배정 실행/ }).click();
    await expect(page.getByRole('tab', { name: /후보안 A/ })).toBeVisible();

    const seat1 = page.locator('[aria-label^="1행 1열 "]');
    const seat2 = page.locator('[aria-label^="1행 2열 "]');
    const before1 = await seat1.innerText();
    const before2 = await seat2.innerText();

    // Click swap
    await seat1.click();
    await seat2.click();
    await expect(seat1).toContainText(before2.split('\n').pop()!.trim());

    // Undo restores original
    const undoBtn = page.getByRole('button', { name: '실행 취소' });
    await expect(undoBtn).toBeEnabled();
    await undoBtn.click();
    await expect(seat1).toContainText(before1.split('\n').pop()!.trim());

    // Redo reapplies swap
    const redoBtn = page.getByRole('button', { name: '다시 실행' });
    await expect(redoBtn).toBeEnabled();
    await redoBtn.click();
    await expect(seat1).toContainText(before2.split('\n').pop()!.trim());

    // Lock seat R1C1 and re-run assignment -> locked student stays at R1C1
    const lockedStudentLine = (await seat1.innerText()).split('\n').find((t) => t.includes('번'))!;
    await page.getByRole('button', { name: /R1C1 좌석 잠금 설정/ }).click();
    await expect(page.getByText('잠금 좌석 1개')).toBeVisible();

    await page.getByRole('button', { name: /잠금 1석 유지/ }).click();
    await expect(seat1).toContainText(lockedStudentLine.trim());
  });

  test('3. 모순 진단 테스트 → 충돌 진단 + 원클릭 자동 완화 후 위반 0건 해결', async ({ page }) => {
    await page.getByRole('button', { name: '모순 진단 테스트' }).click();
    await page.getByRole('button', { name: /공정 배정 실행/ }).click();

    await expect(page.getByText(/필수 제약조건 충돌로 배정 불가/)).toBeVisible();
    const autoFixBtn = page.getByRole('button', { name: /허용 범위 확장 후 재탐색/ }).first();
    await expect(autoFixBtn).toBeVisible();
    await autoFixBtn.click();

    await expect(page.getByText(/필수 제약 \d+\/\d+ 충족/)).toBeVisible();
    await expect(page.getByRole('tab', { name: /후보안 A/ })).toBeVisible();
  });

  test('4. 교실 TV 발표 모드 진입 → 줄별/전체 공개 동작 & 민감 정보 비노출 검증', async ({
    page,
  }) => {
    await page.getByRole('button', { name: '28명 복합 데모' }).click();
    await page.getByRole('button', { name: /공정 배정 실행/ }).click();
    await expect(page.getByRole('tab', { name: /후보안 A/ })).toBeVisible();

    await page.getByRole('button', { name: '교실 발표 모드' }).click();
    const modal = page.getByTestId('seat-reveal-modal');
    await expect(modal).toBeVisible();
    await expect(modal.getByText('공개 0 / 28명')).toBeVisible();

    // Ensure teacher-only metadata is NOT present inside Reveal Modal
    await expect(modal.getByText('리더')).toHaveCount(0);
    await expect(modal.getByText('필수 위반')).toHaveCount(0);

    // Reveal first row (BY_ROW default)
    await modal.getByRole('button', { name: '다음 줄 공개' }).click();
    await expect(modal.getByTestId('reveal-seat-R1C1')).toHaveAttribute('data-revealed', 'true');

    // Reveal all immediately
    await modal.getByRole('button', { name: '즉시 전체 공개' }).click();
    await expect(modal.getByText('공개 28 / 28명')).toBeVisible();

    // Close modal
    await modal.getByRole('button', { name: '발표 모드 닫기' }).click();
    await expect(modal).toBeHidden();
  });

  test('5. 1인 1역할 공정 배정 + 클릭 교환 + HWPX 및 PNG 다운로드', async ({ page }) => {
    await page.getByRole('button', { name: '28명 복합 데모' }).click();
    await page.getByRole('tab', { name: '1인 1역할 배정' }).click();

    await page.getByRole('button', { name: /1인 1역할 공정 배정 실행/ }).click();
    await expect(page.getByText(/전원\(28\/28명\) 공정 배정 완료 · 위반 0건/)).toBeVisible();

    const hwpxPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: '1인 1역할표 .hwpx' }).click();
    const hwpxDl = await hwpxPromise;
    expect(hwpxDl.suggestedFilename()).toMatch(/1인1역할.*\.hwpx$/);

    const pngPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: 'PNG 저장' }).click();
    const pngDl = await pngPromise;
    expect(pngDl.suggestedFilename()).toMatch(/1인1역할.*\.png$/);
  });

  test('6. 누적 공정성 분석 탭 반영 및 장기 앞·뒷줄 자동 순환 보정 토글', async ({ page }) => {
    await page.getByRole('button', { name: '28명 복합 데모' }).click();
    await page.getByRole('button', { name: /공정 배정 실행/ }).click();
    await expect(page.getByRole('tab', { name: /후보안 A/ })).toBeVisible();

    await page.getByRole('button', { name: '이번 달 배치 확정 저장' }).click();
    await page.getByRole('tab', { name: '공정성 분석' }).click();

    await expect(page.getByText(/누적 공정성 분석 대시보드/)).toBeVisible();
    await expect(page.getByText('학생별 앞·중·뒷줄 누적 분포')).toBeVisible();

    const rotationCheckbox = page.getByRole('checkbox', { name: /장기 앞·뒷줄 자동 순환 보정/ });
    await rotationCheckbox.check();
    await expect(rotationCheckbox).toBeChecked();
  });

  test('7. 다중 학급 프로필 전환 격리 + CUSTOM 통로/모둠 편집 + Zero-PII 미등록 실명 차단', async ({
    page,
  }) => {
    // Multi-class profile isolation
    await page.getByRole('button', { name: '학급 프로필 관리' }).click();
    await page.getByLabel('새 학급 추가 또는 현재 학급 복제').fill('과학 동아리');
    await page.getByRole('button', { name: '빈 학급 생성' }).click();
    await page.getByRole('button', { name: '창 닫기' }).click();

    await expect(page.getByLabel('학급명')).toHaveValue('과학 동아리');

    // CUSTOM layout mode + aisle toggle
    await page.getByRole('button', { name: /직접 설계 \(CUSTOM\)/ }).click();
    await page.getByRole('button', { name: '좌석·통로·모둠 편집' }).click();
    const aisleBtn = page.getByRole('button', { name: '1|2열' });
    await expect(aisleBtn).toBeVisible();
    await aisleBtn.click();
    await expect(aisleBtn).toHaveAttribute('aria-pressed', 'true');

    // Zero-PII guard blocks unregistered Korean real name
    const ruleTextarea = page.getByPlaceholder(/예: 3번, 11번 앞줄/);
    await ruleTextarea.fill('김철수랑 이영희 떨어뜨려줘');
    await expect(page.getByText(/등록되지 않은 실명 의심 표현/)).toBeVisible();
  });

  test('8. 구역 제약(PIN_ZONE) + 제약 인라인 수정 + 스마트 교환 안전 좌석 하이라이트 & 터치 잠금바', async ({
    page,
  }) => {
    await page.getByRole('button', { name: '28명 복합 데모' }).click();

    // Add PIN_ZONE via quick form
    await page.getByRole('button', { name: '구역 고정' }).click();
    await page.getByLabel('구역 고정 학생 번호').fill('8');
    await page.getByLabel('교실 구역 선택').selectOption('WINDOW');
    await page.getByRole('button', { name: '추가', exact: true }).click();
    await expect(page.getByText('8번 창가쪽 (1열) 배치')).toBeVisible();

    // Inline edit the newly added PIN_ZONE constraint to AISLE
    await page.getByRole('button', { name: /8번 창가쪽 .* 수정/ }).click();
    await page.getByLabel('허용 구역 수정').selectOption('AISLE');
    await page.getByRole('button', { name: '제약 수정 저장' }).click();
    await expect(page.getByText('8번 복도쪽 (끝열) 배치')).toBeVisible();

    await page.getByRole('button', { name: /공정 배정 실행/ }).click();
    await expect(page.getByRole('tab', { name: /후보안 A/ })).toBeVisible();

    // Click seat R1C1 -> Smart Swap safe highlights + touch action bar appear
    await page.locator('[aria-label^="1행 1열 "]').click();
    await expect(page.getByText(/R1C1 선택됨 · 안전 교환 \d+석/)).toBeVisible();
    await expect(page.getByRole('button', { name: '이 좌석 잠금' })).toBeVisible();
    const safeCount = await page.locator('[data-safe-swap="true"]').count();
    expect(safeCount).toBeGreaterThan(0);
  });

  test('9. 후보안 비교표 + 대화형 최소 이동 재조정(Minimal Perturbation)', async ({ page }) => {
    await page.getByRole('button', { name: '28명 복합 데모' }).click();
    await page.getByRole('button', { name: /공정 배정 실행/ }).click();
    await expect(page.getByRole('tab', { name: /후보안 A/ })).toBeVisible();

    // Open side-by-side comparison table
    await page.getByRole('button', { name: '비교표' }).click();
    await expect(page.getByText('후보안 A / B / C 한눈에 비교')).toBeVisible();

    // Conversational minimal perturbation refinement
    await page.getByLabel('대화형 최소 이동 미세조정 요청').fill('8번 창가 배치');
    await page.getByRole('button', { name: '최소 이동 재조정' }).click();
    await expect(
      page.getByText(/기존 좌석 \d+\/28석 유지|현재 배치 그대로 모든 조건을 충족/).first(),
    ).toBeVisible();
  });

  test('10. 교실 데일리 보드(랜덤 발표자 추첨 · 모둠 순서·타이머) 및 출력 테마 전환', async ({
    page,
  }) => {
    await page.getByRole('button', { name: '28명 복합 데모' }).click();
    await page.getByRole('button', { name: /공정 배정 실행/ }).click();
    await expect(page.getByRole('tab', { name: /후보안 A/ })).toBeVisible();

    // Switch output theme to MONO
    await page.getByRole('button', { name: '흑백절약' }).click();

    // Open Daily Board -> Picker tab -> Random presenter
    await page.getByRole('button', { name: '교실 발표 모드' }).click();
    const modal = page.getByTestId('seat-reveal-modal');
    await modal.getByRole('tab', { name: '발표자 추첨' }).click();
    await modal.getByRole('button', { name: '랜덤 발표자 추첨' }).click();
    await expect(modal.getByTestId('picked-presenter-banner')).toBeVisible();
    await expect(modal.getByText('발표 완료 1 / 28명')).toBeVisible();

    // Group order & timer tab
    await modal.getByRole('tab', { name: '모둠 순서·타이머' }).click();
    await expect(modal.getByTestId('classroom-timer-display')).toHaveText('05:00');
    await modal.getByRole('button', { name: '3분' }).click();
    await expect(modal.getByTestId('classroom-timer-display')).toHaveText('03:00');
    await modal.getByRole('button', { name: '순서 무작위 추첨' }).click();
    await expect(modal.getByText('1분단')).toBeVisible();
  });

  test('11. 1인 1역할 1·2·3지망 만족도 배정 + 결번 처리 + 암호화 백업(.seatcraft.enc) 다운로드', async ({
    page,
  }) => {
    await page.getByRole('button', { name: '28명 복합 데모' }).click();

    // Mark #28 as absent in LocalRosterModal
    await page.getByRole('button', { name: /로컬 명단/ }).click();
    await page.getByRole('button', { name: '28번 결번 토글' }).click();
    await page.getByRole('button', { name: '브라우저 로컬 저장' }).click();
    await expect(page.getByRole('button', { name: /로컬 명단 27\/27 · 결번1/ })).toBeVisible();

    // 1-student-1-role with 1st/2nd/3rd choice preferences
    await page.getByRole('tab', { name: '1인 1역할 배정' }).click();
    await page.getByRole('button', { name: /정원 자동 맞춤/ }).click();
    await page.getByRole('button', { name: '지망 일괄 입력' }).click();
    await page
      .getByLabel('역할 1·2·3지망 일괄 입력')
      .fill('1 칠판, 급식, 에너지\n2 태블릿, 체육, 도서\n3 학습지, 환기, 식물');
    await page.getByRole('button', { name: '지망 반영' }).click();
    await page.getByRole('button', { name: /1인 1역할 공정 배정 실행/ }).click();
    await expect(page.getByText(/학생 희망 지망 만족도 리포트/)).toBeVisible();

    // Encrypted .seatcraft.enc backup download
    await page.getByRole('button', { name: '백업·복원' }).click();
    await page.getByLabel(/비밀번호 암호화 백업/).check();
    await page.getByLabel(/백업 암호화 비밀번호/).fill('pass1234');
    const encPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: /암호화 백업\(\.seatcraft\.enc\) 내려받기/ }).click();
    const encDl = await encPromise;
    expect(encDl.suggestedFilename()).toMatch(/\.seatcraft\.enc$/);
  });
});
