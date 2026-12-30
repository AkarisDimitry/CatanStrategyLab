import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  MODULE_IDS,
  Rng,
  actionCost,
  actorId,
  applyAction,
  applyLegalAction,
  createGame,
  deserializeGame,
  expectedIncome,
  legalActions,
  marketRate,
  reachableTiles,
  score,
  serializeGame,
  validateState,
  vector,
} from '../src/engine/index.ts';
import type { Action, GameState, ModuleId } from '../src/engine/index.ts';
import { HeuristicPolicy, RandomPolicy, playMatch } from '../src/ai/index.ts';

function richGame(modules: ModuleId[] = [], seed = 21): GameState {
  const state = createGame({ players: ['A', 'B'], modules, seed, targetScore: 40, maxRounds: 50 });
  state.players.forEach((player) => {
    player.inventory = vector(18, 18, 18, 18);
  });
  return state;
}
function take(
  state: GameState,
  type: Action['type'],
  predicate: (action: Action) => boolean = () => true,
): Action {
  const action = legalActions(state).find(
    (candidate) => candidate.type === type && predicate(candidate),
  );
  assert.ok(action, `Expected legal ${type}`);
  applyLegalAction(state, action, true);
  return action;
}
function turnForTest(state: GameState) {
  state.turn = 0;
  state.actionPoints = 2;
  state.players[0].inventory = vector(18, 18, 18, 18);
}

test('seeded original board and state serialization are deterministic', () => {
  const configuration = {
    players: ['A', 'B', 'C', 'D', 'E', 'F'],
    seed: 2026,
    modules: [...MODULE_IDS],
  };
  const first = createGame(configuration),
    second = createGame(configuration);
  assert.equal(serializeGame(first), serializeGame(second));
  assert.equal(first.tiles.length, 61);
  assert.deepEqual(deserializeGame(serializeGame(first)), first);
  assert.equal(first.sites.length, 6);
  validateState(first);
});

test('base rules, action costs and immutable public transitions', () => {
  const state = richGame();
  const original = serializeGame(state);
  assert.ok(state.tiles.every((tile) => tile.resource !== null && tile.surveyed));
  assert.ok(
    legalActions(state).every(
      (action) => !['ferry', 'dock', 'survey', 'charter', 'research'].includes(action.type),
    ),
  );
  const link = legalActions(state).find((action) => action.type === 'link');
  assert.ok(link && link.type === 'link');
  const next = applyAction(state, link);
  assert.equal(serializeGame(state), original);
  assert.equal(next.routes.length, 1);
  assert.ok(reachableTiles(next, 0).has(link.to));
  assert.equal(next.players[0].inventory[0], 17);
  const build = legalActions(next).find(
    (action) => action.type === 'establish' && action.tile === link.to,
  );
  assert.ok(build);
  const developed = applyAction(next, build);
  assert.equal(developed.sites.length, 3);
  assert.equal(score(developed, 0), 2);
  assert.equal(developed.turn, 1);
  validateState(developed);
  assert.throws(() => applyAction(state, { type: 'upgrade', tile: 999 }), /unavailable/);
});

test('variable market prices and accepted peer exchanges conserve transferred resources', () => {
  const state = richGame();
  state.players[0].inventory = vector(12, 4, 4, 3);
  state.players[1].inventory = vector(3, 6, 5, 4);
  state.market = vector(8, 2, 8, 8);
  const rate = marketRate(state, 0, 0, 1);
  assert.equal(rate, 3);
  take(state, 'market', (a) => a.type === 'market' && a.give === 0 && a.want === 1);
  assert.deepEqual(state.players[0].inventory, [9, 5, 4, 3]);
  assert.equal(state.market[1], 1);
  const beforeA = [...state.players[0].inventory],
    beforeB = [...state.players[1].inventory];
  take(
    state,
    'offer',
    (a) => a.type === 'offer' && a.to === 1 && a.give === 0 && a.want === 2 && a.giveCount === 1,
  );
  assert.equal(actorId(state), 1);
  assert.equal(state.actionPoints, 0);
  take(state, 'respond', (a) => a.type === 'respond' && a.accept);
  assert.equal(state.pendingTrade, null);
  assert.equal(state.turn, 1);
  assert.equal(state.players[0].inventory[0], beforeA[0] - 1);
  assert.equal(state.players[0].inventory[2], beforeA[2] + 1);
  assert.ok(state.players[1].inventory[0] >= beforeB[0] + 1); // arrival harvest may add more
  validateState(state);
});

test('Tideways permits docks and ferry edges; storms close new ferry construction', () => {
  const state = richGame(['tideways', 'climate']);
  const tile = state.tiles.find(
    (region) =>
      region.resource !== null &&
      state.neighbors[region.id].some((id) => state.tiles[id].resource === null) &&
      !state.sites.some((site) => site.tile === region.id),
  );
  assert.ok(tile);
  state.sites.push({ tile: tile.id, owner: 0, level: 1, dock: false });
  state.weather = 'breeze';
  take(state, 'dock', (a) => a.type === 'dock' && a.tile === tile.id);
  assert.ok(state.sites.find((site) => site.tile === tile.id)!.dock);
  state.weather = 'storm';
  assert.ok(!legalActions(state).some((a) => a.type === 'ferry'));
  state.weather = 'breeze';
  const ferry = take(state, 'ferry');
  assert.ok(ferry.type === 'ferry');
  assert.equal(state.routes[0].mode, 'ferry');
  validateState(state);
});

test('Frontier Surveys exposes a concealed, connected region before development', () => {
  const state = richGame(['surveys']);
  const home = state.sites[0].tile;
  const destination = state.neighbors[home].find(
    (id) => !state.sites.some((site) => site.tile === id),
  )!;
  state.tiles[destination].surveyed = false;
  take(state, 'link', (a) => a.type === 'link' && a.to === destination);
  assert.ok(!legalActions(state).some((a) => a.type === 'establish' && a.tile === destination));
  take(state, 'survey', (a) => a.type === 'survey' && a.tile === destination);
  assert.equal(state.players[0].surveyPrestige, 1);
  assert.equal(state.tiles[destination].surveyed, true);
  turnForTest(state);
  take(state, 'establish', (a) => a.type === 'establish' && a.tile === destination);
  validateState(state);
});

test('Workshop research changes prices, and Council claims rotate a qualified objective', () => {
  const state = richGame(['workshops', 'council']);
  const baseRate = marketRate(state, 0, 0, 1);
  take(state, 'research', (a) => a.type === 'research' && a.branch === 1);
  assert.equal(state.players[0].research[1], 1);
  assert.equal(marketRate(state, 0, 0, 1), Math.max(1, baseRate - 1));
  for (let i = 0; i < 3; i++) {
    turnForTest(state);
    take(state, 'link');
  }
  state.charters = [0, 1];
  turnForTest(state);
  take(state, 'charter', (a) => a.type === 'charter' && a.charter === 0);
  assert.equal(state.players[0].charterPrestige, 3);
  assert.ok(!state.charters.includes(0));
  validateState(state);
});

test('climate affects harvest, victory and the round limit both finish', () => {
  const state = richGame(['climate']);
  state.tiles[state.sites[0].tile].resource = 2;
  state.weather = 'harvest';
  const normal = expectedIncome(state, 0)[2];
  state.weather = 'drought';
  assert.ok(expectedIncome(state, 0)[2] < normal);
  state.config = { ...state.config, targetScore: 5 };
  state.players[0].shippingPrestige = 3;
  take(state, 'ship');
  assert.equal(state.status, 'finished');
  assert.deepEqual(state.winners, [0]);
  assert.deepEqual(legalActions(state), []);
  const finite = createGame({ players: ['A', 'B'], maxRounds: 2, targetScore: 40 });
  for (let i = 0; i < 4; i++) take(finite, 'pass');
  assert.equal(finite.status, 'finished');
  validateState(finite);
});

test('all 32 module combinations support complete, valid seeded matches', () => {
  for (let mask = 0; mask < 32; mask++) {
    const modules = MODULE_IDS.filter((_, index) => (mask & (1 << index)) !== 0);
    const seed = 1000 + mask;
    const result = playMatch(
      { players: ['A', 'B', 'C'], seed, modules, targetScore: 12, maxRounds: 12 },
      [new HeuristicPolicy(), new HeuristicPolicy('builder'), new RandomPolicy()],
      {
        onDecision: (state, action) => {
          validateState(state);
          assert.ok(
            legalActions(state).some(
              (candidate) => JSON.stringify(candidate) === JSON.stringify(action),
            ),
          );
        },
      },
    );
    validateState(result.state);
    assert.ok(result.winners.length > 0);
    assert.equal(result.state.status, 'finished');
  }
});

test('all supported group sizes finish an all-module session', () => {
  for (const seats of [2, 3, 4, 5, 6]) {
    const config = {
      players: Array.from({ length: seats }, (_, i) => `Seat ${i + 1}`),
      seed: 4000 + seats,
      modules: [...MODULE_IDS],
      targetScore: 12,
      maxRounds: 12,
    };
    const result = playMatch(
      config,
      config.players.map(() => new HeuristicPolicy()),
    );
    assert.equal(result.scores.length, seats);
    assert.ok(result.winners.length > 0);
    validateState(result.state);
  }
});

test('invalid imported data and configuration fail explicitly', () => {
  assert.throws(() => createGame({ players: ['one'] }), /two to six/);
  const state = createGame();
  state.players[0].inventory[0] = -4;
  assert.throws(() => deserializeGame(JSON.stringify(state)), /inventory/);
  const clean = createGame();
  const action = legalActions(clean).find((a) => a.type === 'link')!;
  assert.ok(actionCost(clean, action)[0] >= 0);
  const rng = new Rng(123);
  assert.equal(rng.fork().state !== 0, true);
});
