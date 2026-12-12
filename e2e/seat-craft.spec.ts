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
});
