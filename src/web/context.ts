/** Shared model registry between game, training and replay views. */
import type { ModelBundle, ModelCheckpoints } from '../ai/index.ts';

export interface AppContext {
  models: ModelBundle;
  modelSource: string;
  updateModels: (models: ModelCheckpoints, source: string) => void;
  restoreModels: () => Promise<void>;
  navigate: (tab: 'play' | 'advisor' | 'training' | 'rankings' | 'replay' | 'learn') => void;
  startTutorial: (modules: import('../engine/index.ts').ModuleId[]) => void;
  studyTable: (references: string[]) => void;
}

export interface View {
  show: (root: HTMLElement) => void;
  hide: () => void;
  resize: () => void;
}

export function createWorker(): Worker {
  return new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
}
