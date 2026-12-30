import { expect, test } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type {
  GameEnsembleResult,
  RandomBenchmarkResult,
  TournamentResult,
} from '../../src/ai/index.ts';
import type { TableEnsembleResult } from '../../src/advisor/index.ts';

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
  await expect(page.locator('#live-elo-chart')).toBeVisible();
  let download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export tournament results' }).click();
  const first = JSON.parse(
    await readFile((await (await download).path())!, 'utf8'),
  ) as TournamentResult;
  expect(first.elo.history).toHaveLength(4);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Export tournament results' })).toBeVisible();
  await page.locator('#tournament-form input[name=continue-elo]').check();
  await page.getByRole('button', { name: 'Run tournament' }).click();
  await expect(page.getByRole('button', { name: 'Export tournament results' })).toBeVisible({
    timeout: 30_000,
  });
  download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export tournament results' }).click();
  const continued = JSON.parse(
    await readFile((await (await download).path())!, 'utf8'),
  ) as TournamentResult;
  expect(continued.elo.history[0].ratings).toEqual(first.elo.history.at(-1)?.ratings);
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

test('ensemble analyzes the same legal choices and reports decision and forecast disagreement', async ({
  page,
}) => {
  await page.goto('/#play');
  await expect(page.getByText('Included trained models', { exact: true })).toBeVisible();
  await page.locator('#coach-model').selectOption('ensemble');
  await expect(page.locator('[data-ensemble-policy]:checked')).toHaveCount(6);
  await page.locator('#ensemble-candidates').selectOption('12');
  await page.locator('#ensemble-rollouts').fill('48');
  await page.locator('#ensemble-rollouts').press('Tab');
  await page.getByRole('button', { name: 'Analyze', exact: true }).click();
  await expect(page.locator('.ensemble-summary')).toContainText('Rank disagreement', {
    timeout: 30_000,
  });
  await expect(page.getByRole('button', { name: 'Export ensemble analysis' })).toBeVisible();
  await page.getByText('Individual model votes and ranks', { exact: true }).click();
  await expect(page.locator('.ensemble-matrix')).toBeVisible();
  let download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export ensemble analysis' }).click();
  const game = JSON.parse(await readFile((await (await download).path())!, 'utf8')) as {
    analysis: GameEnsembleResult;
  };
  expect(game.analysis.members).toHaveLength(6);
  expect(game.analysis.candidateCount).toBeLessThanOrEqual(12);
  expect(game.analysis.ranking.every((row) => row.predictions.length === 6)).toBeTruthy();
  expect(game.analysis.searchRollouts).toBeGreaterThan(0);
  await screenshot(page, 'game-ensemble-desktop.png');
  await page
    .locator('.ensemble-recommendation')
    .first()
    .getByRole('button', { name: 'Play', exact: true })
    .click();
  await expect(page.locator('.ensemble-summary')).toHaveCount(0);

  await page.getByRole('button', { name: 'Table advisor', exact: true }).click();
  await page.locator('#advisor-analysis-mode').selectOption('ensemble');
  await page.locator('#table-forecast-count').selectOption('1');
  await page.locator('#table-event-spread').fill('20');
  await page.locator('#table-event-spread').press('Tab');
  await page.getByRole('button', { name: 'Analyze options', exact: true }).click();
  await expect(page.locator('.ensemble-summary')).toContainText('Mean forecast utility', {
    timeout: 30_000,
  });
  await expect(page.locator('.option-result')).toHaveCount(3);
  await page.getByText('Decision-model votes and ranks', { exact: true }).click();
  await expect(page.locator('.ensemble-matrix').first()).toBeVisible();
  download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export ensemble analysis' }).click();
  const tablePath = (await (await download).path())!;
  const table = JSON.parse(await readFile(tablePath, 'utf8')) as {
    analysis: TableEnsembleResult;
  };
  expect(table.analysis.forecasts).toHaveLength(3);
  expect(table.analysis.decisionConsensus.members).toHaveLength(5);
  expect(
    table.analysis.ranking
      .filter((row) => row.available)
      .every((row) => Number.isFinite(row.utilitySpread)),
  ).toBeTruthy();
  await screenshot(page, 'table-ensemble-desktop.png');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => window.scrollTo(0, 0));
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
  ).toBeTruthy();
  await screenshot(page, 'table-ensemble-mobile.png');
  await page.locator('[data-group=inventory][data-index="0"]').fill('8');
  await page.locator('[data-group=inventory][data-index="0"]').press('Tab');
  await expect(page.locator('.ensemble-summary')).toHaveCount(0);
  await page.locator('#table-import').setInputFiles(tablePath);
  await expect(page.locator('[data-group=inventory][data-index="0"]')).toHaveValue('2');
  await expect(page.locator('#table-forecast-count')).toHaveValue('1');
  await page.reload();
  await expect(page.locator('#advisor-analysis-mode')).toHaveValue('ensemble');
});

test('rankings compares archived Elo and random results, then runs a new paired benchmark', async ({
  page,
}) => {
  await page.goto('/#rankings');
  await expect(page.getByRole('heading', { name: 'Strategy rankings' })).toBeVisible();
  await expect(page.locator('#archive-evaluation tbody tr')).toHaveCount(8);
  await expect(page.locator('#archive-evaluation tbody tr').first()).toContainText(
    'Hybrid learned strategy',
  );
  await expect(page.locator('#archive-elo-chart')).toBeVisible();
  await page.locator('#ranking-scenario').selectOption('modules');
  await expect(page.locator('#archive-evaluation tbody tr').first()).toContainText(
    'Monte Carlo search',
  );
  await expect(
    page.getByRole('table').getByRole('row').filter({ hasText: 'Random baseline' }),
  ).toContainText('37.5%');
  await screenshot(page, 'rankings-desktop.png');
  await page.locator('#benchmark-form [name=games-per-seat]').fill('2');
  await page.locator('#benchmark-form [name=rounds]').fill('7');
  for (const checkbox of await page.locator('#benchmark-form [name=benchmark-policy]').all())
    await checkbox.uncheck();
  await page.locator('#benchmark-form [name=benchmark-policy][value=balanced]').check();
  await page.locator('#benchmark-form [name=benchmark-module][value=council]').check();
  await page.getByRole('button', { name: 'Run benchmark', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Export random benchmark' })).toBeVisible({
    timeout: 30_000,
  });
  await expect(page.locator('#benchmark-progress')).toContainText('12 / 12 matches');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export random benchmark' }).click();
  const result = JSON.parse(
    await readFile((await (await download).path())!, 'utf8'),
  ) as RandomBenchmarkResult;
  expect(result.matches).toHaveLength(12);
  expect(result.config.policies).toEqual(['random', 'balanced']);
  expect(
    result.standings.every((row) => row.seatCounts.every((count) => count === 2)),
  ).toBeTruthy();
  await page.setViewportSize({ width: 390, height: 844 });
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1),
  ).toBeTruthy();
  await screenshot(page, 'rankings-mobile.png');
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
