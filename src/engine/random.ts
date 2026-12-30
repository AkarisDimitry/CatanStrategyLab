/** Small reproducible xorshift generator, shared by the engine and AI tools. */

export function normalizeSeed(seed: number): number {
  return Math.trunc(seed) >>> 0 || 0x9e3779b9;
}

export function nextRandom(seed: number): [number, number] {
  let value = normalizeSeed(seed);
  value ^= value << 13;
  value ^= value >>> 17;
  value ^= value << 5;
  value >>>= 0;
  return [value, value / 0x100000000];
}

export class Rng {
  state: number;

  constructor(seed: number) {
    this.state = normalizeSeed(seed);
  }

  next(): number {
    const [state, value] = nextRandom(this.state);
    this.state = state;
    return value;
  }

  integer(limit: number): number {
    if (!Number.isInteger(limit) || limit <= 0)
      throw new RangeError('A positive integer limit is required');
    return Math.floor(this.next() * limit);
  }

  pick<T>(values: readonly T[]): T {
    return values[this.integer(values.length)];
  }

  shuffle<T>(values: readonly T[]): T[] {
    const result = [...values];
    for (let i = result.length - 1; i > 0; i--) {
      const j = this.integer(i + 1);
      [result[i], result[j]] = [result[j], result[i]];
    }
    return result;
  }

  fork(): Rng {
    this.next();
    return new Rng(this.state);
  }
}
