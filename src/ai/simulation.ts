/** Complete deterministic matches and interchangeable strategy controllers. */

import {
  Rng,
  actionKey,
  actorId,
  applyLegalAction,
  cloneState,
  createGame,
  legalActions,
  score,
} from '../engine/index.ts';
import type { Action, GameConfig, GameState } from '../engine/index.ts';
import {
  MonteCarloLearningPolicy,
  MonteCarloModel,
  NeuralPolicy,
  NeuralValueModel,
} from './models.ts';
import type { MonteCarloCheckpoint, NeuralCheckpoint } from './models.ts';
import { HeuristicPolicy, MonteCarloSearchPolicy, RandomPolicy } from './policies.ts';
import type { Policy, RankedAction, RolloutOptions } from './policies.ts';

export const POLICY_IDS = [
  'random',
  'balanced',
  'builder',
  'merchant',
  'search',
  'mc',
  'neural',
  'hybrid',
] as const;
export type PolicyId = (typeof POLICY_IDS)[number];
export const POLICY_LABELS: Record<PolicyId, string> = {
  random: 'Random baseline',
  balanced: 'Balanced heuristic',
  builder: 'Expansion heuristic',
  merchant: 'Commerce heuristic',
  search: 'Monte Carlo search',
  mc: 'Learned Monte Carlo',
  neural: 'Neural value',
  hybrid: 'Hybrid learned strategy',
};

export interface ModelBundle {
  mc: MonteCarloModel;
  neural: NeuralValueModel;
}
export interface ModelCheckpoints {
  mc: MonteCarloCheckpoint;
  neural: NeuralCheckpoint;
}

export function createModels(seed = 42): ModelBundle {
  return { mc: new MonteCarloModel(), neural: new NeuralValueModel(seed) };
}
export function exportModels(models: ModelBundle): ModelCheckpoints {
  return { mc: models.mc.checkpoint(), neural: models.neural.checkpoint() };
}
export function importModels(models: ModelCheckpoints): ModelBundle {
  return {
    mc: MonteCarloModel.fromCheckpoint(models.mc),
    neural: NeuralValueModel.fromCheckpoint(models.neural),
  };
}

export class HybridPolicy implements Policy {
  readonly name = POLICY_LABELS.hybrid;
  private mc: MonteCarloLearningPolicy;
  private neural: NeuralPolicy;
  constructor(models: ModelBundle, candidateLimit = 16) {
    this.mc = new MonteCarloLearningPolicy(models.mc);
    this.neural = new NeuralPolicy(models.neural, 0, candidateLimit);
  }
  rank(state: GameState, actions: readonly Action[]): RankedAction[] {
    const mc = new Map(
      this.mc.rank(state, actions).map((row) => [actionKey(row.action), row.value]),
    );
    return this.neural
      .rank(state, actions)
      .map((row) => ({
        ...row,
        value: 0.55 * row.value + 0.45 * (mc.get(actionKey(row.action)) ?? row.value),
        label: 'combined learned value',
      }))
      .sort((a, b) => b.value - a.value);
  }
  choose(state: GameState, actions: readonly Action[], _rng: Rng): Action {
    return this.rank(state, actions)[0].action;
  }
}

export function makePolicy(id: PolicyId, models: ModelBundle, rollout?: RolloutOptions): Policy {
  switch (id) {
    case 'random':
      return new RandomPolicy();
    case 'balanced':
    case 'builder':
    case 'merchant':
      return new HeuristicPolicy(id);
    case 'search':
      return new MonteCarloSearchPolicy(rollout);
    case 'mc':
      return new MonteCarloLearningPolicy(models.mc);
    case 'neural':
      return new NeuralPolicy(models.neural);
    case 'hybrid':
      return new HybridPolicy(models);
  }
}

export interface MatchOptions {
  record?: boolean;
  onDecision?: (state: GameState, action: Action, actor: number) => void;
  onState?: (state: GameState) => void;
}
export interface MatchResult {
  seed: number;
  winners: number[];
  scores: number[];
  rounds: number;
  steps: number;
  decisionCounts: number[];
  elapsedMs: number;
  state: GameState;
}

/** Headless full game; callbacks observe decisions before their validated transition. */
export function playMatch(
  config: GameConfig,
  policies: readonly Policy[],
  options: MatchOptions = {},
): MatchResult {
  if (policies.length !== config.players.length)
    throw new Error('One controller is required per seat.');
  const state = createGame(config);
  const random = new Rng(config.seed ^ 0x6a09e667);
  const decisions = Array.from({ length: policies.length }, () => 0);
  const guard = config.maxRounds * policies.length * 4 + 16;
  const begin = performance.now();
  options.onState?.(cloneState(state, false));
  while (state.status === 'playing') {
    if (state.steps > guard) throw new Error('A match exceeded its action limit.');
    const actor = actorId(state);
    const actions = legalActions(state);
    const chosen = policies[actor].choose(state, actions, random);
    const action = actions.find((candidate) => actionKey(candidate) === actionKey(chosen));
    if (!action) throw new Error(`Controller ${policies[actor].name} proposed an illegal action.`);
    decisions[actor]++;
    options.onDecision?.(state, action, actor);
    applyLegalAction(state, action, options.record ?? false);
    options.onState?.(cloneState(state, false));
  }
  return {
    seed: config.seed,
    winners: [...state.winners],
    scores: state.players.map((p) => score(state, p.id)),
    rounds: state.round,
    steps: state.steps,
    decisionCounts: decisions,
    elapsedMs: performance.now() - begin,
    state,
  };
}
