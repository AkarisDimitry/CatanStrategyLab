# CatanStrategyLab | Independent tabletop advisor

**Independent tabletop decision support, original Archipelago strategy simulation, and reproducible AI learning.**

[![Tests](https://github.com/AkarisDimitry/CatanStrategyLab/actions/workflows/tests.yml/badge.svg)](https://github.com/AkarisDimitry/CatanStrategyLab/actions/workflows/tests.yml)
[![Documentation](https://github.com/AkarisDimitry/CatanStrategyLab/actions/workflows/pages.yml/badge.svg)](https://akarisdimitry.github.io/CatanStrategyLab/docs/)

[Play online](https://akarisdimitry.github.io/CatanStrategyLab/) · [Table advisor](https://akarisdimitry.github.io/CatanStrategyLab/#advisor) · [Training lab](https://akarisdimitry.github.io/CatanStrategyLab/#training) · [Elo rankings and random benchmarks](https://akarisdimitry.github.io/CatanStrategyLab/#rankings) · [Documentation and API](https://akarisdimitry.github.io/CatanStrategyLab/docs/)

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
- Selectable ensemble analysis with consensus ranks, individual model votes, rank disagreement, shared leaders and forecast sensitivity.
- Five independent original modules, all 32 combinations integration-tested.
- Manual table-state editor, correlated-event Monte Carlo forecasts, risk-adjusted candidate rankings, and JSON import/export.
- Browser workers for self-play learning and seat-balanced tournaments, with reusable model checkpoints.
- Live multiplayer Elo tables with per-match rating histories, resumable leagues, and controlled comparisons against uniformly random opponents.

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

## Ensemble analysis and uncertainty

Choose **Ensemble consensus** in the Play decision coach to combine the
balanced, expansion and commerce heuristics, Monte Carlo rollout search,
learned Monte Carlo and the neural value model. The hybrid policy is also
selectable. Each model scores the same legal-candidate shortlist. The shortlist
includes screening-model favorites and action categories, and the coverage is
shown alongside the recommendation. Increase the candidate limit or choose
all legal actions for a broader analysis.

Individual model scores have different scales. The ensemble converts them into
normalized midranks, averages the ranks with equal weights by default, and
reports the first-choice vote share, standard deviation of rank scores, rank
range and lead over the next candidate. Ties share votes and equal consensus
scores produce shared leaders. Expand the individual model breakdown to see
every model's preferred action, raw score and rank. Rollout sampling standard
errors are reported separately from inter-model disagreement. The API also
accepts explicit positive model weights.

In the **Table advisor**, choose **Ensemble consensus & uncertainty** to compare
distinct decision criteria applied to the entered legal alternatives and
production model. Select risk-adjusted utility, expected utility, primary-goal
reliability, early completion, downside utility and optional expected
production. The forecast ensemble evaluates the nominal inputs and symmetric
variations of uncertain event weights and contingent move probabilities.
Choose the number of forecast variants and their uncertainty ranges. Set a
spread to zero for known probabilities. Fixed zero and one success probabilities
are preserved across all variants. Forecasts share the same Monte Carlo random
draws, and equivalent input variants are counted once.

The tabletop result shows decision-model votes, forecast-model votes, expected
utility and goal-probability ranges, model-mean utility spread and the nominal
Monte Carlo standard error. These quantities distinguish disagreements in
strategic preferences, sensitivity to the selected scenario assumptions, and
finite simulation precision. Rank scores summarize relative preferences and
vote shares measure agreement. Goal chances are estimated from simulated
outcomes. Export either ensemble analysis as JSON with its input state. The
table advisor can import its exported ensemble report to restore the scenario
and analysis settings.

![Actual ensemble decision ranks, vote splits and forecast sensitivity](public/examples/ensemble_dashboard.png)

The [reproducible ensemble example](public/examples/ensemble_example.json)
includes a recorded Archipelago decision where the leading offer received
33.3% of first-choice votes from six agents and an illustrative tabletop
scenario where waiting and expanding share the top consensus with an equal
50% decision-model vote share. Four of the five distinct forecast variants
favor expanding. The predicted primary-goal chance for that alternative ranges
from 37.1% to 53.5% under the configured uncertainty. Reproduce these results
with `npm run demo:ensemble` and regenerate the gallery using
`python examples/render_gallery.py`.

## Rated leagues and random benchmarks

The Rankings view compares all eight policies with the committed checkpoints in
two independent 960-match rated leagues and two 2,400-match random-opponent
benchmarks. Each strategy has 360 appearances per rated league and 300 focal
games per random benchmark. Both evaluations use three seats, with the base
rules and all five modules measured separately.

![Measured Elo trajectories and controlled random baseline comparisons](public/examples/elo_benchmark_dashboard.png)

| Policy | Base Elo | Base league wins | Five-module Elo | Five-module league wins | vs. Random wins (base / five modules) |
| --- | ---: | ---: | ---: | ---: | ---: |
| Monte Carlo search | 1671 | 56.1% | 1767 | 70.3% | 100% / 100% |
| Learned Monte Carlo | 1611 | 41.9% | 1666 | 49.4% | 100% / 100% |
| Hybrid learned strategy | 1679 | 42.5% | 1525 | 36.1% | 100% / 100% |
| Neural value | 1570 | 40.3% | 1599 | 26.4% | 100% / 100% |
| Expansion heuristic | 1563 | 35.6% | 1527 | 31.9% | 100% / 100% |
| Balanced heuristic | 1537 | 24.4% | 1538 | 29.2% | 100% / 100% |
| Commerce heuristic | 1520 | 25.8% | 1536 | 23.3% | 100% / 100% |
| Random baseline | 849 | 0.0% | 844 | 0.0% | 31.7% / 37.5% |

Every nonrandom policy won all 300 of its focal games against two random
opponents in each scenario. The corresponding Wilson 95% interval is
98.7–100.0%. The all-random control earned 31.7% and 37.5% of winner shares,
respectively. The rated league measures differences among the stronger
strategies using the full sequence of placements. Final Elo depends on the
match order and K-factor, so the result files retain win rates and the full
rating histories. Monte Carlo search had the highest observed league win rate
in both configurations.

Every new rated league starts at 1500 Elo by default. Each match averages
standard pairwise Elo updates over its opponents, using the actual winners,
final prestige and draws. Ratings are updated simultaneously with K = 32
by default. The browser saves the latest completed rated league locally and
can continue its ratings with the same scenario and a new seed. The random
benchmark uses an independent fixed 1500 reference and a smoothed performance
rating derived from the observed pairwise scores, which remains finite even
for undefeated policies.

Download the underlying [base Elo league](public/examples/elo_base.json),
[five-module Elo league](public/examples/elo_modules.json),
[base random benchmark](public/examples/random_benchmark_base.json), and
[five-module random benchmark](public/examples/random_benchmark_modules.json).

Reproduce the four evaluation datasets with the archived checkpoints.

```bash
npm run tournament -- --games 960 --players 3 --seed 4101 --modules base --policies random,balanced,builder,merchant,search,mc,neural,hybrid --samples 12 --horizon 10 --candidates 5 --elo-k 32 --output public/examples/elo_base.json
npm run tournament -- --games 960 --players 3 --seed 4102 --modules all --policies random,balanced,builder,merchant,search,mc,neural,hybrid --samples 12 --horizon 10 --candidates 5 --elo-k 32 --output public/examples/elo_modules.json
npm run benchmark -- --games-per-seat 100 --players 3 --seed 4201 --modules base --output public/examples/random_benchmark_base.json
npm run benchmark -- --games-per-seat 100 --players 3 --seed 4202 --modules all --output public/examples/random_benchmark_modules.json
```

The tournament CLI accepts `--elo-from previous-tournament.json` to continue
the previous ratings using compatible policies, rules, seats and search settings
with a different evaluation seed. The `benchmark` command accepts any of the
five modules and two to six seats. Random opponents are included automatically.
See the [evaluation method](https://akarisdimitry.github.io/CatanStrategyLab/docs/learning.html)
for the rating equations and statistical interpretation.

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
npm run demo:ensemble
pip install -r examples/requirements.txt
python examples/render_gallery.py
pip install -r requirements-docs.txt
sphinx-build -W -b html docs/source dist/docs
```

- `src/engine/` — original rules, topology, action validation and game states.
- `src/ai/` — strategy policies, Monte Carlo control, neural value fitting, learning, rated tournaments and controlled benchmarks.
- `src/advisor/` — configurable table-state Monte Carlo model and validation.
- `src/web/` — interactive map, Web Workers, advisor, training, rankings, replay and learning UI.
- `public/models/` — reusable learned checkpoints and measured training histories.
- `public/examples/` — held-out tournaments, rated leagues, random benchmarks, a recorded match, a table example and generated graphics.
- `tests/` — engine, AI, advisor and real-browser integration tests.
- `docs/` — user guide, rule reference, API, evaluation details and official study resources.

**Maintainer:** Juan Manuel Lombardi.
