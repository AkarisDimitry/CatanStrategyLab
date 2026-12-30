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

Local development
-----------------

Use Node.js 22.18 or newer::

   npm ci
   npm run dev

The production site is generated with ``npm run build``. It runs in the
browser. Training, tournaments and search use background Web Workers.
