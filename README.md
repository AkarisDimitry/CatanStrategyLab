# CatanStrategyLab | Independent tabletop advisor

**Independent tabletop decision support, original Archipelago strategy simulation, and reproducible AI learning.**

[![Tests](https://github.com/AkarisDimitry/CatanStrategyLab/actions/workflows/tests.yml/badge.svg)](https://github.com/AkarisDimitry/CatanStrategyLab/actions/workflows/tests.yml)
[![Documentation](https://github.com/AkarisDimitry/CatanStrategyLab/actions/workflows/pages.yml/badge.svg)](https://akarisdimitry.github.io/CatanStrategyLab/docs/)

[Play online](https://akarisdimitry.github.io/CatanStrategyLab/) · [Table advisor](https://akarisdimitry.github.io/CatanStrategyLab/#advisor) · [Training lab](https://akarisdimitry.github.io/CatanStrategyLab/#training) · [Documentation and API](https://akarisdimitry.github.io/CatanStrategyLab/docs/)

CatanStrategyLab pairs a configurable tabletop advisor and official CATAN study references with Archipelago, an original local strategy game for two to six players. Build
connected regional depots, manage a dynamic market, negotiate exchanges and
complete community orders. Enable any combination of five additional modules.
A separate tabletop advisor lets you configure your own board observations,
production-event probabilities, stock, priority recipes and legal decisions
from a physical game.

![Actual all-module game replay](public/examples/expedition.gif)

## Play and learn in the browser

- Interactive hex-region map with player networks, depot levels, visible discoveries and legal-action filtering.
- Human and AI controllers per seat, local hot-seat play, save/load and animated replay.
- Decision coach with ranked legal moves, adjustable Monte Carlo sampling, and interchangeable learned or heuristic agents.
- Five independent original modules, all 32 combinations integration-tested.
- Manual table-state editor, correlated-event Monte Carlo forecasts, risk-adjusted candidate rankings, and JSON import/export.
- Browser workers for self-play learning and seat-balanced tournaments, with reusable model checkpoints.

| Original module | Additional decisions |
| --- | --- |
| Tideways | Coastal docks and ferry routes through lagoons. |
| Workshop Guilds | Three research branches change yields, market prices and construction costs. |
| Frontier Surveys | Reveal concealed regions and earn discovery prestige. |
| Charter Council | Claim rotating objectives when your network meets their requirements. |
| Climate Cycle | Additional seasonal conditions change production and route availability. |

The learning page contains instructions for every original module and selectable
reference links to CATAN's official publisher rulebook directory and core expansion guides. CATAN is a trademark of CATAN GmbH. The
commercial tabletop rules are referenced externally. The original simulation
engine and generic table advisor use the rules and inputs documented here.

## Installation

Node.js 22.18+ is required for local TypeScript execution.

```bash
npm ci
npm run dev
```

Use `npm run build` to create the standalone website in `dist/`. The app runs
locally in the browser; training and advice do not require an API key or server.

## Strategy models

| Model | How it makes a decision |
| --- | --- |
| Random | Uniform legal-action baseline |
| Balanced, Expansion, Commerce | Different heuristic priorities on legal decisions |
| Monte Carlo search | UCB-allocated root rollouts with hidden-region determinizations |
| Learned Monte Carlo | Every-visit discounted return table with state/action fallback |
| Neural value | 79 → 48 → 24 → 1 shared graph-aware action scorer trained on observed returns |
| Hybrid | Combined learned Monte Carlo and neural value estimates |

The included model checkpoints were trained over **660 complete games and
34,756 observed decisions** across mixed-module self-play, a five-module
league, and a base-game league. Two independently seeded evaluation tournaments
include 320 matches, with balanced seats and 60 appearances per strategy in
each configuration.

![Measured training and held-out tournament dashboard](public/examples/strategy_dashboard.png)

| Model | Base win rate | All five modules win rate |
| --- | ---: | ---: |
| Monte Carlo search | 61.7% | 61.7% |
| Hybrid learned strategy | 40.0% | 41.7% |
| Learned Monte Carlo | 36.7% | 41.7% |
| Neural value | 40.0% | 23.3% |
| Balanced heuristic | 31.7% | 33.3% |
| Random baseline | 0.0% | 0.0% |

The independent neural scorer learns useful action values, with stronger
results in the base configuration in this evaluation. The hybrid and rollout
policies provide additional decision options. These finite seeded tournaments
measure performance against the included lineup of agents, and uncertainty
intervals and every match are recorded in the result files.

## Train and evaluate

```bash
npm run train -- --episodes 300 --seed 2026 --mode self-play --learner both --modules base --rounds 30 --epochs 5 --history public/models/training_self_play.json
npm run train -- --episodes 180 --seed 2027 --mode tournament --learner both --modules all --fixed --rounds 32 --epochs 5 --resume public/models/checkpoints.json --history public/models/training_league_modules.json
npm run train -- --episodes 180 --seed 2028 --mode tournament --learner both --modules base --fixed --rounds 30 --epochs 5 --resume public/models/checkpoints.json --history public/models/training_league_base.json
npm run tournament -- --games 160 --players 3 --seed 3029 --modules base --policies random,balanced,builder,merchant,search,mc,neural,hybrid --samples 12 --horizon 10 --candidates 5 --output public/examples/tournament_base.json
npm run tournament -- --games 160 --players 3 --seed 3030 --modules all --policies random,balanced,builder,merchant,search,mc,neural,hybrid --samples 12 --horizon 10 --candidates 5 --output public/examples/tournament_modules.json
```

Omit `--fixed` to sample additional modules during training. The browser
training lab supports both self-play and a rotating-seat tournament league,
Monte Carlo-only, neural-only or combined training. Model files can be saved,
imported, resumed and evaluated without rebuilding the interface. The
command-line and browser use the same engine and learning implementations.

## Configurable live tabletop advisor

Enter the actual board using editable hex cells. Assign each cell a resource,
production event and owned productive units or blocked status. Enter your
stock, relative event frequencies, prioritized goals, candidate success
probabilities and placement or exchange decisions allowed by your table's rules.

The advisor samples shared events (so simultaneous production stays correlated)
and estimates expected goal utility, probability of completing the primary goal,
conditional completion time, risk, and resource production for every candidate.
The entered decision model supplies legal alternatives; estimates depend on the
rules, observed state and candidate changes you enter.

![Manual tableau analysis and actual replay measurements](public/examples/advisor_dashboard.png)

## TypeScript API

```ts
import { createGame, legalActions, applyAction } from './src/engine/index.ts';
import { createModels, makePolicy } from './src/ai/index.ts';
import { Rng } from './src/engine/index.ts';

let state = createGame({ players: ['A', 'B', 'C'], modules: ['council', 'surveys'], seed: 42 });
const models = createModels(42);
const policy = makePolicy('search', models, { samples: 36, horizon: 18, candidateLimit: 9 });
state = applyAction(state, policy.choose(state, legalActions(state), new Rng(42)));
```

```ts
import { createTableModel, adviseTable } from './src/advisor/index.ts';
const table = createTableModel();
console.log(adviseTable(table).ranking[0]);
```

The public game-state transition validates actions and returns a new state.
The shared headless match runner and training engine use an efficient mutable
transition internally for actions chosen from the engine's legal-action list.

## Development and graphics

```bash
npm run format:check
npm run check
npm test
npm run build
npx playwright install chromium
npm run test:web
npm run demo
pip install -r examples/requirements.txt
python examples/render_gallery.py
pip install -r requirements-docs.txt
sphinx-build -W -b html docs/source dist/docs
```

- `src/engine/` — original rules, topology, action validation and game states.
- `src/ai/` — strategy policies, Monte Carlo control, neural value fitting, learning and tournaments.
- `src/advisor/` — configurable table-state Monte Carlo model and validation.
- `src/web/` — interactive map, Web Workers, advisor, training, replay and learning UI.
- `public/models/` — reusable learned checkpoints and measured training histories.
- `public/examples/` — held-out tournaments, a recorded match, a table example and generated graphics.
- `tests/` — engine, AI, advisor and real-browser integration tests.
- `docs/` — user guide, rule reference, API, evaluation details and official study resources.

**Maintainer:** Juan Manuel Lombardi.
