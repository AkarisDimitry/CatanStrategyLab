/** Evaluate interchangeable models on independently seeded, seat-balanced matches. */

import { parseArgs } from 'node:util';
import { readFileSync } from 'node:fs';
import { continueElo, DEFAULT_ELO_K, runTournament } from '../src/ai/index.ts';
import type { ArchivedTournament, TournamentOptions } from '../src/ai/index.ts';
import { decimal, integer, loadModels, parseModules, parsePolicies, writeJson } from './common.ts';

const { values } = parseArgs({
  options: {
    games: { type: 'string' },
    players: { type: 'string' },
    seed: { type: 'string' },
    target: { type: 'string' },
    rounds: { type: 'string' },
    modules: { type: 'string' },
    policies: { type: 'string' },
    samples: { type: 'string' },
    horizon: { type: 'string' },
    candidates: { type: 'string' },
    'elo-k': { type: 'string' },
    'elo-from': { type: 'string' },
    models: { type: 'string' },
    output: { type: 'string' },
    help: { type: 'boolean' },
  },
});
if (values.help) {
  console.log(
    'npm run tournament -- --games 80 --players 3 --modules all --policies random,balanced,builder,merchant,search,mc,neural,hybrid --models public/models/checkpoints.json --seed 2027 --elo-k 32 [--elo-from previous-tournament.json]',
  );
  process.exit(0);
}
const options: TournamentOptions = {
  games: integer(values.games, 60),
  players: integer(values.players, 3),
  seed: integer(values.seed, 2027),
  targetScore: integer(values.target, 15),
  maxRounds: integer(values.rounds, 35),
  modules: parseModules(values.modules),
  policies: parsePolicies(values.policies, [
    'random',
    'balanced',
    'builder',
    'merchant',
    'mc',
    'neural',
    'hybrid',
  ]),
  rollout: {
    samples: integer(values.samples, 18),
    horizon: integer(values.horizon, 12),
    candidateLimit: integer(values.candidates, 6),
  },
};
if (values['elo-k'] !== undefined)
  options.elo = { kFactor: decimal(values['elo-k'], DEFAULT_ELO_K) };
if (values['elo-from'])
  options.elo = continueElo(
    JSON.parse(readFileSync(values['elo-from'], 'utf8')) as ArchivedTournament,
    options,
  );
const result = runTournament(
  options,
  loadModels(values.models ?? 'public/models/checkpoints.json'),
  (completed, total) => {
    if (completed % Math.max(10, Math.ceil(total / 20)) === 0 || completed === total)
      console.log(`Completed ${completed}/${total} matches.`);
  },
);
writeJson(values.output ?? 'public/examples/tournament.json', result);
console.table(
  [...result.standings]
    .sort((a, b) => b.elo - a.elo)
    .map((row) => ({
      strategy: row.name,
      Elo: row.elo.toFixed(1),
      change: row.eloChange.toFixed(1),
      matches: row.games,
      wins: row.wins.toFixed(1),
      winRate: `${(row.winRate * 100).toFixed(1)}%`,
      meanPrestige: row.meanScore.toFixed(2),
      seats: row.seatCounts.join('/'),
    })),
);
