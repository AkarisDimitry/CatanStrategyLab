import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  adviseTable,
  createTableModel,
  deserializeTableModel,
  placementCandidate,
  validateTableModel,
} from '../src/advisor/index.ts';
import type { TableModel } from '../src/advisor/index.ts';

const deterministic: TableModel = {
  version: 1,
  resources: [{ name: 'A', color: '#aabbcc' }],
  events: [{ id: 'on', label: 'On', weight: 1 }],
  cells: [
    {
      id: 'one',
      q: 0,
      r: 0,
      label: 'One',
      resource: 0,
      event: 'on',
      units: 1,
      yield: 1,
      owner: 'You',
      blocked: false,
    },
  ],
  inventory: [0],
  goals: [{ id: 'goal', name: 'Goal', cost: [2], value: 5, maxCompletions: 1 }],
  candidates: [
    {
      id: 'extra',
      name: 'Extra production',
      cost: [0],
      gain: [0],
      value: 0,
      changes: [{ cell: 'one', unitsDelta: 1, yieldDelta: 0 }],
    },
    { id: 'unaffordable', name: 'Costly', cost: [1], gain: [0], value: 1, changes: [] },
  ],
  horizon: 2,
  samples: 1000,
  seed: 42,
  riskAversion: 0.1,
};

test('manual production model compares affordably achievable goals and completion times', () => {
  const result = adviseTable(deterministic),
    best = result.ranking[0];
  assert.equal(best.id, 'extra');
  assert.equal(best.primaryProbability, 1);
  assert.equal(best.meanCompletionTurn, 1);
  assert.equal(best.expectedProduction[0], 2);
  const wait = result.ranking.find((row) => row.id === 'wait')!;
  assert.equal(wait.meanCompletionTurn, 2);
  assert.equal(wait.meanValue, 5);
  assert.equal(result.ranking.find((row) => row.id === 'unaffordable')!.available, false);
  const repeated = adviseTable(deterministic);
  assert.deepEqual(result.ranking, repeated.ranking);
});

test('cells with the same event produce together instead of independent samples', () => {
  const model = structuredClone(deterministic);
  model.events.push({ id: 'off', label: 'Off', weight: 1 });
  model.cells.push({ ...model.cells[0], id: 'two', q: 1 });
  model.horizon = 1;
  model.samples = 6000;
  model.candidates = [];
  const result = adviseTable(model).ranking[0];
  assert.ok(result.primaryProbability > 0.47 && result.primaryProbability < 0.53);
  assert.equal(result.expectedProduction[0], 1);
});

test('table models can be serialized, invalid state is rejected and placement is configurable', () => {
  const model = createTableModel();
  validateTableModel(model);
  assert.deepEqual(deserializeTableModel(JSON.stringify(model)), model);
  const candidate = placementCandidate(model, 'new', model.cells[0].id, [1, 2, 0, 0]);
  assert.equal(candidate.changes[0].unitsDelta, 1);
  assert.deepEqual(candidate.cost, [1, 2, 0, 0]);
  assert.throws(
    () => validateTableModel({ ...model, cells: [model.cells[0], model.cells[0]] }),
    /distinct/,
  );
});

test('contingent moves and primary-goal reserves model uncertain tabletop decisions', () => {
  const model = structuredClone(deterministic);
  model.candidates[0].successProbability = 0.5;
  model.samples = 5000;
  const uncertain = adviseTable(model).ranking.find((row) => row.id === 'extra')!;
  assert.ok(uncertain.attemptSuccessRate > 0.47 && uncertain.attemptSuccessRate < 0.53);
  assert.equal(uncertain.expectedProduction[0], 1.5);
  assert.ok(uncertain.meanCompletionTurn! > 1.4 && uncertain.meanCompletionTurn! < 1.6);

  const reserve = structuredClone(deterministic);
  reserve.inventory = [1];
  reserve.horizon = 1;
  reserve.candidates = [];
  reserve.goals.push({
    id: 'secondary',
    name: 'Secondary',
    cost: [1],
    value: 1,
    maxCompletions: 1,
  });
  assert.equal(adviseTable(reserve).ranking[0].primaryProbability, 0);
  reserve.reservePrimary = true;
  assert.equal(adviseTable(reserve).ranking[0].primaryProbability, 1);
});
