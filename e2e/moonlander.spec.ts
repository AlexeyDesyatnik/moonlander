import type { TeamJoinResponse, TeamTestSeriesSubmissionResponse } from '@moonlander/shared';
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

const EARLY_BRAKING_FORMULA =
  'min(100, max(0, (m_0 * (g + 3 * (v - sqrt(2 * 0.68 * (F_max / m_0 - g) * max(0, h)) - 1)) / F_max) * 100))';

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
    await page.getByRole('button', { name: /Запустить свободный полёт \(Курсанты\)/ }).click();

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

  test('Lesson Session: ranks two passing teams by fuel efficiency on the Projector and leaderboard without external requests', async ({
    browser,
    baseURL,
  }) => {
    const resolvedBaseURL = baseURL ?? E2E_BASE_URL;
    const sessionTitle = '8А · Предметная неделя E2E';
    const teamName = 'Аполлон-11';
    const earlyBrakingTeamName = 'Луна-2';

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

      // Establish a faster but less fuel-efficient result in the same victory rank.
      const joinResponse = await teamPage.request.post('/api/teams/join', {
        data: { sessionCode, teamName: earlyBrakingTeamName },
      });
      expect(joinResponse.status()).toBe(201);
      const earlyBrakingTeam = await joinResponse.json() as TeamJoinResponse;
      const earlyBrakingResponse = await teamPage.request.post('/api/team/submissions/cadets', {
        headers: { authorization: `Bearer ${earlyBrakingTeam.token}` },
        data: {
          program: {
            version: 1,
            statements: [{ kind: 'set_throttle', value: { kind: 'formula', expression: EARLY_BRAKING_FORMULA } }],
          },
        },
      });
      expect(earlyBrakingResponse.ok()).toBe(true);
      const earlyBrakingResult = (await earlyBrakingResponse.json() as TeamTestSeriesSubmissionResponse).bestResult;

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
      const submitted = teamPage.waitForResponse((response) =>
        response.request().method() === 'POST' && response.url().endsWith('/api/team/submissions/cadets'),
      );
      await submitAndVerifyPassingTestSeries(teamPage, 'Зачёт сессии урока');
      const submissionResponse = await submitted;
      expect(submissionResponse.ok()).toBe(true);
      const teamResult = (await submissionResponse.json() as TeamTestSeriesSubmissionResponse).bestResult;
      if (!earlyBrakingResult || !teamResult) {
        throw new Error('Both teams must have official results.');
      }
      expect(earlyBrakingResult.victoryRank).toBe('return_to_earth');
      expect(teamResult.victoryRank).toBe(earlyBrakingResult.victoryRank);
      expect(teamResult.elapsedTimeS).toBeGreaterThan(earlyBrakingResult.elapsedTimeS);
      expect(teamResult.efficiencyPercent).toBeGreaterThan(earlyBrakingResult.efficiencyPercent);

      // 5. Projector screen displays the session and the Team's official result.
      await projectorPage.goto(`${resolvedBaseURL}/projector/${sessionCode}`);
      await expect(projectorPage.getByRole('heading', { name: sessionTitle })).toBeVisible();
      await expect(projectorPage.locator('.projector-code')).toHaveText(sessionCode);

      const teamRow = projectorPage.locator('tbody tr', { hasText: teamName });
      await expect(teamRow).toBeVisible();
      await expect(teamRow).toContainText('Посадка с возвратом');
      await expect(teamRow.locator('.lb-eff')).toHaveText(`${teamResult.efficiencyPercent.toFixed(2)}%`);
      await expect(projectorPage.locator('tbody .lb-team-name')).toHaveText([teamName, earlyBrakingTeamName]);

      // 6. Visit the week-wide leaderboard as well so every public screen is checked for autonomy.
      await projectorPage.goto(`${resolvedBaseURL}/leaderboard`);
      const rankedNames = projectorPage.locator('tbody .lb-team-name').filter({
        hasText: new RegExp(`^(?:${teamName}|${earlyBrakingTeamName})$`),
      });
      await expect(rankedNames).toHaveText([teamName, earlyBrakingTeamName]);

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
