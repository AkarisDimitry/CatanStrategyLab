Development and reproducibility
===============================

.. code-block:: shell

   npm ci
   npm run format:check
   npm run check
   npm test
   npm run build
   npx playwright install chromium
   npm run test:web

The tests cover deterministic serialization, legal transitions, peer exchange,
all 32 original module combinations, Monte Carlo updates, neural learning,
seat scheduling, correlated-event advisor forecasts and the actual browser
play, advisor, training and replay workflows.

Train and reproduce results
---------------------------

.. code-block:: shell

   npm run train -- --episodes 300 --seed 2026 --mode self-play --learner both --modules base --rounds 30 --epochs 5 --history public/models/training_self_play.json
   npm run train -- --episodes 180 --seed 2027 --mode tournament --learner both --modules all --fixed --rounds 32 --epochs 5 --resume public/models/checkpoints.json --history public/models/training_league_modules.json
   npm run train -- --episodes 180 --seed 2028 --mode tournament --learner both --modules base --fixed --rounds 30 --epochs 5 --resume public/models/checkpoints.json --history public/models/training_league_base.json
   npm run tournament -- --games 160 --seed 3029 --players 3 --modules base --policies random,balanced,builder,merchant,search,mc,neural,hybrid --samples 12 --horizon 10 --candidates 5 --output public/examples/tournament_base.json
   npm run tournament -- --games 160 --seed 3030 --players 3 --modules all --policies random,balanced,builder,merchant,search,mc,neural,hybrid --samples 12 --horizon 10 --candidates 5 --output public/examples/tournament_modules.json
   npm run demo

The static gallery is computed from those recorded results::

   pip install -r examples/requirements.txt
   python examples/render_gallery.py

Build the GLPlot-style local documentation and browser site::

   pip install -r requirements-docs.txt
   npm run build
   sphinx-build -W -b html docs/source dist/docs

The production application, model checkpoints, recorded examples and the
Sphinx documentation are deployable as one static GitHub Pages artifact.
