import { expect, type Locator, type Page } from '@playwright/test';

/**
 * Closed-loop landing formula using only passport constants and sensors.
 * Works across all generated Cadet craft configs and all 5 Test Series scenarios
 * with ample fuel remaining for the "Посадка с возвратом" Victory Rank.
 */
export const CADET_LANDING_FORMULA =
  'min(100, max(0, (m_0 * (g + 3 * (v - sqrt(2 * 0.75 * (F_max / m_0 - g) * max(0, h)) - 1.5)) / F_max) * 100))';

export interface NetworkAutonomyGuard {
  readonly externalRequests: string[];
  readonly failedLocalRequests: string[];
  readonly localAssetUrls: string[];
  assertAutonomy(): void;
}

/**
 * Intercepts all network requests (HTTP/HTTPS and WebSocket) on a page to enforce
 * school-network (ЕСПД) autonomy:
 * - Any HTTP(S) request to an external origin is recorded and immediately aborted.
 * - Any external WebSocket connection is recorded.
 * - Local static/API requests that fail with status >= 400 are recorded so missing
 *   local assets (e.g. Blockly media) cannot slip through silently.
 */
export async function attachNetworkAutonomyGuard(
  page: Page,
  baseURL: string,
): Promise<NetworkAutonomyGuard> {
  const allowedUrl = new URL(baseURL);
  const allowedOrigin = allowedUrl.origin;
  const externalRequests: string[] = [];
  const failedLocalRequests: string[] = [];
  const localAssetUrls: string[] = [];

  await page.route('**/*', async (route) => {
    const url = route.request().url();
    if (url.startsWith('http://') || url.startsWith('https://')) {
      const origin = new URL(url).origin;
      if (origin !== allowedOrigin) {
        externalRequests.push(url);
        await route.abort('blockedbyclient');
        return;
      }
      localAssetUrls.push(url);
    }
    await route.continue();
  });

  page.on('websocket', (ws) => {
    const wsUrl = ws.url();
    try {
      if (new URL(wsUrl).host !== allowedUrl.host) {
        externalRequests.push(wsUrl);
      }
    } catch {
      externalRequests.push(wsUrl);
    }
  });

  page.on('response', (response) => {
    const url = response.url();
    if (!url.startsWith(allowedOrigin)) {
      return;
    }
    if (response.status() >= 400) {
      failedLocalRequests.push(`${response.status()} ${url}`);
    }
  });

  return {
    externalRequests,
    failedLocalRequests,
    localAssetUrls,
    assertAutonomy() {
      expect(
        externalRequests,
        `Unexpected external network requests (violates ЕСПД autonomy): ${externalRequests.join(', ')}`,
      ).toEqual([]);
      expect(
        failedLocalRequests,
        `Unexpected failed local requests: ${failedLocalRequests.join(', ')}`,
      ).toEqual([]);
    },
  };
}

/**
 * Advances the virtual clock in fixed chunks until the target locator becomes visible.
 */
async function fastForwardUntilVisible(
  page: Page,
  locator: Locator,
  stepMs: number,
  maxSteps: number,
): Promise<void> {
  for (let i = 0; i < maxSteps; i++) {
    if (await locator.isVisible()) {
      return;
    }
    await page.clock.runFor(stepMs);
  }
  await expect(locator).toBeVisible();
}

/**
 * Progresses from Тренажёр through Управление с Земли to the Автопилот stage.
 * Expects `page.clock.install()` to have been called before navigation.
 */
export async function progressFromTrainerToAutopilot(page: Page): Promise<void> {
  // Stage 1: Тренажёр — 3 fast-forwarded attempts unlock the skip button to Управление с Земли.
  for (let attempt = 1; attempt <= 3; attempt++) {
    const buttonName =
      attempt < 3 ? /Новая попытка \(R\)/ : /Пропустить к «Управлению с Земли»/;
    const button = page.getByRole('button', { name: buttonName }).first();
    await fastForwardUntilVisible(page, button, 4_000, 15);
    await button.click();
  }

  // Stage 2: Управление с Земли — 1 completed attempt unlocks Автопилот.
  await expect(page.getByLabel('Сцена спуска с задержкой скорости света')).toBeVisible();
  const toAutopilotButton = page.getByRole('button', { name: /Перейти к этапу «Автопилот»/ }).first();
  await fastForwardUntilVisible(page, toAutopilotButton, 4_000, 15);
  await toAutopilotButton.click();

  await expect(page.getByRole('heading', { name: 'Конструктор автопилота' })).toBeVisible();
}

async function requireBoundingBox(locator: Locator, label: string) {
  await expect(locator).toBeVisible();
  const box = await locator.boundingBox();
  if (!box) {
    throw new Error(`${label} bounding box not found`);
  }
  return box;
}

/**
 * Drags a Blockly block from a source point to a target point using smooth mouse steps
 * so Blockly's drag gesture recognizer reliably creates and snaps the block.
 */
async function dragSmoothly(
  page: Page,
  from: { x: number; y: number },
  to: { x: number; y: number },
): Promise<void> {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 14 });
  await page.mouse.up();
}

/**
 * Assembles a single-block Autopilot program in the Blockly Конструктор автопилота:
 *   `Тяга = [ ƒ <formulaExpression> ] %`
 * purely through UI interactions (toolbox categories, drag-and-drop, and inline formula input).
 */
export async function assembleFormulaAutopilotInBlockly(
  page: Page,
  formulaExpression: string,
): Promise<void> {
  // Start from an empty workspace so we genuinely assemble the program from the toolbox.
  await page.getByRole('button', { name: 'Очистить' }).click();
  await page.getByRole('group', { name: 'Подтверждение действия' })
    .getByRole('button', { name: 'Да', exact: true })
    .click();

  const canvasBox = await requireBoundingBox(page.locator('.constructor-canvas-wrap'), 'Constructor canvas');

  // 1. Open "Управление" category and drag the `Тяга = 100 %` block onto the workspace.
  await page.getByRole('treeitem', { name: 'Управление' }).click();
  const throttleBox = await requireBoundingBox(
    page.locator('.blocklyFlyout .blocklyDraggable').first(),
    'Throttle flyout block',
  );

  await dragSmoothly(
    page,
    { x: throttleBox.x + throttleBox.width / 2, y: throttleBox.y + throttleBox.height / 2 },
    { x: canvasBox.x + canvasBox.width * 0.58, y: canvasBox.y + 110 },
  );

  // Locate the shadow number block (`100`) inside the newly dropped `Тяга =` block on the workspace.
  const workspaceCanvas = page.locator('svg.blocklySvg > g.blocklyWorkspace > g.blocklyBlockCanvas');
  const shadowBox = await requireBoundingBox(
    workspaceCanvas.locator('text.blocklyText', { hasText: '100' }).first(),
    'Throttle VALUE shadow input',
  );

  // 2. Open "Формулы и арифметика" category and drag the Блок формулы (`ƒ ...`) into the socket.
  await page.getByRole('treeitem', { name: 'Формулы и арифметика' }).click();
  const formulaFlyoutBox = await requireBoundingBox(
    page.locator('.blocklyFlyout .blocklyDraggable').first(),
    'Formula flyout block',
  );

  // Drag the formula block by its left output plug so Blockly snaps it directly into the VALUE socket.
  await dragSmoothly(
    page,
    { x: formulaFlyoutBox.x + 18, y: formulaFlyoutBox.y + formulaFlyoutBox.height / 2 },
    { x: shadowBox.x + 6, y: shadowBox.y + shadowBox.height / 2 },
  );

  // Confirm the shadow `100` block was replaced by the snapped Блок формулы.
  await expect(workspaceCanvas.locator('text.blocklyText', { hasText: /^100$/ })).toHaveCount(0);

  // 3. Click the formula text field inside the snapped Блок формулы and type the landing expression.
  const formulaFieldText = workspaceCanvas
    .locator('text.blocklyText', { hasText: 'max(0, v - v_max)' })
    .first();
  await expect(formulaFieldText).toBeVisible();
  await formulaFieldText.click();

  const htmlInput = page.locator('input.blocklyHtmlInput');
  await expect(htmlInput).toBeVisible();
  await htmlInput.fill(formulaExpression);
  await htmlInput.press('Enter');

  // Verify no validation errors and submission is enabled.
  await expect(page.locator('.constructor-errors')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Сдать в зачёт' })).toBeEnabled();
}

/**
 * Runs the assembled Autopilot in the Полигон at x10 speed and verifies a Мягкая посадка.
 */
export async function verifySoftLandingInProvingGround(page: Page): Promise<void> {
  const provingGround = page.getByLabel('Отладочный Полигон');
  await provingGround.getByRole('button', { name: 'x10' }).click();
  await provingGround.getByRole('button', { name: /Запустить|Заново/ }).click();

  const softLandingBadge = provingGround.getByText(/Мягкая посадка/i).first();
  await fastForwardUntilVisible(page, softLandingBadge, 1_000, 15);
}

/**
 * Submits the current Autopilot to Испытательная серия and verifies a passing result
 * with "Посадка с возвратом" across all 5 scenarios.
 */
export async function submitAndVerifyPassingTestSeries(
  page: Page,
  expectedModeLabel: string,
): Promise<void> {
  await page.getByRole('button', { name: 'Сдать в зачёт' }).click();
  const modal = page.getByRole('dialog', { name: 'Итоги Испытательной серии' });
  await expect(modal).toBeVisible();
  await expect(modal).toContainText('Испытательная серия пройдена');
  await expect(modal).toContainText('Посадка с возвратом');
  await expect(modal).toContainText(expectedModeLabel);
  await expect(modal.locator('tbody tr')).toHaveCount(5);
}
