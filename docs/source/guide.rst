User guide
==========

Start an expedition
-------------------

The browser application is a complete local game and simulation environment. Use
Play to choose a map seed, two to six players, optional modules, prestige target
and round limit. Assign a human or AI controller to every seat. A controller can
be changed during play.

Select a region on the graphical board to inspect its resource, richness,
depot or concealed status. The legal action list can be filtered by category
and region. The highlighted player receives income and takes two actions.
Choose a move to execute it, or use Advance AI and Auto-play AI for automated
seats. A pending peer exchange asks the partner to accept or decline the offer.

The decision coach analyzes the current legal list using the selected model.
Monte Carlo search reports mean rollout utility, sample count and standard
error. Learned models return an estimated value. A recommended move can be
played directly when the acting seat is human.

Choose **Ensemble consensus** in the coach's model selector to analyze a move
using multiple models. Select the contributing agents, candidate coverage and
search budget. The result shows a consensus rank score, first-choice vote share,
inter-model rank disagreement and the lead over the next alternative. When
several moves tie on consensus, the coach displays the shared leaders. Expand
the model breakdown to compare individual predictions or export the analysis.

Use Save state to export the complete current game as JSON. Load state validates
the imported board, network, resources and turn state. The current game is also
saved in the browser. Local human-controlled seats support hot-seat play.

Practice optional modules
-------------------------

The Learn view describes the five original modules and provides practice
buttons. Each module changes the legal action set and the state-transition
engine. Enable any combination. The automated tests run actual matches for all
32 combinations.

For the separately configurable tabletop planner, see :doc:`advisor`.
Its Ensemble analysis method combines decision criteria with a configurable
forecast sensitivity ensemble using the board state and legal alternatives
you enter.

Evaluate strategies and continue Elo
------------------------------------

Use Training to choose the competing models, enabled modules, number of seats,
match count and Elo K-factor. The ratings begin at 1500 and update after each
completed match. The tournament shows the live ranking, measured wins, Elo
changes and rating history. Completed results can be exported as JSON and are
saved locally when browser storage is available. To continue the latest league,
select its continuation checkbox, keep the same scenario and choose a new seed.

The `Rankings view <https://akarisdimitry.github.io/CatanStrategyLab/#rankings>`__
shows the larger archived leagues and controlled random-opponent comparisons
for base rules and all five modules. Choose focal models, a seat count and the
number of games per seat to run your own benchmark against random opponents.
The all-random control uses the same seed/seat schedule. See :doc:`learning`
for the rating equations and interpretation of the results.

Local development
-----------------

Use Node.js 22.18 or newer::

   npm ci
   npm run dev

The production site is generated with ``npm run build``. It runs in the
browser. Training, tournaments and search use background Web Workers.
