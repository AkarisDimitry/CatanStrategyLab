import assert from 'node:assert/strict';
import { test } from 'node:test';
import { aggregateRankings, createModels, rankEnsemble, rankPolicy } from '../src/ai/index.ts';
import { adviseTable, adviseTableEnsemble, createTableModel } from '../src/advisor/index.ts';
import type { TableModel } from '../src/advisor/index.ts';
import {
  actionKey,
  createGame,
  legalActions,
  MODULE_IDS,
  Rng,
  serializeGame,
} from '../src/engine/index.ts';

test('consensus compares different scoring scales and splits tied votes', () => {
  const result = aggregateRankings(
    ['a', 'b', 'c'],
    [
      {
        id: 'high',
        name: 'High units',
        scores: [
          { id: 'a', value: 100 },
          { id: 'b', value: 1 },
          { id: 'c', value: -20 },
        ],
      },
      {
        id: 'small',
        name: 'Small units',
        scores: [
          { id: 'c', value: 0.2 },
          { id: 'b', value: 0.1 },
          { id: 'a', value: 0 },
        ],
      },
      {
        id: 'other',
        name: 'Other',
        scores: [
          { id: 'b', value: 5 },
          { id: 'a', value: 4 },
          { id: 'c', value: 0 },
        ],
      },
    ],
  );
  assert.equal(result.ranking[0].id, 'b');
  assert.equal(result.ranking[0].firstChoiceSupport, 1 / 3);
  assert.ok(
    result.ranking.find((row) => row.id === 'a')!.disagreement > result.ranking[0].disagreement,
  );
  assert.ok(
    Math.abs(result.ranking.reduce((sum, row) => sum + row.firstChoiceSupport, 0) - 1) < 1e-12,
  );
  const tied = aggregateRankings(
    ['a', 'b'],
    [
      {
        id: 'one',
        name: 'First',
        weight: 2,
        scores: [
          { id: 'a', value: 9 },
          { id: 'b', value: 9 },
        ],
      },
      {
        id: 'two',
        name: 'Second',
        weight: 1,
        scores: [
          { id: 'a', value: 1 },
          { id: 'b', value: 1 },
        ],
      },
    ],
  );
  assert.equal(tied.margin, 0);
  assert.deepEqual(tied.leaders, ['a', 'b']);
  for (const row of tied.ranking) {
    assert.equal(row.consensus, 0.5);
    assert.equal(row.firstChoiceSupport, 0.5);
    assert.equal(row.disagreement, 0);
    assert.deepEqual(row.rankRange, [1.5, 1.5]);
  }
  assert.throws(
    () =>
      aggregateRankings(
        ['a', 'b'],
        [{ id: 'bad', name: 'Incomplete', scores: [{ id: 'a', value: 1 }] }],
      ),
    /every alternative/,
  );
});

test('game ensemble compares the same legal candidates with every selected agent', () => {
  const state = createGame({ modules: [...MODULE_IDS], seed: 92 });
  const original = serializeGame(state);
  const models = createModels(8);
  const options = {
    members: [
      { policy: 'balanced' as const },
      { policy: 'builder' as const },
      { policy: 'search' as const },
      { policy: 'neural' as const },
      { policy: 'mc' as const },
    ],
    candidateLimit: 12,
    rollout: { samples: 20, horizon: 7, candidateLimit: 4 },
    seed: 72,
  };
  const first = rankEnsemble(state, models, options);
  const second = rankEnsemble(state, models, options);
  assert.deepEqual(first.ranking, second.ranking);
  assert.equal(serializeGame(state), original);
  const legal = legalActions(state);
  assert.equal(first.legalCount, legal.length);
  assert.equal(first.candidateCount, Math.min(options.candidateLimit, legal.length));
  const keys = new Set(first.ranking.map((row) => row.id));
  for (const member of options.members.filter((member) => member.policy !== 'search')) {
    const top = rankPolicy(
      member.policy,
      state,
      legal,
      models,
      new Rng(72),
      options.rollout,
      true,
    )[0];
    assert.ok(keys.has(actionKey(top.action)));
  }
  for (const row of first.ranking) {
    assert.ok(legal.some((action) => actionKey(action) === actionKey(row.action)));
    assert.equal(row.predictions.length, options.members.length);
    assert.ok(row.consensus >= 0 && row.consensus <= 1);
    assert.ok(row.disagreement >= 0 && row.disagreement <= 0.5 + 1e-12);
    const search = row.predictions.find((prediction) => prediction.modelId === 'search')!;
    assert.ok(search.visits! >= 4);
    assert.ok(Number.isFinite(search.samplingError));
  }
  assert.ok(first.searchRollouts >= 4 * first.candidateCount);
  assert.throws(() => rankEnsemble(state, models, { members: [{ policy: 'mc' }] }), /at least two/);
});

test('table ensemble separates decision disagreement and forecast parameter sensitivity', () => {
  const model = createTableModel();
  model.samples = 600;
  model.candidates[1].successProbability = 0.5;
  model.candidates.push({
    id: 'unaffordable',
    name: 'Unavailable',
    cost: [1000, 0, 0, 0],
    gain: [0, 0, 0, 0],
    value: 5,
    changes: [],
  });
  const before = structuredClone(model);
  const options = { forecastPairs: 2, eventSpread: 0.3, successSpread: 0.25 };
  const first = adviseTableEnsemble(model, options);
  const second = adviseTableEnsemble(model, options);
  assert.deepEqual(first.ranking, second.ranking);
  assert.deepEqual(model, before);
  assert.deepEqual(first.nominal.ranking, adviseTable(model).ranking);
  assert.equal(first.forecasts.length, 5);
  assert.ok(
    first.forecasts.every(
      (forecast) =>
        Math.abs(forecast.eventProbabilities.reduce((s, e) => s + e.probability, 0) - 1) < 1e-9,
    ),
  );
  assert.ok(
    first.forecasts
      .slice(1)
      .some(
        (forecast) =>
          forecast.candidateSuccess.find((row) => row.id === model.candidates[1].id)!
            .probability !== 0.5,
      ),
  );
  assert.equal(first.ranking.at(-1)!.available, false);
  const rows = first.ranking.filter((row) => row.available);
  assert.ok(
    rows.some(
      (row) =>
        row.utilitySpread > 0 || row.primaryProbabilityRange[1] > row.primaryProbabilityRange[0],
    ),
  );
  assert.ok(rows.every((row) => row.totalOutcomeDeviation >= row.withinOutcomeDeviation));
  const fixed = adviseTableEnsemble(model, { forecastPairs: 2, eventSpread: 0, successSpread: 0 });
  assert.equal(fixed.forecasts.length, 1);
  assert.ok(fixed.ranking.every((row) => !row.available || row.utilitySpread === 0));
});

test('table decision models can disagree even when the forecast assumptions are fixed', () => {
  const model: TableModel = {
    version: 1,
    resources: [{ name: 'A', color: '#abcdef' }],
    events: [{ id: 'on', label: 'On', weight: 1 }],
    cells: [],
    inventory: [1],
    goals: [{ id: 'goal', name: 'Goal', cost: [2], value: 3, maxCompletions: 1 }],
    candidates: [
      { id: 'secure', name: 'Reach goal', cost: [0], gain: [1], value: 0, changes: [] },
      { id: 'reward', name: 'Take reward', cost: [1], gain: [0], value: 10, changes: [] },
    ],
    horizon: 1,
    samples: 100,
    seed: 42,
    riskAversion: 0.2,
  };
  const result = adviseTableEnsemble(model, { forecastPairs: 0 });
  assert.equal(result.forecasts.length, 1);
  const secure = result.ranking.find((row) => row.id === 'secure')!;
  const reward = result.ranking.find((row) => row.id === 'reward')!;
  assert.ok(secure.available && reward.available);
  assert.equal(secure.meanPrimaryProbability, 1);
  assert.equal(reward.meanPrimaryProbability, 0);
  assert.ok(secure.decision.firstChoiceSupport > 0 && reward.decision.firstChoiceSupport > 0);
  assert.ok(secure.decision.disagreement > 0 && reward.decision.disagreement > 0);
  assert.equal(secure.utilitySpread, 0);
  const noGoals = adviseTableEnsemble({ ...model, goals: [] }, { forecastPairs: 0 });
  assert.equal(noGoals.decisionConsensus.members.length, 3);
});
