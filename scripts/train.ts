/** Command-line self-play or tournament training; writes reusable model checkpoints. */

import { parseArgs } from 'node:util';
import { DEFAULT_TRAINING, exportModels, trainModels } from '../src/ai/index.ts';
import type { TrainingOptions } from '../src/ai/index.ts';
import { decimal, integer, loadModels, parseModules, parsePolicies, writeJson } from './common.ts';

const { values } = parseArgs({
  options: {
    episodes: { type: 'string' },
    seed: { type: 'string' },
    players: { type: 'string' },
    target: { type: 'string' },
    rounds: { type: 'string' },
    modules: { type: 'string' },
    fixed: { type: 'boolean' },
    mode: { type: 'string' },
    learner: { type: 'string' },
    opponents: { type: 'string' },
    epsilon: { type: 'string' },
    gamma: { type: 'string' },
    lr: { type: 'string' },
    epochs: { type: 'string' },
    resume: { type: 'string' },
    output: { type: 'string' },
    history: { type: 'string' },
    help: { type: 'boolean' },
  },
});
if (values.help) {
  console.log(
    'npm run train -- --episodes 150 --mode self-play|tournament --learner both|mc|neural --modules all|base|tideways,council --fixed --players 3 --seed 42 --resume path --output public/models/checkpoints.json --history public/models/training_history.json',
  );
  process.exit(0);
}
const config: TrainingOptions = {
  ...DEFAULT_TRAINING,
  episodes: integer(values.episodes, DEFAULT_TRAINING.episodes),
  seed: integer(values.seed, DEFAULT_TRAINING.seed),
  players: integer(values.players, DEFAULT_TRAINING.players),
  targetScore: integer(values.target, DEFAULT_TRAINING.targetScore),
  maxRounds: integer(values.rounds, DEFAULT_TRAINING.maxRounds),
  modules: parseModules(values.modules),
  varyModules: !values.fixed,
  mode: (values.mode ?? DEFAULT_TRAINING.mode) as TrainingOptions['mode'],
  learner: (values.learner ?? DEFAULT_TRAINING.learner) as TrainingOptions['learner'],
  opponents: parsePolicies(values.opponents, DEFAULT_TRAINING.opponents),
  epsilon: decimal(values.epsilon, DEFAULT_TRAINING.epsilon),
  gamma: decimal(values.gamma, DEFAULT_TRAINING.gamma),
  learningRate: decimal(values.lr, DEFAULT_TRAINING.learningRate),
  neuralEpochs: integer(values.epochs, DEFAULT_TRAINING.neuralEpochs),
};
const result = trainModels(config, loadModels(values.resume, config.seed), (progress) => {
  if (progress.episode === 1 || progress.episode % 10 === 0 || progress.episode === progress.total)
    console.log(
      `Episode ${progress.episode}/${progress.total} | score ${progress.meanLearnerScore.toFixed(2)} | MC states ${progress.tableSize} | MSE ${progress.loss?.toFixed(4) ?? 'pending'} | modules ${progress.modules.join(',') || 'base'}`,
    );
});
writeJson(values.output ?? 'public/models/checkpoints.json', exportModels(result.models), true);
writeJson(values.history ?? 'public/models/training_history.json', {
  config: result.config,
  history: result.history,
  finalLoss: result.finalLoss,
  totalExperiences: result.totalExperiences,
  elapsedMs: result.elapsedMs,
});
console.log(
  `Trained on ${result.totalExperiences} actual decisions in ${(result.elapsedMs / 1000).toFixed(2)} seconds. Model checkpoints saved.`,
);
