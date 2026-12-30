Configurable tabletop advisor
=============================

The Table advisor view works with user-defined tabletop state and production
rules. It is a general resource-planning model. Enter the observed board,
resource names, current stock and moves you consider legal at your table.

Board inputs
------------

Create, remove and label hex cells using axial coordinates. For each cell,
choose a resource, an event trigger (or always/never), productive units owned by
you, yield per unit, owner label, and optional blocked status. The event editor
accepts arbitrary labels and relative weights. Event probabilities are
normalized from the total weight, and cells assigned to the same event produce
together. No particular dice or commercial board game's legality rules are
hard-coded.

Goals and candidates
--------------------

Each goal contains a resource recipe, utility value and maximum completion
count. Goals are evaluated in their displayed priority order when affordable.
The first goal defines the primary probability diagnostic. The optional reserve
switch postpones later goals until the primary goal has been completed once.

Enter candidate decisions with costs paid now, immediate resource gains,
immediate utility and optional changes to cell production capacity, yield or
blocked status. For example, select a region and add a development candidate,
then enter the applicable recipe from your table. An exchange candidate models
an explicit proposed trade. The waiting candidate is generated automatically.
The success-probability field also models a contingent exchange or placement.
A failed attempt leaves starting stock and production intact. Candidates that
exceed your current stock or have invalid resulting capacity are identified as
unavailable.

Monte Carlo evaluation
----------------------

The same seeded categorical event sequences are applied to each candidate.
For every simulated period, the model adds production from the triggered and
always-producing cells, then makes affordable goal purchases in priority order.
The resulting outcomes estimate mean utility, deviation, standard error, the
10th–90th percentile range, primary-goal completion probability, conditional
completion time, expected production and remaining resources.

.. math::

   \mathrm{ranking}=\mathbb{E}[U]+0.02\,\mathbb{E}[\mathrm{remaining\ units}]-\lambda\,\sigma(U)

The risk preference :math:`\lambda`, trial count, time horizon and seed are
editable. A goal achieved immediately has completion time zero. A reported
completion time is conditional on trials that reached it. Inputs can be saved
and imported as JSON in the browser. The displayed rankings depend on the
entered candidate choices, production assumptions and goal policy.

Ensemble decision and forecast uncertainty
------------------------------------------

Select Ensemble consensus & uncertainty in the Table advisor's Analysis
method. The advisor applies several explicit decision scoring models to the
same user-entered candidate choices. Each scoring model uses forecasts from
the same Monte Carlo simulation engine.

.. list-table::
   :header-rows: 1

   * - Decision model
     - Ranking criterion
   * - Risk-adjusted utility
     - Mean utility, small remaining-stock reward and the entered risk preference.
   * - Expected utility
     - Mean utility and the remaining-stock reward.
   * - Primary-goal reliability
     - Probability of completing the first goal.
   * - Early goal completion
     - Probability of completion multiplied by the normalized early-completion reward.
   * - Downside utility
     - Tenth percentile of utility outcomes.
   * - Expected production
     - Total expected resource production per simulated period.

The primary-goal criteria are available when at least one goal is entered.
The expected-production criterion is optional. Each selected model ranks the
same affordable candidates, using the same normalized midrank formula and
first-choice votes described in :doc:`learning`. The interface highlights tied
leaders, agreement across decision criteria and the spread of their ranks.

Forecast sensitivity
~~~~~~~~~~~~~~~~~~~~

The nominal model uses exactly the entered event weights and move-success
probabilities. Optional forecast variants are created in symmetric pairs.
For relative event spread :math:`\eta`, a positive event weight :math:`w_e`
is perturbed by a seeded factor

.. math::

   w'_e = w_e(1\pm\eta z_e), \qquad z_e\in[-1,1].

The weights are normalized to probabilities. Zero-weight events remain
impossible. For nontrivial contingent probabilities :math:`p` and absolute
uncertainty :math:`\theta`, the variant uses

.. math::

   p' = \operatorname{clip}_{[0,1]}(p\pm\theta z).

Fixed zero and one success probabilities remain fixed. Use zero spread for
known probabilities, including exact event frequencies. One forecast uses
only nominal inputs. Three, five, seven or nine requested forecasts include
additional complementary variations. Equivalent probability sets are counted
once. All variants use the same underlying seeded Monte Carlo draws, enabling
matched comparisons without changing the entered board or legal alternatives.

Decision criteria score the mean forecast diagnostics. A second consensus
reports how the risk-adjusted utility ranking changes across forecast variants.
The report includes separate quantities for each candidate.

* Mean expected utility and the between-forecast standard deviation and range
  of those mean values.
* Mean primary-goal probability and the minimum/maximum modeled probabilities.
* Decision-model and forecast first-choice vote shares and rank disagreement.
* Nominal Monte Carlo standard error, which describes finite-sample precision.
* Within-forecast utility deviation and total mixture deviation in the export.

For equal-weight forecast models :math:`m`, the mixture variance decomposes as

.. math::

   \operatorname{Var}(U)=\mathbb{E}_m[\operatorname{Var}(U\mid m)]
   +\operatorname{Var}_m(\mathbb{E}[U\mid m]).

The forecast range describes sensitivity to the configured uncertainty ranges.
Model vote fractions measure decision agreement. Monte Carlo standard errors
describe simulation sampling precision. Export the ensemble with its input
state, forecast parameters, member scores and candidate diagnostics for
reproducibility. Import an exported ensemble report to restore the input state
and analysis settings.

.. figure:: ../../public/examples/advisor_dashboard.png
   :alt: Manual example map, ranked choices, production forecasts and actual game replay
   :width: 100%

   An observed advisor example and original simulation measurements.
