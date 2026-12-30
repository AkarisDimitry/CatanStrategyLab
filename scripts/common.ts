import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { MODULE_IDS } from '../src/engine/index.ts';
import type { ModuleId } from '../src/engine/index.ts';
import { POLICY_IDS, createModels, importModels } from '../src/ai/index.ts';
import type { ModelBundle, ModelCheckpoints, PolicyId } from '../src/ai/index.ts';

export function integer(value: string | undefined, fallback: number): number {
  const parsed = value === undefined ? fallback : Number(value);
  if (!Number.isSafeInteger(parsed)) throw new Error(`Invalid integer: ${value}`);
  return parsed;
}

export function decimal(value: string | undefined, fallback: number): number {
  const parsed = value === undefined ? fallback : Number(value);
  if (!Number.isFinite(parsed)) throw new Error(`Invalid number: ${value}`);
  return parsed;
}

export function parseModules(value: string | undefined): ModuleId[] {
  if (!value || value === 'base') return [];
  if (value === 'all') return [...MODULE_IDS];
  const modules = value.split(',').map((item) => item.trim()) as ModuleId[];
  if (
    new Set(modules).size !== modules.length ||
    modules.some((module) => !MODULE_IDS.includes(module))
  )
    throw new Error('Unknown or duplicate module');
  return modules;
}

export function parsePolicies(value: string | undefined, fallback: PolicyId[]): PolicyId[] {
  if (!value) return fallback;
  const policies = value.split(',').map((item) => item.trim()) as PolicyId[];
  if (
    !policies.length ||
    new Set(policies).size !== policies.length ||
    policies.some((policy) => !POLICY_IDS.includes(policy))
  )
    throw new Error('Unknown or duplicate policy');
  return policies;
}

export function loadModels(path: string | undefined, seed = 42): ModelBundle {
  if (!path) return createModels(seed);
  if (!existsSync(resolve(path))) throw new Error(`Checkpoint not found: ${path}`);
  return importModels(JSON.parse(readFileSync(resolve(path), 'utf-8')) as ModelCheckpoints);
}

export function writeJson(path: string, value: unknown, compact = false): void {
  const destination = resolve(path);
  mkdirSync(dirname(destination), { recursive: true });
  writeFileSync(destination, JSON.stringify(value, null, compact ? undefined : 2) + '\n');
}
