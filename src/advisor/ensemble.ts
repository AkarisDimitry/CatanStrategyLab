/** Decision-model consensus and forecast sensitivity for manually entered scenarios. */

import { aggregateRankings } from '../ai/consensus.ts';
import type { ConsensusAlternative, ConsensusResult } from '../ai/consensus.ts';
import { Rng } from '../engine/random.ts';
import { adviseTable, validateTableModel } from './tabletop.ts';
import type { AdvisorResult, CandidateResult, TableModel } from './tabletop.ts';

export const TABLE_ENSEMBLE_MODELS = [
  'risk-adjusted',
  'expected-utility',
  'goal-reliability',
  'goal-speed',
  'downside',
  'production',
] as const;
export type TableDecisionModel = (typeof TABLE_ENSEMBLE_MODELS)[number];
export const TABLE_MODEL_LABELS: Record<TableDecisionModel, string> = {
  'risk-adjusted': 'Risk-adjusted utility',
  'expected-utility': 'Expected utility',
  'goal-reliability': 'Primary-goal reliability',
  'goal-speed': 'Early goal completion',
  downside: 'Downside utility',
  production: 'Expected production',
};
export const DEFAULT_TABLE_MODELS = [
  'risk-adjusted',
  'expected-utility',
  'goal-reliability',
  'goal-speed',
  'downside',
] as const;

export interface TableEnsembleMember {
  model: TableDecisionModel;
  weight?: number;
}

export interface TableEnsembleOptions {
  members?: readonly TableEnsembleMember[];
  /** Nominal forecast plus this many pairs of complementary perturbations. */
  forecastPairs?: number;
  /** Maximum relative variation of positive entered event weights. */
  eventSpread?: number;
  /** Maximum absolute variation of explicitly uncertain move probabilities. */
  successSpread?: number;
}

export interface TableForecast {
  id: string;
  name: string;
  eventProbabilities: { id: string; probability: number }[];
  candidateSuccess: { id: string; probability: number }[];
  result: AdvisorResult;
}

interface EnsembleCandidateBase {
  id: string;
  name: string;
  nominal: CandidateResult;
}

export interface TableEnsembleAvailable extends EnsembleCandidateBase {
  available: true;
  decision: ConsensusAlternative;
  forecast: ConsensusAlternative;
  meanValue: number;
  utilitySpread: number;
  utilityRange: [number, number];
  meanPrimaryProbability: number;
  primaryProbabilityRange: [number, number];
  meanCompletionTurn: number | null;
  withinOutcomeDeviation: number;
  totalOutcomeDeviation: number;
}

export type TableEnsembleCandidate =
  (EnsembleCandidateBase & { available: false }) | TableEnsembleAvailable;

export interface TableEnsembleResult {
  nominal: AdvisorResult;
  decisionConsensus: ConsensusResult;
  forecastConsensus: ConsensusResult;
  forecasts: TableForecast[];
  requestedForecasts: number;
  eventSpread: number;
  successSpread: number;
  ranking: TableEnsembleCandidate[];
  elapsedMs: number;
}

const sum = (values: readonly number[]) => values.reduce((total, value) => total + value, 0);
const mean = (values: readonly number[]) => sum(values) / values.length;
const range = (values: readonly number[]): [number, number] => [
  Math.min(...values),
  Math.max(...values),
];

function probabilities(model: TableModel): { id: string; probability: number }[] {
  const weight = sum(model.events.map((event) => event.weight));
  return model.events.map((event) => ({ id: event.id, probability: event.weight / weight }));
}

function successProbabilities(model: TableModel): { id: string; probability: number }[] {
  return model.candidates.map((candidate) => ({
    id: candidate.id,
    probability: candidate.successProbability ?? 1,
  }));
}

function forecastSignature(model: TableModel): string {
  // Equivalent normalized probabilities should not create duplicate forecast votes.
  return JSON.stringify(
    [...probabilities(model), ...successProbabilities(model)].map((row) => [
      row.id,
      Number(row.probability.toPrecision(12)),
    ]),
  );
}

function perturbedModel(
  model: TableModel,
  eventOffsets: number[],
  successOffsets: number[],
  sign: number,
  eventSpread: number,
  successSpread: number,
): TableModel {
  const nominalEvents = probabilities(model);
  const events = model.events.map((event, i) => ({
    ...event,
    weight: nominalEvents[i].probability * (1 + sign * eventSpread * eventOffsets[i]),
  }));
  const total = sum(events.map((event) => event.weight));
  return {
    ...model,
    events: events.map((event) => ({ ...event, weight: event.weight / total })),
    candidates: model.candidates.map((candidate, i) => {
      const p = candidate.successProbability ?? 1;
      // Fixed impossibilities and certainties remain fixed in every model.
      return p <= 0 || p >= 1
        ? candidate
        : {
            ...candidate,
            successProbability: Math.max(
              0,
              Math.min(1, p + sign * successSpread * successOffsets[i]),
            ),
          };
    }),
  };
}

function buildForecasts(
  model: TableModel,
  pairs: number,
  eventSpread: number,
  successSpread: number,
): TableForecast[] {
  const forecasts: TableForecast[] = [];
  const signatures = new Set<string>();
  const add = (id: string, name: string, variant: TableModel) => {
    const signature = forecastSignature(variant);
    if (signatures.has(signature)) return;
    signatures.add(signature);
    forecasts.push({
      id,
      name,
      eventProbabilities: probabilities(variant),
      candidateSuccess: successProbabilities(variant),
      result: adviseTable(variant),
    });
  };
  add('nominal', 'Nominal inputs', model);
  const rng = new Rng(model.seed ^ 0x195bd42e);
  for (let pair = 1; pair <= pairs; pair++) {
    const events = model.events.map(() => rng.next() * 2 - 1);
    const successes = model.candidates.map(() => rng.next() * 2 - 1);
    for (const sign of [1, -1]) {
      const suffix = sign === 1 ? '+' : '−';
      add(
        `scenario-${pair}-${sign === 1 ? 'positive' : 'negative'}`,
        `Sensitivity ${pair} ${suffix}`,
        perturbedModel(model, events, successes, sign, eventSpread, successSpread),
      );
    }
  }
  return forecasts;
}

function decisionValue(model: TableDecisionModel, row: CandidateResult, horizon: number): number {
  switch (model) {
    case 'risk-adjusted':
      return row.score;
    case 'expected-utility':
      return row.meanValue + 0.02 * sum(row.remainingInventory);
    case 'goal-reliability':
      return row.primaryProbability;
    case 'goal-speed':
      return row.primaryProbability * (1 - (row.meanCompletionTurn ?? horizon + 1) / (horizon + 1));
    case 'downside':
      return row.lowerDecile;
    case 'production':
      return sum(row.expectedProduction);
  }
}

/** Multiple explicit decision objectives, evaluated over a common forecast ensemble. */
export function adviseTableEnsemble(
  model: TableModel,
  options: TableEnsembleOptions = {},
): TableEnsembleResult {
  validateTableModel(model);
  const start = performance.now();
  const pairs = options.forecastPairs ?? 2;
  const eventSpread = options.eventSpread ?? 0.1;
  const successSpread = options.successSpread ?? 0.1;
  if (
    !Number.isInteger(pairs) ||
    pairs < 0 ||
    pairs > 4 ||
    !Number.isFinite(eventSpread) ||
    eventSpread < 0 ||
    eventSpread >= 1 ||
    !Number.isFinite(successSpread) ||
    successSpread < 0 ||
    successSpread > 1
  )
    throw new Error('Choose 1–9 forecasts and valid event/move uncertainty ranges.');
  const selected: readonly TableEnsembleMember[] =
    options.members ?? DEFAULT_TABLE_MODELS.map((member) => ({ model: member }));
  if (
    new Set(selected.map((member) => member.model)).size !== selected.length ||
    selected.some(
      (member) =>
        !TABLE_ENSEMBLE_MODELS.includes(member.model) ||
        !Number.isFinite(member.weight ?? 1) ||
        (member.weight ?? 1) <= 0,
    )
  )
    throw new Error('Select distinct table decision models with positive weights.');
  const members = selected.filter(
    (member) =>
      model.goals.length > 0 || !['goal-reliability', 'goal-speed'].includes(member.model),
  );
  if (members.length < 2)
    throw new Error('Select at least two decision models applicable to your goals.');

  const forecasts = buildForecasts(model, pairs, eventSpread, successSpread);
  const nominal = forecasts[0].result;
  const available = nominal.ranking.filter((row) => row.available);
  const ids = available.map((row) => row.id);
  const byForecast = forecasts.map(
    (forecast) => new Map(forecast.result.ranking.map((row) => [row.id, row])),
  );
  const outcomes = new Map(ids.map((id) => [id, byForecast.map((rows) => rows.get(id)!)]));
  const decisionConsensus = aggregateRankings(
    ids,
    members.map((member) => ({
      id: member.model,
      name: TABLE_MODEL_LABELS[member.model],
      weight: member.weight,
      scores: ids.map((id) => ({
        id,
        value: mean(
          outcomes.get(id)!.map((row) => decisionValue(member.model, row, model.horizon)),
        ),
      })),
    })),
  );
  const forecastConsensus = aggregateRankings(
    ids,
    forecasts.map((forecast) => ({
      id: forecast.id,
      name: forecast.name,
      scores: forecast.result.ranking
        .filter((row) => row.available)
        .map((row) => ({ id: row.id, value: row.score })),
    })),
  );
  const nominalById = new Map(nominal.ranking.map((row) => [row.id, row]));
  const forecastById = new Map(forecastConsensus.ranking.map((row) => [row.id, row]));
  const ranking: TableEnsembleCandidate[] = decisionConsensus.ranking.map((decision) => {
    const original = nominalById.get(decision.id)!;
    const rows = outcomes.get(decision.id)!;
    const utilities = rows.map((row) => row.meanValue);
    const probabilities = rows.map((row) => row.primaryProbability);
    const utility = mean(utilities);
    const betweenVariance = mean(utilities.map((value) => (value - utility) ** 2));
    const withinVariance = mean(rows.map((row) => row.deviation ** 2));
    const totalProbability = sum(probabilities);
    return {
      id: decision.id,
      name: original.name,
      available: true,
      nominal: original,
      decision,
      forecast: forecastById.get(decision.id)!,
      meanValue: utility,
      utilitySpread: Math.sqrt(betweenVariance),
      utilityRange: range(utilities),
      meanPrimaryProbability: mean(probabilities),
      primaryProbabilityRange: range(probabilities),
      meanCompletionTurn: totalProbability
        ? sum(rows.map((row) => row.primaryProbability * (row.meanCompletionTurn ?? 0))) /
          totalProbability
        : null,
      withinOutcomeDeviation: Math.sqrt(withinVariance),
      totalOutcomeDeviation: Math.sqrt(withinVariance + betweenVariance),
    };
  });
  for (const row of nominal.ranking.filter((item) => !item.available))
    ranking.push({ id: row.id, name: row.name, available: false, nominal: row });
  return {
    nominal,
    decisionConsensus,
    forecastConsensus,
    forecasts,
    requestedForecasts: 1 + 2 * pairs,
    eventSpread,
    successSpread,
    ranking,
    elapsedMs: performance.now() - start,
  };
}
