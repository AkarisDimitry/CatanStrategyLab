/** Scale-independent consensus and disagreement across decision models. */

export interface ModelEvaluation {
  id: string;
  name: string;
  weight?: number;
  scores: readonly { id: string; value: number }[];
}

export interface ConsensusMember {
  id: string;
  name: string;
  weight: number;
}

export interface ModelPrediction {
  modelId: string;
  rawScore: number;
  rank: number;
  rankScore: number;
  firstChoiceShare: number;
}

export interface ConsensusAlternative {
  id: string;
  consensus: number;
  disagreement: number;
  meanRank: number;
  rankRange: [number, number];
  firstChoiceSupport: number;
  predictions: ModelPrediction[];
}

export interface ConsensusResult {
  members: ConsensusMember[];
  ranking: ConsensusAlternative[];
  leaders: string[];
  margin: number | null;
}

function tied(a: number, b: number): boolean {
  return Math.abs(a - b) <= 1e-10 * Math.max(1, Math.abs(a), Math.abs(b));
}

/**
 * Convert each complete ranking into normalized midranks. Raw scores retain
 * their original units, while consensus and spread use the common [0, 1] scale.
 * Tied first choices share that model's vote equally.
 */
export function aggregateRankings(
  alternatives: readonly string[],
  evaluations: readonly ModelEvaluation[],
): ConsensusResult {
  if (
    !alternatives.length ||
    new Set(alternatives).size !== alternatives.length ||
    alternatives.some((id) => typeof id !== 'string' || !id)
  )
    throw new Error('Consensus requires distinct alternatives.');
  if (
    !evaluations.length ||
    new Set(evaluations.map((model) => model.id)).size !== evaluations.length ||
    evaluations.some(
      (model) =>
        !model.id || !model.name || !Number.isFinite(model.weight ?? 1) || (model.weight ?? 1) <= 0,
    )
  )
    throw new Error('Choose distinct models with positive, finite weights.');

  const largestWeight = Math.max(...evaluations.map((model) => model.weight ?? 1));
  const total = evaluations.reduce((sum, model) => sum + (model.weight ?? 1) / largestWeight, 0);
  const members: ConsensusMember[] = evaluations.map((model) => ({
    id: model.id,
    name: model.name,
    weight: (model.weight ?? 1) / largestWeight / total,
  }));
  const predictions = new Map(alternatives.map((id) => [id, [] as ModelPrediction[]]));

  for (const model of evaluations) {
    const scores = new Map(model.scores.map((row) => [row.id, row.value]));
    if (
      model.scores.length !== alternatives.length ||
      scores.size !== alternatives.length ||
      alternatives.some((id) => !scores.has(id) || !Number.isFinite(scores.get(id)))
    )
      throw new Error(`${model.name} must score every alternative exactly once.`);
    const ordered = alternatives
      .map((id) => ({ id, value: scores.get(id)! }))
      .sort((a, b) => b.value - a.value);
    for (let start = 0; start < ordered.length;) {
      let end = start + 1;
      while (end < ordered.length && tied(ordered[start].value, ordered[end].value)) end++;
      const rank = (start + 1 + end) / 2;
      const rankScore = ordered.length === 1 ? 1 : (ordered.length - rank) / (ordered.length - 1);
      for (let i = start; i < end; i++)
        predictions.get(ordered[i].id)!.push({
          modelId: model.id,
          rawScore: ordered[i].value,
          rank,
          rankScore,
          firstChoiceShare: start === 0 ? 1 / (end - start) : 0,
        });
      start = end;
    }
  }

  const ranking = alternatives
    .map((id) => {
      const rows = predictions.get(id)!;
      const consensus = Math.min(
        1,
        rows.reduce((sum, row, i) => sum + members[i].weight * row.rankScore, 0),
      );
      const variance = rows.reduce(
        (sum, row, i) => sum + members[i].weight * (row.rankScore - consensus) ** 2,
        0,
      );
      return {
        id,
        consensus,
        disagreement: Math.sqrt(variance),
        meanRank: rows.reduce((sum, row, i) => sum + members[i].weight * row.rank, 0),
        rankRange: [
          Math.min(...rows.map((row) => row.rank)),
          Math.max(...rows.map((row) => row.rank)),
        ] as [number, number],
        firstChoiceSupport: Math.min(
          1,
          rows.reduce((sum, row, i) => sum + members[i].weight * row.firstChoiceShare, 0),
        ),
        predictions: rows,
      };
    })
    .sort((a, b) => {
      if (!tied(a.consensus, b.consensus)) return b.consensus - a.consensus;
      if (!tied(a.firstChoiceSupport, b.firstChoiceSupport))
        return b.firstChoiceSupport - a.firstChoiceSupport;
      return tied(a.disagreement, b.disagreement) ? 0 : a.disagreement - b.disagreement;
    });
  const leaders = ranking
    .filter((row) => tied(row.consensus, ranking[0].consensus))
    .map((row) => row.id);
  return {
    members,
    ranking,
    leaders,
    margin:
      ranking.length > 1
        ? leaders.length > 1
          ? 0
          : Math.max(0, ranking[0].consensus - ranking[1].consensus)
        : null,
  };
}
