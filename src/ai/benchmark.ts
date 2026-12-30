/** Controlled evaluation of each focal policy against random legal actions. */

import { Rng, validateConfig } from '../engine/index.ts';
import { pairwiseOutcome, performanceEloAgainstRandom } from './elo.ts';
import { POLICY_IDS, POLICY_LABELS, makePolicy, playMatch } from './simulation.ts';
import type { ModelBundle, PolicyId } from './simulation.ts';
import { wilsonInterval } from './tournament.ts';
import type { MatchSummary, TournamentOptions } from './tournament.ts';

export type RandomBenchmarkOptions = Omit<TournamentOptions, 'games' | 'elo'> & {
  gamesPerSeat: number;
};

export interface RandomBenchmarkMatch extends MatchSummary {
  policy: PolicyId;
  focalSeat: number;
}

export interface RandomBenchmarkRow {
  policy: PolicyId;
  name: string;
  games: number;
  wins: number;
  sharedWins: number;
  losses: number;
  winShare: number;
  winRate: number;
  confidenceInterval: [number, number];
  meanScore: number;
  meanOpponentScore: number;
  pairwiseRate: number;
  eloVsRandom: number;
  winRateLift: number;
  liftInterval: [number, number] | null;
  seatCounts: number[];
}

export interface RandomBenchmarkResult {
  config: RandomBenchmarkOptions;
  matches: RandomBenchmarkMatch[];
  standings: RandomBenchmarkRow[];
  elapsedMs: number;
}

interface Tally {
  games: number;
  wins: number;
  sharedWins: number;
  winShare: number;
  focalScore: number;
  opponentScore: number;
  pairwisePoints: number;
  liftSum: number;
  liftSquares: number;
  seatCounts: number[];
}

function countMatch(row: Tally, match: RandomBenchmarkMatch, controlShare: number): void {
  const { focalSeat, lineup, winners, scores } = match;
  const winShare = winners.includes(focalSeat) ? 1 / winners.length : 0;
  const focalScore = scores[focalSeat];
  let opponentScore = 0;
  let pairwisePoints = 0;
  for (let seat = 0; seat < lineup.length; seat++) {
    if (seat === focalSeat) continue;
    opponentScore += scores[seat];
    pairwisePoints += pairwiseOutcome(match, focalSeat, seat);
  }
  const lift = winShare - controlShare;
  row.games++;
  row.wins += Number(winShare === 1);
  row.sharedWins += Number(winShare > 0 && winShare < 1);
  row.winShare += winShare;
  row.focalScore += focalScore;
  row.opponentScore += opponentScore / (lineup.length - 1);
  row.pairwisePoints += pairwisePoints / (lineup.length - 1);
  row.liftSum += lift;
  row.liftSquares += lift * lift;
  row.seatCounts[focalSeat]++;
}

function liftInterval(row: Tally): [number, number] | null {
  if (row.games < 2) return null;
  const mean = row.liftSum / row.games;
  const variance = Math.max(0, (row.liftSquares - row.games * mean * mean) / (row.games - 1));
  const margin = 1.96 * Math.sqrt(variance / row.games);
  return [Math.max(-1, mean - margin), Math.min(1, mean + margin)];
}

function standings(tally: Map<PolicyId, Tally>): RandomBenchmarkRow[] {
  return [...tally]
    .map(([policy, row]) => {
      const divisor = Math.max(1, row.games);
      return {
        policy,
        name: POLICY_LABELS[policy],
        games: row.games,
        wins: row.wins,
        sharedWins: row.sharedWins,
        losses: row.games - row.wins - row.sharedWins,
        winShare: row.winShare,
        winRate: row.winShare / divisor,
        confidenceInterval: wilsonInterval(row.winShare, row.games),
        meanScore: row.focalScore / divisor,
        meanOpponentScore: row.opponentScore / divisor,
        pairwiseRate: row.pairwisePoints / divisor,
        eloVsRandom: performanceEloAgainstRandom(row.pairwisePoints, row.games),
        winRateLift: row.liftSum / divisor,
        liftInterval: liftInterval(row),
        seatCounts: [...row.seatCounts],
      };
    })
    .sort((a, b) => b.eloVsRandom - a.eloVsRandom || b.winRate - a.winRate);
}

/**
 * Evaluate each selected strategy as the only nonrandom focal seat. Rotate the
 * focal seat exactly once per block, with a distinct seed per seat. Every
 * strategy, including the all-random control, sees the same seed/seat pairs.
 */
export function runRandomBenchmark(
  options: RandomBenchmarkOptions,
  models: ModelBundle,
  onMatch?: (
    completed: number,
    total: number,
    match: RandomBenchmarkMatch,
    rows: RandomBenchmarkRow[],
  ) => void,
): RandomBenchmarkResult {
  if (!Number.isInteger(options.players) || options.players < 2 || options.players > 6)
    throw new Error('Choose between two and six seats for the benchmark.');
  if (
    !options.policies.length ||
    new Set(options.policies).size !== options.policies.length ||
    options.policies.some((policy) => !POLICY_IDS.includes(policy))
  )
    throw new Error('Choose distinct strategies for the random benchmark.');
  const policies: PolicyId[] = ['random', ...options.policies.filter((id) => id !== 'random')];
  const config = { ...options, policies };
  if (
    config.rollout &&
    [config.rollout.samples, config.rollout.horizon, config.rollout.candidateLimit].some(
      (value) => !Number.isSafeInteger(value) || value < 1,
    )
  )
    throw new Error('Search evaluation parameters must be positive integers.');
  const total = config.gamesPerSeat * config.players * policies.length;
  if (
    !Number.isInteger(config.gamesPerSeat) ||
    config.gamesPerSeat < 1 ||
    !Number.isSafeInteger(total) ||
    total > 10_000
  )
    throw new Error('Choose a positive number of games per seat and at most 10,000 total matches.');
  validateConfig({
    players: Array.from({ length: config.players }, (_, seat) => `Seat ${seat + 1}`),
    modules: config.modules,
    seed: config.seed,
    targetScore: config.targetScore,
    maxRounds: config.maxRounds,
  });
  const rng = new Rng(config.seed ^ 0x3b70a1d9);
  const tally = new Map<PolicyId, Tally>(
    policies.map((policy) => [
      policy,
      {
        games: 0,
        wins: 0,
        sharedWins: 0,
        winShare: 0,
        focalScore: 0,
        opponentScore: 0,
        pairwisePoints: 0,
        liftSum: 0,
        liftSquares: 0,
        seatCounts: Array<number>(config.players).fill(0),
      },
    ]),
  );
  const matches: RandomBenchmarkMatch[] = [];
  const start = performance.now();
  for (let block = 0; block < config.gamesPerSeat; block++) {
    for (let focalSeat = 0; focalSeat < config.players; focalSeat++) {
      rng.next();
      const seed = rng.state;
      let controlShare = 0;
      for (const policy of policies) {
        const lineup = Array<PolicyId>(config.players).fill('random');
        lineup[focalSeat] = policy;
        const result = playMatch(
          {
            players: lineup.map((id) => POLICY_LABELS[id]),
            modules: config.modules,
            seed,
            targetScore: config.targetScore,
            maxRounds: config.maxRounds,
          },
          lineup.map((id) => makePolicy(id, models, config.rollout)),
        );
        const match: RandomBenchmarkMatch = {
          policy,
          focalSeat,
          seed,
          lineup,
          winners: result.winners,
          scores: result.scores,
          rounds: result.rounds,
          steps: result.steps,
          elapsedMs: result.elapsedMs,
        };
        if (policy === 'random')
          controlShare = match.winners.includes(focalSeat) ? 1 / match.winners.length : 0;
        matches.push(match);
        countMatch(tally.get(policy)!, match, controlShare);
        onMatch?.(matches.length, total, match, standings(tally));
      }
    }
  }
  return { config, matches, standings: standings(tally), elapsedMs: performance.now() - start };
}
