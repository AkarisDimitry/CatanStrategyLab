import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Rng, actionKey, createGame, legalActions, serializeGame } from '../src/engine/index.ts';
import {
  DEFAULT_TRAINING,
  FEATURE_NAMES,
  MonteCarloModel,
  NeuralValueModel,
  createModels,
  decisionContext,
  encodeAction,
  exportModels,
  importModels,
  rankMonteCarlo,
  runTournament,
  scheduleTournament,
  trainModels,
  valueKey,
} from '../src/ai/index.ts';

test('neural features are finite and stable across different module combinations', () => {
  for (const modules of [[], ['tideways', 'workshops', 'surveys', 'council', 'climate']] as const) {
    const state = createGame({ modules: [...modules] });
    const context = decisionContext(state);
    for (const action of legalActions(state)) {
      const vector = encodeAction(state, action, context);
      assert.equal(vector.length, FEATURE_NAMES.length);
      assert.ok(vector.every(Number.isFinite));
    }
  }
});

test('seeded adaptive rollouts return legal moves without mutating the input', () => {
  const state = createGame({ modules: ['surveys', 'tideways'] }),
    original = serializeGame(state),
    actions = legalActions(state);
  const options = { samples: 12, horizon: 7, candidateLimit: 5 };
  const first = rankMonteCarlo(state, actions, new Rng(87), options),
    second = rankMonteCarlo(state, actions, new Rng(87), options);
  assert.deepEqual(first, second);
  assert.equal(serializeGame(state), original);
  assert.ok(
    first.every(
      (row) =>
        actions.some((action) => actionKey(action) === actionKey(row.action)) &&
        row.value >= 0 &&
        row.value <= 1,
    ),
  );
  assert.ok(first.reduce((sum, row) => sum + (row.visits ?? 0), 0) >= 12);
});

test('Monte Carlo returns update the table and checkpoints round-trip', () => {
  const state = createGame(),
    key = valueKey(state, legalActions(state)[0]),
    model = new MonteCarloModel();
  const prior = model.predict(key, 0.5);
  for (let i = 0; i < 25; i++) model.update(key, 1);
  assert.ok(model.predict(key, 0.5) > prior);
  assert.equal(model.size, 1);
  const restore = MonteCarloModel.fromCheckpoint(model.checkpoint());
  assert.equal(restore.predict(key), model.predict(key));
});

test('neural value gradient fitting improves a supervised return sample and saves identical outputs', () => {
  const model = new NeuralValueModel(19);
  const low = Array(FEATURE_NAMES.length).fill(0) as number[],
    high = [...low];
  high[0] = 1;
  high[1] = 1;
  const sample = [
    { features: low, target: 0.1 },
    { features: high, target: 0.9 },
  ];
  const initial = model.loss(sample);
  model.fit(sample, { epochs: 100, batchSize: 2, learningRate: 0.025, seed: 82 });
  assert.ok(model.loss(sample) < initial * 0.2);
  const restored = NeuralValueModel.fromCheckpoint(model.checkpoint());
  assert.equal(restored.predict(high), model.predict(high));
});

test('self-play and league episodes update both actual trained models', () => {
  const options = {
    ...DEFAULT_TRAINING,
    episodes: 4,
    maxRounds: 10,
    neuralEpochs: 1,
    modules: ['council'] as const,
  };
  const first = trainModels({ ...options, modules: [...options.modules] });
  assert.equal(first.history.length, 4);
  assert.ok(first.totalExperiences > 0);
  assert.ok(first.models.mc.size > 0);
  assert.equal(first.models.neural.metadata.episodes, 4);
  assert.ok(Number.isFinite(first.finalLoss));
  const models = importModels(exportModels(first.models));
  const second = trainModels(
    { ...options, episodes: 3, mode: 'tournament', modules: [], varyModules: false },
    models,
  );
  assert.equal(second.models.mc.metadata.episodes, 7);
  assert.equal(second.models.neural.metadata.episodes, 7);
  assert.ok(second.history.every((row) => row.learnerSeat !== null && row.learnerWin !== null));
});

test('tournament schedules distribute seats and deterministic games report actual wins', () => {
  const policies = [
    'random',
    'balanced',
    'builder',
    'merchant',
    'mc',
    'neural',
    'hybrid',
    'search',
  ] as const;
  const schedules = scheduleTournament([...policies], 3, 80, 57);
  const counts = policies.map(
    (policy) => schedules.filter((lineup) => lineup.includes(policy)).length,
  );
  assert.ok(Math.max(...counts) - Math.min(...counts) <= 1);
  assert.ok(schedules.every((lineup) => new Set(lineup).size === 3));
  const config = {
    policies: ['random', 'balanced', 'builder'] as ('random' | 'balanced' | 'builder')[],
    players: 3,
    games: 6,
    seed: 9,
    modules: [],
    targetScore: 10,
    maxRounds: 9,
  };
  const first = runTournament(config, createModels(7)),
    second = runTournament(config, createModels(7));
  assert.deepEqual(
    first.matches.map(({ elapsedMs, ...match }) => match),
    second.matches.map(({ elapsedMs, ...match }) => match),
  );
  assert.equal(
    first.standings.reduce((sum, row) => sum + row.wins, 0),
    6,
  );
  assert.ok(
    first.standings.every(
      (row) => row.games === 6 && row.seatCounts.reduce((a, b) => a + b, 0) === row.games,
    ),
  );
});
