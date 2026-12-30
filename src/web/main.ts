import './styles.css';
import { createModels, importModels } from '../ai/index.ts';
import type { ModelCheckpoints } from '../ai/index.ts';
import type { AppContext, View } from './context.ts';
import { PlayView } from './play.ts';
import { AdvisorView } from './advisor-view.ts';
import { TrainingView } from './training-view.ts';
import { RankingsView } from './rankings.ts';
import { LearnView } from './learn.ts';
import { ReplayView } from './replay.ts';
import { element, escapeHtml as e, loadLocal, pageUrl, saveLocal } from './dom.ts';

const MODEL_STORAGE = 'archipelago.models.v1';
type Tab = 'play' | 'advisor' | 'training' | 'rankings' | 'replay' | 'learn';
const tabs: { id: Tab; label: string }[] = [
  { id: 'play', label: 'Play' },
  { id: 'advisor', label: 'Table advisor' },
  { id: 'training', label: 'Training' },
  { id: 'rankings', label: 'Rankings' },
  { id: 'replay', label: 'Replay & results' },
  { id: 'learn', label: 'Learn' },
];
const app = element<HTMLElement>(document, '#app');
app.innerHTML = `<header class="topbar"><div class="brand"><span class="brand-mark"><i></i><i></i><i></i></span><div><strong>Catan Strategy Lab</strong><span>INDEPENDENT ADVISOR</span></div></div><nav aria-label="Main navigation">${tabs.map((tab) => `<button data-tab="${tab.id}">${tab.label}</button>`).join('')}</nav><div class="model-status" id="model-status">Local models</div></header><div class="workspace" id="workspace"></div><footer><span>Catan Strategy Lab · Archipelago simulation</span><span><a href="${pageUrl('docs/')}">Documentation &amp; API</a> · Juan Manuel Lombardi</span></footer>`;
const workspace = element<HTMLElement>(app, '#workspace');
let active: Tab = 'play';
const stored = loadLocal<{ checkpoint: ModelCheckpoints; source: string }>(MODEL_STORAGE);
const context: AppContext = {
  models: createModels(),
  modelSource: 'Untrained local models',
  updateModels(checkpoint, source) {
    context.models = importModels(checkpoint);
    context.modelSource = source;
    const saved = saveLocal(MODEL_STORAGE, { checkpoint, source });
    refreshModelStatus();
    if (!saved) element(app, '#model-status').textContent = `${source} · export to retain`;
  },
  async restoreModels() {
    const response = await fetch(pageUrl('models/checkpoints.json'));
    if (!response.ok) throw new Error('Included model checkpoint is unavailable.');
    context.updateModels((await response.json()) as ModelCheckpoints, 'Included trained models');
  },
  navigate(tab) {
    switchTab(tab);
  },
  startTutorial(modules) {
    switchTab('play');
    play.startTutorial(modules);
  },
  studyTable(references) {
    advisor.setStudyReferences(references);
    switchTab('advisor');
  },
};
function refreshModelStatus() {
  element(app, '#model-status').innerHTML =
    `<span class="status-dot"></span><span>${e(context.modelSource)}</span>`;
}

const play = new PlayView(context);
const advisor = new AdvisorView();
const views: Record<Tab, View> = {
  play,
  advisor,
  training: new TrainingView(context),
  rankings: new RankingsView(context),
  replay: new ReplayView(),
  learn: new LearnView(context),
};
function switchTab(tab: Tab) {
  views[active].hide();
  active = tab;
  for (const button of app.querySelectorAll<HTMLButtonElement>('[data-tab]')) {
    const selected = button.dataset.tab === tab;
    button.classList.toggle('active', selected);
    button.setAttribute('aria-current', selected ? 'page' : 'false');
  }
  views[tab].show(workspace);
  if (location.hash !== `#${tab}`) history.replaceState(null, '', `#${tab}`);
  window.scrollTo({ top: 0, behavior: 'instant' });
}
for (const button of app.querySelectorAll<HTMLButtonElement>('[data-tab]'))
  button.addEventListener('click', () => switchTab(button.dataset.tab as Tab));
window.addEventListener('resize', () => views[active].resize());
window.addEventListener('hashchange', () => {
  const tab = location.hash.slice(1) as Tab;
  if (tabs.some((item) => item.id === tab) && tab !== active) switchTab(tab);
});
try {
  if (stored) {
    context.models = importModels(stored.checkpoint);
    context.modelSource = stored.source;
  } else void context.restoreModels().catch(() => refreshModelStatus());
} catch {
  void context.restoreModels().catch(() => refreshModelStatus());
}
refreshModelStatus();
const initial = location.hash.slice(1) as Tab;
switchTab(tabs.some((tab) => tab.id === initial) ? initial : 'play');
