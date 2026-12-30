/** Save an actual all-module match for replay and gallery generation. */

import { MODULE_IDS } from '../src/engine/index.ts';
import type { GameState } from '../src/engine/index.ts';
import { makePolicy, playMatch } from '../src/ai/index.ts';
import { adviseTable, createTableModel } from '../src/advisor/index.ts';
import { loadModels, writeJson } from './common.ts';

const checkpoint = process.argv[2] ?? 'public/models/checkpoints.json';
const models = loadModels(checkpoint);
const lineup = ['builder', 'merchant', 'balanced', 'hybrid'] as const;
const snapshots: GameState[] = [];
const result = playMatch(
  {
    players: ['Mira', 'Sol', 'Ivo', 'Nara'],
    modules: [...MODULE_IDS],
    seed: 1701,
    targetScore: 15,
    maxRounds: 35,
  },
  lineup.map((id) => makePolicy(id, models)),
  { record: true, onState: (state) => snapshots.push(state) },
);
const frames = snapshots.filter(
  (_, index) =>
    index % Math.max(1, Math.ceil(snapshots.length / 80)) === 0 || index === snapshots.length - 1,
);
writeJson(
  'public/examples/demo.json',
  {
    lineup,
    seed: result.seed,
    winners: result.winners,
    scores: result.scores,
    rounds: result.rounds,
    steps: result.steps,
    frames,
    log: result.state.log,
  },
  true,
);
const table = createTableModel();
writeJson('public/examples/advisor_example.json', { model: table, result: adviseTable(table) });
console.log(
  'Recorded',
  frames.length,
  'actual states from',
  result.steps,
  'decisions;',
  result.scores,
  'winner',
  result.winners,
);
