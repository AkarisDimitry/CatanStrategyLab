/** Costs, original modules, rewards and human-readable action descriptions. */

import { RESOURCE_IDS, RESOURCE_NAMES } from './types.ts';
import type {
  Action,
  GameState,
  ModuleId,
  PlayerState,
  Resource,
  ResourceVector,
  Site,
  Weather,
} from './types.ts';

export const INVENTORY_LIMIT = 18;
export const ACTION_POINTS = 2;
export const RESEARCH_NAMES = ['Cultivation', 'Negotiation', 'Engineering'] as const;
export const REGIONS = ['Reedbed', 'Quarry', 'Garden', 'Geothermal field'] as const;

export const MODULE_INFO: Record<ModuleId, { name: string; summary: string; rule: string }> = {
  tideways: {
    name: 'Tideways',
    summary: 'Coastal depots and ferry links open new routes.',
    rule: 'Install a dock at a depot next to a lagoon. Connected ferry links then cross water; ordinary trails stay on land.',
  },
  workshops: {
    name: 'Workshop Guilds',
    summary: 'Research three branches of economic technology.',
    rule: 'Cultivation improves matching-weather income, Negotiation reduces exchange costs, and Engineering discounts links. Each research level grants one prestige.',
  },
  surveys: {
    name: 'Frontier Surveys',
    summary: 'Explore concealed land cells before establishing depots.',
    rule: 'Reach a concealed cell through your network, survey it for a discovery point, and reveal its resource and richness.',
  },
  council: {
    name: 'Charter Council',
    summary: 'Compete for rotating public network goals.',
    rule: 'Meet a charter’s network or production requirement and pay its delivery cost to claim its prestige.',
  },
  climate: {
    name: 'Climate Cycle',
    summary: 'Additional weather conditions alter income and access.',
    rule: 'Storms delay new ferries and coastal yields, drought reduces grain income, and festivals benefit upgraded depots.',
  },
};

export const WEATHER_NAMES: Record<Weather, string> = {
  breeze: 'Fiber breeze',
  vein: 'Mineral surge',
  harvest: 'Abundant harvest',
  flare: 'Energy flare',
  storm: 'Coastal storm',
  drought: 'Dry season',
  festival: 'Guild festival',
};

export const BASE_WEATHER: readonly Weather[] = ['breeze', 'vein', 'harvest', 'flare'];
export const CLIMATE_WEATHER: readonly Weather[] = [
  ...BASE_WEATHER,
  'storm',
  'drought',
  'festival',
];
export const WEATHER_RESOURCE: Partial<Record<Weather, Resource>> = {
  breeze: 0,
  vein: 1,
  harvest: 2,
  flare: 3,
};

export interface OrderCard {
  name: string;
  cost: ResourceVector;
  prestige: number;
}
export const ORDERS: readonly OrderCard[] = [
  { name: 'Community provisions', cost: [1, 0, 2, 1], prestige: 2 },
  { name: 'Harbor supplies', cost: [2, 1, 1, 0], prestige: 2 },
  { name: 'Research consignment', cost: [0, 2, 1, 1], prestige: 2 },
  { name: 'Mixed cargo', cost: [1, 1, 1, 1], prestige: 3 },
  { name: 'Energy storage', cost: [1, 1, 0, 2], prestige: 2 },
  { name: 'Fiber exports', cost: [3, 0, 0, 1], prestige: 2 },
  { name: 'Ore reserve', cost: [0, 3, 1, 0], prestige: 2 },
  { name: 'Festival shipment', cost: [1, 1, 2, 2], prestige: 4 },
  { name: 'Island consortium', cost: [2, 2, 1, 1], prestige: 4 },
];

type CharterRequirement = 'routes' | 'diversity' | 'advanced' | 'sites';
export interface CharterCard extends OrderCard {
  requirement: CharterRequirement;
  threshold: number;
  condition: string;
}
export const CHARTERS: readonly CharterCard[] = [
  {
    name: 'Connected districts',
    requirement: 'routes',
    threshold: 3,
    condition: 'Own 3 links',
    cost: [1, 1, 1, 0],
    prestige: 3,
  },
  {
    name: 'Diverse stewardship',
    requirement: 'diversity',
    threshold: 3,
    condition: 'Operate 3 different resource regions',
    cost: [1, 0, 1, 1],
    prestige: 4,
  },
  {
    name: 'Advanced depot',
    requirement: 'advanced',
    threshold: 3,
    condition: 'Operate a level-3 depot',
    cost: [0, 2, 1, 1],
    prestige: 3,
  },
  {
    name: 'Regional cooperative',
    requirement: 'sites',
    threshold: 3,
    condition: 'Operate 3 depots',
    cost: [1, 1, 0, 1],
    prestige: 4,
  },
  {
    name: 'Long exchange corridor',
    requirement: 'routes',
    threshold: 5,
    condition: 'Own 5 links',
    cost: [2, 1, 0, 1],
    prestige: 4,
  },
  {
    name: 'Complete resource network',
    requirement: 'diversity',
    threshold: 4,
    condition: 'Operate all 4 resource regions',
    cost: [1, 1, 1, 1],
    prestige: 5,
  },
];

export function vector(a = 0, b = 0, c = 0, d = 0): ResourceVector {
  return [a, b, c, d];
}
export function totalResources(values: ResourceVector): number {
  return values[0] + values[1] + values[2] + values[3];
}
export function canPay(inventory: ResourceVector, cost: ResourceVector): boolean {
  return RESOURCE_IDS.every((resource) => inventory[resource] >= cost[resource]);
}
export function subtract(inventory: ResourceVector, cost: ResourceVector): void {
  if (!canPay(inventory, cost)) throw new Error('Insufficient resources');
  for (const resource of RESOURCE_IDS) inventory[resource] -= cost[resource];
}
export function add(
  inventory: ResourceVector,
  amount: ResourceVector,
  limit = INVENTORY_LIMIT,
): void {
  for (const resource of RESOURCE_IDS)
    inventory[resource] = Math.min(limit, inventory[resource] + amount[resource]);
}
export function single(resource: Resource, amount: number): ResourceVector {
  const values = vector();
  values[resource] = amount;
  return values;
}
export function hasModule(state: GameState, module: ModuleId): boolean {
  return state.config.modules.includes(module);
}
export function actorId(state: GameState): number {
  return state.pendingTrade?.to ?? state.turn;
}
export function siteAt(state: GameState, tile: number): Site | undefined {
  return state.sites.find((site) => site.tile === tile);
}
export function isCoastal(state: GameState, tile: number): boolean {
  return state.neighbors[tile].some((neighbor) => state.tiles[neighbor].resource === null);
}
export function score(state: GameState, player: number): number {
  const p = state.players[player];
  return (
    p.shippingPrestige +
    p.charterPrestige +
    p.surveyPrestige +
    p.research.reduce((a, b) => a + b, 0) +
    state.sites.reduce((sum, site) => sum + (site.owner === player ? site.level : 0), 0)
  );
}

export function diversity(state: GameState, player: number): number {
  return new Set(
    state.sites
      .filter((site) => site.owner === player)
      .map((site) => state.tiles[site.tile].resource),
  ).size;
}

export function charterEligible(state: GameState, player: number, charter: CharterCard): boolean {
  switch (charter.requirement) {
    case 'routes':
      return state.routes.filter((route) => route.owner === player).length >= charter.threshold;
    case 'diversity':
      return diversity(state, player) >= charter.threshold;
    case 'advanced':
      return state.sites.some((site) => site.owner === player && site.level >= charter.threshold);
    case 'sites':
      return state.sites.filter((site) => site.owner === player).length >= charter.threshold;
  }
}

export function marketRate(
  state: GameState,
  player: number,
  give: Resource,
  want: Resource,
): number {
  const negotiation = state.players[player].research[1];
  return Math.max(
    1,
    2 + Number(state.market[want] <= 3) + Number(state.market[give] >= 12) - negotiation,
  );
}

export function expectedIncome(state: GameState, player: number): ResourceVector {
  const p = state.players[player];
  const income = vector();
  for (const site of state.sites) {
    if (site.owner !== player) continue;
    const tile = state.tiles[site.tile];
    if (tile.resource === null) continue;
    let amount = tile.richness + site.level - 1;
    if (WEATHER_RESOURCE[state.weather] === tile.resource) amount += 1 + p.research[0];
    if (state.weather === 'storm' && isCoastal(state, tile.id)) amount -= 1;
    if (state.weather === 'drought' && tile.resource === 2) amount -= 1;
    if (state.weather === 'festival' && site.level > 1) amount += 1;
    income[tile.resource] += Math.max(0, amount);
  }
  return income;
}

export function actionCost(
  state: GameState,
  action: Action,
  player = actorId(state),
): ResourceVector {
  const p = state.players[player];
  switch (action.type) {
    case 'link':
      return vector(1, Math.max(0, 1 - p.research[2]));
    case 'ferry':
      return vector(Math.max(1, 2 - p.research[2]), 0, 0, 1);
    case 'establish':
      return vector(2, 1, 1);
    case 'upgrade':
      return vector(1, (siteAt(state, action.tile)?.level ?? 1) + 1, 1, 1);
    case 'dock':
      return vector(2, 1, 0, 1);
    case 'survey':
      return vector(0, 0, 1, 1);
    case 'market':
      return single(action.give, marketRate(state, player, action.give, action.want));
    case 'offer':
      return single(action.give, action.giveCount);
    case 'ship':
      return [...ORDERS[action.order].cost];
    case 'charter':
      return [...CHARTERS[action.charter].cost];
    case 'research':
      return vector(1, 1, 0, 2 + p.research[action.branch]);
    case 'respond':
    case 'pass':
      return vector();
  }
}

export function prestigeGain(action: Action): number {
  switch (action.type) {
    case 'ship':
      return ORDERS[action.order].prestige;
    case 'charter':
      return CHARTERS[action.charter].prestige;
    case 'establish':
    case 'upgrade':
    case 'research':
    case 'survey':
      return 1;
    default:
      return 0;
  }
}

export function actionKey(action: Action): string {
  switch (action.type) {
    case 'link':
    case 'ferry':
      return `${action.type}:${Math.min(action.from, action.to)}:${Math.max(action.from, action.to)}`;
    case 'establish':
    case 'upgrade':
    case 'dock':
    case 'survey':
      return `${action.type}:${action.tile}`;
    case 'market':
      return `market:${action.give}:${action.want}`;
    case 'offer':
      return `offer:${action.to}:${action.give}:${action.want}:${action.giveCount}:${action.wantCount}`;
    case 'respond':
      return `respond:${action.accept}`;
    case 'ship':
      return `ship:${action.order}`;
    case 'charter':
      return `charter:${action.charter}`;
    case 'research':
      return `research:${action.branch}`;
    case 'pass':
      return 'pass';
  }
}

export function formatResources(values: ResourceVector): string {
  const parts = RESOURCE_IDS.filter((resource) => values[resource] !== 0).map(
    (resource) => `${values[resource]} ${RESOURCE_NAMES[resource]}`,
  );
  return parts.length ? parts.join(', ') : 'Free';
}

export function tileName(state: GameState, tile: number): string {
  const region = state.tiles[tile];
  return `#${tile + 1} ${region.resource === null ? 'Lagoon' : region.surveyed ? REGIONS[region.resource] : 'Concealed land'}`;
}

export function describeAction(state: GameState, action: Action): string {
  switch (action.type) {
    case 'link':
      return `Connect #${action.from + 1} to #${action.to + 1}`;
    case 'ferry':
      return `Sail #${action.from + 1} to #${action.to + 1}`;
    case 'establish':
      return `Establish depot at ${tileName(state, action.tile)}`;
    case 'upgrade':
      return `Upgrade depot #${action.tile + 1}`;
    case 'dock':
      return `Install dock at #${action.tile + 1}`;
    case 'survey':
      return `Survey region #${action.tile + 1}`;
    case 'market':
      return `Exchange ${marketRate(state, actorId(state), action.give, action.want)} ${RESOURCE_NAMES[action.give]} for 1 ${RESOURCE_NAMES[action.want]}`;
    case 'offer':
      return `Offer ${state.players[action.to].name} ${action.giveCount} ${RESOURCE_NAMES[action.give]} for ${action.wantCount} ${RESOURCE_NAMES[action.want]}`;
    case 'respond':
      return action.accept ? 'Accept trade offer' : 'Decline trade offer';
    case 'ship':
      return `Deliver: ${ORDERS[action.order].name}`;
    case 'charter':
      return `Claim charter: ${CHARTERS[action.charter].name}`;
    case 'research':
      return `Research ${RESEARCH_NAMES[action.branch]}`;
    case 'pass':
      return 'Finish turn';
  }
}

export function actorInventory(state: GameState): PlayerState {
  return state.players[actorId(state)];
}
