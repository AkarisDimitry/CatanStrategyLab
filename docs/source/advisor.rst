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

.. figure:: ../../public/examples/advisor_dashboard.png
   :alt: Manual example map, ranked choices, production forecasts and actual game replay
   :width: 100%

   An observed advisor example and original simulation measurements.
