Learning and evaluation
=======================

The engine supports random, balanced, expansion and commerce baseline policies,
a Monte Carlo rollout search, a learned Monte Carlo table, a neural value
network and a hybrid model. All policies select from the identical legal-action
enumerator.

Monte Carlo search
------------------

Rank available candidates using a heuristic shortlist with additional action
categories and allocate independent rollouts using an upper-confidence rule.
Each continuation samples unknown land and a fresh random event sequence.
Simulated actions pass through the same engine used in interactive play.
The advisor reports mean rollout utility, visits and standard error. The
search is a root-level adaptive rollout planner.

Learning from game outcomes
---------------------------

A Monte Carlo return table groups similar state-action contexts and maintains
incremental running estimates, with a coarser fallback for unseen keys. During
self-play, all seats use learning policies. During league training, the learner
rotates through the seats and plays against the chosen opponent models.

A completed actual match produces a target equal to a 0.72-weighted winner
share plus 0.28-weighted normalized final score. The target is discounted by the
number of subsequent actions and the selected gamma. The table updates from
every observed learner decision.

Neural value model
------------------

The shared network evaluates candidate actions in a variable-size legal list.
Its 79-element feature vector includes resources, production, prestige, market
conditions, the enabled module flags, weather, network connectivity, local
neighbor occupancy, candidate cost and gains, and action type. The architecture
is 79 → 48 → 24 → 1 with rectified hidden layers and a bounded sigmoid output.
Mini-batch Adam minimizes mean squared error against observed Monte Carlo
returns. A small heuristic prior ranks promising candidates.

The hybrid policy combines the neural and table estimates. Model checkpoints
record the feature schema version, architecture or value table, seed, training
episodes and module coverage. They can be exported, restored and continued in
the browser or Node.js.

Measured evaluation
-------------------

The included checkpoints were trained on 660 matches (34,756 observed
decisions) across three phases: variable-module self-play and held-in training
leagues with either all modules or base rules. Two separate seeded evaluation
tournaments contain 160 matches per scenario and 60 appearances per policy.

.. list-table::
   :header-rows: 1

   * - Model
     - Base win rate
     - Five-module win rate
   * - Monte Carlo search
     - 61.7%
     - 61.7%
   * - Hybrid learned strategy
     - 40.0%
     - 41.7%
   * - Learned Monte Carlo
     - 36.7%
     - 41.7%
   * - Neural value
     - 40.0%
     - 23.3%
   * - Balanced heuristic
     - 31.7%
     - 33.3%
   * - Random baseline
     - 0.0%
     - 0.0%

Every match result, its seed, seat lineup and final prestige is stored in JSON.
The base and five-module evaluations use distinct seeds, three seats per
match, and balanced policy appearances. The plotted intervals are approximate
Wilson 95% intervals. These agents were evaluated within Archipelago's original
simulator. The generic tabletop decision advisor uses the user's entered model.
