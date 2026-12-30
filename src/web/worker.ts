/** Long-running browser computations stay outside the UI thread. */

import { Rng, legalActions, validateState } from '../engine/index.ts';
import type { GameState } from '../engine/index.ts';
import {
  exportModels,
  importModels,
  rankEnsemble,
  rankPolicy,
  runRandomBenchmark,
  runTournament,
  trainModels,
} from '../ai/index.ts';
import type {
  GameEnsembleOptions,
  ModelCheckpoints,
  PolicyId,
  RandomBenchmarkOptions,
  RolloutOptions,
  TournamentOptions,
  TrainingOptions,
} from '../ai/index.ts';
import { adviseTable, adviseTableEnsemble } from '../advisor/index.ts';
import type { TableEnsembleOptions, TableModel } from '../advisor/index.ts';

type Request =
  | {
      kind: 'rank';
      state: GameState;
      policy: PolicyId;
      models: ModelCheckpoints;
      options: RolloutOptions;
      seed: number;
    }
  | {
      kind: 'ensemble-rank';
      state: GameState;
      models: ModelCheckpoints;
      options: GameEnsembleOptions;
    }
  | { kind: 'advisor'; model: TableModel }
  | { kind: 'advisor-ensemble'; model: TableModel; options: TableEnsembleOptions }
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
        const ranked = rankPolicy(
          request.policy,
          request.state,
          legalActions(request.state),
          importModels(request.models),
          new Rng(request.seed),
          request.options,
        );
        scope.postMessage({ kind: 'rank-result', ranked: ranked.slice(0, 10) });
        break;
      }
      case 'ensemble-rank':
        validateState(request.state);
        scope.postMessage({
          kind: 'ensemble-rank-result',
          result: rankEnsemble(request.state, importModels(request.models), request.options),
        });
        break;
      case 'advisor':
        scope.postMessage({ kind: 'advisor-result', result: adviseTable(request.model) });
        break;
      case 'advisor-ensemble':
        scope.postMessage({
          kind: 'advisor-ensemble-result',
          result: adviseTableEnsemble(request.model, request.options),
        });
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
