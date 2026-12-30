/** Episodic Monte Carlo learning, replay-based neural fitting, and league practice. */

import { MODULE_IDS, Rng, validateConfig } from '../engine/index.ts';
import type { ModuleId } from '../engine/index.ts';
import { decisionContext, encodeAction, gameUtility, measureAction } from './features.ts';
import { FEATURE_VERSION, MonteCarloLearningPolicy, NeuralPolicy, valueKey } from './models.ts';
import type { TrainingSample, ValueKey } from './models.ts';
import { POLICY_IDS, createModels, makePolicy, playMatch } from './simulation.ts';
import type { ModelBundle, PolicyId } from './simulation.ts';
import type { Policy } from './policies.ts';

export interface TrainingOptions {
  episodes: number;
  seed: number;
  players: number;
  targetScore: number;
  maxRounds: number;
  modules: ModuleId[];
  varyModules: boolean;
  mode: 'self-play' | 'tournament';
  learner: 'mc' | 'neural' | 'both';
  opponents: PolicyId[];
  epsilon: number;
  gamma: number;
  learningRate: number;
  neuralEpochs: number;
}

export const DEFAULT_TRAINING: TrainingOptions = {
  episodes: 80,
  seed: 100,
  players: 3,
  targetScore: 15,
  maxRounds: 35,
  modules: [],
  varyModules: true,
  mode: 'self-play',
  learner: 'both',
  opponents: ['balanced', 'builder', 'merchant', 'random'],
  epsilon: 0.16,
  gamma: 0.996,
  learningRate: 0.003,
  neuralEpochs: 4,
};

export interface TrainingProgress {
  episode: number;
  total: number;
  learnerSeat: number | null;
  learnerWin: number | null;
  meanLearnerScore: number;
  meanReturn: number;
  rounds: number;
  replaySize: number;
  tableSize: number;
  loss: number | null;
  modules: ModuleId[];
}
export interface TrainingResult {
  config: TrainingOptions;
  models: ModelBundle;
  history: TrainingProgress[];
  finalLoss: number | null;
  totalExperiences: number;
  elapsedMs: number;
}
interface Experience {
  actor: number;
  step: number;
  key: ValueKey;
  features: number[];
}

function validateOptions(options: TrainingOptions): void {
  validateConfig({
    players: Array.from({ length: options.players }, (_, i) => `Seat ${i + 1}`),
    modules: options.modules,
    seed: options.seed,
    targetScore: options.targetScore,
    maxRounds: options.maxRounds,
  });
  if (
    !Number.isInteger(options.episodes) ||
    options.episodes < 1 ||
    options.episodes > 10_000 ||
    !['self-play', 'tournament'].includes(options.mode) ||
    !['mc', 'neural', 'both'].includes(options.learner) ||
    !Number.isFinite(options.epsilon) ||
    options.epsilon < 0 ||
    options.epsilon > 1 ||
    !Number.isFinite(options.gamma) ||
    options.gamma <= 0 ||
    options.gamma > 1 ||
    !Number.isFinite(options.learningRate) ||
    options.learningRate <= 0 ||
    options.learningRate > 0.1 ||
    !Number.isInteger(options.neuralEpochs) ||
    options.neuralEpochs < 1 ||
    options.neuralEpochs > 30 ||
    (options.mode === 'tournament' &&
      (!options.opponents.length || options.opponents.some((id) => !POLICY_IDS.includes(id))))
  )
    throw new Error('Invalid training configuration.');
}

function learner(id: 'mc' | 'neural', models: ModelBundle, epsilon: number): Policy {
  return id === 'mc'
    ? new MonteCarloLearningPolicy(models.mc, epsilon)
    : new NeuralPolicy(models.neural, epsilon, 12);
}

/** Learn from actual final match outcomes, not from fabricated or static policy labels. */
export function trainModels(
  options: TrainingOptions,
  models = createModels(options.seed),
  onEpisode?: (progress: TrainingProgress) => void,
): TrainingResult {
  validateOptions(options);
  const rng = new Rng(options.seed);
  const history: TrainingProgress[] = [],
    replay: TrainingSample[] = [];
  const trainedModules = new Set<ModuleId>(),
    start = performance.now();
  let totalExperiences = 0,
    loss: number | null = null;
  const fitNeural = options.learner !== 'mc',
    fitMC = options.learner !== 'neural';
  for (let episode = 0; episode < options.episodes; episode++) {
    const modules = options.varyModules
      ? MODULE_IDS.filter((module) => options.modules.includes(module) || rng.next() < 0.35)
      : [...options.modules];
    modules.forEach((module) => trainedModules.add(module));
    const seed = rng.integer(0x7fffffff) + 1;
    const epsilon = options.epsilon * (0.35 + 0.65 * (1 - episode / options.episodes));
    const designated = options.mode === 'tournament' ? episode % options.players : null;
    const controllers: Policy[] = Array.from({ length: options.players }, (_, seat) => {
      if (designated !== null && seat !== designated)
        return makePolicy(rng.pick(options.opponents), models, {
          samples: 12,
          horizon: 8,
          candidateLimit: 5,
        });
      const id =
        options.learner === 'both'
          ? (episode + seat) % 2 === 0
            ? 'mc'
            : 'neural'
          : options.learner;
      return learner(id, models, epsilon);
    });
    const config = {
      players: controllers.map((policy, i) => `${policy.name.slice(0, 22)} ${i + 1}`),
      modules,
      seed,
      targetScore: options.targetScore,
      maxRounds: options.maxRounds,
    };
    const experiences: Experience[] = [];
    const result = playMatch(config, controllers, {
      onDecision: (state, action, actor) => {
        if (designated !== null && actor !== designated) return;
        const context = decisionContext(state),
          metrics = measureAction(state, action, context);
        experiences.push({
          actor,
          step: state.steps,
          key: valueKey(state, action, context, metrics),
          features: fitNeural ? encodeAction(state, action, context, metrics) : [],
        });
      },
    });
    for (const experience of experiences) {
      const reward = gameUtility(result.state, experience.actor);
      const target =
        reward * options.gamma ** ((result.steps - experience.step - 1) / options.players);
      if (fitMC) models.mc.update(experience.key, target);
      if (fitNeural) replay.push({ features: experience.features, target });
    }
    totalExperiences += experiences.length;
    if (replay.length > 20_000) replay.splice(0, replay.length - 20_000);
    for (const model of [fitMC ? models.mc : null, fitNeural ? models.neural : null]) {
      if (model)
        model.metadata = {
          episodes: model.metadata.episodes + 1,
          seed: options.seed,
          mode: options.mode,
          modules: [...new Set([...model.metadata.modules, ...modules])],
          featureVersion: FEATURE_VERSION,
        };
    }
    if (
      fitNeural &&
      replay.length >= 64 &&
      (episode % 5 === 4 || episode === options.episodes - 1)
    ) {
      const batch = rng.shuffle(replay).slice(0, Math.min(1200, replay.length));
      loss =
        models.neural
          .fit(batch, {
            epochs: 1,
            batchSize: 32,
            learningRate: options.learningRate,
            seed: rng.integer(0x7fffffff),
          })
          .at(-1) ?? null;
    }
    const learnerSeats = designated === null ? result.scores.map((_, i) => i) : [designated];
    const learnerWin =
      designated === null
        ? null
        : result.winners.filter((id) => learnerSeats.includes(id)).length / result.winners.length;
    const progress = {
      episode: episode + 1,
      total: options.episodes,
      learnerSeat: designated,
      learnerWin,
      meanLearnerScore:
        learnerSeats.reduce((sum, id) => sum + result.scores[id], 0) / learnerSeats.length,
      meanReturn:
        learnerSeats.reduce((sum, id) => sum + gameUtility(result.state, id), 0) /
        learnerSeats.length,
      rounds: result.rounds,
      replaySize: replay.length,
      tableSize: models.mc.size,
      loss,
      modules: [...modules],
    };
    history.push(progress);
    onEpisode?.(progress);
  }
  if (fitNeural && replay.length) {
    const finalSample = rng.shuffle(replay).slice(0, Math.min(4000, replay.length));
    loss =
      models.neural
        .fit(finalSample, {
          epochs: options.neuralEpochs,
          batchSize: 48,
          learningRate: options.learningRate * 0.6,
          seed: rng.integer(0x7fffffff),
        })
        .at(-1) ?? null;
  }
  for (const model of [fitMC ? models.mc : null, fitNeural ? models.neural : null]) {
    if (model)
      model.metadata = {
        episodes: model.metadata.episodes,
        seed: options.seed,
        mode: options.mode,
        modules: [...new Set([...model.metadata.modules, ...trainedModules])],
        featureVersion: FEATURE_VERSION,
      };
  }
  return {
    config: options,
    models,
    history,
    finalLoss: loss,
    totalExperiences,
    elapsedMs: performance.now() - start,
  };
}
