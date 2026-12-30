import { expect, test } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

async function screenshot(page: import('@playwright/test').Page, name: string) {
  if (!process.env.SCREENSHOT_DIR) return;
  mkdirSync(process.env.SCREENSHOT_DIR, { recursive: true });
  await page.screenshot({
    path: join(process.env.SCREENSHOT_DIR, name),
    fullPage: true,
    animations: 'disabled',
  });
}

test('play a four-player expedition, analyze legal actions, and render the table advisor', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Play the archipelago' })).toBeVisible();
  await expect(page.locator('#game-board')).toBeVisible();
  await screenshot(page, 'play-desktop.png');
  await page.getByRole('button', { name: 'New game' }).click();
  await page.locator('#player-count').selectOption('4');
  for (const input of await page.locator('#game-setup input[name=module]').all())
    await input.check();
  await page.getByRole('button', { name: 'Start expedition' }).click();
  await expect(page.locator('.player-card')).toHaveCount(4);
  await expect(page.locator('.module-status')).toContainText('Tideways');
  await page.locator('.action-card').first().click();
  await page.locator('#coach-model').selectOption('balanced');
  await page.getByRole('button', { name: 'Analyze', exact: true }).click();
  await expect(page.locator('.recommendation').first()).toBeVisible();
  await page.getByRole('button', { name: 'Table advisor', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Tabletop decision advisor' })).toBeVisible();
  await expect(page.locator('#advisor-board')).toBeVisible();
  await page.getByRole('button', { name: 'Analyze options' }).click();
  await expect(page.locator('.advice-best')).toBeVisible();
  await expect(page.locator('.option-result')).toHaveCount(3);
  await screenshot(page, 'advisor-desktop.png');
  await page.getByRole('button', { name: 'Add resource', exact: true }).click();
  await expect(page.locator('.editor-resource')).toHaveCount(5);
  await page.locator('[data-group=inventory][data-index="0"]').fill('8');
  await page.locator('[data-group=inventory][data-index="0"]').press('Tab');
  await page.getByRole('button', { name: 'Analyze options' }).click();
  await expect(page.locator('.advice-best')).toBeVisible();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export state', exact: true }).click();
  expect((await download).suggestedFilename()).toBe('tabletop-decision-state.json');
});

test('browser worker trains actual games, evaluates a tournament, and replays a recorded game', async ({
  page,
}) => {
  await page.goto('/#training');
  await expect(page.getByRole('heading', { name: 'Learning and tournaments' })).toBeVisible();
  await page.locator('#train-form [name=episodes]').fill('2');
  await page.locator('#train-form [name=rounds]').fill('7');
  await page.locator('#train-form [name=learner]').selectOption('both');
  await page.locator('#train-form [name=mode]').selectOption('tournament');
  await page.getByRole('button', { name: 'Start learning' }).click();
  await expect(
    page.getByText('Training completed. The resulting models are available'),
  ).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole('button', { name: 'Export training measurements' })).toBeVisible();
  await page.locator('#tournament-form [name=games]').fill('3');
  await page.locator('#tournament-form [name=rounds]').fill('7');
  await page.getByRole('button', { name: 'Run tournament' }).click();
  await expect(page.getByRole('button', { name: 'Export tournament results' })).toBeVisible({
    timeout: 30_000,
  });
  await screenshot(page, 'training-desktop.png');
  await page.getByRole('button', { name: 'Replay & results', exact: true }).click();
  await expect(page.locator('#replay-board')).toBeVisible();
  await page.getByRole('button', { name: 'Play replay' }).click();
  await expect(page.getByRole('button', { name: 'Pause replay' })).toBeVisible();
  await expect
    .poll(async () => Number(await page.locator('#replay-frame').inputValue()))
    .toBeGreaterThan(0);
  await page.getByRole('button', { name: 'Pause replay' }).click();
});

test('mobile play controls and official study links remain usable', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/#play');
  await expect(page.locator('#game-board')).toBeVisible();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1),
  ).toBeTruthy();
  await screenshot(page, 'play-mobile.png');
  await page.getByRole('button', { name: 'Learn', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'Official CATAN tabletop study references' }),
  ).toBeVisible();
  await expect(page.getByRole('link', { name: /Seafarers/ })).toHaveAttribute(
    'href',
    'https://www.catan.com/seafarers',
  );
  await page.locator('input[data-study-reference][value="seafarers"]').check();
  await page.getByRole('button', { name: 'Open advisor with selected study references' }).click();
  await expect(page.getByText('Selected tabletop study references')).toBeVisible();
  await expect(page.getByRole('link', { name: /Seafarers/ })).toHaveAttribute(
    'href',
    'https://www.catan.com/seafarers',
  );
  await page.getByRole('button', { name: 'Learn', exact: true }).click();
  await page.getByRole('button', { name: 'Practice Tideways' }).click();
  await expect(page.locator('.module-status')).toContainText('Tideways');
});
