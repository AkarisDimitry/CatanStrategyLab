/** Multi-model move analysis on a shared pool of legal actions. */

import { actionKey, legalActions, Rng } from '../engine/index.ts';
import type { Action, GameState } from '../engine/index.ts';
import { aggregateRankings } from './consensus.ts';
import type { ConsensusAlternative, ConsensusResult, ModelPrediction } from './consensus.ts';
import { MonteCarloLearningPolicy, NeuralPolicy } from './models.ts';
import { DEFAULT_ROLLOUTS, rankHeuristic, rankMonteCarlo } from './policies.ts';
import type { RankedAction, RolloutOptions } from './policies.ts';
import { HybridPolicy, POLICY_LABELS } from './simulation.ts';
import type { ModelBundle, PolicyId } from './simulation.ts';

export const ENSEMBLE_POLICIES = [
  'balanced',
  'builder',
  'merchant',
  'search',
  'mc',
  'neural',
  'hybrid',
] as const;
export type EnsemblePolicyId = (typeof ENSEMBLE_POLICIES)[number];
export const DEFAULT_ENSEMBLE_POLICIES = [
  'balanced',
  'builder',
  'merchant',
  'search',
  'mc',
  'neural',
] as const;

export interface EnsemblePolicyMember {
  policy: EnsemblePolicyId;
  weight?: number;
}

export interface GameEnsembleOptions {
  members?: readonly EnsemblePolicyMember[];
  candidateLimit?: number;
  rollout?: RolloutOptions;
  seed?: number;
}

export interface GameEnsembleAction extends ConsensusAlternative {
  action: Action;
  predictions: (ModelPrediction & { visits?: number; samplingError?: number })[];
}

export interface GameEnsembleResult extends ConsensusResult {
  ranking: GameEnsembleAction[];
  legalCount: number;
  candidateCount: number;
  requestedCandidateLimit: number;
  searchRollouts: number;
  searchOptions: RolloutOptions | null;
  seed: number;
  elapsedMs: number;
}

/** Reuse the existing single-policy scorers, optionally covering the full supplied set. */
export function rankPolicy(
  policy: PolicyId,
  state: GameState,
  actions: readonly Action[],
  models: ModelBundle,
  rng: Rng,
  rollout: RolloutOptions = DEFAULT_ROLLOUTS,
  complete = false,
): RankedAction[] {
  switch (policy) {
    case 'search':
      return rankMonteCarlo(
        state,
        actions,
        rng,
        complete ? { ...rollout, candidateLimit: actions.length } : rollout,
      );
    case 'mc':
      return new MonteCarloLearningPolicy(models.mc).rank(state, actions);
    case 'neural':
      return new NeuralPolicy(models.neural, 0, complete ? actions.length : undefined).rank(
        state,
        actions,
      );
    case 'hybrid':
      return new HybridPolicy(models, complete ? actions.length : undefined).rank(state, actions);
    case 'random':
      return rng.shuffle(actions).map((action) => ({ action, value: 0, label: 'random baseline' }));
    default:
      return rankHeuristic(state, actions, policy);
  }
}

function sharedCandidates(
  legal: readonly Action[],
  rankings: readonly RankedAction[][],
  balanced: RankedAction[],
  limit: number,
): Action[] {
  if (legal.length <= limit) return [...legal];
  const chosen = new Map<string, Action>();
  const add = (action: Action) => {
    if (chosen.size < limit) chosen.set(actionKey(action), action);
  };
  // Offer each screening model its first choice, then preserve action categories.
  rankings.forEach((rows) => add(rows[0].action));
  const represented = new Set([...chosen.values()].map((action) => action.type));
  for (const row of balanced) {
    if (represented.has(row.action.type)) continue;
    add(row.action);
    represented.add(row.action.type);
  }
  for (let depth = 1; depth < legal.length && chosen.size < limit; depth++)
    for (const rows of rankings) add(rows[depth].action);
  return [...chosen.values()];
}

/** Every selected model scores the same shortlist, with rank-based aggregation. */
export function rankEnsemble(
  state: GameState,
  models: ModelBundle,
  options: GameEnsembleOptions = {},
): GameEnsembleResult {
  const start = performance.now();
  const members: readonly EnsemblePolicyMember[] =
    options.members ?? DEFAULT_ENSEMBLE_POLICIES.map((policy) => ({ policy }));
  if (
    members.length < 2 ||
    new Set(members.map((member) => member.policy)).size !== members.length ||
    members.some(
      (member) =>
        !ENSEMBLE_POLICIES.includes(member.policy) ||
        !Number.isFinite(member.weight ?? 1) ||
        (member.weight ?? 1) <= 0,
    )
  )
    throw new Error('Select at least two distinct informed models with positive weights.');
  const legal = legalActions(state);
  if (!legal.length) throw new Error('There are no legal actions in this scenario.');
  const limit = options.candidateLimit ?? 24;
  const seed = options.seed ?? state.rng ^ 0x053a;
  const rollout = options.rollout ?? { samples: 72, horizon: 20, candidateLimit: 10 };
  if (
    !Number.isSafeInteger(limit) ||
    limit < 1 ||
    !Number.isSafeInteger(seed) ||
    [
      rollout.samples,
      rollout.horizon,
      rollout.candidateLimit,
      rollout.minVisitsPerCandidate ?? 1,
    ].some((value) => !Number.isSafeInteger(value) || value < 1)
  )
    throw new Error('Choose valid ensemble evaluation settings.');
  const rng = new Rng(seed);
  const rankings = new Map<EnsemblePolicyId, RankedAction[]>();
  for (const member of members) {
    if (member.policy === 'search') continue;
    rankings.set(
      member.policy,
      rankPolicy(member.policy, state, legal, models, rng, rollout, true),
    );
  }
  const balanced = rankings.get('balanced') ?? rankHeuristic(state, legal, 'balanced');
  const screeners = [...rankings.values()];
  if (!rankings.has('balanced') && members.some((member) => member.policy === 'search'))
    screeners.push(balanced);
  const candidates = sharedCandidates(legal, screeners, balanced, limit);
  const ids = candidates.map(actionKey);
  const selected = new Set(ids);
  let searchOptions: RolloutOptions | null = null;
  if (members.some((member) => member.policy === 'search')) {
    searchOptions = {
      ...rollout,
      candidateLimit: candidates.length,
      minVisitsPerCandidate: Math.max(4, rollout.minVisitsPerCandidate ?? 1),
    };
    rankings.set(
      'search',
      rankPolicy('search', state, candidates, models, rng, searchOptions, true),
    );
  }
  const scores = new Map(
    members.map((member) => [
      member.policy,
      new Map(
        rankings
          .get(member.policy)!
          .filter((row) => selected.has(actionKey(row.action)))
          .map((row) => [actionKey(row.action), row]),
      ),
    ]),
  );
  const consensus = aggregateRankings(
    ids,
    members.map((member) => ({
      id: member.policy,
      name: POLICY_LABELS[member.policy],
      weight: member.weight,
      scores: [...scores.get(member.policy)!].map(([id, row]) => ({ id, value: row.value })),
    })),
  );
  const actions = new Map(candidates.map((action) => [actionKey(action), action]));
  const searchRollouts = [...(scores.get('search')?.values() ?? [])].reduce(
    (sum, row) => sum + (row.visits ?? 0),
    0,
  );
  return {
    ...consensus,
    ranking: consensus.ranking.map((row) => ({
      ...row,
      action: actions.get(row.id)!,
      predictions: row.predictions.map((prediction) => {
        const score = scores.get(prediction.modelId as EnsemblePolicyId)!.get(row.id)!;
        return {
          ...prediction,
          visits: score.visits,
          samplingError: (score.visits ?? 0) > 1 ? score.uncertainty : undefined,
        };
      }),
    })),
    legalCount: legal.length,
    candidateCount: candidates.length,
    requestedCandidateLimit: limit,
    searchRollouts,
    searchOptions,
    seed,
    elapsedMs: performance.now() - start,
  };
}
