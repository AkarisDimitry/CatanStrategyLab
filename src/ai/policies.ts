/** Baselines, specialized heuristics and adaptive Monte Carlo rollout search. */

import {
  Rng,
  actorId,
  applyLegalAction,
  cloneState,
  determinizeHidden,
  legalActions,
} from '../engine/index.ts';
import type { Action, GameState } from '../engine/index.ts';
import { decisionContext, gameUtility, measureAction } from './features.ts';
import type { ActionMetrics } from './features.ts';

export interface Policy {
  readonly name: string;
  choose(state: GameState, actions: readonly Action[], rng: Rng): Action;
}

export type HeuristicStyle = 'balanced' | 'builder' | 'merchant';
export interface RankedAction {
  action: Action;
  value: number;
  label: string;
  visits?: number;
  uncertainty?: number;
}

export class RandomPolicy implements Policy {
  readonly name = 'Random';
  choose(_state: GameState, actions: readonly Action[], rng: Rng): Action {
    return rng.pick(actions);
  }
}

export function heuristicValue(
  state: GameState,
  action: Action,
  style: HeuristicStyle = 'balanced',
  context = decisionContext(state),
  metrics = measureAction(state, action, context),
): number {
  if (action.type === 'pass') return -2.8;
  if (action.type === 'respond')
    return action.accept ? metrics.tradeUtility + 0.15 - 0.8 * metrics.partnerPressure : 0;
  const late = context.progress;
  const builder = style === 'builder' ? 1.4 : style === 'merchant' ? 0.72 : 1;
  const merchant = style === 'merchant' ? 1.35 : style === 'builder' ? 0.85 : 1;
  if (context.score + metrics.prestige >= state.config.targetScore) return 50 + metrics.prestige;
  let value =
    metrics.prestige *
    (2.5 + late * 2.2) *
    (action.type === 'ship' || action.type === 'charter' ? merchant : 1);
  value +=
    builder *
    (1.8 * metrics.production + 1.36 * metrics.expansion + 1.05 * metrics.diversification) *
    (1.15 - 0.65 * late);
  value += 0.29 * metrics.tradeUtility + 0.72 * metrics.orderOpportunity;
  if (action.type === 'link' || action.type === 'ferry')
    value += metrics.freedRegion ? 0.65 + 0.1 * metrics.nearbyEmpty : -0.75;
  if (action.type === 'establish' && context.ownedSites < 3) value += builder * 1.0;
  if (action.type === 'market')
    value +=
      merchant * 0.9 * metrics.tradeUtility + 1.65 * Math.max(0, metrics.orderOpportunity) - 0.45;
  if (action.type === 'offer') {
    value +=
      0.8 * metrics.tradeUtility +
      1.05 * Math.max(0, metrics.orderOpportunity) -
      0.8 -
      metrics.partnerPressure;
    if (metrics.tradeUtility <= 0 && metrics.orderOpportunity <= 0) value -= 1.1;
  }
  if (action.type === 'dock') value -= context.ownedSites < 2 ? 0.25 : 0;
  if (action.type === 'research') value += (1 - late) * 0.9;
  if (action.type === 'survey') value += 0.5;
  return value;
}

export function rankHeuristic(
  state: GameState,
  actions: readonly Action[] = legalActions(state),
  style: HeuristicStyle = 'balanced',
): RankedAction[] {
  const context = decisionContext(state);
  return actions
    .map((action) => ({
      action,
      value: heuristicValue(state, action, style, context),
      label: 'heuristic priority',
    }))
    .sort((a, b) => b.value - a.value);
}

export class HeuristicPolicy implements Policy {
  readonly name: string;
  readonly style: HeuristicStyle;
  constructor(style: HeuristicStyle = 'balanced') {
    this.style = style;
    this.name = style[0].toUpperCase() + style.slice(1);
  }
  choose(state: GameState, actions: readonly Action[], rng: Rng): Action {
    const context = decisionContext(state);
    let best = actions[0],
      bestValue = -Infinity;
    for (const action of actions) {
      const metrics: ActionMetrics = measureAction(state, action, context);
      const value =
        heuristicValue(state, action, this.style, context, metrics) + 0.025 * rng.next();
      if (value > bestValue) {
        bestValue = value;
        best = action;
      }
    }
    return best;
  }
}

export interface RolloutOptions {
  samples: number;
  horizon: number;
  candidateLimit: number;
  minVisitsPerCandidate?: number;
}
export const DEFAULT_ROLLOUTS: RolloutOptions = { samples: 36, horizon: 18, candidateLimit: 9 };

/** Root Monte Carlo search with UCB allocation and independent hidden-state determinizations. */
export function rankMonteCarlo(
  state: GameState,
  actions: readonly Action[],
  rng: Rng,
  options: RolloutOptions = DEFAULT_ROLLOUTS,
  rolloutPolicy: Policy = new HeuristicPolicy(),
): RankedAction[] {
  if (actions.length < 2)
    return actions.map((action) => ({
      action,
      value: 1,
      visits: 0,
      uncertainty: 0,
      label: 'only legal action',
    }));
  const ranked = rankHeuristic(state, actions);
  const count = Math.min(Math.max(2, options.candidateLimit), ranked.length);
  const candidates = ranked.slice(0, count);
  // Keep one competitive move from distinct action categories in the search.
  const represented = new Set(candidates.map((row) => row.action.type));
  for (const row of ranked.slice(count)) {
    if (represented.has(row.action.type) || candidates.length >= count + 4) continue;
    candidates.push(row);
    represented.add(row.action.type);
  }
  const stats = candidates.map((candidate) => ({
    action: candidate.action,
    heuristic: candidate.value,
    visits: 0,
    sum: 0,
    sumSquares: 0,
  }));
  const actor = actorId(state);
  const minimumVisits = options.minVisitsPerCandidate ?? 1;
  if (!Number.isSafeInteger(minimumVisits) || minimumVisits < 1)
    throw new Error('Choose a positive minimum number of rollouts per candidate.');
  const samples = Math.max(stats.length * minimumVisits, Math.floor(options.samples));
  for (let iteration = 0; iteration < samples; iteration++) {
    let index = stats.findIndex((stat) => stat.visits < minimumVisits);
    if (index < 0) {
      let best = -Infinity;
      stats.forEach((stat, k) => {
        const ucb =
          stat.sum / stat.visits + 0.55 * Math.sqrt(Math.log(iteration + 1) / stat.visits);
        if (ucb > best) {
          best = ucb;
          index = k;
        }
      });
    }
    const stat = stats[index];
    const simulation = cloneState(state, false);
    const random = rng.fork();
    determinizeHidden(simulation, random);
    applyLegalAction(simulation, stat.action);
    for (let step = 0; step < options.horizon && simulation.status === 'playing'; step++) {
      const choices = legalActions(simulation);
      applyLegalAction(simulation, rolloutPolicy.choose(simulation, choices, random));
    }
    const value = gameUtility(simulation, actor);
    stat.visits++;
    stat.sum += value;
    stat.sumSquares += value * value;
  }
  return stats
    .map((stat) => {
      const average = stat.sum / stat.visits;
      const variance = Math.max(0, stat.sumSquares / stat.visits - average * average);
      return {
        action: stat.action,
        value: average,
        visits: stat.visits,
        uncertainty: Math.sqrt(variance / stat.visits),
        label: 'mean rollout utility',
      };
    })
    .sort((a, b) => b.value - a.value);
}

export class MonteCarloSearchPolicy implements Policy {
  readonly name = 'Monte Carlo search';
  readonly options: RolloutOptions;
  readonly rollout: Policy;
  constructor(options: RolloutOptions = DEFAULT_ROLLOUTS, rollout: Policy = new HeuristicPolicy()) {
    this.options = options;
    this.rollout = rollout;
  }
  choose(state: GameState, actions: readonly Action[], rng: Rng): Action {
    return rankMonteCarlo(state, actions, rng, this.options, this.rollout)[0].action;
  }
}
