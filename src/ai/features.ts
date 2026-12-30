/** Graph-aware state/action features shared by the hand-built and learned policies. */

import {
  ACTION_TYPES,
  INVENTORY_LIMIT,
  MODULE_IDS,
  ORDERS,
  RESOURCE_IDS,
  actionCost,
  actorId,
  canPay,
  diversity,
  expectedIncome,
  prestigeGain,
  reachableTiles,
  score,
  siteAt,
  totalResources,
  vector,
} from '../engine/index.ts';
import type { Action, GameState, Resource, ResourceVector } from '../engine/index.ts';

const clamp = (n: number, low: number, high: number) => Math.max(low, Math.min(high, n));

export interface DecisionContext {
  actor: number;
  score: number;
  rivalScore: number;
  inventory: ResourceVector;
  income: ResourceVector;
  marginal: ResourceVector;
  reached: Set<number>;
  ownedSites: number;
  ownedRoutes: number;
  distinctResources: number;
  ownedResources: Set<Resource>;
  progress: number;
  openOrders: number;
}

export interface ActionMetrics {
  cost: ResourceVector;
  gain: ResourceVector;
  prestige: number;
  production: number;
  expansion: number;
  diversification: number;
  tradeUtility: number;
  orderOpportunity: number;
  partnerPressure: number;
  target: number | null;
  richness: number;
  resource: Resource | null;
  hidden: boolean;
  freedRegion: boolean;
  nearbyRivals: number;
  nearbyEmpty: number;
}

function orderCount(state: GameState, inventory: ResourceVector): number {
  return state.orders.filter((order) => canPay(inventory, ORDERS[order].cost)).length;
}

export function decisionContext(state: GameState): DecisionContext {
  const actor = actorId(state);
  const p = state.players[actor];
  const income = expectedIncome(state, actor);
  const points = score(state, actor);
  const marginal = vector();
  for (const resource of RESOURCE_IDS) {
    const nearOrder = state.orders.some(
      (order) =>
        ORDERS[order].cost[resource] > p.inventory[resource] &&
        RESOURCE_IDS.filter((r) => ORDERS[order].cost[r] > p.inventory[r]).length <= 2,
    );
    marginal[resource] =
      0.38 +
      1.15 / (1 + p.inventory[resource] / 3) +
      0.55 / (1 + income[resource]) +
      (nearOrder ? 0.42 : 0);
  }
  const sites = state.sites.filter((site) => site.owner === actor);
  return {
    actor,
    score: points,
    rivalScore: Math.max(
      ...state.players.filter((other) => other.id !== actor).map((other) => score(state, other.id)),
    ),
    inventory: p.inventory,
    income,
    marginal,
    reached: reachableTiles(state, actor),
    ownedSites: sites.length,
    ownedRoutes: state.routes.filter((route) => route.owner === actor).length,
    distinctResources: diversity(state, actor),
    ownedResources: new Set(
      sites.flatMap((site) =>
        state.tiles[site.tile].resource === null ? [] : [state.tiles[site.tile].resource!],
      ),
    ),
    progress: Math.min(1, points / state.config.targetScore),
    openOrders: orderCount(state, p.inventory),
  };
}

function actionTarget(action: Action): number | null {
  switch (action.type) {
    case 'link':
    case 'ferry':
      return action.to;
    case 'establish':
    case 'upgrade':
    case 'dock':
    case 'survey':
      return action.tile;
    default:
      return null;
  }
}

export function measureAction(
  state: GameState,
  action: Action,
  context = decisionContext(state),
): ActionMetrics {
  const cost = actionCost(state, action, context.actor);
  const gain = vector();
  let production = 0,
    expansion = 0,
    diversification = 0,
    partnerPressure = 0;
  const target = actionTarget(action);
  const tile = target === null ? null : state.tiles[target];
  const hidden = tile !== null && !tile.surveyed;
  const resource = tile && !hidden ? tile.resource : null;
  const richness = tile ? (hidden ? 1.35 : tile.richness) : 0;
  const freedRegion = Boolean(tile && !context.reached.has(tile.id));
  let nearbyRivals = 0,
    nearbyEmpty = 0;
  if (target !== null) {
    for (const neighbor of state.neighbors[target]) {
      const site = siteAt(state, neighbor);
      if (site && site.owner !== context.actor) nearbyRivals++;
      if (!site && state.tiles[neighbor].resource !== null && !context.reached.has(neighbor))
        nearbyEmpty++;
    }
  }
  switch (action.type) {
    case 'establish':
      production = richness + 0.25;
      diversification = resource !== null && !context.ownedResources.has(resource) ? 1 : 0;
      expansion = 0.45 + 0.12 * nearbyEmpty;
      break;
    case 'upgrade':
      production = 1;
      break;
    case 'link':
    case 'ferry':
      if (freedRegion) {
        expansion =
          action.type === 'ferry' && tile?.resource === null
            ? 0.78
            : 1.05 + 0.16 * richness + 0.13 * nearbyEmpty;
        diversification = resource !== null && !context.ownedResources.has(resource) ? 0.35 : 0;
      } else if (state.config.modules.includes('council')) expansion = 0.25;
      break;
    case 'survey':
      expansion = 1.0;
      diversification = 0.25;
      break;
    case 'dock':
      expansion = !state.sites.some((s) => s.owner === context.actor && s.dock) ? 1.8 : 0.2;
      break;
    case 'research':
      if (action.branch === 0) production = Math.max(0.25, context.ownedSites * 0.25);
      if (action.branch === 1) expansion = 0.8;
      if (action.branch === 2) expansion = 1.0;
      break;
    case 'market':
      gain[action.want] = 1;
      break;
    case 'offer':
      gain[action.want] = action.wantCount;
      partnerPressure =
        Math.max(0, score(state, action.to) - context.score) / state.config.targetScore;
      break;
    case 'respond': {
      if (action.accept && state.pendingTrade) {
        const trade = state.pendingTrade;
        gain[trade.give] = trade.giveCount;
        cost[trade.want] = trade.wantCount;
        partnerPressure =
          Math.max(0, score(state, trade.from) - context.score) / state.config.targetScore;
      }
      break;
    }
    default:
      break;
  }
  const after = context.inventory.map((quantity, r) =>
    clamp(quantity - cost[r] + gain[r], 0, INVENTORY_LIMIT),
  ) as ResourceVector;
  const tradeUtility = RESOURCE_IDS.reduce<number>(
    (sum, r) => sum + (gain[r] - cost[r]) * context.marginal[r],
    0,
  );
  const orderOpportunity = orderCount(state, after) - context.openOrders;
  return {
    cost,
    gain,
    prestige: prestigeGain(action),
    production,
    expansion,
    diversification,
    tradeUtility,
    orderOpportunity,
    partnerPressure,
    target,
    richness,
    resource,
    hidden,
    freedRegion,
    nearbyRivals,
    nearbyEmpty,
  };
}

export const FEATURE_NAMES = [
  'round_fraction',
  'action_points',
  'own_score',
  'rival_score',
  'score_margin',
  'player_count',
  ...RESOURCE_IDS.map((r) => `stock_${r}`),
  ...RESOURCE_IDS.map((r) => `income_${r}`),
  ...RESOURCE_IDS.map((r) => `market_${r}`),
  ...RESOURCE_IDS.map((r) => `owned_resource_${r}`),
  'depots',
  'routes',
  'reachable_fraction',
  'reserve',
  'available_orders',
  'research_cultivation',
  'research_negotiation',
  'research_engineering',
  ...MODULE_IDS.map((module) => `module_${module}`),
  ...['breeze', 'vein', 'harvest', 'flare', 'storm', 'drought', 'festival'].map(
    (weather) => `weather_${weather}`,
  ),
  ...ACTION_TYPES.map((type) => `action_${type}`),
  ...RESOURCE_IDS.map((r) => `cost_${r}`),
  ...RESOURCE_IDS.map((r) => `gain_${r}`),
  'prestige_gain',
  'production_gain',
  'network_gain',
  'diversity_gain',
  'resource_utility',
  'order_opportunity',
  'partner_pressure',
  'target_richness',
  'target_hidden',
  'target_new_access',
  'nearby_rivals',
  'nearby_empty',
  ...RESOURCE_IDS.map((r) => `target_resource_${r}`),
] as const;

/** Fixed-length, topology-aware observation shared across all legal actions and module combinations. */
export function encodeAction(
  state: GameState,
  action: Action,
  context = decisionContext(state),
  metrics = measureAction(state, action, context),
): number[] {
  const player = state.players[context.actor];
  const maximum = state.config.targetScore;
  const fields = [
    state.round / state.config.maxRounds,
    state.actionPoints / 2,
    context.score / maximum,
    context.rivalScore / maximum,
    (context.score - context.rivalScore) / maximum,
    state.players.length / 6,
    ...context.inventory.map((value) => value / INVENTORY_LIMIT),
    ...context.income.map((value) => Math.min(1, value / 12)),
    ...state.market.map((value) => value / 20),
    ...RESOURCE_IDS.map((r) => Number(context.ownedResources.has(r))),
    context.ownedSites / 12,
    context.ownedRoutes / 20,
    context.reached.size / state.tiles.length,
    totalResources(context.inventory) / (INVENTORY_LIMIT * 4),
    context.openOrders / 3,
    ...player.research.map((value) => value / 2),
    ...MODULE_IDS.map((module) => Number(state.config.modules.includes(module))),
    ...['breeze', 'vein', 'harvest', 'flare', 'storm', 'drought', 'festival'].map((weather) =>
      Number(state.weather === weather),
    ),
    ...ACTION_TYPES.map((type) => Number(action.type === type)),
    ...metrics.cost.map((value) => value / 5),
    ...metrics.gain.map((value) => value / 3),
    metrics.prestige / 5,
    metrics.production / 4,
    metrics.expansion / 4,
    metrics.diversification,
    clamp(metrics.tradeUtility / 8, -1, 1),
    metrics.orderOpportunity / 3,
    metrics.partnerPressure,
    metrics.richness / 2,
    Number(metrics.hidden),
    Number(metrics.freedRegion),
    metrics.nearbyRivals / 6,
    metrics.nearbyEmpty / 6,
    ...RESOURCE_IDS.map((r) => Number(metrics.resource === r)),
  ];
  if (fields.length !== FEATURE_NAMES.length) throw new Error('Feature schema length mismatch');
  return fields;
}

/** Terminal-return target and continuous rollout utility, both in the unit interval. */
export function gameUtility(state: GameState, player: number): number {
  const ownScore = score(state, player);
  const rivals = Math.max(
    ...state.players.filter((p) => p.id !== player).map((p) => score(state, p.id)),
  );
  if (state.status === 'finished') {
    const win = state.winners.includes(player) ? 1 / state.winners.length : 0;
    return clamp(0.72 * win + 0.28 * Math.min(1, ownScore / state.config.targetScore), 0, 1);
  }
  const ownIncome = totalResources(expectedIncome(state, player));
  const rivalIncome = Math.max(
    ...state.players
      .filter((p) => p.id !== player)
      .map((p) => totalResources(expectedIncome(state, p.id))),
  );
  const reserve = totalResources(state.players[player].inventory);
  const advantage = ownScore - rivals + 0.22 * (ownIncome - rivalIncome) + 0.05 * reserve;
  return clamp(0.5 + 0.45 * Math.tanh(advantage / 5), 0, 1);
}
