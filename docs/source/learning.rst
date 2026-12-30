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

Ensemble decision coach
-----------------------

Select Ensemble consensus in the interactive coach to compare the three
specialized heuristics, Monte Carlo search, learned Monte Carlo and the neural
value network. The hybrid policy is available as an additional member. Each
selected model receives the same legal choices. A configurable shortlist
preserves screening-model favorites and action categories, and the coach shows
its coverage of the legal action set. All legal choices can be analyzed by
increasing the candidate limit. When multiple choices are available, ensemble
search evaluates at least four rollouts per shortlisted action before
allocating additional rollouts.

For :math:`N` common alternatives, model :math:`m` assigns midrank
:math:`r_{im}` to alternative :math:`i`, with rank one being best. Convert its
rank into a common preference score

.. math::

   q_{im} = \frac{N-r_{im}}{N-1}.

A sole legal alternative receives a score of one. With normalized positive
weights :math:`w_m`, the ensemble recommendation and disagreement are

.. math::

   C_i = \sum_m w_m q_{im}, \qquad
   D_i = \sqrt{\sum_m w_m(q_{im}-C_i)^2}.

The first-choice vote share is the sum of weights assigned to models that
rank an alternative first. Tied first choices split that model's vote equally.
The interface reports :math:`C_i` as a percentage, :math:`D_i` in percentage
points, the min/max midrank, the first-choice vote share and the lead over the
next alternative. Alternatives tied on the consensus score are reported as
shared leaders, allowing the user to recognize an undecided recommendation.

Ranks place heterogeneous model outputs on a comparable scale. The raw
heuristic, learned return and rollout utility scores retain their original units
in the individual-model breakdown. The selected agents may share training
experience and heuristic inputs, so their disagreement is an ensemble
diagnostic. The vote share measures first-choice agreement, while Monte Carlo
standard errors measure the sampling precision of the rollout estimator.
Each report retains the shared candidate list, member weights and individual
scores. User-defined positive weights are available through the TypeScript API.

See :doc:`advisor` for the separate ensemble of explicit decision scoring
models and forecast-parameter sensitivity applied to manually entered table
states. Both modes use the same normalized-rank consensus implementation.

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

Multiplayer Elo ratings
-----------------------

The rated tournament keeps a sequential Elo table for all selected policies.
New leagues start with 1500 points for each policy. For a player :math:`i`
with rating :math:`R_i`, the expected score against opponent :math:`j` is

.. math::

   P_{ij} = \frac{1}{1 + 10^{(R_j-R_i)/400}}.

The observed pairwise outcome :math:`S_{ij}` is one for a win, zero for a loss
and one half for a tie. The actual engine's winners take precedence, including
its resource-reserve tiebreak. For two nonwinning seats, final prestige determines
the pairwise outcome. Equal prestige produces a draw. In an :math:`n`-seat game,
all ratings change simultaneously from the pre-match values according to

.. math::

   R'_i = R_i + \frac{K}{n-1}\sum_{j\ne i}(S_{ij}-P_{ij}).

The default K-factor is 32. Averaging over opponents gives a standard two-player
Elo update in a duel and preserves the total rating in a multiplayer match.
The final result depends on the match order, opponents and K-factor. Each JSON
report records the initial ratings, every completed match and the full Elo
history, so the calculation can be reproduced from archived outcomes.

The browser retains the latest completed league locally when storage permits.
Start an independent league with default ratings, or explicitly continue the
last ratings using compatible policies, seat count, modules and game/search
settings with a different seed. The command line accepts ``--elo-from`` for
the same continuation workflow. See :doc:`development` for reproducible commands.

Controlled benchmark against Random
-----------------------------------

A focal policy competes against uniformly random legal-action controllers in
all other seats. Every policy uses exactly the same seed and focal-seat schedule
with a distinct seed for each game. The all-random control is always included.
For a three-seat game with 100 games per focal seat, each policy therefore
appears in 300 controlled matches. Winner shares are split among tied winners.
Wilson 95% intervals summarize win shares. The recorded paired lift compares
the focal win share with the control on the same seed and seat and includes a
normal-approximation interval across those paired observations.

For comparison with a fixed 1500-rated random opponent, let :math:`Q` be the
sum of the per-game mean pairwise scores in :math:`G` focal games. The smoothed
performance rating is

.. math::

   R_{\mathrm{random}} = 1500 + 400\log_{10}\left(\frac{Q+0.5}{G-Q+0.5}\right).

The half-point/half-loss prior makes the estimate finite for perfect or zero
scores. The random control estimates its empirical pairwise strength around
the fixed 1500 reference. Equal perfect samples produce equal performance
ratings, and additional games against stronger opponents can distinguish
undefeated policies. The dynamic league Elo and fixed-reference performance
ratings have separate interpretations.

Extended measured comparisons
-----------------------------

Two 960-match leagues (360 appearances per policy) and two 2,400-match random
benchmarks (300 appearances per focal policy) were generated with the archived
trained checkpoint, three seats and distinct evaluation seeds. The four datasets
contain 6,720 actual evaluation games.

.. list-table::
   :header-rows: 1

   * - Policy
     - Base final Elo
     - Five-module final Elo
     - Base league win rate
     - Five-module league win rate
   * - Monte Carlo search
     - 1671
     - 1767
     - 56.1%
     - 70.3%
   * - Learned Monte Carlo
     - 1611
     - 1666
     - 41.9%
     - 49.4%
   * - Hybrid learned strategy
     - 1679
     - 1525
     - 42.5%
     - 36.1%
   * - Neural value
     - 1570
     - 1599
     - 40.3%
     - 26.4%
   * - Expansion heuristic
     - 1563
     - 1527
     - 35.6%
     - 31.9%
   * - Balanced heuristic
     - 1537
     - 1538
     - 24.4%
     - 29.2%
   * - Commerce heuristic
     - 1520
     - 1536
     - 25.8%
     - 23.3%
   * - Random baseline
     - 849
     - 844
     - 0.0%
     - 0.0%

All seven nonrandom policies won 300 of 300 controlled matches in each
configuration, with an approximate 95% interval of 98.7–100.0%. The all-random
control had win shares of 31.7% (base) and 37.5% (all modules). Undefeated
strategies achieved a smoothed fixed-reference performance Elo of about 2612
in this sample. The search policy had the highest measured league win rate
in both configurations. The online final Elo values describe the recorded
rating trajectories and can change with new matches.

The `Rankings interface <https://akarisdimitry.github.io/CatanStrategyLab/#rankings>`__
displays the results interactively and can run new controlled benchmarks.
See :doc:`gallery` for the figure and downloadable data.
