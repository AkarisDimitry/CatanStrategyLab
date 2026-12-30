/** Reproduce a recorded game decision and an illustrative uncertain tabletop scenario. */

import { readFileSync } from 'node:fs';
import { rankEnsemble } from '../src/ai/index.ts';
import { adviseTableEnsemble, createTableModel } from '../src/advisor/index.ts';
import { describeAction, validateState } from '../src/engine/index.ts';
import type { GameState } from '../src/engine/index.ts';
import { loadModels, writeJson } from './common.ts';

const checkpoint = process.argv[2] ?? 'public/models/checkpoints.json';
const replay = JSON.parse(readFileSync('public/examples/demo.json', 'utf8')) as {
  frames: GameState[];
};
const frameIndex = 18;
const state = replay.frames[frameIndex];
validateState(state);
const gameResult = rankEnsemble(state, loadModels(checkpoint), {
  seed: 1701 + frameIndex,
  candidateLimit: 24,
});

// A hypothetical contingent expansion illustrates disagreement between the
// scoring models, while the independent scenario variants stress its forecast.
const model = createTableModel();
model.candidates[0].successProbability = 0.5;
model.candidates[0].value = 0.2;
model.candidates[1].successProbability = 0.65;
model.riskAversion = 0.25;
const options = { forecastPairs: 2, eventSpread: 0.3, successSpread: 0.2 };
const tableResult = adviseTableEnsemble(model, options);

writeJson('public/examples/ensemble_example.json', {
  game: {
    checkpoint,
    replay: 'public/examples/demo.json',
    frameIndex,
    state,
    candidateLabels: Object.fromEntries(
      gameResult.ranking.map((row) => [row.id, describeAction(state, row.action)]),
    ),
    result: gameResult,
  },
  table: { model, options, result: tableResult },
});
console.log(
  'Game analysis:',
  gameResult.members.length,
  'models,',
  gameResult.candidateCount,
  'shared candidates.',
);
console.log(
  'Table analysis:',
  tableResult.decisionConsensus.members.length,
  'decision models,',
  tableResult.forecasts.length,
  'distinct forecasts.',
);
