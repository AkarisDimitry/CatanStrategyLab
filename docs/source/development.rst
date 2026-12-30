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
seat scheduling, zero-sum multiplayer Elo, paired random-opponent benchmarks,
correlated-event advisor forecasts, common-candidate ensemble ranks, tied votes,
forecast-sensitive tabletop decisions and actual browser play, advisor,
training, rating continuation, rankings and replay workflows.

Train and reproduce results
---------------------------

.. code-block:: shell

   npm run train -- --episodes 300 --seed 2026 --mode self-play --learner both --modules base --rounds 30 --epochs 5 --history public/models/training_self_play.json
   npm run train -- --episodes 180 --seed 2027 --mode tournament --learner both --modules all --fixed --rounds 32 --epochs 5 --resume public/models/checkpoints.json --history public/models/training_league_modules.json
   npm run train -- --episodes 180 --seed 2028 --mode tournament --learner both --modules base --fixed --rounds 30 --epochs 5 --resume public/models/checkpoints.json --history public/models/training_league_base.json
   npm run tournament -- --games 160 --seed 3029 --players 3 --modules base --policies random,balanced,builder,merchant,search,mc,neural,hybrid --samples 12 --horizon 10 --candidates 5 --output public/examples/tournament_base.json
   npm run tournament -- --games 160 --seed 3030 --players 3 --modules all --policies random,balanced,builder,merchant,search,mc,neural,hybrid --samples 12 --horizon 10 --candidates 5 --output public/examples/tournament_modules.json
   npm run tournament -- --games 960 --players 3 --seed 4101 --modules base --policies random,balanced,builder,merchant,search,mc,neural,hybrid --samples 12 --horizon 10 --candidates 5 --elo-k 32 --output public/examples/elo_base.json
   npm run tournament -- --games 960 --players 3 --seed 4102 --modules all --policies random,balanced,builder,merchant,search,mc,neural,hybrid --samples 12 --horizon 10 --candidates 5 --elo-k 32 --output public/examples/elo_modules.json
   npm run benchmark -- --games-per-seat 100 --players 3 --seed 4201 --modules base --output public/examples/random_benchmark_base.json
   npm run benchmark -- --games-per-seat 100 --players 3 --seed 4202 --modules all --output public/examples/random_benchmark_modules.json
   npm run demo
   npm run demo:ensemble

To continue a completed rated league, use the previous Elo result and the
same scenario and search settings with a new seed.

.. code-block:: shell

   npm run tournament -- --games 960 --players 3 --seed 4103 --modules base --policies random,balanced,builder,merchant,search,mc,neural,hybrid --samples 12 --horizon 10 --candidates 5 --elo-from public/examples/elo_base.json --output elo_continued.json

The static gallery is computed from those recorded results::

   pip install -r examples/requirements.txt
   python examples/render_gallery.py

Build the GLPlot-style local documentation and browser site::

   pip install -r requirements-docs.txt
   npm run build
   sphinx-build -W -b html docs/source dist/docs

The production application, model checkpoints, recorded examples and the
Sphinx documentation are deployable as one static GitHub Pages artifact.
