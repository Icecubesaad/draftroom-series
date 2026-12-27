/* Engine acceptance checks. Run from the project root:
 *   node tests/engine.test.cjs
 * These tests exercise the same engine.js loaded by index.html.
 */
'use strict';
const assert = require('assert');
const path = require('path');
const E = require(path.join(__dirname, '..', 'engine.js'));
const F = require(path.join(__dirname, '..', 'fixtures.js'));

let passed = 0;
function test(name, fn) {
  try {
    fn();
    passed++;
    console.log('ok - ' + name);
  } catch (error) {
    console.error('FAIL - ' + name);
    console.error(error && error.stack ? error.stack : error);
    process.exitCode = 1;
  }
}

function fresh() {
  const state = E.makeBlankState(F.SAMPLE_POOL, F.DEFAULT_STRENGTHS);
  state.blue = E.clone(F.SAMPLE_ROSTERS.blue);
  state.red = E.clone(F.SAMPLE_ROSTERS.red);
  return state;
}

function trainingBase() {
  const raw = {
    version: 1,
    label: 'Training replay · synthetic',
    blue: E.clone(F.SAMPLE_ROSTERS.blue),
    red: E.clone(F.SAMPLE_ROSTERS.red),
    pool: E.clone(F.SAMPLE_POOL),
    strengths: E.clone(F.DEFAULT_STRENGTHS),
    games: F.trainingPriorGames().map(function (actions) { return { actions: actions, complete: true }; }),
    complete: false
  };
  raw.games.push({ actions: [] });
  const result = E.validateAndRebuild(raw);
  if (!result.ok) throw new Error('Training base is not legal: ' + result.errors.join('; '));
  result.state.trace = [];
  return result.state;
}

function replayToDecision() {
  let state = trainingBase();
  F.trainingReplayActions().forEach(function (action) { state = E.applyAction(state, action); });
  return state;
}

test('sample data has 64 named champions and a standard 20-action order', function () {
  assert.strictEqual(F.SAMPLE_POOL.length, 64);
  assert.strictEqual(E.TURN_ORDER.length, 20);
  assert.deepStrictEqual(E.TURN_ORDER.map(function (t) { return t.team + ':' + t.type; }).slice(0, 8),
    ['blue:ban', 'red:ban', 'blue:ban', 'red:ban', 'blue:ban', 'red:ban', 'blue:pick', 'red:pick']);
  assert.deepStrictEqual(E.TURN_ORDER.slice(12).map(function (t) { return t.team + ':' + t.type; }),
    ['red:ban', 'blue:ban', 'red:ban', 'blue:ban', 'red:pick', 'blue:pick', 'blue:pick', 'red:pick']);
});

test('duplicate pick is rejected across the series', function () {
  let state = fresh();
  F.trainingPriorGames()[0].slice(0, 7).forEach(function (a) { state = E.applyAction(state, a); });
  const check = E.validateAction(state, { team: 'red', type: 'pick', champion: 'zeri', role: 'BOT' });
  assert.strictEqual(check.ok, false);
  assert.match(check.error, /was picked in Game 1/);
  assert.match(check.error, /Fearless locks it/);
});

test('bans reset between games, picks stay locked, closing is undoable', function () {
  let state = fresh();
  F.trainingPriorGames()[0].forEach(function (a) { state = E.applyAction(state, a); });
  const session = E.createSession(state);
  const closed = E.sessionComplete(session);
  assert.strictEqual(closed.ok, true);
  assert.strictEqual(E.getStatus(session.state).gameNumber, 2);
  assert.strictEqual(E.validateAction(session.state, { team: 'blue', type: 'ban', champion: 'camille' }).ok, true);
  // Advance a separate state past the opening bans to the first legal pick.
  let picking = session.state;
  F.trainingPriorGames()[1].slice(0,6).forEach(a => { picking = E.applyAction(picking,a); });
  assert.strictEqual(E.getStatus(picking).turn.type, 'pick');
  const locked = E.validateAction(picking, { team: 'blue', type: 'pick', champion: 'karma', role: 'SUPPORT' });
  assert.strictEqual(locked.ok, false);
  assert.match(locked.error, /Game 1/);
  const undone = E.sessionUndo(session);
  assert.strictEqual(undone.ok, true);
  const status = E.getStatus(session.state);
  assert.strictEqual(status.gameNumber, 1);
  assert.strictEqual(status.awaitingClose, true);
  assert.strictEqual(session.state.games.length, 1);
  assert.strictEqual(session.state.games[0].complete, false);
  assert.strictEqual(session.state.games[0].actions.length, 20);
});

test('role collision is rejected and a flex pick needs an open role', function () {
  const actions = F.trainingPriorGames()[0];
  let state = fresh();
  actions.slice(0, 18).forEach(function (a) { state = E.applyAction(state, a); });
  const collision = E.validateAction(state, { team: 'blue', type: 'pick', champion: 'jinx', role: 'BOT' });
  assert.strictEqual(collision.ok, false);
  assert.match(collision.error, /already planned Bot/);
  const wrongRole = E.validateAction(state, { team: 'blue', type: 'pick', champion: 'ksante', role: 'JUNGLE' });
  assert.strictEqual(wrongRole.ok, false);
  assert.match(wrongRole.error, /cannot play Jungle/);
  const legal = E.validateAction(state, { team: 'blue', type: 'pick', champion: 'ksante', role: 'TOP' });
  assert.strictEqual(legal.ok, true);
});

test('training replay reaches Game 5, Red ban 5, with 10 legal champions', function () {
  const state = replayToDecision();
  const status = E.getStatus(state);
  assert.strictEqual(status.gameNumber, 5);
  assert.strictEqual(status.actionIndex, 14);
  assert.strictEqual(status.turn.team, 'red');
  assert.strictEqual(status.turn.type, 'ban');
  assert.strictEqual(E.allLegalForTurn(state).length, 10);
  assert.deepStrictEqual(E.allLegalForTurn(state).map(function (c) { return c.name; }).sort(),
    ['Alistar', 'Caitlyn', 'Camille', 'Fiora', 'Milio', 'Nocturne', 'Renekton', 'Syndra', 'Varus', 'Xayah']);
});

test('bipartite matching exposes the same-champion collision for two roles', function () {
  let state = replayToDecision();
  const before = E.evaluateCandidate(state, 'milio', null);
  assert.strictEqual(before.ok, true);
  assert.strictEqual(before.focusCoverage.deficit, 0);
  assert.match(before.warning, /Fragile\. Jungle and Support need 2 more series slots/);
  assert.match(before.warning, /Nocturne and Alistar/);

  state = E.applyAction(state, { team: 'red', type: 'ban', champion: 'milio' });
  state = E.applyAction(state, { team: 'blue', type: 'ban', champion: 'nocturne' });
  const cov = E.computeCoverage(state, 'blue');
  assert.strictEqual(cov.total, 2);
  assert.strictEqual(cov.matched, 1);
  assert.strictEqual(cov.deficit, 1);
  assert.deepStrictEqual(cov.hall.roles, ['JUNGLE', 'SUPPORT']);
  assert.deepStrictEqual(cov.hall.neighbors.map(function (c) { return c.name; }), ['Alistar']);
  const text = E.describeCoverage(cov);
  assert.match(text, /Short by 1/);
  assert.match(text, /Alistar is the only legal champion/);
});

test('recommendation trace is deterministic and reads only the current state', function () {
  let state = replayToDecision();
  const before = E.rankRecommendations(state);
  const copy = E.clone(state);
  const again = E.rankRecommendations(copy);
  assert.deepStrictEqual(before.map(function (r) { return [r.champion.id, r.role, r.score]; }),
    again.map(function (r) { return [r.champion.id, r.role, r.score]; }));
  // The recorded holdout is not part of the state and cannot affect the score.
  const withHoldout = E.clone(state);
  withHoldout.holdoutActions = F.trainingFinalActions();
  const polluted = E.rankRecommendations(withHoldout);
  assert.deepStrictEqual(before.map(function (r) { return r.score; }), polluted.map(function (r) { return r.score; }));
  const picked = E.applyAction(state, { team: 'red', type: 'ban', champion: before[0].champion.id });
  const entry = picked.trace[picked.trace.length - 1];
  assert.strictEqual(entry.rank, 1);
  assert.ok(entry.evaluated >= 10);
  assert.ok(entry.top.length >= 1);
});

test('branch export persists through parse and continues legally', function () {
  let state = replayToDecision();
  state = E.applyAction(state, { team: 'red', type: 'ban', champion: 'milio' });
  const exported = E.exportScenario(state);
  const parsed = E.parseScenarioJSON(exported);
  assert.strictEqual(parsed.ok, true, (parsed.errors || []).join('; '));
  assert.deepStrictEqual(parsed.state, state);
  let continuing = parsed.state;
  continuing = E.applyAction(continuing, { team: 'blue', type: 'ban', champion: 'fiora' });
  continuing = E.applyAction(continuing, { team: 'red', type: 'pick', champion: 'camille', role: 'TOP' });
  continuing = E.applyAction(continuing, { team: 'blue', type: 'pick', champion: 'nocturne', role: 'JUNGLE' });
  continuing = E.applyAction(continuing, { team: 'blue', type: 'pick', champion: 'alistar', role: 'SUPPORT' });
  continuing = E.applyAction(continuing, { team: 'red', type: 'pick', champion: 'caitlyn', role: 'BOT' });
  assert.strictEqual(E.getStatus(continuing).awaitingClose, true);
  const session = E.createSession(continuing);
  const closed = E.sessionComplete(session);
  assert.strictEqual(closed.ok, true);
  assert.strictEqual(session.state.complete, true);
  const undone = E.sessionUndo(session);
  assert.strictEqual(undone.ok, true);
  assert.strictEqual(E.getStatus(session.state).gameNumber, 5);
  assert.strictEqual(E.getStatus(session.state).awaitingClose, true);
  const exportedAgain = E.parseScenarioJSON(E.exportScenario(continuing));
  assert.strictEqual(exportedAgain.ok, true);
  assert.strictEqual(exportedAgain.state.complete, false);
});

test('malformed and illegal imports report a cause and leave valid data usable', function () {
  assert.match(E.parseScenarioJSON('').errors[0], /Paste a scenario/);
  assert.match(E.parseScenarioJSON('{bad json').errors[0], /not valid JSON/);
  const good = replayToDecision();
  const broken = JSON.parse(E.exportScenario(good));
  broken.games[0].actions[6].champion = 'not-a-champion';
  const badChampion = E.parseScenarioJSON(JSON.stringify(broken));
  assert.strictEqual(badChampion.ok, false);
  assert.match(badChampion.errors[0], /Game 1, action 7/);
  broken.games[0].actions[6].champion = 'zeri';
  broken.games[1].actions[6].champion = 'zeri';
  const duplicate = E.parseScenarioJSON(JSON.stringify(broken));
  assert.strictEqual(duplicate.ok, false);
  assert.match(duplicate.errors[0], /already picked|was picked/);
  // A valid re-import after those failures still works.
  const retry = E.parseScenarioJSON(E.exportScenario(good));
  assert.strictEqual(retry.ok, true);
});

if (!process.exitCode) console.log('\n' + passed + ' engine checks passed.');
