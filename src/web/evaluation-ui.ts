/** Shared league and benchmark presentation for the learning and rankings views. */

import { INITIAL_ELO, POLICY_IDS, POLICY_LABELS } from '../ai/index.ts';
import type { EloSnapshot, PolicyId, RandomBenchmarkRow, TournamentRow } from '../ai/index.ts';
import { drawProgressChart } from './charts.ts';
import { escapeHtml as e, number, pct } from './dom.ts';

export const RATED_LEAGUE_STORAGE = 'archipelago.rated-league.v1';

export const POLICY_COLORS: Record<PolicyId, string> = {
  random: '#99acc2',
  balanced: '#a4e3cb',
  builder: '#b9dfe9',
  merchant: '#f1ce9a',
  search: '#a9c1ff',
  mc: '#c7b5ef',
  neural: '#f4b6d3',
  hybrid: '#c9e4a8',
};

export function signed(value: number, digits = 0): string {
  return `${value > 0 ? '+' : ''}${number(value, digits)}`;
}

export function leagueStandings(rows: TournamentRow[]): string {
  if (!rows.length) return '<div class="empty">Run a tournament to establish Elo ratings.</div>';
  const sorted = [...rows].sort((a, b) => b.elo - a.elo || b.winRate - a.winRate);
  return `<div class="standings">${sorted.map((row, index) => `<article class="standing rated-standing"><div><strong><i class="rating-dot" style="--rating-color:${POLICY_COLORS[row.policy]}"></i>${index + 1}. ${e(row.name)}</strong><span class="rating-number">${number(row.elo, 0)} <small>Elo ${signed(row.eloChange)}</small></span></div><div class="standing-bar"><i style="width:${row.winRate * 100}%;background:${POLICY_COLORS[row.policy]}"></i></div><small>${pct(row.winRate, 1)} wins · ${row.games} games · mean prestige ${number(row.meanScore, 1)} · 95% interval ${pct(row.confidenceInterval[0], 1)}–${pct(row.confidenceInterval[1], 1)}</small><small>Seats ${row.seatCounts.join(' / ')}</small></article>`).join('')}</div>`;
}

export function baselineStandings(rows: RandomBenchmarkRow[]): string {
  if (!rows.length)
    return '<div class="empty">Run a benchmark to measure each strategy against random opponents.</div>';
  const sorted = [...rows].sort((a, b) => b.winRate - a.winRate || b.eloVsRandom - a.eloVsRandom);
  return `<div class="standings benchmark-standings">${sorted.map((row) => `<article class="standing"><div><strong><i class="rating-dot" style="--rating-color:${POLICY_COLORS[row.policy]}"></i>${e(row.name)}</strong><strong>${row.games ? pct(row.winRate, 1) : '—'}</strong></div><div class="standing-bar"><i style="width:${row.winRate * 100}%;background:${POLICY_COLORS[row.policy]}"></i></div><small>${row.games} games · ${row.wins} wins / ${row.sharedWins} shared / ${row.losses} losses · 95% interval ${pct(row.confidenceInterval[0], 1)}–${pct(row.confidenceInterval[1], 1)}</small><small>Random-reference Elo ${number(row.eloVsRandom, 0)} · pairwise score ${pct(row.pairwiseRate, 1)} · ${signed(row.winRateLift * 100, 1)} pp vs control</small><small>Mean prestige ${number(row.meanScore, 1)} vs ${number(row.meanOpponentScore, 1)} · focal seats ${row.seatCounts.join(' / ')}</small></article>`).join('')}</div>`;
}

export function ratingHistoryMarkup(id: string, policies: readonly PolicyId[]): string {
  return `<canvas id="${id}" class="learning-chart elo-chart" aria-label="Elo rating history by completed match"></canvas><div class="rating-legend">${policies.map((policy) => `<span><i class="rating-dot" style="--rating-color:${POLICY_COLORS[policy]}"></i>${e(POLICY_LABELS[policy])}</span>`).join('')}</div>`;
}

export function drawEloHistory(canvas: HTMLCanvasElement, history: readonly EloSnapshot[]): void {
  if (!history.length) return;
  const policies = POLICY_IDS.filter((policy) => history[0].ratings[policy] !== undefined);
  let min = INITIAL_ELO,
    max = INITIAL_ELO;
  const series = policies.map((policy) => ({
    name: POLICY_LABELS[policy],
    color: POLICY_COLORS[policy],
    values: history.map((snapshot) => {
      const rating = snapshot.ratings[policy];
      if (rating === undefined) return null;
      min = Math.min(min, rating);
      max = Math.max(max, rating);
      return rating;
    }),
  }));
  drawProgressChart(canvas, series, {
    range: [Math.floor(min / 100) * 100 - 50, Math.ceil(max / 100) * 100 + 50],
    xValues: history.map((snapshot) => snapshot.match),
    formatY: (value) => String(Math.round(value)),
    showLegend: false,
  });
}
