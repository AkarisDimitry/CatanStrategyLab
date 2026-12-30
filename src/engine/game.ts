/** Authoritative game transitions, legal actions, board setup and state validation. */

import { Rng, nextRandom } from './random.ts';
import {
  ACTION_POINTS,
  BASE_WEATHER,
  CHARTERS,
  CLIMATE_WEATHER,
  INVENTORY_LIMIT,
  ORDERS,
  WEATHER_NAMES,
  actionCost,
  actionKey,
  actorId,
  add,
  canPay,
  charterEligible,
  describeAction,
  expectedIncome,
  formatResources,
  hasModule,
  isCoastal,
  marketRate,
  score,
  single,
  siteAt,
  subtract,
  totalResources,
  vector,
} from './rules.ts';
import { MODULE_IDS, RESOURCE_IDS } from './types.ts';
import type {
  Action,
  GameConfig,
  GameEvent,
  GameState,
  ModuleId,
  ResearchBranch,
  ResourceVector,
  Tile,
} from './types.ts';

const DIRECTIONS = [
  [1, 0],
  [1, -1],
  [0, -1],
  [-1, 0],
  [-1, 1],
  [0, 1],
] as const;

export const DEFAULT_CONFIG: GameConfig = {
  players: ['You', 'Mira', 'Soren'],
  modules: [],
  seed: 42,
  targetScore: 15,
  maxRounds: 45,
};

export function validateConfig(config: GameConfig): void {
  if (
    !Array.isArray(config.players) ||
    config.players.length < 2 ||
    config.players.length > 6 ||
    config.players.some((name) => typeof name !== 'string' || !name.trim() || name.length > 32)
  ) {
    throw new Error('Choose two to six players with names of at most 32 characters.');
  }
  if (
    !Array.isArray(config.modules) ||
    new Set(config.modules).size !== config.modules.length ||
    config.modules.some((module) => !MODULE_IDS.includes(module))
  )
    throw new Error('Unknown or duplicate module.');
  if (!Number.isSafeInteger(config.seed)) throw new Error('Seed must be an integer.');
  if (!Number.isInteger(config.targetScore) || config.targetScore < 5 || config.targetScore > 40)
    throw new Error('Target prestige must be between 5 and 40.');
  if (!Number.isInteger(config.maxRounds) || config.maxRounds < 2 || config.maxRounds > 100)
    throw new Error('Round limit must be between 2 and 100.');
}

function tileIndex(q: number, r: number): string {
  return `${q},${r}`;
}

export function boardNeighbors(tiles: readonly Tile[]): number[][] {
  const index = new Map(tiles.map((tile) => [tileIndex(tile.q, tile.r), tile.id]));
  return tiles.map((tile) =>
    DIRECTIONS.flatMap(([dq, dr]) => {
      const neighbor = index.get(tileIndex(tile.q + dq, tile.r + dr));
      return neighbor === undefined ? [] : [neighbor];
    }),
  );
}

function buildBoard(
  config: GameConfig,
  radius: number,
  rng: Rng,
): { tiles: Tile[]; homes: number[] } {
  const corners = [
    [radius, 0],
    [0, radius],
    [-radius, radius],
    [-radius, 0],
    [0, -radius],
    [radius, -radius],
  ];
  const offset = rng.integer(corners.length);
  const homesCoordinates = config.players.map(
    (_, index) => corners[(offset + Math.floor((index * 6) / config.players.length)) % 6],
  );
  const homeKeys = new Set(homesCoordinates.map(([q, r]) => tileIndex(q, r)));
  const tiles: Tile[] = [];
  // Two original chains of lagoons produce navigable channels in the Tideways module.
  const lagoon = (q: number, r: number) =>
    (q === 0 && Math.abs(r) <= radius - 1) ||
    (r === -1 && (q === -1 || q === 1)) ||
    (q === 2 && r === -2) ||
    (q === -2 && r === 2);
  for (let q = -radius; q <= radius; q++) {
    for (let r = -radius; r <= radius; r++) {
      if (Math.max(Math.abs(q), Math.abs(r), Math.abs(q + r)) > radius) continue;
      const home = homeKeys.has(tileIndex(q, r));
      const water = config.modules.includes('tideways') && lagoon(q, r) && !home;
      tiles.push({
        id: tiles.length,
        q,
        r,
        resource: water ? null : rng.pick(RESOURCE_IDS),
        richness: rng.next() < 0.35 ? 2 : 1,
        surveyed: water || home || !config.modules.includes('surveys') || rng.next() >= 0.42,
      });
    }
  }
  const homes = homesCoordinates.map(
    ([q, r]) => tiles.find((tile) => tile.q === q && tile.r === r)!.id,
  );
  const resourceOffset = rng.integer(RESOURCE_IDS.length);
  homes.forEach((tile, index) => {
    tiles[tile].resource = RESOURCE_IDS[(resourceOffset + index) % RESOURCE_IDS.length];
    tiles[tile].richness = 2;
    tiles[tile].surveyed = true;
  });
  return { tiles, homes };
}

function drawWeather(state: GameState): GameState['weather'] {
  const events = hasModule(state, 'climate') ? CLIMATE_WEATHER : BASE_WEATHER;
  const [seed, value] = nextRandom(state.rng);
  state.rng = seed;
  return events[Math.floor(value * events.length)];
}

function event(
  state: GameState,
  kind: GameEvent['kind'],
  actor: number | null,
  message: string,
  record: boolean,
): void {
  if (record) state.log.push({ round: state.round, step: state.steps, actor, kind, message });
}

function harvest(state: GameState, record: boolean): void {
  const player = state.players[state.turn];
  const income = expectedIncome(state, state.turn);
  add(player.inventory, income);
  event(
    state,
    'harvest',
    state.turn,
    `${player.name} harvested ${formatResources(income)}.`,
    record,
  );
}

export function createGame(options: Partial<GameConfig> = {}): GameState {
  const config: GameConfig = {
    ...DEFAULT_CONFIG,
    ...options,
    players: [...(options.players ?? DEFAULT_CONFIG.players)],
    modules: [...(options.modules ?? DEFAULT_CONFIG.modules)],
  };
  validateConfig(config);
  const rng = new Rng(config.seed);
  const radius = config.players.length > 4 ? 4 : 3;
  const { tiles, homes } = buildBoard(config, radius, rng);
  const orderDeck = rng.shuffle(ORDERS.map((_, i) => i));
  const charterDeck = rng.shuffle(CHARTERS.map((_, i) => i));
  const state: GameState = {
    version: 1,
    config,
    radius,
    tiles,
    neighbors: boardNeighbors(tiles),
    sites: homes.map((tile, owner) => ({ tile, owner, level: 1, dock: false })),
    routes: [],
    players: config.players.map((name, id) => ({
      id,
      name,
      inventory: vector(3, 3, 3, 3),
      shippingPrestige: 0,
      charterPrestige: 0,
      surveyPrestige: 0,
      research: [0, 0, 0],
    })),
    market: vector(8, 8, 8, 8),
    orders: orderDeck.slice(0, 3),
    orderDeck,
    orderCursor: 3,
    charters: config.modules.includes('council') ? charterDeck.slice(0, 2) : [],
    charterDeck,
    charterCursor: 2,
    round: 1,
    turn: 0,
    actionPoints: ACTION_POINTS,
    weather: 'breeze',
    rng: rng.state,
    pendingTrade: null,
    status: 'playing',
    winners: [],
    steps: 0,
    log: [],
  };
  state.weather = drawWeather(state);
  event(state, 'round', null, `Round 1 · ${WEATHER_NAMES[state.weather]}.`, true);
  harvest(state, true);
  return state;
}

/** Return the continuous region network accessible from a player's depots. */
export function reachableTiles(state: GameState, player: number): Set<number> {
  const occupied = new Map(state.sites.map((site) => [site.tile, site.owner]));
  const adjacency = new Map<number, number[]>();
  for (const route of state.routes) {
    if (route.owner !== player) continue;
    if (!adjacency.has(route.a)) adjacency.set(route.a, []);
    if (!adjacency.has(route.b)) adjacency.set(route.b, []);
    adjacency.get(route.a)!.push(route.b);
    adjacency.get(route.b)!.push(route.a);
  }
  const queue = state.sites.filter((site) => site.owner === player).map((site) => site.tile);
  const reached = new Set(queue);
  for (let index = 0; index < queue.length; index++) {
    for (const neighbor of adjacency.get(queue[index]) ?? []) {
      const owner = occupied.get(neighbor);
      if (reached.has(neighbor) || (owner !== undefined && owner !== player)) continue;
      reached.add(neighbor);
      queue.push(neighbor);
    }
  }
  return reached;
}

function edgeKey(a: number, b: number): string {
  return `${Math.min(a, b)}:${Math.max(a, b)}`;
}

/** Enumerate legal decisions for the active actor, including trade responses. */
export function legalActions(state: GameState): Action[] {
  if (state.status === 'finished') return [];
  const actor = actorId(state);
  const player = state.players[actor];
  if (state.pendingTrade) {
    const offer = state.pendingTrade;
    const proposer = state.players[offer.from];
    const legal =
      proposer.inventory[offer.give] >= offer.giveCount &&
      player.inventory[offer.want] >= offer.wantCount;
    return legal
      ? [
          { type: 'respond', accept: true },
          { type: 'respond', accept: false },
        ]
      : [{ type: 'respond', accept: false }];
  }
  const actions: Action[] = [];
  const addIfAffordable = (action: Action) => {
    if (canPay(player.inventory, actionCost(state, action, actor))) actions.push(action);
  };
  const owned = state.sites.filter((site) => site.owner === actor);
  const occupied = new Map(state.sites.map((site) => [site.tile, site]));
  const reached = reachableTiles(state, actor);
  const edges = new Set(state.routes.map((route) => edgeKey(route.a, route.b)));
  const canSail =
    hasModule(state, 'tideways') && owned.some((site) => site.dock) && state.weather !== 'storm';
  const generated = new Set<string>();
  for (const from of reached) {
    const tile = state.tiles[from];
    if (tile.resource !== null && !occupied.has(from)) {
      if (tile.surveyed) addIfAffordable({ type: 'establish', tile: from });
      else if (hasModule(state, 'surveys')) addIfAffordable({ type: 'survey', tile: from });
    }
    for (const to of state.neighbors[from]) {
      const other = occupied.get(to);
      if (other && other.owner !== actor) continue;
      const key = edgeKey(from, to);
      if (edges.has(key) || generated.has(key)) continue;
      const crossesWater = tile.resource === null || state.tiles[to].resource === null;
      if (crossesWater && !canSail) continue;
      generated.add(key);
      addIfAffordable({ type: crossesWater ? 'ferry' : 'link', from, to });
    }
  }
  for (const site of owned) {
    if (site.level < 3) addIfAffordable({ type: 'upgrade', tile: site.tile });
    if (hasModule(state, 'tideways') && !site.dock && isCoastal(state, site.tile))
      addIfAffordable({ type: 'dock', tile: site.tile });
  }
  for (const give of RESOURCE_IDS) {
    for (const want of RESOURCE_IDS) {
      if (give === want || state.market[want] <= 0 || player.inventory[want] >= INVENTORY_LIMIT)
        continue;
      addIfAffordable({ type: 'market', give, want });
    }
  }
  for (const partner of state.players) {
    if (partner.id === actor) continue;
    for (const give of RESOURCE_IDS) {
      for (const want of RESOURCE_IDS) {
        if (
          give === want ||
          !partner.inventory[want] ||
          partner.inventory[give] >= INVENTORY_LIMIT ||
          player.inventory[want] >= INVENTORY_LIMIT
        )
          continue;
        if (player.inventory[give] >= 1)
          actions.push({ type: 'offer', to: partner.id, give, want, giveCount: 1, wantCount: 1 });
        if (player.inventory[give] >= 2 && partner.inventory[give] <= INVENTORY_LIMIT - 2)
          actions.push({ type: 'offer', to: partner.id, give, want, giveCount: 2, wantCount: 1 });
      }
    }
  }
  for (const order of state.orders) addIfAffordable({ type: 'ship', order });
  if (hasModule(state, 'workshops')) {
    for (const branch of [0, 1, 2] as const satisfies readonly ResearchBranch[]) {
      if (player.research[branch] < 2) addIfAffordable({ type: 'research', branch });
    }
  }
  if (hasModule(state, 'council')) {
    for (const charter of state.charters) {
      if (charterEligible(state, actor, CHARTERS[charter]))
        addIfAffordable({ type: 'charter', charter });
    }
  }
  actions.push({ type: 'pass' });
  return actions;
}

export function cloneState(state: GameState, record = true): GameState {
  return {
    ...state,
    tiles: state.tiles.map((tile) => ({ ...tile })),
    sites: state.sites.map((site) => ({ ...site })),
    routes: state.routes.map((route) => ({ ...route })),
    players: state.players.map((player) => ({
      ...player,
      inventory: [...player.inventory],
      research: [...player.research],
    })),
    market: [...state.market],
    orders: [...state.orders],
    charters: [...state.charters],
    pendingTrade: state.pendingTrade ? { ...state.pendingTrade } : null,
    winners: [...state.winners],
    log: record ? [...state.log] : [],
  };
}

function replaceCard(active: number[], claimed: number, deck: number[], cursor: number): number {
  const index = active.indexOf(claimed);
  for (let attempt = 0; attempt < deck.length; attempt++) {
    const candidate = deck[cursor % deck.length];
    cursor++;
    if (candidate !== claimed && !active.includes(candidate)) {
      active[index] = candidate;
      return cursor;
    }
  }
  throw new Error('No replacement card is available');
}

function finishGame(state: GameState, winners: number[], record: boolean): void {
  state.status = 'finished';
  state.winners = winners;
  event(
    state,
    'finish',
    null,
    `${winners.map((id) => state.players[id].name).join(' and ')} won the expedition.`,
    record,
  );
}

function advanceRoundOrTurn(state: GameState, record: boolean): void {
  if (state.actionPoints > 0 || state.pendingTrade || state.status === 'finished') return;
  state.turn = (state.turn + 1) % state.players.length;
  if (state.turn === 0) {
    if (state.round === state.config.maxRounds) {
      const prestige = Math.max(...state.players.map((p) => score(state, p.id)));
      const leading = state.players.filter((p) => score(state, p.id) === prestige);
      const reserve = Math.max(...leading.map((p) => totalResources(p.inventory)));
      finishGame(
        state,
        leading.filter((p) => totalResources(p.inventory) === reserve).map((p) => p.id),
        record,
      );
      return;
    }
    state.round++;
    state.weather = drawWeather(state);
    for (const resource of RESOURCE_IDS)
      state.market[resource] = Math.min(14, state.market[resource] + 1);
    event(state, 'round', null, `Round ${state.round} · ${WEATHER_NAMES[state.weather]}.`, record);
  }
  state.actionPoints = ACTION_POINTS;
  harvest(state, record);
}

/** Mutate a state using an action selected from legalActions. Internal simulation fast path. */
export function applyLegalAction(state: GameState, action: Action, record = false): void {
  const actor = actorId(state);
  const player = state.players[actor];
  state.steps++;
  const message = describeAction(state, action);
  if (action.type === 'respond') {
    const offer = state.pendingTrade!;
    const source = state.players[offer.from];
    if (action.accept) {
      subtract(source.inventory, single(offer.give, offer.giveCount));
      subtract(player.inventory, single(offer.want, offer.wantCount));
      add(source.inventory, single(offer.want, offer.wantCount));
      add(player.inventory, single(offer.give, offer.giveCount));
    }
    state.pendingTrade = null;
    event(state, 'trade', actor, `${player.name}: ${message}.`, record);
    advanceRoundOrTurn(state, record);
    return;
  }
  if (action.type === 'pass') {
    state.actionPoints = 0;
  } else {
    state.actionPoints--;
    if (action.type !== 'offer') subtract(player.inventory, actionCost(state, action, actor));
    switch (action.type) {
      case 'link':
      case 'ferry':
        state.routes.push({
          a: Math.min(action.from, action.to),
          b: Math.max(action.from, action.to),
          owner: actor,
          mode: action.type === 'link' ? 'trail' : 'ferry',
        });
        break;
      case 'establish':
        state.sites.push({ tile: action.tile, level: 1, owner: actor, dock: false });
        break;
      case 'upgrade': {
        const site = siteAt(state, action.tile)!;
        site.level = (site.level + 1) as 2 | 3;
        break;
      }
      case 'dock':
        siteAt(state, action.tile)!.dock = true;
        break;
      case 'survey':
        state.tiles[action.tile].surveyed = true;
        player.surveyPrestige++;
        break;
      case 'market': {
        // The pre-action rate derives only from market stocks and technology.
        const rate = marketRate(state, actor, action.give, action.want);
        state.market[action.give] = Math.min(20, state.market[action.give] + rate);
        state.market[action.want]--;
        add(player.inventory, single(action.want, 1));
        break;
      }
      case 'offer':
        state.pendingTrade = {
          from: actor,
          to: action.to,
          give: action.give,
          want: action.want,
          giveCount: action.giveCount,
          wantCount: action.wantCount,
        };
        break;
      case 'ship':
        player.shippingPrestige += ORDERS[action.order].prestige;
        state.orderCursor = replaceCard(
          state.orders,
          action.order,
          state.orderDeck,
          state.orderCursor,
        );
        break;
      case 'charter':
        player.charterPrestige += CHARTERS[action.charter].prestige;
        state.charterCursor = replaceCard(
          state.charters,
          action.charter,
          state.charterDeck,
          state.charterCursor,
        );
        break;
      case 'research':
        player.research[action.branch]++;
        break;
    }
  }
  event(
    state,
    action.type === 'offer' ? 'trade' : 'action',
    actor,
    `${player.name}: ${message}.`,
    record,
  );
  if (score(state, actor) >= state.config.targetScore) finishGame(state, [actor], record);
  advanceRoundOrTurn(state, record);
}

/** Validate and apply one action without modifying the supplied game state. */
export function applyAction(state: GameState, action: Action): GameState {
  const key = actionKey(action);
  const legal = legalActions(state).find((candidate) => actionKey(candidate) === key);
  if (!legal) throw new Error('That action is unavailable in the current game state.');
  const next = cloneState(state);
  applyLegalAction(next, legal, true);
  return next;
}

/** Resample concealed land when performing information-limited rollouts. */
export function determinizeHidden(state: GameState, rng: Rng): void {
  for (const tile of state.tiles) {
    if (tile.resource !== null && !tile.surveyed) {
      tile.resource = rng.pick(RESOURCE_IDS);
      tile.richness = rng.next() < 0.35 ? 2 : 1;
    }
  }
  state.rng = rng.fork().state;
}

function assertVector(value: ResourceVector, limit: number): void {
  if (
    !Array.isArray(value) ||
    value.length !== 4 ||
    value.some((n) => !Number.isInteger(n) || n < 0 || n > limit)
  )
    throw new Error('Invalid resource inventory.');
}

/** Check serializable state invariants before accepting an imported save. */
export function validateState(state: GameState): void {
  if (!state || state.version !== 1) throw new Error('Unsupported game state version.');
  validateConfig(state.config);
  if (
    !Array.isArray(state.tiles) ||
    state.tiles.length !== 1 + 3 * state.radius * (state.radius + 1) ||
    ![3, 4].includes(state.radius)
  )
    throw new Error('Invalid board dimensions.');
  const coordinates = new Set<string>();
  for (const [id, tile] of state.tiles.entries()) {
    if (
      !tile ||
      tile.id !== id ||
      !Number.isInteger(tile.q) ||
      !Number.isInteger(tile.r) ||
      Math.max(Math.abs(tile.q), Math.abs(tile.r), Math.abs(tile.q + tile.r)) > state.radius ||
      coordinates.has(tileIndex(tile.q, tile.r)) ||
      (tile.resource !== null && !RESOURCE_IDS.includes(tile.resource)) ||
      (tile.resource === null && !hasModule(state, 'tideways')) ||
      (!tile.surveyed && (!hasModule(state, 'surveys') || tile.resource === null)) ||
      ![1, 2].includes(tile.richness) ||
      typeof tile.surveyed !== 'boolean'
    )
      throw new Error('Invalid tile record.');
    coordinates.add(tileIndex(tile.q, tile.r));
  }
  const expectedNeighbors = boardNeighbors(state.tiles);
  if (JSON.stringify(state.neighbors) !== JSON.stringify(expectedNeighbors))
    throw new Error('Invalid board topology.');
  if (!Array.isArray(state.players) || state.players.length !== state.config.players.length)
    throw new Error('Invalid player count.');
  for (const [id, player] of state.players.entries()) {
    if (
      player.id !== id ||
      player.name !== state.config.players[id] ||
      !Array.isArray(player.research) ||
      player.research.length !== 3 ||
      player.research.some((n) => !Number.isInteger(n) || n < 0 || n > 2) ||
      (!hasModule(state, 'workshops') && player.research.some((n) => n !== 0)) ||
      (!hasModule(state, 'council') && player.charterPrestige !== 0) ||
      (!hasModule(state, 'surveys') && player.surveyPrestige !== 0) ||
      [player.shippingPrestige, player.charterPrestige, player.surveyPrestige].some(
        (n) => !Number.isInteger(n) || n < 0,
      )
    )
      throw new Error('Invalid player record.');
    assertVector(player.inventory, INVENTORY_LIMIT);
  }
  const siteIds = new Set<number>();
  if (!Array.isArray(state.sites) || !Array.isArray(state.routes))
    throw new Error('Invalid network.');
  for (const site of state.sites) {
    if (
      !state.tiles[site.tile] ||
      state.tiles[site.tile].resource === null ||
      !state.tiles[site.tile].surveyed ||
      !state.players[site.owner] ||
      siteIds.has(site.tile) ||
      ![1, 2, 3].includes(site.level) ||
      typeof site.dock !== 'boolean' ||
      (site.dock && (!hasModule(state, 'tideways') || !isCoastal(state, site.tile)))
    )
      throw new Error('Invalid depot.');
    siteIds.add(site.tile);
  }
  const edges = new Set<string>();
  for (const route of state.routes) {
    const key = edgeKey(route.a, route.b);
    if (
      !state.tiles[route.a] ||
      !state.tiles[route.b] ||
      route.a >= route.b ||
      !state.neighbors[route.a].includes(route.b) ||
      !state.players[route.owner] ||
      edges.has(key) ||
      !['trail', 'ferry'].includes(route.mode)
    )
      throw new Error('Invalid network link.');
    const water = state.tiles[route.a].resource === null || state.tiles[route.b].resource === null;
    if ((route.mode === 'ferry') !== water || (water && !hasModule(state, 'tideways')))
      throw new Error('Invalid route mode.');
    edges.add(key);
  }
  assertVector(state.market, 20);
  if (
    !Number.isInteger(state.round) ||
    state.round < 1 ||
    state.round > state.config.maxRounds ||
    !Number.isInteger(state.turn) ||
    !state.players[state.turn] ||
    !Number.isInteger(state.actionPoints) ||
    state.actionPoints < 0 ||
    state.actionPoints > ACTION_POINTS ||
    !Number.isInteger(state.rng) ||
    state.rng <= 0 ||
    !Number.isInteger(state.steps) ||
    state.steps < 0 ||
    !CLIMATE_WEATHER.includes(state.weather) ||
    !['playing', 'finished'].includes(state.status)
  )
    throw new Error('Invalid turn state.');
  if (!hasModule(state, 'climate') && !BASE_WEATHER.includes(state.weather))
    throw new Error('Invalid weather for the enabled modules.');
  const cardDeckValid = (deck: number[], count: number) =>
    Array.isArray(deck) &&
    deck.length === count &&
    new Set(deck).size === count &&
    deck.every((id) => Number.isInteger(id) && id >= 0 && id < count);
  if (
    !cardDeckValid(state.orderDeck, ORDERS.length) ||
    !cardDeckValid(state.charterDeck, CHARTERS.length) ||
    !Array.isArray(state.orders) ||
    state.orders.length !== 3 ||
    new Set(state.orders).size !== 3 ||
    state.orders.some((id) => !ORDERS[id]) ||
    !Array.isArray(state.charters) ||
    state.charters.length !== (hasModule(state, 'council') ? 2 : 0) ||
    new Set(state.charters).size !== state.charters.length ||
    state.charters.some((id) => !CHARTERS[id]) ||
    !Number.isInteger(state.orderCursor) ||
    state.orderCursor < 0 ||
    !Number.isInteger(state.charterCursor) ||
    state.charterCursor < 0
  )
    throw new Error('Invalid public orders.');
  if (
    !Array.isArray(state.winners) ||
    (state.status === 'finished' && !state.winners.length) ||
    (state.status === 'playing' && state.winners.length) ||
    new Set(state.winners).size !== state.winners.length ||
    state.winners.some((id) => !state.players[id]) ||
    !Array.isArray(state.log)
  )
    throw new Error('Invalid game outcome.');
  if (state.pendingTrade) {
    const trade = state.pendingTrade;
    if (
      state.status !== 'playing' ||
      trade.from !== state.turn ||
      !state.players[trade.to] ||
      trade.from === trade.to ||
      trade.give === trade.want ||
      !RESOURCE_IDS.includes(trade.give) ||
      !RESOURCE_IDS.includes(trade.want) ||
      ![1, 2].includes(trade.giveCount) ||
      trade.wantCount !== 1
    )
      throw new Error('Invalid pending trade.');
  } else if (state.status === 'playing' && state.actionPoints === 0)
    throw new Error('An active turn must have an action point.');
}

export function serializeGame(state: GameState): string {
  return JSON.stringify(state);
}

export function deserializeGame(json: string): GameState {
  const state = JSON.parse(json) as GameState;
  validateState(state);
  return state;
}

/** Human-readable rules and enabled module ids are exposed through the configuration. */
export function enabledModules(state: GameState): readonly ModuleId[] {
  return state.config.modules;
}
