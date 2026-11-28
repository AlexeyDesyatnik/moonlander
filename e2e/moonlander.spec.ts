import { expect, test } from '@playwright/test';
import { E2E_BASE_URL, E2E_ORGANIZER_PASSWORD } from '../playwright.config.js';
import {
  CADET_LANDING_FORMULA,
  assembleFormulaAutopilotInBlockly,
  attachNetworkAutonomyGuard,
  progressFromTrainerToAutopilot,
  submitAndVerifyPassingTestSeries,
  verifySoftLandingInProvingGround,
} from './helpers.js';

test.describe('Seam 3: E2E critical paths and ЕСПД network autonomy', () => {
  test('Free Flight: stages, Formula Block in Autopilot Constructor, Proving Ground, Test Series, and zero external requests', async ({
    page,
    baseURL,
  }) => {
    const resolvedBaseURL = baseURL ?? E2E_BASE_URL;
    const guard = await attachNetworkAutonomyGuard(page, resolvedBaseURL);
    await page.clock.install();

    // 1. Open Home page and start Свободный полёт (Курсанты).
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Moonlander' })).toBeVisible();
    await page.getByRole('button', { name: /Запустить «Свободный полёт» \(Курсанты\)/ }).click();

    // 2. Progress through Тренажёр and Управление с Земли to Автопилот.
    await progressFromTrainerToAutopilot(page);

    // 3. Assemble Autopilot with Блок формулы in Конструктор автопилота.
    await assembleFormulaAutopilotInBlockly(page, CADET_LANDING_FORMULA);

    // 4. Verify soft landing in Полигон.
    await verifySoftLandingInProvingGround(page);

    // 5. Submit Испытательная серия and verify passing modal.
    await submitAndVerifyPassingTestSeries(page, 'Свободный полёт · локальный зачёт');

    // 6. Confirm zero external requests and zero failed local requests.
    guard.assertAutonomy();
    expect(
      guard.localAssetUrls.some((url) => url.includes('/blockly-media/')),
      'Expected Blockly media assets to be served from the local app origin',
    ).toBe(true);
  });

  test('Lesson Session: teacher creates session, Team completes mission and Test Series, result appears on Projector with zero external requests', async ({
    browser,
    baseURL,
  }) => {
    const resolvedBaseURL = baseURL ?? E2E_BASE_URL;
    const sessionTitle = '8А · Предметная неделя E2E';
    const teamName = 'Аполлон-11';

    const teacherContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const teamContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const projectorContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });

    try {
      const teacherPage = await teacherContext.newPage();
      const teamPage = await teamContext.newPage();
      const projectorPage = await projectorContext.newPage();

      const teacherGuard = await attachNetworkAutonomyGuard(teacherPage, resolvedBaseURL);
      const teamGuard = await attachNetworkAutonomyGuard(teamPage, resolvedBaseURL);
      const projectorGuard = await attachNetworkAutonomyGuard(projectorPage, resolvedBaseURL);

      // 1. Teacher logs in at /teacher and creates a new Сессия урока.
      await teacherPage.goto(`${resolvedBaseURL}/teacher`);
      await teacherPage.getByLabel('Пароль организатора').fill(E2E_ORGANIZER_PASSWORD);
      await teacherPage.getByRole('button', { name: 'Войти' }).click();
      await expect(teacherPage.getByLabel('Название новой Сессии урока')).toBeVisible();

      await teacherPage.getByLabel('Название новой Сессии урока').fill(sessionTitle);
      await teacherPage.getByRole('button', { name: 'Создать Сессию' }).click();

      const createdRow = teacherPage.locator('table.session-table tbody tr', {
        hasText: sessionTitle,
      });
      await expect(createdRow).toBeVisible();
      const sessionCode = (await createdRow.locator('code').first().innerText()).trim();
      expect(sessionCode).toMatch(/^[A-Z0-9]{6}$/);

      // 2. Team joins the Сессия урока on the Home page.
      await teamPage.clock.install();
      await teamPage.goto(`${resolvedBaseURL}/`);
      await teamPage.getByLabel('Код Сессии урока').fill(sessionCode);
      await teamPage.getByLabel('Название Команды').fill(teamName);
      await teamPage.getByRole('button', { name: 'Войти' }).click();

      await expect(teamPage.getByLabel('Ваша Команда')).toContainText(teamName);
      await teamPage.getByRole('button', { name: /Продолжить миссию \(Курсанты\)/ }).click();

      // 3. Team progresses through Тренажёр → Управление с Земли → Автопилот.
      await progressFromTrainerToAutopilot(teamPage);

      // 4. Team assembles Autopilot with Блок формулы, verifies in Полигон, and submits Испытательная серия.
      await assembleFormulaAutopilotInBlockly(teamPage, CADET_LANDING_FORMULA);
      await verifySoftLandingInProvingGround(teamPage);
      await submitAndVerifyPassingTestSeries(teamPage, 'Зачёт Сессии урока');

      // 5. Projector screen displays the session and the Team's official result.
      await projectorPage.goto(`${resolvedBaseURL}/projector/${sessionCode}`);
      await expect(projectorPage.getByRole('heading', { name: sessionTitle })).toBeVisible();
      await expect(projectorPage.locator('.projector-code')).toHaveText(sessionCode);

      const teamRow = projectorPage.locator('tbody tr', { hasText: teamName });
      await expect(teamRow).toBeVisible();
      await expect(teamRow).toContainText('Посадка с возвратом');
      await expect(teamRow).toContainText('%');

      // 6. Visit the week-wide leaderboard as well so every public screen is checked for autonomy.
      await projectorPage.goto(`${resolvedBaseURL}/leaderboard`);
      await expect(projectorPage.locator('tbody tr', { hasText: teamName })).toBeVisible();

      // 7. Confirm zero external requests across all three screens (Teacher, Team, Projector/Leaderboard).
      teacherGuard.assertAutonomy();
      teamGuard.assertAutonomy();
      projectorGuard.assertAutonomy();
      expect(
        teamGuard.localAssetUrls.some((url) => url.includes('/blockly-media/')),
        'Expected Blockly media assets to be served from the local app origin',
      ).toBe(true);
    } finally {
      await teacherContext.close();
      await teamContext.close();
      await projectorContext.close();
    }
  });
});
