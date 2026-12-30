/** Monte Carlo return table and an action-conditioned neural value network. */

import { MODULE_IDS, Rng } from '../engine/index.ts';
import type { Action, GameState } from '../engine/index.ts';
import { FEATURE_NAMES, decisionContext, encodeAction, measureAction } from './features.ts';
import { heuristicValue, rankHeuristic } from './policies.ts';
import type { Policy, RankedAction } from './policies.ts';

export const FEATURE_VERSION = 1;
const sigmoid = (value: number) => 1 / (1 + Math.exp(-Math.max(-30, Math.min(30, value))));
const unit = (value: number) => Math.max(0, Math.min(1, value));

export interface ModelMetadata {
  episodes: number;
  seed: number;
  mode: 'self-play' | 'tournament';
  modules: string[];
  featureVersion: number;
}

export interface ValueKey {
  specific: string;
  category: string;
}

export function valueKey(
  state: GameState,
  action: Action,
  context = decisionContext(state),
  metrics = measureAction(state, action, context),
): ValueKey {
  const phase = Math.min(2, Math.floor(context.progress * 3));
  const type = action.type === 'respond' ? `respond-${Number(action.accept)}` : action.type;
  const scarcity = context.inventory.map((quantity) => Number(quantity < 2)).join('');
  const enabled = MODULE_IDS.map((module) => Number(state.config.modules.includes(module))).join(
    '',
  );
  const quality = Math.round(metrics.production + metrics.expansion + metrics.diversification);
  const category = `${phase}|${type}|${metrics.prestige}|${Math.sign(metrics.tradeUtility)}`;
  return {
    category,
    specific: `${category}|${enabled}|${scarcity}|${metrics.resource ?? 'none'}|${quality}|${Number(metrics.freedRegion)}`,
  };
}

interface TableEntry {
  count: number;
  mean: number;
}
export interface MonteCarloCheckpoint {
  kind: 'monte-carlo';
  version: 1;
  metadata: ModelMetadata;
  specific: [string, number, number][];
  categories: [string, number, number][];
}

const INITIAL_METADATA: ModelMetadata = {
  episodes: 0,
  seed: 0,
  mode: 'self-play',
  modules: [],
  featureVersion: FEATURE_VERSION,
};

function validateMetadata(metadata: ModelMetadata): void {
  if (
    !metadata ||
    !Number.isInteger(metadata.episodes) ||
    metadata.episodes < 0 ||
    !Number.isSafeInteger(metadata.seed) ||
    !['self-play', 'tournament'].includes(metadata.mode) ||
    !Array.isArray(metadata.modules) ||
    metadata.featureVersion !== FEATURE_VERSION
  )
    throw new Error('Incompatible model metadata');
}

function increment(table: Map<string, TableEntry>, key: string, target: number): void {
  const entry = table.get(key) ?? { count: 0, mean: 0 };
  entry.count++;
  entry.mean += (target - entry.mean) / entry.count;
  table.set(key, entry);
}

/** Every-visit Monte Carlo estimates, with a coarser fallback for unseen states. */
export class MonteCarloModel {
  private specific = new Map<string, TableEntry>();
  private categories = new Map<string, TableEntry>();
  metadata: ModelMetadata = { ...INITIAL_METADATA, modules: [] };

  get size(): number {
    return this.specific.size;
  }

  update(key: ValueKey, target: number): void {
    if (!Number.isFinite(target) || target < 0 || target > 1)
      throw new Error('Return target must be in [0, 1]');
    increment(this.specific, key.specific, target);
    increment(this.categories, key.category, target);
  }

  predict(key: ValueKey, prior = 0.5): number {
    const coarse = this.categories.get(key.category);
    const precise = this.specific.get(key.specific);
    const coarseWeight = coarse ? coarse.count / (coarse.count + 12) : 0;
    const base = coarseWeight * (coarse?.mean ?? prior) + (1 - coarseWeight) * prior;
    const detailedWeight = precise ? precise.count / (precise.count + 6) : 0;
    return detailedWeight * (precise?.mean ?? base) + (1 - detailedWeight) * base;
  }

  checkpoint(): MonteCarloCheckpoint {
    const entries = (table: Map<string, TableEntry>): [string, number, number][] =>
      [...table].map(([key, value]) => [key, value.count, value.mean]);
    return {
      kind: 'monte-carlo',
      version: 1,
      metadata: { ...this.metadata, modules: [...this.metadata.modules] },
      specific: entries(this.specific),
      categories: entries(this.categories),
    };
  }

  static fromCheckpoint(checkpoint: MonteCarloCheckpoint): MonteCarloModel {
    if (!checkpoint || checkpoint.kind !== 'monte-carlo' || checkpoint.version !== 1)
      throw new Error('Invalid Monte Carlo checkpoint');
    validateMetadata(checkpoint.metadata);
    const load = (entries: [string, number, number][]) => {
      if (!Array.isArray(entries) || entries.length > 500_000)
        throw new Error('Invalid value table');
      const table = new Map<string, TableEntry>();
      for (const [key, count, mean] of entries) {
        if (
          typeof key !== 'string' ||
          !Number.isInteger(count) ||
          count < 1 ||
          !Number.isFinite(mean) ||
          mean < 0 ||
          mean > 1 ||
          table.has(key)
        )
          throw new Error('Invalid Monte Carlo entry');
        table.set(key, { count, mean });
      }
      return table;
    };
    const model = new MonteCarloModel();
    model.specific = load(checkpoint.specific);
    model.categories = load(checkpoint.categories);
    model.metadata = { ...checkpoint.metadata, modules: [...checkpoint.metadata.modules] };
    return model;
  }
}

export class MonteCarloLearningPolicy implements Policy {
  readonly name = 'Learned Monte Carlo';
  readonly model: MonteCarloModel;
  readonly epsilon: number;
  constructor(model: MonteCarloModel, epsilon = 0) {
    this.model = model;
    this.epsilon = unit(epsilon);
  }

  rank(state: GameState, actions: readonly Action[]): RankedAction[] {
    const context = decisionContext(state);
    return actions
      .map((action) => {
        const metrics = measureAction(state, action, context);
        const heuristic = heuristicValue(state, action, 'balanced', context, metrics);
        const prior = sigmoid(heuristic / 3);
        const estimate = this.model.predict(valueKey(state, action, context, metrics), prior);
        const value = heuristic >= 50 ? 1.1 : 0.68 * estimate + 0.32 * prior;
        return { action, value, label: 'learned return estimate' };
      })
      .sort((a, b) => b.value - a.value);
  }

  choose(state: GameState, actions: readonly Action[], rng: Rng): Action {
    if (rng.next() < this.epsilon) return rng.pick(actions);
    return this.rank(state, actions)[0].action;
  }
}

interface Layer {
  input: number;
  output: number;
  weights: Float64Array;
  bias: Float64Array;
}
export interface NeuralCheckpoint {
  kind: 'neural-value';
  version: 1;
  metadata: ModelMetadata;
  architecture: number[];
  layers: { weights: number[]; bias: number[] }[];
}
export interface TrainingSample {
  features: number[];
  target: number;
}
export interface FitOptions {
  epochs: number;
  batchSize: number;
  learningRate: number;
  seed: number;
}

/** Shared scorer for variable legal-action lists, with graph-neighborhood input features. */
export class NeuralValueModel {
  readonly architecture: number[];
  private layers: Layer[];
  metadata: ModelMetadata = { ...INITIAL_METADATA, modules: [] };

  constructor(seed = 42, architecture = [FEATURE_NAMES.length, 48, 24, 1]) {
    if (
      architecture.length < 2 ||
      architecture[0] !== FEATURE_NAMES.length ||
      architecture.at(-1) !== 1 ||
      architecture.some((size) => !Number.isInteger(size) || size < 1 || size > 256)
    )
      throw new Error('Invalid neural architecture');
    this.architecture = [...architecture];
    const rng = new Rng(seed);
    this.layers = architecture.slice(1).map((output, index) => {
      const input = architecture[index],
        scale = Math.sqrt(6 / (input + output));
      const weights = Float64Array.from(
        { length: input * output },
        () => (2 * rng.next() - 1) * scale,
      );
      return { input, output, weights, bias: new Float64Array(output) };
    });
  }

  private forward(input: readonly number[]): Float64Array[] {
    if (input.length !== this.architecture[0]) throw new Error('Incompatible feature vector');
    const values: Float64Array[] = [Float64Array.from(input)];
    this.layers.forEach((layer, index) => {
      const previous = values[index],
        next = new Float64Array(layer.output);
      for (let j = 0; j < layer.output; j++) {
        let activation = layer.bias[j];
        const offset = j * layer.input;
        for (let i = 0; i < layer.input; i++) activation += layer.weights[offset + i] * previous[i];
        next[j] = index === this.layers.length - 1 ? sigmoid(activation) : Math.max(0, activation);
      }
      values.push(next);
    });
    return values;
  }

  predict(features: readonly number[]): number {
    return this.forward(features).at(-1)![0];
  }

  loss(samples: readonly TrainingSample[]): number {
    return samples.length
      ? samples.reduce(
          (sum, sample) => sum + (this.predict(sample.features) - sample.target) ** 2,
          0,
        ) / samples.length
      : 0;
  }

  /** Fit a bounded value function to observed terminal returns using minibatch Adam. */
  fit(samples: readonly TrainingSample[], options: FitOptions): number[] {
    if (!samples.length) return [];
    if (
      !Number.isInteger(options.epochs) ||
      options.epochs < 1 ||
      !Number.isInteger(options.batchSize) ||
      options.batchSize < 1 ||
      !(options.learningRate > 0 && options.learningRate <= 1)
    )
      throw new Error('Invalid optimizer options');
    for (const sample of samples) {
      if (
        sample.features.length !== this.architecture[0] ||
        !sample.features.every(Number.isFinite) ||
        !Number.isFinite(sample.target) ||
        sample.target < 0 ||
        sample.target > 1
      )
        throw new Error('Invalid training sample');
    }
    const rng = new Rng(options.seed);
    const moments = this.layers.map((layer) => ({
      w: new Float64Array(layer.weights.length),
      v: new Float64Array(layer.weights.length),
      b: new Float64Array(layer.bias.length),
      bv: new Float64Array(layer.bias.length),
    }));
    const losses: number[] = [];
    let iteration = 0;
    for (let epoch = 0; epoch < options.epochs; epoch++) {
      const order = rng.shuffle(samples.map((_, index) => index));
      for (let start = 0; start < order.length; start += options.batchSize) {
        const batch = order.slice(start, start + options.batchSize);
        const grads = this.layers.map((layer) => ({
          w: new Float64Array(layer.weights.length),
          b: new Float64Array(layer.bias.length),
        }));
        for (const index of batch) {
          const sample = samples[index];
          const activations = this.forward(sample.features);
          const output = activations.at(-1)![0];
          let delta = Float64Array.of(2 * (output - sample.target) * output * (1 - output));
          for (let layerIndex = this.layers.length - 1; layerIndex >= 0; layerIndex--) {
            const layer = this.layers[layerIndex],
              previous = activations[layerIndex],
              gradient = grads[layerIndex];
            const back = new Float64Array(layer.input);
            for (let j = 0; j < layer.output; j++) {
              gradient.b[j] += delta[j];
              const offset = j * layer.input;
              for (let i = 0; i < layer.input; i++) {
                gradient.w[offset + i] += delta[j] * previous[i];
                back[i] += layer.weights[offset + i] * delta[j];
              }
            }
            if (layerIndex > 0)
              for (let i = 0; i < back.length; i++) if (previous[i] <= 0) back[i] = 0;
            delta = back;
          }
        }
        iteration++;
        const adjustment =
          (options.learningRate * Math.sqrt(1 - 0.999 ** iteration)) / (1 - 0.9 ** iteration);
        const update = (
          values: Float64Array,
          gradient: Float64Array,
          first: Float64Array,
          second: Float64Array,
        ) => {
          for (let i = 0; i < values.length; i++) {
            const g = Math.max(-5, Math.min(5, gradient[i] / batch.length));
            first[i] = 0.9 * first[i] + 0.1 * g;
            second[i] = 0.999 * second[i] + 0.001 * g * g;
            values[i] -= (adjustment * first[i]) / (Math.sqrt(second[i]) + 1e-8);
          }
        };
        this.layers.forEach((layer, k) => {
          const moment = moments[k];
          update(layer.weights, grads[k].w, moment.w, moment.v);
          update(layer.bias, grads[k].b, moment.b, moment.bv);
        });
      }
      losses.push(this.loss(samples));
    }
    return losses;
  }

  checkpoint(): NeuralCheckpoint {
    return {
      kind: 'neural-value',
      version: 1,
      architecture: [...this.architecture],
      metadata: { ...this.metadata, modules: [...this.metadata.modules] },
      layers: this.layers.map((layer) => ({
        weights: Array.from(layer.weights),
        bias: Array.from(layer.bias),
      })),
    };
  }

  static fromCheckpoint(checkpoint: NeuralCheckpoint): NeuralValueModel {
    if (!checkpoint || checkpoint.kind !== 'neural-value' || checkpoint.version !== 1)
      throw new Error('Invalid neural checkpoint');
    validateMetadata(checkpoint.metadata);
    const model = new NeuralValueModel(42, checkpoint.architecture);
    if (!Array.isArray(checkpoint.layers) || checkpoint.layers.length !== model.layers.length)
      throw new Error('Invalid neural layers');
    checkpoint.layers.forEach((source, i) => {
      const layer = model.layers[i];
      if (
        !Array.isArray(source.weights) ||
        !Array.isArray(source.bias) ||
        source.weights.length !== layer.weights.length ||
        source.bias.length !== layer.bias.length ||
        !source.weights.every(Number.isFinite) ||
        !source.bias.every(Number.isFinite)
      )
        throw new Error('Invalid neural weights');
      layer.weights.set(source.weights);
      layer.bias.set(source.bias);
    });
    model.metadata = { ...checkpoint.metadata, modules: [...checkpoint.metadata.modules] };
    return model;
  }
}

export class NeuralPolicy implements Policy {
  readonly name = 'Neural value';
  readonly model: NeuralValueModel;
  readonly epsilon: number;
  readonly candidateLimit: number;
  constructor(model: NeuralValueModel, epsilon = 0, candidateLimit = 16) {
    this.model = model;
    this.epsilon = unit(epsilon);
    this.candidateLimit = candidateLimit;
  }
  rank(state: GameState, actions: readonly Action[]): RankedAction[] {
    const context = decisionContext(state);
    const ranked = rankHeuristic(state, actions);
    const shortlist = ranked.slice(0, this.candidateLimit);
    const represented = new Set(shortlist.map((row) => row.action.type));
    for (const row of ranked.slice(this.candidateLimit)) {
      if (!represented.has(row.action.type)) {
        shortlist.push(row);
        represented.add(row.action.type);
      }
    }
    return shortlist
      .map((row) => {
        const estimate = this.model.predict(encodeAction(state, row.action, context));
        const value = row.value >= 50 ? 1.1 : 0.72 * estimate + 0.28 * sigmoid(row.value / 3);
        return { action: row.action, value, label: 'neural return estimate' };
      })
      .sort((a, b) => b.value - a.value);
  }
  choose(state: GameState, actions: readonly Action[], rng: Rng): Action {
    if (rng.next() < this.epsilon) return rng.pick(actions);
    return this.rank(state, actions)[0].action;
  }
}
