/*
 * Draftroom engine: deterministic Fearless best-of-five draft rules, role
 * coverage by bipartite matching, heuristic recommendations and JSON validation.
 * No network, randomness, timers or model calls live in this file.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.DraftEngine = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var VERSION = 1;
  var MAX_GAMES = 5;
  var ROLE_LIST = [
    { id: 'TOP', name: 'Top' },
    { id: 'JUNGLE', name: 'Jungle' },
    { id: 'MID', name: 'Mid' },
    { id: 'BOT', name: 'Bot' },
    { id: 'SUPPORT', name: 'Support' }
  ];
  var ROLE_IDS = ROLE_LIST.map(function (r) { return r.id; });
  var ROLE_NAMES = {};
  ROLE_LIST.forEach(function (r) { ROLE_NAMES[r.id] = r.name; });

  // Standard Fearless draft order: six bans, six picks, four bans, four picks.
  var TURN_ORDER = [
    ['blue', 'ban'], ['red', 'ban'], ['blue', 'ban'], ['red', 'ban'], ['blue', 'ban'], ['red', 'ban'],
    ['blue', 'pick'], ['red', 'pick'], ['red', 'pick'], ['blue', 'pick'], ['blue', 'pick'], ['red', 'pick'],
    ['red', 'ban'], ['blue', 'ban'], ['red', 'ban'], ['blue', 'ban'],
    ['red', 'pick'], ['blue', 'pick'], ['blue', 'pick'], ['red', 'pick']
  ].map(function (t) { return { team: t[0], type: t[1] }; });

  var TURN_LABELS = [
    'Blue ban 1', 'Red ban 1', 'Blue ban 2', 'Red ban 2', 'Blue ban 3', 'Red ban 3',
    'Blue pick 1', 'Red pick 1', 'Red pick 2', 'Blue pick 2', 'Blue pick 3', 'Red pick 3',
    'Red ban 4', 'Blue ban 4', 'Red ban 5', 'Blue ban 5',
    'Red pick 4', 'Blue pick 4', 'Blue pick 5', 'Red pick 5'
  ];

  function DraftError(message, code) {
    this.name = 'DraftError';
    this.message = message;
    this.code = code || 'illegal';
  }
  DraftError.prototype = Object.create(Error.prototype);
  DraftError.prototype.constructor = DraftError;

  function clone(value) { return JSON.parse(JSON.stringify(value)); }
  function cap(value) { return value ? value.charAt(0).toUpperCase() + value.slice(1) : value; }
  function other(team) { return team === 'blue' ? 'red' : 'blue'; }
  function roleName(id) { return ROLE_NAMES[id] || id; }

  function joinAnd(items) {
    if (items.length === 0) return '';
    if (items.length === 1) return items[0];
    if (items.length === 2) return items[0] + ' and ' + items[1];
    return items.slice(0, -1).join(', ') + ', and ' + items[items.length - 1];
  }

  function poolMap(state) {
    var map = {};
    state.pool.forEach(function (c) { map[c.id] = c; });
    return map;
  }

  function currentGame(state) {
    return state.games[state.games.length - 1];
  }

  function getStatus(state) {
    if (state.complete) {
      return { seriesComplete: true, awaitingClose: false, gameNumber: MAX_GAMES, actionIndex: 20, turn: null };
    }
    var gameIndex = state.games.length - 1;
    var game = state.games[gameIndex];
    var index = game.actions.length;
    if (index >= TURN_ORDER.length) {
      return { seriesComplete: false, awaitingClose: true, gameNumber: gameIndex + 1, gameIndex: gameIndex, actionIndex: 20, turn: null };
    }
    return {
      seriesComplete: false, awaitingClose: false, gameNumber: gameIndex + 1, gameIndex: gameIndex,
      actionIndex: index, turn: TURN_ORDER[index], label: TURN_LABELS[index]
    };
  }

  function picksInGame(state, gameIndex) {
    var out = [];
    state.games[gameIndex].actions.forEach(function (a) { if (a.type === 'pick') out.push(a); });
    return out;
  }

  function bansInGame(state, gameIndex) {
    var out = [];
    state.games[gameIndex].actions.forEach(function (a) { if (a.type === 'ban') out.push(a); });
    return out;
  }

  function pickedIds(state) {
    var set = {};
    state.games.forEach(function (g) {
      g.actions.forEach(function (a) { if (a.type === 'pick') set[a.champion] = true; });
    });
    return set;
  }

  function pickedInGame(state, gameIndex, team) {
    var set = {};
    state.games[gameIndex].actions.forEach(function (a) {
      if (a.type === 'pick' && (!team || a.team === team)) set[a.role] = a;
    });
    return set;
  }

  function findPickGame(state, championId) {
    for (var i = 0; i < state.games.length; i++) {
      var acts = state.games[i].actions;
      for (var j = 0; j < acts.length; j++) {
        if (acts[j].type === 'pick' && acts[j].champion === championId) return i + 1;
      }
    }
    return 0;
  }

  function emptyRoleCounts() {
    var o = {};
    ROLE_IDS.forEach(function (r) { o[r] = 0; });
    return o;
  }

  /* Roles still unfilled for a team in the current game, plus one slot per
     remaining future game. */
  function roleNeeds(state, team, gameIndex) {
    var gi = gameIndex == null ? state.games.length - 1 : gameIndex;
    var futureGames = MAX_GAMES - 1 - gi;
    var filled = pickedInGame(state, gi, team);
    var needs = {};
    ROLE_IDS.forEach(function (r) {
      var current = filled[r] ? 0 : 1;
      needs[r] = { current: current, future: futureGames, total: current + futureGames };
    });
    return needs;
  }

  /* Maximum bipartite matching between legal champions and role slots.
     A champion can fill at most one slot in the rest of the series. Champions
     banned in the current game may only fill future-game slots. */
  function matchSlots(champions, banned, slots) {
    var match = new Array(slots.length).fill(null);

    function tryChampion(ci, seen) {
      var c = champions[ci];
      for (var si = 0; si < slots.length; si++) {
        if (seen[si]) continue;
        var slot = slots[si];
        if (c.roles.indexOf(slot.role) === -1) continue;
        if (!slot.future && banned[c.id]) continue;
        seen[si] = true;
        if (match[si] === null || tryChampion(match[si], seen)) {
          match[si] = ci;
          return true;
        }
      }
      return false;
    }

    var count = 0;
    for (var i = 0; i < champions.length; i++) {
      if (tryChampion(i, {})) count++;
    }
    return count;
  }

  function seriesSlots(needs) {
    var slots = [];
    ROLE_IDS.forEach(function (r) {
      for (var i = 0; i < needs[r].current; i++) slots.push({ role: r, future: false });
      for (var j = 0; j < needs[r].future; j++) slots.push({ role: r, future: true });
    });
    return slots;
  }

  function subsetRoles(mask) {
    var out = [];
    ROLE_IDS.forEach(function (r, i) { if (mask & (1 << i)) out.push(r); });
    return out;
  }

  /* Hall inspection over every non-empty subset of the five roles. It finds
     the tightest collision, e.g. two roles whose only remaining cover is the
     same flex champion. Bans are ignored for this necessary-condition check;
     the matching itself enforces bans. */
  function hallInspection(pool, picked, banned, needs) {
    var worst = null;
    for (var mask = 1; mask < 32; mask++) {
      var roles = subsetRoles(mask);
      var required = 0;
      var futureRequired = 0;
      roles.forEach(function (r) { required += needs[r].total; futureRequired += needs[r].future; });
      if (required === 0) continue;
      var eligible = pool.filter(function (c) {
        if (picked[c.id]) return false;
        return c.roles.some(function (r) { return roles.indexOf(r) !== -1; });
      });
      var unbanned = eligible.filter(function (c) { return !banned[c.id]; });
      var bannedEligible = eligible.length - unbanned.length;
      // Banned champions can only help future games. When there are no future
      // slots they are irrelevant; otherwise at most futureRequired of them can
      // fill slots in this subset.
      var capacity = futureRequired === 0 ? unbanned.length : unbanned.length + Math.min(bannedEligible, futureRequired);
      var neighbors = futureRequired === 0 ? unbanned : eligible;
      var slack = capacity - required;
      var candidate = { roles: roles, required: required, neighbors: neighbors, capacity: capacity, slack: slack };
      if (!worst ||
          candidate.slack < worst.slack ||
          (candidate.slack === worst.slack && candidate.required > worst.required) ||
          (candidate.slack === worst.slack && candidate.required === worst.required && candidate.neighbors.length < worst.neighbors.length)) {
        worst = candidate;
      }
    }
    return worst;
  }

  function computeCoverage(state, team) {
    var gi = state.games.length - 1;
    var needs = roleNeeds(state, team, gi);
    var picked = pickedIds(state);
    var banned = {};
    bansInGame(state, gi).forEach(function (b) { if (b.team === team) banned[b.champion] = true; });
    // Bans remove a champion for both teams in the current game.
    var currentBans = {};
    bansInGame(state, gi).forEach(function (b) { currentBans[b.champion] = true; });
    var available = state.pool.filter(function (c) { return !picked[c.id]; });
    var slots = seriesSlots(needs);
    var matched = matchSlots(available, currentBans, slots);
    var total = slots.length;
    var deficit = total - matched;

    var hall = hallInspection(state.pool, picked, currentBans, needs);

    // A current-game slot is blocked if bans leave fewer legal champions for it.
    var legalNow = available.filter(function (c) { return !currentBans[c.id]; });
    var bannedShortage = [];
    ROLE_IDS.forEach(function (r) {
      if (needs[r].current > 0) {
        var n = legalNow.filter(function (c) { return c.roles.indexOf(r) !== -1; }).length;
        if (n < needs[r].current) bannedShortage.push(r);
      }
    });

    var byRoleNow = {};
    ROLE_IDS.forEach(function (r) {
      byRoleNow[r] = legalNow.filter(function (c) { return c.roles.indexOf(r) !== -1; });
    });

    return {
      team: team,
      gameNumber: gi + 1,
      needs: needs,
      total: total,
      matched: matched,
      deficit: deficit,
      covered: deficit === 0,
      hall: hall,
      bannedShortage: bannedShortage,
      available: available,
      legalNow: legalNow,
      byRoleNow: byRoleNow,
      readOnly: false
    };
  }

  function coverageNeedsByTeam(state, team) {
    // Bans always apply to both teams in the current game, so the same set is
    // used regardless of which team owns the ban.
    return computeCoverage(state, team);
  }

  function describeCoverage(cov) {
    var hall = cov.hall;
    var roleText = hall ? hall.roles.map(roleName) : [];
    var rolePhrase = joinAnd(roleText);
    var names = hall ? hall.neighbors.map(function (c) { return c.name; }) : [];
    var shown = names.length > 5 ? names.slice(0, 5).concat([names.length - 5 + ' more']) : names;
    var namePhrase = shown.length ? joinAnd(shown) : 'no legal champion';

    if (cov.deficit > 0) {
      if (hall && hall.slack < 0) {
        var only = hall.neighbors.length === 1
          ? namePhrase + ' is the only legal champion who can play ' + (roleText.length === 1 ? 'that role' : 'those roles')
          : 'only ' + namePhrase + ' can play ' + (roleText.length === 1 ? 'that role' : 'either role');
        var needVerb = roleText.length === 1 ? 'needs' : 'need';
        return 'Short by ' + (-hall.slack) + '. ' + cap(rolePhrase) + ' ' + needVerb + ' ' + hall.required +
          ' more series slot' + (hall.required === 1 ? '' : 's') + ', but ' + only + '.';
      }
      if (cov.bannedShortage.length) {
        return 'Bans close the current-game door. ' + cap(joinAnd(cov.bannedShortage.map(roleName))) +
          ' still need' + (cov.bannedShortage.length === 1 ? 's' : '') +
          ' a champion this game, and every legal option there is banned.';
      }
      return 'Short by ' + cov.deficit + '. Only ' + cov.matched + ' of ' + cov.total +
        ' remaining series slots can be filled by distinct legal champions.';
    }

    if (hall && hall.slack <= 1) {
      if (hall.required === 1) {
        return 'Thin cover. ' + cap(rolePhrase) + ' has ' + (cov.gameNumber >= MAX_GAMES ? 'its last series slot' : 'one more series slot') +
          ' and ' + (hall.neighbors.length === 1 ? namePhrase + ' is the only remaining cover.' : 'only ' + namePhrase + ' can fill it.');
      }
      var verb = roleText.length === 1 ? 'needs' : 'need';
      return 'Fragile. ' + cap(rolePhrase) + ' ' + verb + ' ' + hall.required +
        ' more series slots, with only ' + namePhrase + ' able to cover ' +
        (roleText.length === 1 ? 'that role' : (hall.neighbors.length === 1 ? 'either role' : 'those roles')) +
        '. One more ban or pick uses up that cover.';
    }

    return 'No Hall collision. ' + cov.matched + ' of ' + cov.total +
      ' remaining series slots can be filled by distinct legal champions.';
  }

  function coverageSummary(cov) {
    if (!cov) return 'No coverage data.';
    if (cov.covered) {
      return 'Covers ' + cov.matched + ' of ' + cov.total + ' remaining series slot' + (cov.total === 1 ? '' : 's') + '.';
    }
    return 'Short by ' + cov.deficit + ' of ' + cov.total + ' remaining series slots.';
  }

  function openRoles(state, team) {
    var gi = state.games.length - 1;
    var filled = pickedInGame(state, gi, team);
    return ROLE_IDS.filter(function (r) { return !filled[r]; });
  }

  function validateAction(state, action) {
    var st = getStatus(state);
    if (st.seriesComplete) return { ok: false, error: 'The series is complete. Undo the last close or start a new series.' };
    if (st.awaitingClose) return { ok: false, error: 'Game ' + st.gameNumber + ' has all 20 actions. Close the game before drafting the next one.' };
    if (!action || !action.champion) return { ok: false, error: 'Choose a champion before committing.' };
    var turn = st.turn;
    var team = action.team;
    var type = action.type;
    if (team !== turn.team) {
      return { ok: false, error: cap(turn.team) + ' has the turn: ' + TURN_LABELS[st.actionIndex].toLowerCase() + '. ' + cap(team) + ' cannot ' + type + ' now.' };
    }
    if (type !== turn.type) {
      return { ok: false, error: cap(turn.team) + ' must ' + turn.type + ' now, not ' + type + '. ' + turn.team.charAt(0).toUpperCase() + turn.team.slice(1) + ' ' + TURN_LABELS[st.actionIndex].toLowerCase().split(' ').slice(1).join(' ') + ' is the current slot.' };
    }
    var map = poolMap(state);
    var champ = map[action.champion];
    if (!champ) return { ok: false, error: 'That champion is not in the pool.' };

    var gi = st.gameIndex;
    var currentBans = {};
    bansInGame(state, gi).forEach(function (b) { currentBans[b.champion] = b; });
    var picked = pickedIds(state);

    if (type === 'ban') {
      if (currentBans[champ.id]) {
        return { ok: false, error: champ.name + ' is already banned in Game ' + st.gameNumber + '. Bans reset after the game; choose another champion.' };
      }
      var pickGame = findPickGame(state, champ.id);
      if (pickGame) {
        return { ok: false, error: champ.name + ' was picked in Game ' + pickGame + '. Picks stay locked for the whole series, so there is nothing to ban.' };
      }
      return { ok: true };
    }

    // Pick
    if (currentBans[champ.id]) {
      return { ok: false, error: champ.name + ' is banned in Game ' + st.gameNumber + '. Choose another champion or wait for the next game.' };
    }
    var pickedGame = findPickGame(state, champ.id);
    if (pickedGame) {
      return { ok: false, error: champ.name + ' was picked in Game ' + pickedGame + '. Fearless locks it for both teams for the rest of the series.' };
    }
    if (!action.role) return { ok: false, error: 'Select an open role for ' + champ.name + '.' };
    if (ROLE_IDS.indexOf(action.role) === -1) return { ok: false, error: 'That role is not one of the five roles on this desk.' };
    if (champ.roles.indexOf(action.role) === -1) {
      return { ok: false, error: champ.name + ' cannot play ' + roleName(action.role) + '. ' + team.charAt(0).toUpperCase() + team.slice(1) + ' can plan ' + champ.name + ' in ' + joinAnd(champ.roles.map(roleName)) + '.' };
    }
    var filled = pickedInGame(state, gi, team);
    if (filled[action.role]) {
      return { ok: false, error: cap(team) + ' already planned ' + roleName(action.role) + ' in Game ' + st.gameNumber + ' with ' + map[filled[action.role].champion].name + '. Select an open role.' };
    }
    return { ok: true };
  }

  function applyCore(state, action, previewOnly) {
    // Candidate scoring only reads prior games, the pool and trace.
    // Copy the modified path for this private, discarded projection.
    var next;
    if (previewOnly) {
      next = Object.assign({}, state, {games: state.games.slice()});
      var last = currentGame(state);
      next.games[next.games.length - 1] = Object.assign({}, last, {actions:last.actions.slice()});
    } else {
      next = clone(state);
    }
    var clean = { team: action.team, type: action.type, champion: action.champion };
    if (action.type === 'pick') clean.role = action.role;
    currentGame(next).actions.push(clean);
    return next;
  }

  /* Heuristic recommendation for the current turn. It reads only the current
     state, never a recorded future action or result. Scores are not win
     probabilities. */
  function rankRecommendations(state) {
    var st = getStatus(state);
    if (!st.turn) return [];
    var turn = st.turn;
    var gi = st.gameIndex;
    var map = poolMap(state);
    var chosen = pickedIds(state);
    var currentBans = {};
    bansInGame(state, gi).forEach(function (b) { currentBans[b.champion] = true; });
    var rows = [];

    if (turn.type === 'ban') {
      var beforeOpp = computeCoverage(state, other(turn.team));
      state.pool.forEach(function (c) {
        if (chosen[c.id] || currentBans[c.id]) return;
        var action = { team: turn.team, type: 'ban', champion: c.id };
        var ok = validateAction(state, action);
        if (!ok.ok) return;
        var post = applyCore(state, action, true);
        var postOpp = computeCoverage(post, other(turn.team));
        var denial = Math.min(50, (state.strengths[other(turn.team)][c.id] || 0) * 10);
        var impact = (postOpp.deficit - beforeOpp.deficit) > 0 ? 8 : 0;
        var score = denial + impact;
        var played = c.roles.filter(function (r) { return !pickedInGame(state, gi, other(turn.team))[r]; });
        rows.push({
          action: action, champion: c, role: null, score: score,
          components: [
            { label: 'Opponent comfort', value: denial },
            { label: 'Current-game coverage hit', value: impact },
            { label: 'Flex tax', value: 0 }
          ],
          reason: (c.name + ' denies ' + cap(turn.team === 'blue' ? 'red' : 'blue') + ' a ' + (state.strengths[other(turn.team)][c.id] || 0) + '/5 comfort champion' +
            (impact ? ' and closes one current-game role.' : (played.length ? '. Bans reset after this game.' : '.')))
        });
      });
    } else {
      var roles = openRoles(state, turn.team);
      state.pool.forEach(function (c) {
        if (chosen[c.id] || currentBans[c.id]) return;
        roles.forEach(function (role) {
          if (c.roles.indexOf(role) === -1) return;
          var action = { team: turn.team, type: 'pick', champion: c.id, role: role };
          var ok = validateAction(state, action);
          if (!ok.ok) return;
          var post = applyCore(state, action, true);
          var cov = computeCoverage(post, turn.team);
          var strength = state.strengths[turn.team][c.id] || 0;
          var base = strength * 10;
          var coverageComponent = cov.covered ? 4 : -18 * (cov.deficit + 1);
          var otherOpen = roles.filter(function (r) { return r !== role && c.roles.indexOf(r) !== -1; });
          var currentOptionsForRole = state.pool.filter(function (o) {
            return !chosen[o.id] && !currentBans[o.id] && o.roles.indexOf(role) !== -1;
          }).length;
          var flexTax = otherOpen.length > 0 && currentOptionsForRole > 2 ? -2 : 0;
          var score = base + coverageComponent + flexTax;
          rows.push({
            action: action, champion: c, role: role, score: score,
            components: [
              { label: 'Comfort', value: base },
              { label: 'Series coverage after pick', value: coverageComponent },
              { label: 'Flex tax', value: flexTax }
            ],
            reason: (strength + '/5 comfort in ' + roleName(role) + '. ' +
              (cov.covered ? 'Series coverage holds after the pick.' : 'This pick leaves the roster short by ' + cov.deficit + '.') +
              (flexTax ? ' Uses a flex champion while the role still has ' + currentOptionsForRole + ' legal options.' : ''))
          });
        });
      });
    }

    rows.sort(function (a, b) {
      if (b.score !== a.score) return b.score - a.score;
      if (b.champion.name !== a.champion.name) return a.champion.name < b.champion.name ? -1 : 1;
      return a.role && b.role ? (a.role < b.role ? -1 : 1) : 0;
    });
    return rows;
  }

  function sameAction(a, b) {
    return a.team === b.team && a.type === b.type && a.champion === b.champion && (a.role || null) === (b.role || null);
  }

  function applyAction(state, action) {
    var check = validateAction(state, action);
    if (!check.ok) throw new DraftError(check.error);
    var st = getStatus(state);
    var ranking = rankRecommendations(state);
    var rankIndex = -1;
    for (var i = 0; i < ranking.length; i++) {
      if (sameAction(ranking[i].action, action)) { rankIndex = i; break; }
    }
    var next = applyCore(state, action);
    var map = poolMap(state);
    var chosen = ranking[rankIndex];
    var entry = {
      n: state.trace.length + 1,
      gameNumber: st.gameNumber,
      actionIndex: st.actionIndex,
      label: TURN_LABELS[st.actionIndex],
      team: action.team,
      type: action.type,
      champion: action.champion,
      championName: map[action.champion].name,
      role: action.role || null,
      score: chosen ? chosen.score : null,
      rank: rankIndex >= 0 ? rankIndex + 1 : null,
      evaluated: ranking.length,
      top: ranking.slice(0, 3).map(function (r) {
        return {
          champion: r.champion.id, championName: r.champion.name, role: r.role, score: r.score,
          components: r.components, reason: r.reason
        };
      }),
      reason: chosen ? chosen.reason : 'No heuristic score was available for this action.'
    };
    next.trace.push(entry);
    if (next.trace.length > 80) next.trace = next.trace.slice(next.trace.length - 80);
    return next;
  }

  function completeGame(state) {
    if (state.complete) throw new DraftError('The series is already complete.');
    var gi = state.games.length - 1;
    var game = state.games[gi];
    if (game.actions.length !== TURN_ORDER.length) {
      throw new DraftError('Game ' + (gi + 1) + ' has ' + game.actions.length + ' of 20 actions. Finish all bans and picks first.');
    }
    var next = clone(state);
    if (gi === MAX_GAMES - 1) {
      next.games[gi].complete = true;
      next.complete = true;
      return next;
    }
    next.games[gi].complete = true;
    next.games.push({ actions: [], complete: false });
    return next;
  }

  function candidatesFor(state, role) {
    var st = getStatus(state);
    if (!st.turn) return [];
    var picked = pickedIds(state);
    var bans = {};
    bansInGame(state, st.gameIndex).forEach(function (b) { bans[b.champion] = true; });
    var open = st.turn.type === 'pick' ? openRoles(state, st.turn.team) : [];
    return state.pool.filter(function (c) {
      if (picked[c.id] || bans[c.id]) return false;
      if (st.turn.type === 'pick') return open.indexOf(role) !== -1 && c.roles.indexOf(role) !== -1;
      return true;
    });
  }

  function allLegalForTurn(state) {
    var st = getStatus(state);
    if (!st.turn) return [];
    var picked = pickedIds(state);
    var bans = {};
    bansInGame(state, st.gameIndex).forEach(function (b) { bans[b.champion] = true; });
    if (st.turn.type === 'ban') {
      return state.pool.filter(function (c) { return !picked[c.id] && !bans[c.id]; });
    }
    var open = openRoles(state, st.turn.team);
    return state.pool.filter(function (c) {
      return !picked[c.id] && !bans[c.id] && c.roles.some(function (r) { return open.indexOf(r) !== -1; });
    });
  }

  function availabilityByRole(state) {
    var picked = pickedIds(state);
    var gi = state.games.length - 1;
    var bans = {};
    if (!state.complete) bansInGame(state, gi).forEach(function (b) { bans[b.champion] = true; });
    var byRole = {};
    ROLE_IDS.forEach(function (r) {
      byRole[r] = state.pool.filter(function (c) {
        return !picked[c.id] && !bans[c.id] && c.roles.indexOf(r) !== -1;
      });
    });
    return byRole;
  }

  /* One concrete legal completion of the current game's remaining picks.
     A completion is fixed only after the final ban, when no further bans can
     remove a champion. Each champion fills at most one open role across both
     teams, so the same champion never appears twice. */
  function completionPlan(state) {
    var st = getStatus(state);
    if (st.seriesComplete) {
      return { available: false, possible: false, teams: { blue: [], red: [] }, blockers: [], reason: 'The series is complete.' };
    }
    if (st.awaitingClose) {
      return { available: true, possible: true, teams: { blue: [], red: [] }, blockers: [], reason: '' };
    }
    if (!st.turn) {
      return { available: false, possible: false, teams: { blue: [], red: [] }, blockers: [], reason: 'The game is complete.' };
    }
    // The pool is fixed only once the last ban of this game is on the record.
    // Count recorded bans instead of trusting a turn index: after Blue ban 5 the
    // game holds 16 actions and all ten bans are done, so picks may be completed.
    var totalBans = TURN_ORDER.filter(function (t) { return t.type === 'ban'; }).length;
    var bansDone = bansInGame(state, state.games.length - 1).length;
    if (st.turn.type === 'ban' || bansDone < totalBans) {
      return { available: false, possible: false, teams: { blue: [], red: [] }, blockers: [], reason: 'Bans still remain in this game. A lineup cannot be fixed yet.' };
    }
    var picked = pickedIds(state);
    var banned = {};
    bansInGame(state, state.games.length - 1).forEach(function (b) { banned[b.champion] = true; });
    var available = state.pool.filter(function (c) { return !picked[c.id] && !banned[c.id]; });
    var slots = [];
    ['blue', 'red'].forEach(function (team) {
      openRoles(state, team).forEach(function (role) { slots.push({ team: team, role: role }); });
    });
    if (!slots.length) {
      return { available: true, possible: true, teams: { blue: [], red: [] }, blockers: [], reason: '' };
    }

    var options = {};
    slots.forEach(function (slot, i) {
      options[i] = available.filter(function (c) { return c.roles.indexOf(slot.role) !== -1; });
    });
    var order = slots.map(function (_, i) { return i; }).sort(function (a, b) {
      if (options[a].length !== options[b].length) return options[a].length - options[b].length;
      return a - b;
    });
    var used = {};
    var assigned = {};

    function place(n) {
      if (n === order.length) return true;
      var si = order[n];
      var list = options[si];
      for (var i = 0; i < list.length; i++) {
        var c = list[i];
        if (used[c.id]) continue;
        used[c.id] = true;
        assigned[si] = c;
        if (place(n + 1)) return true;
        delete used[c.id];
        delete assigned[si];
      }
      return false;
    }

    var possible = place(0);
    if (!possible) {
      var blockers = slots.filter(function (_, i) { return options[i].length === 0; }).map(function (slot) {
        return { team: slot.team, role: slot.role };
      });
      return {
        available: true, possible: false, teams: { blue: [], red: [] }, blockers: blockers,
        reason: blockers.length
          ? 'No legal champion remains for ' + blockers.map(function (b) { return cap(b.team) + ' ' + roleName(b.role); }).join(', ') + '.'
          : 'The remaining champions cannot cover every open role with distinct picks.'
      };
    }

    var teams = { blue: [], red: [] };
    slots.forEach(function (slot, i) {
      teams[slot.team].push({ team: slot.team, role: slot.role, champion: assigned[i].id, championName: assigned[i].name });
    });
    return { available: true, possible: true, teams: teams, blockers: [], reason: '' };
  }

  // A single champion cannot fill two roles, even when those roles are on opposite teams.
  function sharedPool(state) {
    var slots = [];
    ['blue','red'].forEach(function(team) {
      openRoles(state,team).forEach(function(role) { slots.push({team:team,role:role}); });
    });
    var picks = pickedIds(state);
    var locked = {};
    bansInGame(state,state.games.length-1).forEach(function(b){locked[b.champion]=true;});
    var candidates = state.pool.filter(function(c){return !picks[c.id] && !locked[c.id];});
    var matched = matchSlots(candidates,{},slots);
    var critical = [];
    // A champion is forced if removing them makes the best joint assignment smaller.
    if(matched===slots.length && slots.length){
      critical = candidates.filter(function(c){
        return matchSlots(candidates,{[c.id]:true},slots)<matched;
      }).map(function(c){return c.name;});
    }
    return {matched:matched,total:slots.length,critical:critical};
  }

  function evaluateCandidate(state, championId, role) {
    var st = getStatus(state);
    if (!st.turn) return { ok: false, error: 'No turn is open.' };
    var map = poolMap(state);
    var action = { team: st.turn.team, type: st.turn.type, champion: championId };
    if (st.turn.type === 'pick') action.role = role;
    var check = validateAction(state, action);
    if (!check.ok) return { ok: false, error: check.error };
    var post = applyCore(state, action);
    var focusTeam = st.turn.type === 'pick' ? st.turn.team : other(st.turn.team);
    var focusCov = computeCoverage(post, focusTeam);
    var otherCov = computeCoverage(post, other(focusTeam));
    var blueCov = focusTeam === 'blue' ? focusCov : otherCov;
    var redCov = focusTeam === 'red' ? focusCov : otherCov;
    var byRole = availabilityByRole(post);
    return {
      ok: true,
      action: action,
      champion: map[championId],
      post: post,
      focusTeam: focusTeam,
      focusCoverage: focusCov,
      otherCoverage: otherCov,
      coverage: { blue: blueCov, red: redCov },
      availableByRole: byRole,
      warning: describeCoverage(focusCov),
      verdict: coverageSummary(focusCov),
      completion: completionPlan(post)
    };
  }

  function previewCandidate(state, championId, role) {
    var result = evaluateCandidate(state, championId, role);
    if (!result.ok) return result;
    return {
      ok: true,
      action: result.action,
      champion: result.champion,
      focusTeam: result.focusTeam,
      coverage: result.focusCoverage,
      verdict: result.verdict,
      warning: result.warning,
      completion: result.completion
    };
  }

  /* ---------- scenarios: validation, import and export ---------- */

  function makeBlankState(pool, strengths) {
    return {
      version: VERSION,
      label: 'Sample series',
      provenance: 'synthetic',
      blue: { name: 'Harbor Nine', tag: 'HBR' },
      red: { name: 'Meridian', tag: 'MER' },
      pool: clone(pool),
      strengths: clone(strengths),
      games: [{ actions: [], complete: false }],
      complete: false,
      trace: []
    };
  }

  function validateStructure(raw) {
    var errors = [];
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return ['The scenario must be a JSON object.'];
    if (raw.version !== VERSION) errors.push('Scenario version must be 1.');
    if (raw.label != null && typeof raw.label !== 'string') errors.push('Scenario label must be text.');
    if (!raw.blue || typeof raw.blue.name !== 'string' || !raw.blue.name.trim()) errors.push('Blue team name is missing.');
    if (!raw.red || typeof raw.red.name !== 'string' || !raw.red.name.trim()) errors.push('Red team name is missing.');
    if (!Array.isArray(raw.pool) || raw.pool.length < 40) {
      errors.push('The pool needs at least 40 champions. Found ' + (Array.isArray(raw.pool) ? raw.pool.length : 0) + '.');
    } else {
      var ids = {};
      raw.pool.forEach(function (c, i) {
        var label = 'Pool row ' + (i + 1);
        if (!c || typeof c !== 'object') { errors.push(label + ' must be an object with id, name and roles.'); return; }
        if (typeof c.id !== 'string' || !/^[a-z0-9-]+$/.test(c.id)) errors.push(label + ': id must use lowercase letters, digits and hyphens.');
        else if (ids[c.id]) errors.push(label + ': duplicate champion id "' + c.id + '".');
        else ids[c.id] = true;
        if (typeof c.name !== 'string' || !c.name.trim()) errors.push(label + ': champion name is missing.');
        if (!Array.isArray(c.roles) || c.roles.length === 0) errors.push(label + ': at least one role is required.');
        else {
          var seen = {};
          c.roles.forEach(function (r) {
            if (ROLE_IDS.indexOf(r) === -1) errors.push(label + ': "' + r + '" is not a role. Use Top, Jungle, Mid, Bot or Support.');
            if (seen[r]) errors.push(label + ': role "' + r + '" is listed twice.');
            seen[r] = true;
          });
        }
      });
    }
    var idsForStrength = {};
    if (Array.isArray(raw.pool)) raw.pool.forEach(function (c) { if (c && c.id) idsForStrength[c.id] = true; });
    ['blue', 'red'].forEach(function (team) {
      if (!raw.strengths || !raw.strengths[team] || typeof raw.strengths[team] !== 'object' || Array.isArray(raw.strengths[team])) {
        errors.push('strengths.' + team + ' is missing.');
        return;
      }
      var s = raw.strengths[team];
      Object.keys(idsForStrength).forEach(function (id) {
        var v = s[id];
        if (typeof v !== 'number' || !isFinite(v) || Math.floor(v) !== v || v < 1 || v > 5) {
          errors.push('strengths.' + team + '.' + id + ' must be a whole number from 1 to 5. Found ' + JSON.stringify(v) + '.');
        }
      });
    });
    if (!Array.isArray(raw.games) || raw.games.length < 1 || raw.games.length > MAX_GAMES) {
      errors.push('games must contain between 1 and 5 games.');
    } else {
      raw.games.forEach(function (g, i) {
        if (!g || !Array.isArray(g.actions)) errors.push('Game ' + (i + 1) + ' has no actions array.');
        if (i < raw.games.length - 1 && (!g || g.complete !== true)) errors.push('Game ' + (i + 1) + ' is not marked complete, but later games exist.');
      });
    }
    if (typeof raw.complete !== 'boolean') errors.push('complete must be true or false.');
    return errors;
  }

  function validateAndRebuild(raw) {
    var structural = validateStructure(raw);
    if (structural.length) return { ok: false, errors: structural };
    var label = raw.label || 'Untitled series';
    var sim = {
      version: VERSION, label: label, provenance: 'synthetic',
      blue: { name: raw.blue.name.trim(), tag: typeof raw.blue.tag === 'string' ? raw.blue.tag : 'BLU' },
      red: { name: raw.red.name.trim(), tag: typeof raw.red.tag === 'string' ? raw.red.tag : 'RED' },
      pool: clone(raw.pool), strengths: clone(raw.strengths),
      games: [{ actions: [], complete: false }], complete: false, trace: []
    };
    var errors = [];
    for (var gi = 0; gi < raw.games.length && errors.length === 0; gi++) {
      var g = raw.games[gi];
      if (g.actions.length > TURN_ORDER.length) {
        errors.push('Game ' + (gi + 1) + ' has ' + g.actions.length + ' actions. A game has exactly 20.');
        break;
      }
      for (var ai = 0; ai < g.actions.length; ai++) {
        var a = g.actions[ai];
        try {
          if (!a || typeof a !== 'object') throw new DraftError('Action must be an object with team, type, champion and role for picks.');
          var valid = validateAction(sim, a);
          if (!valid.ok) throw new DraftError(valid.error);
          sim = applyCore(sim, a);
        } catch (e) {
          errors.push('Game ' + (gi + 1) + ', action ' + (ai + 1) + ': ' + e.message);
          break;
        }
      }
      if (errors.length) break;
      var isLast = gi === raw.games.length - 1;
      if (!isLast) {
        try { sim = completeGame(sim); }
        catch (e) { errors.push('Game ' + (gi + 1) + ': ' + e.message); }
      } else if (g.complete === true) {
        if (raw.complete !== true) { errors.push('Game ' + (gi + 1) + ' is marked complete but the series is not. Mark the series complete or clear the game flag.'); break; }
        try { sim = completeGame(sim); }
        catch (e) { errors.push('Game ' + (gi + 1) + ': ' + e.message); }
      } else if (raw.complete === true) {
        errors.push('The series is marked complete but Game ' + (gi + 1) + ' is still open.');
      }
    }
    if (!errors.length && raw.complete === true && !sim.complete) {
      errors.push('The series can only be complete after five closed games.');
    }
    if (errors.length) return { ok: false, errors: errors };
    sim.label = label;
    // The trace is audit history, not input to scoring or legality. Preserve a
    // bounded, object-only copy so an export/import round trip keeps it.
    if (Array.isArray(raw.trace)) {
      sim.trace = raw.trace.filter(function (e) { return e && typeof e === 'object'; }).slice(-80).map(function (e) { return clone(e); });
    }
    return { ok: true, state: sim, warnings: [] };
  }

  function parseScenarioJSON(text) {
    if (typeof text !== 'string' || !text.trim()) return { ok: false, errors: ['Paste a scenario or choose a JSON file first.'] };
    var raw;
    try { raw = JSON.parse(text); }
    catch (e) { return { ok: false, errors: ['That file is not valid JSON. ' + e.message] }; }
    return validateAndRebuild(raw);
  }

  function exportScenario(state) {
    var clean = clone(state);
    // Trace is part of the export so a coach can audit the recommendation history.
    return JSON.stringify(clean, null, 2);
  }

  /* ---------- session with undo ---------- */
  function createSession(state) {
    return { state: clone(state), past: [] };
  }

  function pushPast(session, snapshot) {
    session.past.push(snapshot);
    if (session.past.length > 80) session.past.shift();
  }

  function sessionCommit(session, action) {
    var snapshot = clone(session.state);
    var next;
    try { next = applyAction(session.state, action); }
    catch (e) { return { ok: false, error: e.message, code: e.code || 'illegal' }; }
    pushPast(session, snapshot);
    session.state = next;
    return { ok: true, state: next };
  }

  function sessionComplete(session) {
    var snapshot = clone(session.state);
    var next;
    try { next = completeGame(session.state); }
    catch (e) { return { ok: false, error: e.message, code: e.code || 'illegal' }; }
    pushPast(session, snapshot);
    session.state = next;
    return { ok: true, state: next };
  }

  function sessionUndo(session) {
    if (!session.past.length) return { ok: false, error: 'Nothing to undo yet.' };
    session.state = session.past.pop();
    return { ok: true, state: session.state };
  }

  function sessionReplace(session, state) {
    session.past = [];
    session.state = clone(state);
  }

  return {
    VERSION: VERSION, MAX_GAMES: MAX_GAMES, ROLE_LIST: ROLE_LIST, ROLE_IDS: ROLE_IDS,
    ROLE_NAMES: ROLE_NAMES, TURN_ORDER: TURN_ORDER, TURN_LABELS: TURN_LABELS,
    DraftError: DraftError, clone: clone, other: other, roleName: roleName,
    getStatus: getStatus, currentGame: currentGame, picksInGame: picksInGame,
    bansInGame: bansInGame, pickedIds: pickedIds, pickedInGame: pickedInGame,
    findPickGame: findPickGame, roleNeeds: roleNeeds, seriesSlots: seriesSlots,
    sharedPool: sharedPool, matchSlots: matchSlots, computeCoverage: computeCoverage, describeCoverage: describeCoverage, completionPlan: completionPlan,
    coverageSummary: coverageSummary, openRoles: openRoles, validateAction: validateAction,
    rankRecommendations: rankRecommendations, applyAction: applyAction, completeGame: completeGame,
    candidatesFor: candidatesFor, allLegalForTurn: allLegalForTurn, availabilityByRole: availabilityByRole,
    evaluateCandidate: evaluateCandidate, previewCandidate: previewCandidate,
    makeBlankState: makeBlankState, validateStructure: validateStructure,
    validateAndRebuild: validateAndRebuild, parseScenarioJSON: parseScenarioJSON,
    exportScenario: exportScenario, createSession: createSession, sessionCommit: sessionCommit,
    sessionComplete: sessionComplete, sessionUndo: sessionUndo, sessionReplace: sessionReplace
  };
});
