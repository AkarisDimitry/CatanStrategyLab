TypeScript API
==============

Game engine
-----------

The engine exports serializable types, deterministic pseudo-random generators,
configuration validation and public immutable action transitions.

.. code-block:: typescript

   import { createGame, legalActions, applyAction,
            serializeGame, deserializeGame } from './src/engine/index.ts';

   const game = createGame({ players: ['A', 'B'], seed: 42,
                            modules: ['surveys', 'council'] });
   const next = applyAction(game, legalActions(game)[0]);
   const restored = deserializeGame(serializeGame(next));

``createGame(config?)``
   Construct a seeded complete state with selected modules.

``legalActions(state)``
   Enumerate decisions for the active actor or pending trade responder.

``applyAction(state, action)``
   Validate a legal choice and return the next state without mutating the input.

``reachableTiles(state, player)`` and ``score(state, player)``
   Inspect graph connectivity and current prestige.

``validateState(state)``, ``serializeGame(state)``, ``deserializeGame(json)``
   Validate and persist the full state.

AI and learning
---------------

.. code-block:: typescript

   import { Rng, legalActions } from './src/engine/index.ts';
   import { createModels, makePolicy } from './src/ai/index.ts';

   const models = createModels(42);
   const policy = makePolicy('search', models,
     { samples: 36, horizon: 18, candidateLimit: 9 });
   const advice = policy.choose(game, legalActions(game), new Rng(42));

``playMatch(config, policies, options?)``
   Execute a complete headless game, with optional observed-state callbacks.

``trainModels(options, models?, onEpisode?)``
   Run episodic self-play or rotating-seat tournament learning, returning a
   model bundle and progress records.

``runTournament(options, models, onMatch?)``
   Schedule evaluation matches and aggregate measured wins, scores, intervals
   and seat appearances, plus an Elo table and complete rating history.

``rateMatches(policies, matches, options?)``
   Reconstruct an Elo report from previously recorded outcomes. The optional
   Elo options specify the K-factor and initial ratings.

``continueElo(previous, next)``
   Provide initial ratings for a compatible new tournament with a different seed.

``runRandomBenchmark(options, models, onMatch?)``
   Evaluate focal policies against random opponents using the same distinct
   seed/seat schedule for each policy. Return win shares, paired control lift,
   final-score averages, pairwise scores and random-reference performance Elo.

.. code-block:: typescript

   import { createModels, runRandomBenchmark, runTournament } from './src/ai/index.ts';

   const models = createModels(42);
   const scenario = { policies: ['random', 'balanced', 'neural'] as const,
     players: 3, seed: 42, modules: [], targetScore: 15, maxRounds: 35 };
   const league = runTournament({ ...scenario, policies: [...scenario.policies],
     games: 60, elo: { kFactor: 32 } }, models);
   const baseline = runRandomBenchmark({ ...scenario, policies: [...scenario.policies],
     seed: 43, gamesPerSeat: 20 }, models);
   console.log(league.elo.standings, baseline.standings);

``exportModels(models)`` and ``importModels(checkpoints)``
   Persist or reconstruct the validated neural and Monte Carlo models.

``rankEnsemble(state, models, options?)``
   Apply the selected strategy models to a shared candidate pool and return
   normalized-rank consensus, model votes, rank spread, tied leaders, coverage,
   and individual model scores including available rollout sampling diagnostics.
   ``options.members`` accepts policy identifiers and optional positive weights.

.. code-block:: typescript

   import { rankEnsemble } from './src/ai/index.ts';
   const result = rankEnsemble(game, models, {
     members: [{ policy: 'search' }, { policy: 'mc' }, { policy: 'neural' }],
     candidateLimit: 24,
     seed: 42,
   });
   console.log(result.leaders, result.ranking[0].predictions);

``aggregateRankings(alternatives, evaluations)``
   Aggregate fully scored alternatives into normalized midranks, weighted
   consensus, top votes and disagreement using a model-independent scale.

Table advisor
-------------

.. code-block:: typescript

   import { createTableModel, adviseTable } from './src/advisor/index.ts';

   const model = createTableModel();
   const results = adviseTable(model);
   console.log(results.ranking[0]);

``createTableModel()`` supplies an editable example. ``validateTableModel(model)``
checks resource vectors, unique event identifiers, map coordinates and legal
candidate inputs. ``adviseTable(model)`` returns the ranked outcome statistics
and expected production. ``placementCandidate(model, id, cell, cost, value)``
constructs an explicit productive-region candidate with a user-defined recipe.

``adviseTableEnsemble(model, options?)``
   Compare decision scoring models and distinct forecast variants. The result
   contains the nominal advisor result, forecast parameters, decision and
   forecast consensus, utility and goal probability ranges, and variance
   diagnostics. Configure the number of complementary forecast pairs and
   uncertainty spreads for event weights and contingent move success.

.. code-block:: typescript

   import { createTableModel, adviseTableEnsemble } from './src/advisor/index.ts';
   const example = createTableModel();
   const comparison = adviseTableEnsemble(example, {
     members: [{ model: 'risk-adjusted' }, { model: 'goal-reliability' },
               { model: 'downside' }],
     forecastPairs: 2, eventSpread: 0.10, successSpread: 0.15,
   });
   console.log(comparison.decisionConsensus.leaders, comparison.ranking);
