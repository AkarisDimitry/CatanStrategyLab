/** Sequential, zero-sum Elo ratings for two- to six-player matches. */

import { POLICY_IDS, POLICY_LABELS } from './simulation.ts';
import type { PolicyId } from './simulation.ts';

export const INITIAL_ELO = 1500;
export const DEFAULT_ELO_K = 32;

export interface EloOptions {
  kFactor?: number;
  initialRatings?: Partial<Record<PolicyId, number>>;
}

export interface EloMatch {
  lineup: readonly PolicyId[];
  winners: readonly number[];
  scores: readonly number[];
}

export interface EloRow {
  policy: PolicyId;
  name: string;
  rating: number;
  change: number;
  games: number;
}

export interface EloSnapshot {
  match: number;
  ratings: Partial<Record<PolicyId, number>>;
}

export interface EloReport {
  initialRating: number;
  kFactor: number;
  standings: EloRow[];
  history: EloSnapshot[];
}

/** Expected pairwise score for a player facing an opponent with a given rating. */
export function expectedEloScore(rating: number, opponentRating: number): number {
  return 1 / (1 + 10 ** ((opponentRating - rating) / 400));
}

/** Honor the engine's actual winners, then compare the prestige of remaining seats. */
export function pairwiseOutcome(
  match: Pick<EloMatch, 'winners' | 'scores'>,
  seat: number,
  opponent: number,
): number {
  const won = match.winners.includes(seat);
  const opponentWon = match.winners.includes(opponent);
  if (won !== opponentWon) return won ? 1 : 0;
  if (won || match.scores[seat] === match.scores[opponent]) return 0.5;
  return match.scores[seat] > match.scores[opponent] ? 1 : 0;
}

/** A finite performance rating against a fixed 1500-rated random reference. */
export function performanceEloAgainstRandom(pairwisePoints: number, games: number): number {
  if (
    !Number.isSafeInteger(games) ||
    games < 0 ||
    !Number.isFinite(pairwisePoints) ||
    pairwisePoints < 0 ||
    pairwisePoints > games + 1e-9
  )
    throw new Error('Invalid baseline pairwise points or match count.');
  const points = Math.min(pairwisePoints, games);
  // One half-point and half-loss prior regularize perfect and zero scores.
  return INITIAL_ELO + 400 * Math.log10((points + 0.5) / (games - points + 0.5));
}

interface RatingEntry {
  initial: number;
  rating: number;
  games: number;
}

export class EloTable {
  readonly kFactor: number;
  private readonly entries: Map<PolicyId, RatingEntry>;
  private readonly history: EloSnapshot[];

  constructor(policies: readonly PolicyId[], options: EloOptions = {}) {
    if (
      policies.length < 2 ||
      new Set(policies).size !== policies.length ||
      policies.some((policy) => !POLICY_IDS.includes(policy))
    )
      throw new Error('Choose at least two distinct strategies for Elo.');
    this.kFactor = options.kFactor ?? DEFAULT_ELO_K;
    if (!Number.isFinite(this.kFactor) || this.kFactor <= 0 || this.kFactor > 128)
      throw new Error('The Elo K-factor must be greater than zero and no greater than 128.');
    const initial = options.initialRatings ?? {};
    for (const [policy, rating] of Object.entries(initial)) {
      if (!policies.includes(policy as PolicyId) || !Number.isFinite(rating))
        throw new Error('Invalid initial Elo ratings for the selected strategies.');
    }
    this.entries = new Map(
      policies.map((policy) => {
        const rating = initial[policy] ?? INITIAL_ELO;
        return [policy, { initial: rating, rating, games: 0 }];
      }),
    );
    this.history = [this.snapshot(0)];
  }

  private snapshot(match: number): EloSnapshot {
    return {
      match,
      ratings: Object.fromEntries([...this.entries].map(([policy, row]) => [policy, row.rating])),
    };
  }

  record(match: EloMatch): EloSnapshot {
    const { lineup, winners, scores } = match;
    const seats = lineup.length;
    if (
      seats < 2 ||
      seats > 6 ||
      new Set(lineup).size !== seats ||
      lineup.some((policy) => !this.entries.has(policy)) ||
      scores.length !== seats ||
      scores.some((score) => !Number.isFinite(score)) ||
      !winners.length ||
      new Set(winners).size !== winners.length ||
      winners.some((seat) => !Number.isInteger(seat) || seat < 0 || seat >= seats)
    )
      throw new Error('Invalid rated match.');

    const ratings = lineup.map((policy) => this.entries.get(policy)!.rating);
    const changes = Array<number>(seats).fill(0);
    const weight = this.kFactor / (seats - 1);
    for (let left = 0; left < seats; left++) {
      for (let right = left + 1; right < seats; right++) {
        const expected = expectedEloScore(ratings[left], ratings[right]);
        const observed = pairwiseOutcome(match, left, right);
        const change = weight * (observed - expected);
        changes[left] += change;
        changes[right] -= change;
      }
    }
    // Every comparison above uses the same pre-match ratings.
    lineup.forEach((policy, seat) => {
      const entry = this.entries.get(policy)!;
      entry.rating += changes[seat];
      entry.games++;
    });
    const snapshot = this.snapshot(this.history.length);
    this.history.push(snapshot);
    return { match: snapshot.match, ratings: { ...snapshot.ratings } };
  }

  standings(): EloRow[] {
    return [...this.entries]
      .map(([policy, entry]) => ({
        policy,
        name: POLICY_LABELS[policy],
        rating: entry.rating,
        change: entry.rating - entry.initial,
        games: entry.games,
      }))
      .sort((a, b) => b.rating - a.rating || a.name.localeCompare(b.name));
  }

  report(): EloReport {
    return {
      initialRating: INITIAL_ELO,
      kFactor: this.kFactor,
      standings: this.standings(),
      history: this.history.map((row) => ({ match: row.match, ratings: { ...row.ratings } })),
    };
  }
}

/** Rate existing archived matches without replaying or changing their results. */
export function rateMatches(
  policies: readonly PolicyId[],
  matches: readonly EloMatch[],
  options: EloOptions = {},
): EloReport {
  const table = new EloTable(policies, options);
  matches.forEach((match) => table.record(match));
  return table.report();
}
