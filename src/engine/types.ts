/** Serializable domain types for the original Archipelago strategy game. */

export const RESOURCE_NAMES = ['Fiber', 'Ore', 'Grain', 'Energy'] as const;
export const RESOURCE_IDS = [0, 1, 2, 3] as const;
export type Resource = (typeof RESOURCE_IDS)[number];
export type ResourceVector = [number, number, number, number];

export const MODULE_IDS = ['tideways', 'workshops', 'surveys', 'council', 'climate'] as const;
export type ModuleId = (typeof MODULE_IDS)[number];
export type Weather = 'breeze' | 'vein' | 'harvest' | 'flare' | 'storm' | 'drought' | 'festival';
export type ResearchBranch = 0 | 1 | 2;
export type RouteMode = 'trail' | 'ferry';

export interface GameConfig {
  players: string[];
  modules: ModuleId[];
  seed: number;
  targetScore: number;
  maxRounds: number;
}

export interface Tile {
  id: number;
  q: number;
  r: number;
  /** null represents a lagoon. Hidden land resources are revealed by surveying. */
  resource: Resource | null;
  richness: 1 | 2;
  surveyed: boolean;
}

export interface Site {
  tile: number;
  owner: number;
  level: 1 | 2 | 3;
  dock: boolean;
}

export interface Route {
  a: number;
  b: number;
  owner: number;
  mode: RouteMode;
}

export interface PlayerState {
  id: number;
  name: string;
  inventory: ResourceVector;
  shippingPrestige: number;
  charterPrestige: number;
  surveyPrestige: number;
  research: [number, number, number];
}

export interface TradeOffer {
  from: number;
  to: number;
  give: Resource;
  want: Resource;
  giveCount: number;
  wantCount: number;
}

export interface GameEvent {
  round: number;
  step: number;
  actor: number | null;
  kind: 'round' | 'harvest' | 'action' | 'trade' | 'finish';
  message: string;
}

export interface GameState {
  version: 1;
  config: GameConfig;
  radius: number;
  tiles: Tile[];
  neighbors: number[][];
  sites: Site[];
  routes: Route[];
  players: PlayerState[];
  market: ResourceVector;
  orders: number[];
  orderDeck: number[];
  orderCursor: number;
  charters: number[];
  charterDeck: number[];
  charterCursor: number;
  round: number;
  turn: number;
  actionPoints: number;
  weather: Weather;
  rng: number;
  pendingTrade: TradeOffer | null;
  status: 'playing' | 'finished';
  winners: number[];
  steps: number;
  log: GameEvent[];
}

export type Action =
  | { type: 'link' | 'ferry'; from: number; to: number }
  | { type: 'establish' | 'upgrade' | 'dock' | 'survey'; tile: number }
  | { type: 'market'; give: Resource; want: Resource }
  | { type: 'offer'; to: number; give: Resource; want: Resource; giveCount: 1 | 2; wantCount: 1 }
  | { type: 'respond'; accept: boolean }
  | { type: 'ship'; order: number }
  | { type: 'charter'; charter: number }
  | { type: 'research'; branch: ResearchBranch }
  | { type: 'pass' };

export const ACTION_TYPES = [
  'link',
  'ferry',
  'establish',
  'upgrade',
  'dock',
  'survey',
  'market',
  'offer',
  'respond',
  'ship',
  'charter',
  'research',
  'pass',
] as const;
export type ActionType = (typeof ACTION_TYPES)[number];
