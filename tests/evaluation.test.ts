import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  continueElo,
  createModels,
  EloTable,
  expectedEloScore,
  pairwiseOutcome,
  performanceEloAgainstRandom,
  rateMatches,
  restoreTournament,
  runRandomBenchmark,
  runTournament,
} from '../src/ai/index.ts';
import type { EloMatch, RandomBenchmarkOptions, TournamentOptions } from '../src/ai/index.ts';

test('equal-rated duel follows standard Elo and a resumed rating uses its previous value', () => {
  const match: EloMatch = { lineup: ['balanced', 'random'], winners: [0], scores: [15, 3] };
  const table = new EloTable(['balanced', 'random']);
  assert.equal(expectedEloScore(1500, 1500), 0.5);
  assert.equal(expectedEloScore(1900, 1500), 10 / 11);
  assert.deepEqual(table.record(match).ratings, { balanced: 1516, random: 1484 });
  const report = table.report();
  assert.equal(report.history.length, 2);
  assert.deepEqual(report.history[0].ratings, { balanced: 1500, random: 1500 });
  const resumed = new EloTable(['balanced', 'random'], {
    initialRatings: report.history[1].ratings,
  });
  const next = resumed.record(match).ratings;
  assert.ok(next.balanced! > 1516 && next.balanced! < 1532);
  assert.ok(Math.abs(next.balanced! + next.random! - 3000) < 1e-9);
});

test('multiplayer Elo averages pairwise updates, respects ties and uses simultaneous ratings', () => {
  const match: EloMatch = {
    lineup: ['balanced', 'builder', 'random'],
    winners: [0],
    scores: [12, 9, 9],
  };
  const first = rateMatches(['balanced', 'builder', 'random'], [match]);
  const reordered = rateMatches(
    ['balanced', 'builder', 'random'],
    [{ lineup: ['random', 'balanced', 'builder'], winners: [1], scores: [9, 12, 9] }],
  );
  assert.deepEqual(first.standings, reordered.standings);
  assert.deepEqual(first.history[1].ratings, { balanced: 1516, builder: 1492, random: 1492 });
  assert.equal(pairwiseOutcome(match, 1, 2), 0.5);
  assert.equal(pairwiseOutcome({ winners: [0], scores: [12, 12] }, 0, 1), 1);
  assert.equal(pairwiseOutcome({ winners: [0, 1], scores: [12, 12] }, 0, 1), 0.5);
  assert.equal(
    first.standings.reduce((sum, row) => sum + row.change, 0),
    0,
  );
});

test('random-referenced performance rating remains finite at perfect, neutral and zero scores', () => {
  assert.equal(performanceEloAgainstRandom(0, 0), 1500);
  assert.equal(performanceEloAgainstRandom(50, 100), 1500);
  const strongest = performanceEloAgainstRandom(100, 100);
  const weakest = performanceEloAgainstRandom(0, 100);
  assert.ok(Number.isFinite(strongest) && strongest > 1500);
  assert.ok(Number.isFinite(weakest) && weakest < 1500);
  assert.ok(Math.abs(strongest + weakest - 3000) < 1e-9);
  assert.throws(() => performanceEloAgainstRandom(101, 100));
  assert.throws(() => new EloTable(['random', 'random']));
  assert.throws(() => new EloTable(['balanced', 'random'], { kFactor: 0 }));
});

test('rated tournament archives replay deterministically and can continue on a new seed', () => {
  const options: TournamentOptions = {
    policies: ['random', 'balanced', 'builder'],
    players: 3,
    games: 8,
    seed: 701,
    modules: ['council'],
    targetScore: 10,
    maxRounds: 8,
    elo: { kFactor: 24 },
  };
  const models = createModels(11);
  const first = runTournament(options, models);
  assert.deepEqual(first.elo, rateMatches(options.policies, first.matches, options.elo));
  const restored = restoreTournament({
    config: first.config,
    matches: first.matches,
    elapsedMs: first.elapsedMs,
  });
  assert.deepEqual(first, restored);
  const nextOptions = { ...options, seed: 702 };
  const second = runTournament({ ...nextOptions, elo: continueElo(first, nextOptions) }, models);
  assert.deepEqual(second.elo.history[0].ratings, first.elo.history.at(-1)!.ratings);
  assert.throws(() => continueElo(first, options), /new evaluation seed/);
  assert.throws(() => continueElo(first, { ...nextOptions, modules: [] }), /same policies/);
});

test('random benchmark evaluates identical seed/seat pairs, including the random control', () => {
  const options: RandomBenchmarkOptions = {
    policies: ['balanced', 'mc'],
    players: 3,
    gamesPerSeat: 4,
    seed: 721,
    modules: ['tideways', 'surveys'],
    targetScore: 10,
    maxRounds: 8,
  };
  const models = createModels(11);
  const first = runRandomBenchmark(options, models);
  const second = runRandomBenchmark(options, models);
  assert.equal(first.matches.length, 36);
  assert.deepEqual(first.config.policies, ['random', 'balanced', 'mc']);
  assert.deepEqual(first.standings, second.standings);
  assert.deepEqual(
    first.matches.map(({ elapsedMs, ...row }) => row),
    second.matches.map(({ elapsedMs, ...row }) => row),
  );
  const controls = first.matches.filter((match) => match.policy === 'random');
  assert.equal(new Set(controls.map((match) => match.seed)).size, 12);
  for (const row of first.standings) {
    const matches = first.matches.filter((match) => match.policy === row.policy);
    assert.deepEqual(row.seatCounts, [4, 4, 4]);
    assert.equal(row.games, row.wins + row.sharedWins + row.losses);
    assert.deepEqual(
      matches.map((match) => [match.seed, match.focalSeat]),
      controls.map((match) => [match.seed, match.focalSeat]),
    );
    assert.ok(
      matches.every((match) =>
        match.lineup.every((id, seat) => id === (seat === match.focalSeat ? row.policy : 'random')),
      ),
    );
    assert.ok(Number.isFinite(row.eloVsRandom));
  }
  const control = first.standings.find((row) => row.policy === 'random')!;
  assert.equal(control.winRateLift, 0);
  assert.deepEqual(control.liftInterval, [0, 0]);
  assert.throws(() => runRandomBenchmark({ ...options, players: 2.5 }, models));
  assert.throws(() => runRandomBenchmark({ ...options, gamesPerSeat: 10001 }, models));
});
