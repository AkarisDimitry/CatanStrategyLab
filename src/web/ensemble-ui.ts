/** Shared presentation for consensus ranks, model votes and disagreement. */

import type { ConsensusAlternative, ConsensusResult, ModelPrediction } from '../ai/consensus.ts';
import { escapeHtml as e, number, pct } from './dom.ts';

function rank(value: number): string {
  return number(value, Number.isInteger(value) ? 0 : 1);
}

export function consensusIndicators(result: ConsensusResult): string {
  const top = result.ranking[0];
  return `<div class="ensemble-metrics"><div><small>Consensus rank score</small><strong>${pct(top.consensus, 1)}</strong></div><div><small>First-choice votes</small><strong>${pct(top.firstChoiceSupport, 1)}</strong></div><div><small>Rank disagreement</small><strong>${number(top.disagreement * 100, 1)} pp</strong></div><div><small>Lead over next choice</small><strong>${result.margin === null ? 'Only choice' : result.leaders.length > 1 ? `${result.leaders.length} tied` : `${number(result.margin * 100, 1)} pp`}</strong></div></div>`;
}

export function leaderNames(result: ConsensusResult, describe: (id: string) => string): string {
  return (
    result.leaders.slice(0, 3).map(describe).join(' · ') +
    (result.leaders.length > 3 ? ` · ${result.leaders.length - 3} more` : '')
  );
}

export function consensusRow(row: ConsensusAlternative): string {
  return `<div class="ensemble-rank-bar"><i style="width:${Math.min(100, row.consensus * 100)}%"></i></div><small>Consensus ${pct(row.consensus, 1)} · first-choice votes ${pct(row.firstChoiceSupport, 1)} · ranks ${rank(row.rankRange[0])}–${rank(row.rankRange[1])} · SD ${number(row.disagreement * 100, 1)} pp</small>`;
}

export function modelBreakdown(
  result: ConsensusResult,
  describe: (id: string) => string,
  title = 'Individual model votes and ranks',
): string {
  const visible = new Set(result.ranking.slice(0, 6).map((row) => row.id));
  const votes = result.members
    .map((member) => {
      const favorites = result.ranking.filter((row) =>
        row.predictions.some(
          (prediction) => prediction.modelId === member.id && prediction.firstChoiceShare > 0,
        ),
      );
      // Keep an example of every member's preferred move in the matrix.
      if (favorites.length) visible.add(favorites[0].id);
      return `<div class="ensemble-vote"><small>${e(member.name)}</small><strong>${e(describe(favorites[0].id))}${favorites.length > 1 ? ` · ${favorites.length} tied` : ''}</strong></div>`;
    })
    .join('');
  const rows = result.ranking.filter((row) => visible.has(row.id));
  return `<details class="ensemble-details"><summary>${e(title)}</summary><div class="ensemble-votes">${votes}</div><div class="table-scroll ensemble-table-scroll"><table class="ensemble-matrix" aria-label="Model ranks and original scores for the same alternatives"><thead><tr><th scope="col">Alternative</th>${result.members.map((member) => `<th scope="col">${e(member.name)}<small>${pct(member.weight, 0)} weight</small></th>`).join('')}</tr></thead><tbody>${rows
    .map(
      (row) =>
        `<tr><th scope="row">${e(describe(row.id))}</th>${row.predictions
          .map((prediction) => {
            const details = prediction as ModelPrediction & {
              visits?: number;
              samplingError?: number;
            };
            return `<td style="background:rgba(166,227,200,${(0.04 + 0.24 * prediction.rankScore).toFixed(3)})"><strong>#${rank(prediction.rank)}</strong><small>${number(prediction.rawScore, 3)}${details.samplingError !== undefined ? ` ± ${number(details.samplingError, 3)} SE` : ''}${details.visits !== undefined ? `<br>${details.visits} rollouts` : ''}</small></td>`;
          })
          .join('')}</tr>`,
    )
    .join(
      '',
    )}</tbody></table></div><p class="muted compact">Rank 1 is best. Raw scores retain each model's units, while the ensemble averages normalized ranks. Tied first choices share the model's vote.</p></details>`;
}
