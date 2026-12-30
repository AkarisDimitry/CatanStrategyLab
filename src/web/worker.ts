/** Long-running browser computations stay outside the UI thread. */

import { Rng, legalActions, validateState } from '../engine/index.ts';
import type { GameState } from '../engine/index.ts';
import {
  HybridPolicy,
  MonteCarloLearningPolicy,
  NeuralPolicy,
  exportModels,
  importModels,
  rankHeuristic,
  rankMonteCarlo,
  runRandomBenchmark,
  runTournament,
  trainModels,
} from '../ai/index.ts';
import type {
  ModelCheckpoints,
  PolicyId,
  RandomBenchmarkOptions,
  RolloutOptions,
  TournamentOptions,
  TrainingOptions,
} from '../ai/index.ts';
import { adviseTable } from '../advisor/index.ts';
import type { TableModel } from '../advisor/index.ts';

type Request =
  | {
      kind: 'rank';
      state: GameState;
      policy: PolicyId;
      models: ModelCheckpoints;
      options: RolloutOptions;
      seed: number;
    }
  | { kind: 'advisor'; model: TableModel }
  | { kind: 'train'; options: TrainingOptions; models: ModelCheckpoints }
  | { kind: 'tournament'; options: TournamentOptions; models: ModelCheckpoints }
  | { kind: 'benchmark'; options: RandomBenchmarkOptions; models: ModelCheckpoints };

const scope = self as unknown as DedicatedWorkerGlobalScope;

scope.onmessage = (message: MessageEvent<Request>) => {
  try {
    const request = message.data;
    switch (request.kind) {
      case 'rank': {
        validateState(request.state);
        const actions = legalActions(request.state),
          models = importModels(request.models);
        let ranked;
        switch (request.policy) {
          case 'search':
            ranked = rankMonteCarlo(request.state, actions, new Rng(request.seed), request.options);
            break;
          case 'mc':
            ranked = new MonteCarloLearningPolicy(models.mc).rank(request.state, actions);
            break;
          case 'neural':
            ranked = new NeuralPolicy(models.neural).rank(request.state, actions);
            break;
          case 'hybrid':
            ranked = new HybridPolicy(models).rank(request.state, actions);
            break;
          case 'random':
            ranked = new Rng(request.seed)
              .shuffle(actions)
              .map((action) => ({ action, value: 0, label: 'random baseline' }));
            break;
          default:
            ranked = rankHeuristic(request.state, actions, request.policy);
        }
        scope.postMessage({ kind: 'rank-result', ranked: ranked.slice(0, 10) });
        break;
      }
      case 'advisor':
        scope.postMessage({ kind: 'advisor-result', result: adviseTable(request.model) });
        break;
      case 'train': {
        const models = importModels(request.models);
        const result = trainModels(request.options, models, (progress) => {
          scope.postMessage({
            kind: 'train-progress',
            progress,
            checkpoint: progress.episode % 20 === 0 ? exportModels(models) : undefined,
          });
        });
        scope.postMessage({
          kind: 'train-result',
          result: {
            config: result.config,
            history: result.history,
            finalLoss: result.finalLoss,
            totalExperiences: result.totalExperiences,
            elapsedMs: result.elapsedMs,
          },
          models: exportModels(result.models),
        });
        break;
      }
      case 'tournament': {
        const result = runTournament(
          request.options,
          importModels(request.models),
          (completed, total, match, standings, ratings) =>
            scope.postMessage({
              kind: 'tournament-progress',
              completed,
              total,
              match,
              standings,
              ratings,
            }),
        );
        scope.postMessage({ kind: 'tournament-result', result });
        break;
      }
      case 'benchmark': {
        const result = runRandomBenchmark(
          request.options,
          importModels(request.models),
          (completed, total, _match, standings) => {
            const interval = Math.max(1, Math.ceil(total / 200));
            if (completed === 1 || completed % interval === 0 || completed === total)
              scope.postMessage({ kind: 'benchmark-progress', completed, total, standings });
          },
        );
        scope.postMessage({ kind: 'benchmark-result', result });
        break;
      }
    }
  } catch (error) {
    scope.postMessage({
      kind: 'error',
      message: error instanceof Error ? error.message : String(error),
    });
  }
};
