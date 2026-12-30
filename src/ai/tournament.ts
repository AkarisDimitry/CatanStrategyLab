/** Balanced seat schedules, actual match statistics and reproducible evaluation. */

import { Rng, validateConfig } from '../engine/index.ts';
import type { ModuleId } from '../engine/index.ts';
import { POLICY_IDS, POLICY_LABELS, makePolicy, playMatch } from './simulation.ts';
import type { ModelBundle, PolicyId } from './simulation.ts';
import type { RolloutOptions } from './policies.ts';

export interface TournamentOptions {
  policies: PolicyId[];
  players: number;
  games: number;
  seed: number;
  modules: ModuleId[];
  targetScore: number;
  maxRounds: number;
  rollout?: RolloutOptions;
}
export interface MatchSummary {
  seed: number;
  lineup: PolicyId[];
  winners: number[];
  scores: number[];
  rounds: number;
  steps: number;
  elapsedMs: number;
}
export interface TournamentRow {
  policy: PolicyId;
  name: string;
  games: number;
  wins: number;
  winRate: number;
  meanScore: number;
  seatCounts: number[];
  confidenceInterval: [number, number];
}
export interface TournamentResult {
  config: TournamentOptions;
  matches: MatchSummary[];
  standings: TournamentRow[];
  elapsedMs: number;
}

export function scheduleTournament(
  ids: PolicyId[],
  seats: number,
  games: number,
  seed: number,
): PolicyId[][] {
  if (
    new Set(ids).size !== ids.length ||
    ids.some((id) => !POLICY_IDS.includes(id)) ||
    !Number.isInteger(seats) ||
    seats < 2 ||
    seats > 6 ||
    seats > ids.length ||
    !Number.isInteger(games) ||
    games < 1
  )
    throw new Error('Choose distinct strategies and a valid seat/game count.');
  const rng = new Rng(seed);
  const counts = new Map(ids.map((id) => [id, 0]));
  const occupied = new Map(ids.map((id) => [id, Array.from({ length: seats }, () => 0)]));
  const schedules: PolicyId[][] = [];
  for (let match = 0; match < games; match++) {
    const candidates = rng
      .shuffle(ids)
      .sort((a, b) => counts.get(a)! - counts.get(b)!)
      .slice(0, seats);
    const lineup: PolicyId[] = [];
    for (let seat = 0; seat < seats; seat++) {
      candidates.sort((a, b) => occupied.get(a)![seat] - occupied.get(b)![seat]);
      const id = candidates.shift()!;
      lineup.push(id);
      counts.set(id, counts.get(id)! + 1);
      occupied.get(id)![seat]++;
    }
    schedules.push(lineup);
  }
  return schedules;
}

function interval(wins: number, games: number): [number, number] {
  if (!games) return [0, 0];
  const p = wins / games,
    z = 1.96,
    base = 1 + (z * z) / games;
  const center = (p + (z * z) / (2 * games)) / base;
  const margin = (z * Math.sqrt((p * (1 - p)) / games + (z * z) / (4 * games * games))) / base;
  return [Math.max(0, center - margin), Math.min(1, center + margin)];
}

interface Tally {
  games: number;
  wins: number;
  totalScore: number;
  seatCounts: number[];
}
function createTally(options: TournamentOptions): Map<PolicyId, Tally> {
  return new Map(
    options.policies.map((id) => [
      id,
      {
        games: 0,
        wins: 0,
        totalScore: 0,
        seatCounts: Array.from({ length: options.players }, () => 0),
      },
    ]),
  );
}
function countMatch(tally: Map<PolicyId, Tally>, match: MatchSummary): void {
  match.lineup.forEach((id, seat) => {
    const row = tally.get(id)!;
    row.games++;
    row.seatCounts[seat]++;
    row.totalScore += match.scores[seat];
    if (match.winners.includes(seat)) row.wins += 1 / match.winners.length;
  });
}
function standings(tally: Map<PolicyId, Tally>): TournamentRow[] {
  return [...tally]
    .map(([policy, row]) => ({
      policy,
      name: POLICY_LABELS[policy],
      games: row.games,
      wins: row.wins,
      winRate: row.games ? row.wins / row.games : 0,
      meanScore: row.games ? row.totalScore / row.games : 0,
      seatCounts: [...row.seatCounts],
      confidenceInterval: interval(row.wins, row.games),
    }))
    .sort((a, b) => b.winRate - a.winRate || b.meanScore - a.meanScore);
}
export function summarizeTournament(
  options: TournamentOptions,
  matches: readonly MatchSummary[],
): TournamentRow[] {
  const tally = createTally(options);
  matches.forEach((match) => countMatch(tally, match));
  return standings(tally);
}

export function runTournament(
  options: TournamentOptions,
  models: ModelBundle,
  onMatch?: (
    completed: number,
    total: number,
    row: MatchSummary,
    standings: TournamentRow[],
  ) => void,
): TournamentResult {
  if (!Number.isInteger(options.games) || options.games < 1 || options.games > 10_000)
    throw new Error('Choose between 1 and 10,000 tournament matches.');
  validateConfig({
    players: Array.from({ length: options.players }, (_, i) => `Seat ${i + 1}`),
    modules: options.modules,
    seed: options.seed,
    targetScore: options.targetScore,
    maxRounds: options.maxRounds,
  });
  const schedule = scheduleTournament(
    options.policies,
    options.players,
    options.games,
    options.seed,
  );
  const rng = new Rng(options.seed ^ 0x42b7e151);
  const results: MatchSummary[] = [],
    start = performance.now(),
    tally = createTally(options);
  for (const lineup of schedule) {
    const seed = rng.integer(0x7fffffff) + 1;
    const config = {
      players: lineup.map((id) => POLICY_LABELS[id]),
      modules: [...options.modules],
      seed,
      targetScore: options.targetScore,
      maxRounds: options.maxRounds,
    };
    const policies = lineup.map((id) => makePolicy(id, models, options.rollout));
    const result = playMatch(config, policies);
    const row = {
      seed,
      lineup,
      winners: result.winners,
      scores: result.scores,
      rounds: result.rounds,
      steps: result.steps,
      elapsedMs: result.elapsedMs,
    };
    results.push(row);
    countMatch(tally, row);
    onMatch?.(results.length, options.games, row, standings(tally));
  }
  return {
    config: options,
    matches: results,
    standings: standings(tally),
    elapsedMs: performance.now() - start,
  };
}
