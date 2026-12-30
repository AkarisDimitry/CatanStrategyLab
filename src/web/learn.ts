/** Original game rules, module practice scenarios and official tabletop study links. */

import { CHARTERS, MODULE_IDS, MODULE_INFO, ORDERS, formatResources } from '../engine/index.ts';
import type { ModuleId } from '../engine/index.ts';
import type { AppContext, View } from './context.ts';
import { listen } from './dom.ts';

import { STUDY_REFERENCES, COMPATIBILITY_URL } from './references.ts';

export class LearnView implements View {
  private context: AppContext;
  constructor(context: AppContext) {
    this.context = context;
  }
  hide(): void {}
  resize(): void {}
  show(root: HTMLElement): void {
    root.innerHTML = `<section class="page-heading"><div><h1>Learn the strategy laboratory</h1><p>Practice the original game, enable optional modules and use the configurable planner for other tabletop games.</p></div><button id="practice-base" class="primary">Practice base game</button></section>
    <section class="panel rule-intro"><h2>Archipelago: original game rules</h2><div class="rule-steps"><article><h3>1. Prepare the expedition</h3><p>Choose two to six players, a seed, a prestige target and a round limit. Each player starts with one productive depot, four types of resources and three units of each.</p></article><article><h3>2. Harvest each turn</h3><p>A shared weather event changes at the beginning of each round. Your depots produce their region richness plus the upgrade bonus, with matching-weather bonuses. Reserves are capped at 18 per type.</p></article><article><h3>3. Spend two actions</h3><p>Extend your network, establish or upgrade depots, trade in the market, negotiate a peer exchange, deliver a community order or finish the turn. Legal options reflect the active modules.</p></article><article><h3>4. Earn prestige</h3><p>Each depot level earns one prestige. Deliveries, selected technologies and optional module goals add more. Reach the target prestige or lead at the round limit; remaining resources break tied scores.</p></article></div>
    <h3>Core action costs</h3><div class="rule-table"><table><thead><tr><th>Decision</th><th>Cost / condition</th><th>Result</th></tr></thead><tbody><tr><td>Trail link</td><td>1 Fiber, 1 Ore; starts in your connected network</td><td>Connect a neighboring available land region</td></tr><tr><td>Establish depot</td><td>2 Fiber, 1 Ore, 1 Grain; connected vacant land</td><td>New production and 1 prestige</td></tr><tr><td>Upgrade depot</td><td>1 Fiber, current level + 1 Ore, 1 Grain, 1 Energy</td><td>+1 production and +1 prestige, maximum level 3</td></tr><tr><td>Market exchange</td><td>Dynamic price based on market reserves and research</td><td>Receive one unit of the selected resource</td></tr><tr><td>Peer exchange</td><td>Offer 1 or 2 units for another resource</td><td>Partner decides to accept or decline; proposing spends one action</td></tr><tr><td>Deliver order</td><td>Pay the visible recipe</td><td>Earn indicated prestige; rotate a new order into its slot</td></tr></tbody></table></div></section>
    <section class="panel"><div class="panel-heading"><div><h2>Selectable original modules</h2><p>Enable any combination and train strategies under those conditions.</p></div><button class="primary" id="practice-all">Practice all modules</button></div><div class="learn-modules">${MODULE_IDS.map((module) => `<article class="learn-module"><h3>${MODULE_INFO[module].name}</h3><p>${MODULE_INFO[module].rule}</p><button class="secondary small-button" data-practice="${module}">Practice ${MODULE_INFO[module].name}</button></article>`).join('')}</div></section>
    <div class="two-grid"><section class="panel"><h2>Orders and charters</h2><p>Deliveries rotate through the common market. Council contracts add network qualifications.</p><div class="orders-list">${ORDERS.map((order) => `<div class="order-card"><strong>${order.name}</strong><span class="prestige">+${order.prestige}</span><small>${formatResources(order.cost)}</small></div>`).join('')}</div></section><section class="panel"><h2>Council objectives</h2><div class="orders-list">${CHARTERS.map((charter) => `<div class="order-card"><strong>${charter.name}</strong><span class="prestige">+${charter.prestige}</span><small>${charter.condition} · ${formatResources(charter.cost)}</small></div>`).join('')}</div><h3>Using the decision coach</h3><p>Choose a policy, analyze the current legal actions, inspect the ranked results and play the selected move. Monte Carlo search samples future continuations with concealed regions resampled.</p></section></div>
    <section class="panel"><h2>How the models learn</h2><div class="rule-steps"><article><h3>Heuristic baselines</h3><p>The balanced, expansion and commerce agents use the same legal engine. Their differing priorities provide useful tournament opponents.</p></article><article><h3>Monte Carlo search</h3><p>Candidate actions receive independent sampled continuations. UCB allocation directs additional trials toward competitive decisions.</p></article><article><h3>Monte Carlo control</h3><p>Every observed state-action return updates a running estimate. Play self-play episodes or rotate a learner against league opponents.</p></article><article><h3>Neural value model</h3><p>A shared action-conditioned multilayer network learns terminal returns from graph-aware state and candidate features. It works with variable-length legal move lists and compatible module combinations.</p></article></div><button id="open-training" class="primary">Open training laboratory</button></section>
    <section class="panel"><h2>Configure an advisor for your tabletop game</h2><ol class="instructions"><li>Enter the resource names and your current stock.</li><li>Create the event labels and relative frequencies from your physical rulebook. Production from the same event is sampled together.</li><li>Enter the map cells, their resources, event triggers, your productive units and blocked regions.</li><li>Write your prioritized goals and the candidate moves that are legal at your table. Give each candidate an upfront cost, gain, utility and optional change to future production.</li><li>Compare the estimated completion probability, value, timing and risk, then update the state after your actual turn.</li></ol><button id="open-advisor" class="primary">Open table advisor</button></section>
    <section class="panel official-references"><h2>Official CATAN tabletop study references</h2><p>Use the publisher's current rulebooks and compatibility guidance for your physical edition. These external study resources complement the configurable advisor. Archipelago has its own original game rules and modules.</p><p><a href="https://www.catan.com/understand-catan/game-rules" target="_blank" rel="noopener">Official rulebook download directory</a> · <a href="https://www.catan.com/compatibility" target="_blank" rel="noopener">Edition compatibility</a></p><div class="reference-grid">${STUDY_REFERENCES.map((item) => `<article class="reference-card"><label class="checkbox-label"><input type="checkbox" value="${item.id}" data-study-reference ${item.id === 'base' ? 'checked' : ''}><strong>${item.name}</strong></label><span>${item.description}</span><a href="${item.url}" target="_blank" rel="noopener">${item.name} · official guide ↗</a></article>`).join('')}</div><div class="toolbar"><button class="primary" id="study-table">Open advisor with selected study references</button><a href="${COMPATIBILITY_URL}" target="_blank" rel="noopener">Check expansion combinations ↗</a></div><p class="muted compact">Separate, stand-alone game families and their own expansions are listed in the <a href="https://www.catan.com/explore-catan" target="_blank" rel="noopener">official game directory</a>.</p></section>`;
    listen(root, '[data-practice]', (event) =>
      this.context.startTutorial([
        (event.currentTarget as HTMLElement).dataset.practice as ModuleId,
      ]),
    );
    root
      .querySelector('#practice-base')
      ?.addEventListener('click', () => this.context.startTutorial([]));
    root
      .querySelector('#practice-all')
      ?.addEventListener('click', () => this.context.startTutorial([...MODULE_IDS]));
    root
      .querySelector('#open-training')
      ?.addEventListener('click', () => this.context.navigate('training'));
    root
      .querySelector('#open-advisor')
      ?.addEventListener('click', () => this.context.navigate('advisor'));
    root
      .querySelector('#study-table')
      ?.addEventListener('click', () =>
        this.context.studyTable(
          [...root.querySelectorAll<HTMLInputElement>('[data-study-reference]:checked')].map(
            (input) => input.value,
          ),
        ),
      );
  }
}
