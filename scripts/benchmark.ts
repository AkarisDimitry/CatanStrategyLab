/** Paired, seat-balanced comparisons against uniformly random legal decisions. */

import { parseArgs } from 'node:util';
import { POLICY_IDS, runRandomBenchmark } from '../src/ai/index.ts';
import { integer, loadModels, parseModules, parsePolicies, writeJson } from './common.ts';

const { values } = parseArgs({
  options: {
    'games-per-seat': { type: 'string' },
    players: { type: 'string' },
    seed: { type: 'string' },
    target: { type: 'string' },
    rounds: { type: 'string' },
    modules: { type: 'string' },
    policies: { type: 'string' },
    samples: { type: 'string' },
    horizon: { type: 'string' },
    candidates: { type: 'string' },
    models: { type: 'string' },
    output: { type: 'string' },
    help: { type: 'boolean' },
  },
});
if (values.help) {
  console.log(
    'npm run benchmark -- --games-per-seat 100 --players 3 --modules all --seed 4202 --samples 12 --horizon 10 --candidates 5 --output public/examples/benchmark.json',
  );
  process.exit(0);
}

const result = runRandomBenchmark(
  {
    gamesPerSeat: integer(values['games-per-seat'], 30),
    players: integer(values.players, 3),
    seed: integer(values.seed, 4201),
    targetScore: integer(values.target, 15),
    maxRounds: integer(values.rounds, 35),
    modules: parseModules(values.modules),
    policies: parsePolicies(values.policies, [...POLICY_IDS]),
    rollout: {
      samples: integer(values.samples, 12),
      horizon: integer(values.horizon, 10),
      candidateLimit: integer(values.candidates, 5),
    },
  },
  loadModels(values.models ?? 'public/models/checkpoints.json'),
  (completed, total) => {
    if (completed % Math.max(10, Math.ceil(total / 20)) === 0 || completed === total)
      console.log(`Completed ${completed}/${total} matches against random policies.`);
  },
);
writeJson(values.output ?? 'public/examples/benchmark.json', result);
console.table(
  result.standings.map((row) => ({
    strategy: row.name,
    matches: row.games,
    wins: row.wins,
    ties: row.sharedWins,
    losses: row.losses,
    winRate: `${(row.winRate * 100).toFixed(1)}%`,
    lift: `${(row.winRateLift * 100).toFixed(1)} pp`,
    pairwise: `${(row.pairwiseRate * 100).toFixed(1)}%`,
    randomElo: row.eloVsRandom.toFixed(1),
  })),
);
