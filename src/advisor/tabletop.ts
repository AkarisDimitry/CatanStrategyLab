/** Rule-configurable Monte Carlo decision support for manually entered table states. */

import { Rng } from '../engine/random.ts';

export interface TableResource {
  name: string;
  color: string;
}
export interface ProductionEvent {
  id: string;
  label: string;
  weight: number;
}
export interface TableCell {
  id: string;
  q: number;
  r: number;
  label: string;
  resource: number | null;
  event: string;
  units: number;
  yield: number;
  blocked: boolean;
  owner: string;
}
export interface TableGoal {
  id: string;
  name: string;
  cost: number[];
  value: number;
  maxCompletions: number;
}
export interface ProductionChange {
  cell: string;
  unitsDelta: number;
  yieldDelta: number;
  blocked?: boolean;
}
export interface TableCandidate {
  id: string;
  name: string;
  cost: number[];
  gain: number[];
  value: number;
  /** A failed contingent decision leaves the initial stock and production unchanged. */
  successProbability?: number;
  changes: ProductionChange[];
}
export interface TableModel {
  version: 1;
  resources: TableResource[];
  events: ProductionEvent[];
  cells: TableCell[];
  inventory: number[];
  goals: TableGoal[];
  candidates: TableCandidate[];
  horizon: number;
  samples: number;
  riskAversion: number;
  seed: number;
  reservePrimary?: boolean;
  /** Optional selected external study references; they do not encode rules. */
  studyReferences?: string[];
}
export interface CandidateResult {
  id: string;
  name: string;
  available: boolean;
  reason?: string;
  score: number;
  meanValue: number;
  deviation: number;
  standardError: number;
  attemptSuccessRate: number;
  primaryProbability: number;
  meanCompletionTurn: number | null;
  lowerDecile: number;
  upperDecile: number;
  expectedProduction: number[];
  remainingInventory: number[];
}
export interface AdvisorResult {
  trials: number;
  horizon: number;
  ranking: CandidateResult[];
  events: { label: string; probability: number }[];
  elapsedMs: number;
  primaryGoal: string | null;
}

const COLORS = [
  '#adedd0',
  '#a9d6f5',
  '#f6bfce',
  '#f5d7a1',
  '#c8b9ef',
  '#f7bda4',
  '#add3e9',
  '#c4e5a7',
];

/** A small original example; replace every cell, event, recipe and option from your own table. */
export function createTableModel(): TableModel {
  const positions = [
    [-2, 1],
    [-1, -1],
    [-1, 0],
    [-1, 1],
    [-1, 2],
    [0, -1],
    [0, 0],
    [0, 1],
    [0, 2],
    [1, -2],
    [1, -1],
    [1, 0],
    [2, -1],
    [2, 0],
  ];
  return {
    version: 1,
    resources: [
      { name: 'Fiber', color: COLORS[0] },
      { name: 'Ore', color: COLORS[1] },
      { name: 'Grain', color: COLORS[2] },
      { name: 'Energy', color: COLORS[3] },
    ],
    events: [
      { id: 'a', label: 'A', weight: 1 },
      { id: 'b', label: 'B', weight: 2 },
      { id: 'c', label: 'C', weight: 2 },
      { id: 'd', label: 'D', weight: 1 },
    ],
    cells: positions.map(([q, r], i) => ({
      id: `cell-${i + 1}`,
      q,
      r,
      label: `Region ${i + 1}`,
      resource: i % 4,
      event: ['a', 'b', 'c', 'd'][i % 4],
      units: [2, 5, 7].includes(i) ? 1 : 0,
      yield: 1,
      blocked: false,
      owner: [2, 5, 7].includes(i) ? 'You' : i === 9 ? 'Rival' : 'Unclaimed',
    })),
    inventory: [2, 1, 1, 2],
    goals: [
      { id: 'goal-1', name: 'Deliver a charter', cost: [2, 2, 2, 1], value: 4, maxCompletions: 1 },
      { id: 'goal-2', name: 'Supply a workshop', cost: [1, 2, 0, 2], value: 2, maxCompletions: 1 },
    ],
    candidates: [
      {
        id: 'candidate-1',
        name: 'Expand production',
        cost: [1, 0, 0, 1],
        gain: [0, 0, 0, 0],
        value: 1,
        changes: [{ cell: 'cell-5', unitsDelta: 1, yieldDelta: 0 }],
      },
      {
        id: 'candidate-2',
        name: 'Exchange surplus fiber',
        cost: [2, 0, 0, 0],
        gain: [0, 1, 0, 0],
        value: 0,
        changes: [],
      },
    ],
    horizon: 8,
    samples: 1500,
    riskAversion: 0.18,
    seed: 42,
  };
}

const sum = (values: readonly number[]) => values.reduce((a, b) => a + b, 0);
const validInt = (n: number, min: number, max: number) =>
  Number.isInteger(n) && n >= min && n <= max;
const validVector = (values: number[], length: number) =>
  Array.isArray(values) && values.length === length && values.every((n) => validInt(n, 0, 1000));

export function validateTableModel(model: TableModel): void {
  if (
    !model ||
    model.version !== 1 ||
    !Array.isArray(model.resources) ||
    model.resources.length < 1 ||
    model.resources.length > 8
  )
    throw new Error('Choose between one and eight resource types.');
  const n = model.resources.length;
  if (
    model.resources.some(
      (r) =>
        typeof r.name !== 'string' ||
        !r.name.trim() ||
        r.name.length > 32 ||
        !/^#[0-9a-f]{6}$/i.test(r.color),
    ) ||
    new Set(model.resources.map((r) => r.name)).size !== n
  )
    throw new Error('Each resource needs a distinct name and valid color.');
  if (!validVector(model.inventory, n))
    throw new Error('Enter nonnegative integer stock for every resource.');
  if (
    !Array.isArray(model.events) ||
    !model.events.length ||
    model.events.length > 32 ||
    new Set(model.events.map((e) => e.id)).size !== model.events.length ||
    model.events.some(
      (e) =>
        !e.id ||
        e.id === 'always' ||
        e.id === 'none' ||
        typeof e.label !== 'string' ||
        !e.label.trim() ||
        !Number.isFinite(e.weight) ||
        e.weight < 0 ||
        e.weight > 1e6,
    ) ||
    !model.events.some((e) => e.weight > 0)
  )
    throw new Error(
      'Define distinct events with nonnegative weights and at least one positive weight.',
    );
  const eventIds = new Set(model.events.map((event) => event.id));
  eventIds.add('always');
  eventIds.add('none');
  if (
    !Array.isArray(model.cells) ||
    model.cells.length > 150 ||
    new Set(model.cells.map((cell) => cell.id)).size !== model.cells.length ||
    new Set(model.cells.map((cell) => `${cell.q},${cell.r}`)).size !== model.cells.length
  )
    throw new Error('Board cells must have distinct identifiers and coordinates.');
  const cellIds = new Set(model.cells.map((cell) => cell.id));
  for (const cell of model.cells) {
    if (
      !cell.id ||
      !validInt(cell.q, -12, 12) ||
      !validInt(cell.r, -12, 12) ||
      (cell.resource !== null && !validInt(cell.resource, 0, n - 1)) ||
      !eventIds.has(cell.event) ||
      !validInt(cell.units, 0, 20) ||
      !validInt(cell.yield, 0, 20) ||
      typeof cell.blocked !== 'boolean' ||
      typeof cell.label !== 'string' ||
      typeof cell.owner !== 'string'
    )
      throw new Error(`Invalid cell ${cell.id}`);
  }
  if (
    !Array.isArray(model.goals) ||
    model.goals.length > 24 ||
    new Set(model.goals.map((goal) => goal.id)).size !== model.goals.length ||
    model.goals.some(
      (goal) =>
        !goal.id ||
        typeof goal.name !== 'string' ||
        !goal.name.trim() ||
        !validVector(goal.cost, n) ||
        !Number.isFinite(goal.value) ||
        goal.value < 0 ||
        goal.value > 1000 ||
        !validInt(goal.maxCompletions, 1, 20),
    )
  )
    throw new Error('Invalid goal recipe or value.');
  if (
    !Array.isArray(model.candidates) ||
    model.candidates.length > 40 ||
    new Set(model.candidates.map((candidate) => candidate.id)).size !== model.candidates.length
  )
    throw new Error('Use distinct candidate identifiers.');
  for (const candidate of model.candidates) {
    if (
      !candidate.id ||
      candidate.id === 'wait' ||
      typeof candidate.name !== 'string' ||
      !candidate.name.trim() ||
      !validVector(candidate.cost, n) ||
      !validVector(candidate.gain, n) ||
      !Number.isFinite(candidate.value) ||
      Math.abs(candidate.value) > 1000 ||
      (candidate.successProbability !== undefined &&
        (!Number.isFinite(candidate.successProbability) ||
          candidate.successProbability < 0 ||
          candidate.successProbability > 1)) ||
      !Array.isArray(candidate.changes) ||
      candidate.changes.length > 50 ||
      new Set(candidate.changes.map((change) => change.cell)).size !== candidate.changes.length
    )
      throw new Error(`Invalid candidate ${candidate.id}`);
    for (const change of candidate.changes)
      if (
        !cellIds.has(change.cell) ||
        !validInt(change.unitsDelta, -20, 20) ||
        !validInt(change.yieldDelta, -20, 20) ||
        (change.blocked !== undefined && typeof change.blocked !== 'boolean')
      )
        throw new Error(`Invalid production change for ${candidate.name}`);
  }
  if (
    !validInt(model.horizon, 1, 40) ||
    !validInt(model.samples, 100, 50_000) ||
    !Number.isFinite(model.riskAversion) ||
    model.riskAversion < 0 ||
    model.riskAversion > 5 ||
    !Number.isSafeInteger(model.seed) ||
    (model.reservePrimary !== undefined && typeof model.reservePrimary !== 'boolean') ||
    (model.studyReferences !== undefined &&
      (!Array.isArray(model.studyReferences) ||
        model.studyReferences.length > 20 ||
        model.studyReferences.some((id) => typeof id !== 'string' || !id || id.length > 60)))
  )
    throw new Error('Choose a valid horizon, trial count, risk preference and seed.');
}

function available(inventory: readonly number[], cost: readonly number[]): boolean {
  return cost.every((quantity, i) => inventory[i] >= quantity);
}
function spend(inventory: number[], cost: readonly number[]): void {
  for (let i = 0; i < inventory.length; i++) inventory[i] -= cost[i];
}

function alteredCells(cells: TableCell[], candidate: TableCandidate): TableCell[] | null {
  const changes = new Map(candidate.changes.map((change) => [change.cell, change]));
  const result = cells.map((cell) => {
    const change = changes.get(cell.id);
    return change
      ? {
          ...cell,
          units: cell.units + change.unitsDelta,
          yield: cell.yield + change.yieldDelta,
          blocked: change.blocked ?? cell.blocked,
        }
      : cell;
  });
  return result.some(
    (cell) => cell.units < 0 || cell.yield < 0 || cell.units > 20 || cell.yield > 20,
  )
    ? null
    : result;
}

function productionTable(cells: TableCell[], events: ProductionEvent[], n: number): number[][] {
  const rows = events.map(() => Array.from({ length: n }, () => 0));
  for (const cell of cells) {
    if (cell.blocked || cell.resource === null || cell.event === 'none') continue;
    const quantity = cell.units * cell.yield;
    events.forEach((event, i) => {
      if (cell.event === 'always' || cell.event === event.id) rows[i][cell.resource!] += quantity;
    });
  }
  return rows;
}

function simulateOutcome(
  model: TableModel,
  candidate: TableCandidate,
  production: number[][],
  events: Int16Array,
  offset: number,
): { value: number; completion: number | null; inventory: number[] } {
  const inventory = model.inventory.map(
    (quantity, i) => quantity - candidate.cost[i] + candidate.gain[i],
  );
  const completed = new Array(model.goals.length).fill(0) as number[];
  let value = candidate.value,
    completion: number | null = null;
  const satisfy = (turn: number) => {
    // Enter goals in priority order; reserve resources for earlier affordable goals first.
    for (let index = 0; index < model.goals.length; index++) {
      if (index > 0 && model.reservePrimary && completed[0] === 0) continue;
      const goal = model.goals[index];
      while (completed[index] < goal.maxCompletions && available(inventory, goal.cost)) {
        spend(inventory, goal.cost);
        value += goal.value;
        completed[index]++;
        if (index === 0 && completion === null) completion = turn;
      }
    }
  };
  satisfy(0);
  for (let turn = 1; turn <= model.horizon; turn++) {
    const quantities = production[events[offset + turn - 1]];
    for (let r = 0; r < inventory.length; r++) inventory[r] += quantities[r];
    satisfy(turn);
  }
  return { value, completion, inventory };
}

/** Common random events make candidate comparisons reproducible and reduce Monte Carlo noise. */
export function adviseTable(model: TableModel): AdvisorResult {
  validateTableModel(model);
  const start = performance.now(),
    n = model.resources.length,
    rng = new Rng(model.seed);
  const weight = sum(model.events.map((event) => event.weight)),
    probabilities = model.events.map((event) => event.weight / weight);
  const cumulative: number[] = [];
  probabilities.reduce((previous, p) => {
    const next = previous + p;
    cumulative.push(next);
    return next;
  }, 0);
  const eventDraws = new Int16Array(model.samples * model.horizon);
  for (let i = 0; i < eventDraws.length; i++) {
    const random = rng.next();
    let index = cumulative.findIndex((total) => random < total);
    if (index < 0) index = cumulative.length - 1;
    eventDraws[i] = index;
  }
  const attemptDraws = Float64Array.from({ length: model.samples }, () => rng.next());
  const zero = () => Array.from({ length: n }, () => 0);
  const wait: TableCandidate = {
    id: 'wait',
    name: 'Keep resources / wait',
    cost: zero(),
    gain: zero(),
    value: 0,
    changes: [],
  };
  const ranking: CandidateResult[] = [];
  const baseProduction = productionTable(model.cells, model.events, n);
  for (const candidate of [wait, ...model.candidates]) {
    const cells = alteredCells(model.cells, candidate);
    const disabled = !available(model.inventory, candidate.cost)
      ? 'Insufficient current resources'
      : !cells
        ? 'Invalid resulting production capacity'
        : null;
    if (disabled || !cells) {
      ranking.push({
        id: candidate.id,
        name: candidate.name,
        available: false,
        reason: disabled ?? 'Invalid candidate',
        score: 0,
        meanValue: 0,
        deviation: 0,
        standardError: 0,
        attemptSuccessRate: 0,
        primaryProbability: 0,
        meanCompletionTurn: null,
        lowerDecile: 0,
        upperDecile: 0,
        expectedProduction: zero(),
        remainingInventory: zero(),
      });
      continue;
    }
    const table = productionTable(cells, model.events, n),
      expected = zero(),
      remaining = zero();
    const probability = candidate.successProbability ?? 1;
    table.forEach((row, i) =>
      row.forEach((quantity, r) => {
        expected[r] +=
          (probability * quantity + (1 - probability) * baseProduction[i][r]) * probabilities[i];
      }),
    );
    const values: number[] = [];
    let completions = 0,
      turns = 0,
      successfulAttempts = 0,
      total = 0,
      squared = 0;
    for (let trial = 0; trial < model.samples; trial++) {
      const success = attemptDraws[trial] < probability;
      if (success) successfulAttempts++;
      const result = simulateOutcome(
        model,
        success ? candidate : wait,
        success ? table : baseProduction,
        eventDraws,
        trial * model.horizon,
      );
      values.push(result.value);
      total += result.value;
      squared += result.value * result.value;
      if (result.completion !== null) {
        completions++;
        turns += result.completion;
      }
      result.inventory.forEach((quantity, r) => {
        remaining[r] += quantity;
      });
    }
    const mean = total / model.samples,
      deviation = Math.sqrt(Math.max(0, squared / model.samples - mean * mean));
    const remainingInventory = remaining.map((quantity) => quantity / model.samples);
    values.sort((a, b) => a - b);
    ranking.push({
      id: candidate.id,
      name: candidate.name,
      available: true,
      score: mean + 0.02 * sum(remainingInventory) - model.riskAversion * deviation,
      meanValue: mean,
      deviation,
      standardError: deviation / Math.sqrt(model.samples),
      attemptSuccessRate: successfulAttempts / model.samples,
      primaryProbability: completions / model.samples,
      meanCompletionTurn: completions ? turns / completions : null,
      lowerDecile: values[Math.floor((values.length - 1) * 0.1)],
      upperDecile: values[Math.ceil((values.length - 1) * 0.9)],
      expectedProduction: expected,
      remainingInventory,
    });
  }
  ranking.sort((a, b) => Number(b.available) - Number(a.available) || b.score - a.score);
  return {
    trials: model.samples,
    horizon: model.horizon,
    ranking,
    events: model.events.map((event, i) => ({ label: event.label, probability: probabilities[i] })),
    elapsedMs: performance.now() - start,
    primaryGoal: model.goals[0]?.name ?? null,
  };
}

export function deserializeTableModel(json: string): TableModel {
  const model = JSON.parse(json) as TableModel;
  validateTableModel(model);
  return model;
}

/** Add a candidate that increments the selected cell's productive capacity. */
export function placementCandidate(
  model: TableModel,
  id: string,
  cell: string,
  cost: number[],
  value = 0,
): TableCandidate {
  const tile = model.cells.find((item) => item.id === cell);
  if (!tile || tile.resource === null) throw new Error('Select a productive region.');
  return {
    id,
    name: `Develop ${tile.label || tile.id}`,
    cost: [...cost],
    gain: model.resources.map(() => 0),
    value,
    changes: [{ cell, unitsDelta: 1, yieldDelta: 0 }],
  };
}
