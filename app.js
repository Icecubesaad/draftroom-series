/* Draftroom interface. All state transitions go through DraftEngine. */
(function () {
  'use strict';

  var E = window.DraftEngine;
  var F = window.DraftFixtures;
  var STORE_AUTO = 'draftroom.autosave.v1';
  var STORE_SAVES = 'draftroom.saves.v1';
  var ROLE_IDS = E.ROLE_IDS;
  var MAX_GAMES = E.MAX_GAMES;

  function $(id) { return document.getElementById(id); }
  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function cap(value) { return value ? value.charAt(0).toUpperCase() + value.slice(1) : value; }
  function clone(value) { return JSON.parse(JSON.stringify(value)); }
  function roleIcon(role, cls) {
    return '<svg class="role-mark' + (cls ? ' ' + cls : '') + '" viewBox="0 0 32 32" aria-hidden="true" focusable="false"><use href="#role-' + role.toLowerCase() + '"></use></svg>';
  }
  function roleLabel(role) { return role ? E.roleName(role) : ''; }
  function signed(v) { return (v > 0 ? '+' : '') + v; }
  function prefersReduced() {
    return window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  function freshState() {
    return {
      version: 1,
      label: 'Sample series',
      provenance: 'synthetic',
      blue: clone(F.SAMPLE_ROSTERS.blue),
      red: clone(F.SAMPLE_ROSTERS.red),
      pool: clone(F.SAMPLE_POOL),
      strengths: clone(F.DEFAULT_STRENGTHS),
      games: [{ actions: [] }],
      complete: false,
      trace: []
    };
  }

  function storageAvailable() {
    try {
      var k = 'draftroom.probe';
      window.localStorage.setItem(k, '1');
      window.localStorage.removeItem(k);
      return true;
    } catch (e) { return false; }
  }

  var storageOk = storageAvailable();

  function readLocal(key) {
    if (!storageOk) return null;
    try { return window.localStorage.getItem(key); } catch (e) { return null; }
  }
  function writeLocal(key, value) {
    if (!storageOk) return false;
    try { window.localStorage.setItem(key, value); return true; } catch (e) { return false; }
  }

  function loadAutoState() {
    var text = readLocal(STORE_AUTO);
    if (!text) return null;
    var res = E.parseScenarioJSON(text);
    return res.ok ? res.state : null;
  }

  var ui = {
    session: null,
    activeRole: 'TOP',
    search: '',
    selectedId: null,
    focusId: null,
    pathA: null,
    pathB: null,
    replay: null,
    mobileTab: 'picks',
    dialogTab: 'pool',
    poolSearch: '',
    importErrors: [],
    importSuccess: '',
    toastTimer: null,
    scrollLock: false
  };

  function S() { return ui.session.state; }
  function editableTurn() {
    if (ui.replay) return null;
    var st = E.getStatus(S());
    return st.turn || null;
  }
  function canEdit() { return !!editableTurn(); }

  /* ---------- derived helpers ---------- */
  function championMap() {
    var map = {};
    S().pool.forEach(function (c) { map[c.id] = c; });
    return map;
  }
  function ensureRole() {
    var st = E.getStatus(S());
    if (st.turn && st.turn.type === 'pick') {
      var open = E.openRoles(S(), st.turn.team);
      if (open.indexOf(ui.activeRole) === -1) ui.activeRole = open[0] || null;
    } else if (!ui.activeRole) {
      ui.activeRole = 'TOP';
    }
  }
  function resetInteraction() {
    ui.selectedId = null;
    ui.focusId = null;
    ui.search = '';
    ui.pathA = null;
    ui.pathB = null;
    ensureRole();
  }
  function isPristine() {
    var s = S();
    return ui.session.past.length === 0 && s.games.length === 1 && s.games[0].actions.length === 0 && !s.complete;
  }

  function announce(message) {
    var el = $('announcer');
    el.textContent = '';
    window.setTimeout(function () { el.textContent = message; }, 30);
  }
  function toast(message, isError) {
    var el = $('toast');
    el.textContent = message;
    el.className = 'toast show' + (isError ? ' error' : '');
    window.clearTimeout(ui.toastTimer);
    ui.toastTimer = window.setTimeout(function () { el.className = 'toast'; }, isError ? 4200 : 2800);
  }

  function saveAuto() {
    if (ui.replay) return;
    var ok = writeLocal(STORE_AUTO, E.exportScenario(S()));
    updateSaveState(ok);
  }
  function updateSaveState(forcedOk) {
    var el = $('save-state');
    if (!storageOk) { el.textContent = 'Not saved: browser storage is blocked'; return; }
    if (forcedOk === false) { el.textContent = 'Not saved: browser storage is full'; return; }
    el.textContent = 'Saved in this browser';
  }

  /* ---------- clock ---------- */
  function teamSpan(team) { return '<span class="turn-' + team + '">' + cap(team) + '</span>'; }

  function renderClock() {
    var s = S();
    var st = E.getStatus(s);
    var main = $('clock-main');
    var actions = $('clock-actions');
    var sentence, detail, gameText, actionHtml;

    if (ui.replay) {
      var total = ui.replay.actions.length;
      var idx = ui.replay.index;
      gameText = 'Training replay · step ' + idx + ' of ' + total;
      if (idx < total) {
        var next = ui.replay.actions[idx];
        var nextLabel = E.TURN_LABELS[st.actionIndex] || 'Recorded action';
        sentence = 'Recorded: ' + nextLabel + '.';
        detail = 'Replay is read-only. Advance the log or branch here to draft.';
      } else {
        sentence = 'Recorded prefix complete.';
        detail = 'Branch here to take over on Red ban 3, or restart the replay.';
      }
      main.innerHTML = '<span class="clock-game">' + esc(gameText) + '</span><h2 class="clock-sentence">' + esc(sentence) + '</h2><p class="clock-detail">' + esc(detail) + '</p>';
      actionHtml = '';
      if (idx < total) {
        actionHtml += '<button class="btn primary" type="button" data-action="replay-next">Next recorded action</button>';
        if (total - idx > 1) actionHtml += '<button class="btn" type="button" data-action="replay-fast">Fast-forward</button>';
      }
      actionHtml += '<button class="btn iris" type="button" data-action="replay-branch">Branch here</button>';
      actionHtml += '<button class="btn" type="button" data-action="replay-exit">Discard replay</button>';
      actions.innerHTML = actionHtml;
      return;
    }

    if (st.seriesComplete) {
      gameText = 'Series complete · ' + MAX_GAMES + ' games closed';
      sentence = 'Five games are closed.';
      detail = 'The picks stay locked. Undo the last close to return to Game 5, or start a new series.';
      actionHtml = '<button class="btn" type="button" data-action="undo"' + (ui.session.past.length ? '' : ' disabled') + '>Undo last change</button>';
    } else if (st.awaitingClose) {
      gameText = 'Game ' + st.gameNumber + ' of ' + MAX_GAMES + ' · 20 of 20 actions';
      sentence = 'Game ' + st.gameNumber + ' is ready to close.';
      detail = 'All bans and picks are in. Closing locks these ten picks and opens the next game.';
      actionHtml = '<button class="btn" type="button" data-action="undo"' + (ui.session.past.length ? '' : ' disabled') + '>Undo last change</button>' +
        '<button class="btn primary" type="button" data-action="complete">Close game ' + st.gameNumber + '</button>';
    } else {
      var t = st.turn;
      gameText = 'Game ' + st.gameNumber + ' of ' + MAX_GAMES + ' · ' + st.label + ' · ' + (st.actionIndex + 1) + ' of 20';
      if (t.type === 'ban') {
        sentence = teamSpan(t.team) + ' bans now.';
        detail = 'Bans last for this game only. Choose a champion, then confirm the ban.';
      } else {
        sentence = teamSpan(t.team) + ' picks ' + esc(roleLabel(ui.activeRole)) + ' now.';
        var open = E.openRoles(s, t.team);
        detail = cap(t.team) + ' still needs ' + open.map(roleLabel).join(', ') + '. Hover a champion to preview the series after the pick.';
      }
      actionHtml = '<button class="btn" type="button" data-action="undo"' + (ui.session.past.length ? '' : ' disabled') + '>Undo last change</button>' +
        '<button class="btn" type="button" data-action="complete" disabled title="Close the game after all 20 actions">Close game</button>';
    }
    main.innerHTML = '<span class="clock-game">' + gameText + '</span><h2 class="clock-sentence">' + sentence + '</h2><p class="clock-detail">' + detail + '</p>';
    actions.innerHTML = actionHtml;
  }

  /* ---------- roster ---------- */
  function renderRoster() {
    var s = S();
    var gi = s.games.length - 1;
    var st = E.getStatus(s);
    var map = championMap();
    var html = '';
    $('roster-note').textContent = 'Game ' + Math.min(gi + 1, MAX_GAMES) + ' plan';

    ['blue', 'red'].forEach(function (team) {
      var info = s[team];
      var cov = E.computeCoverage(s, team);
      var filled = E.pickedInGame(s, gi, team);
      var tag = (info.tag || info.name.slice(0, 3)).toUpperCase();
      html += '<div class="roster-team">';
      html += '<div class="team-band ' + team + '">' +
        '<span class="team-monogram" aria-hidden="true">' + esc(info.name.charAt(0)) + '</span>' +
        '<h3>' + esc(info.name) + '</h3>' +
        '<span class="team-meta"><b>Game ' + Math.min(gi + 1, MAX_GAMES) + ' plan</b>Fictional roster · ' + esc(tag) + '</span>' +
        '</div>';
      html += '<ul class="roster-list" aria-label="' + cap(team) + ' role plan">';
      ROLE_IDS.forEach(function (role) {
        var pick = filled[role];
        var isCurrent = !!(canEdit() && st.turn.type === 'pick' && st.turn.team === team && !pick && role === ui.activeRole);
        var cls = 'roster-row ' + (pick ? 'filled' : 'open') + (isCurrent ? ' current-open' : '');
        var nameHtml = pick
          ? esc(map[pick.champion].name) + '<span class="comfort">' + s.strengths[team][pick.champion] + '/5</span>'
          : (isCurrent ? 'On the clock' : 'Open');
        html += '<li class="' + cls + '">' + roleIcon(role) +
          '<span class="role-name">' + roleLabel(role) + '</span>' +
          '<span class="champ-name">' + nameHtml + '</span></li>';
      });
      html += '</ul>';
      html += '<p class="coverage-line">Series coverage: <strong>' + esc(E.coverageSummary(cov)).replace(/\.$/, '') + '</strong>. ' + esc(E.describeCoverage(cov)) + '</p>';
      html += '</div>';
    });
    $('roster-body').innerHTML = html;
  }

  /* ---------- scout ---------- */
  function candidateListForUi() {
    var s = S();
    var st = E.getStatus(s);
    if (!canEdit() || !st.turn) return [];
    var turn = st.turn;
    var list = E.candidatesFor(s, turn.type === 'pick' ? ui.activeRole : null);
    var strengthTeam = turn.type === 'pick' ? turn.team : E.other(turn.team);
    list = list.slice().sort(function (a, b) {
      var sa = s.strengths[strengthTeam][a.id] || 0;
      var sb = s.strengths[strengthTeam][b.id] || 0;
      if (sb !== sa) return sb - sa;
      return a.name < b.name ? -1 : (a.name > b.name ? 1 : 0);
    });
    return { list: list, turn: turn, strengthTeam: strengthTeam };
  }

  function filteredCandidates() {
    var info = candidateListForUi();
    if (!info.list) return info;
    var q = ui.search.trim().toLowerCase();
    if (!q) return info;
    info.list = info.list.filter(function (c) {
      return c.name.toLowerCase().indexOf(q) !== -1 || c.id.indexOf(q) !== -1;
    });
    return info;
  }

  function renderRoleTabs() {
    var s = S();
    var st = E.getStatus(s);
    var editable = canEdit();
    var isPick = editable && st.turn && st.turn.type === 'pick';
    var team = isPick ? st.turn.team : null;
    var filled = isPick ? E.pickedInGame(s, s.games.length - 1, team) : {};
    var needs = isPick ? E.roleNeeds(s, team) : null;
    var html = '';
    ROLE_IDS.forEach(function (role) {
      var isFilled = !!filled[role];
      var disabled = !isPick || isFilled;
      var pressed = isPick && ui.activeRole === role;
      var needText = isPick ? (isFilled ? 'filled' : needs[role].total + ' left') : '';
      html += '<button class="role-tab" type="button" data-role="' + role + '" aria-pressed="' + (pressed ? 'true' : 'false') + '"' +
        (disabled ? ' disabled' : '') + ' aria-label="' + roleLabel(role) + (isPick ? (isFilled ? ', already filled' : ', ' + needs[role].total + ' series slots left') : '') + '">' +
        roleIcon(role) + '<span>' + roleLabel(role) + '</span>' +
        (needText ? '<span class="need">' + esc(needText) + '</span>' : '') + '</button>';
    });
    $('role-tabs').innerHTML = html;

    var note = '';
    if (ui.replay) note = 'Replay is read-only. Branch from the clock to choose champions again.';
    else if (!st.turn) note = st.seriesComplete ? 'The series is complete. Undo the last close to reopen Game 5.' : 'All 20 actions are in. Close the game from the clock.';
    else if (st.turn.type === 'ban') note = 'Ban turns ignore role plans. Role planning returns on the next pick; bans clear after this game.';
    else {
      var open = E.openRoles(s, st.turn.team);
      note = cap(st.turn.team) + ' still needs ' + open.map(roleLabel).join(', ') + '. Selected plan: ' + roleLabel(ui.activeRole) + '.';
    }
    $('role-note').textContent = note;
  }

  function renderScout() {
    var s = S();
    var st = E.getStatus(s);
    var editable = canEdit();
    renderRoleTabs();

    var searchInput = $('champ-search');
    if (searchInput.value !== ui.search) searchInput.value = ui.search;
    searchInput.disabled = !editable;
    $('clear-search').disabled = !ui.search || !editable;

    var info = filteredCandidates();
    var list = info.list || [];
    var turn = info.turn;
    var candidateIds = list.map(function (c) { return c.id; });
    if (ui.selectedId && candidateIds.indexOf(ui.selectedId) === -1) ui.selectedId = null;
    if (ui.focusId && candidateIds.indexOf(ui.focusId) === -1) ui.focusId = null;

    var meta = '';
    var note = '';
    if (!editable || !turn) {
      note = ui.replay ? 'Replay is read-only until you branch.' : (st.seriesComplete ? 'The series is complete.' : 'No turn is open. Close the game or undo.');
      meta = 'No open choices';
      $('candidate-list').innerHTML = '<p class="candidate-empty">' + esc(note) + '</p>';
    } else if (list.length === 0) {
      if (ui.search.trim()) {
        note = 'No champions match "' + ui.search.trim() + '"' + (turn.type === 'pick' ? ' for ' + roleLabel(ui.activeRole) : '') + '. Clear the search or choose another role.';
      } else {
        note = turn.type === 'pick'
          ? 'No legal champion is left for ' + roleLabel(ui.activeRole) + '. Choose another open role or undo.'
          : 'No legal ban is left in the pool. Undo or close the game.';
      }
      meta = '0 legal';
      $('candidate-list').innerHTML = '<p class="candidate-empty">' + esc(note) + '</p>';
    } else {
      var html = '';
      var openRolesForFlex = turn.type === 'pick' ? E.openRoles(s, turn.team) : [];
      list.forEach(function (c) {
        var comfort = s.strengths[info.strengthTeam][c.id] || 0;
        var flex = turn.type === 'pick' && c.roles.some(function (r) { return r !== ui.activeRole && openRolesForFlex.indexOf(r) !== -1; });
        var label = turn.type === 'pick'
          ? 'Select ' + c.name + ' for ' + roleLabel(ui.activeRole) + ', comfort ' + comfort + ' of 5' + (flex ? ', also open in another role' : '')
          : 'Select ' + c.name + ' to ban, opponent comfort ' + comfort + ' of 5';
        var pips = '';
        for (var i = 1; i <= 5; i++) pips += '<i class="' + (i <= comfort ? 'on' : '') + '"></i>';
        html += '<button class="candidate' + (turn.type === 'ban' ? ' ban-cand' : '') + '" type="button" data-candidate="' + esc(c.id) + '" aria-pressed="' + (ui.selectedId === c.id ? 'true' : 'false') + '" aria-label="' + esc(label) + '">' +
          '<span class="cand-name">' + esc(c.name) + '</span>' +
          '<span class="cand-meta"><span class="pips" aria-hidden="true">' + pips + '</span>' + (flex ? '<span class="cand-flex">flex</span>' : '') + '</span>' +
          '</button>';
      });
      $('candidate-list').innerHTML = html;
      if (turn.type === 'pick') {
        meta = roleLabel(ui.activeRole) + ' · ' + list.length + ' legal' + (ui.search.trim() ? ' matching' : '') + ' · sorted by ' + cap(turn.team) + ' comfort';
      } else {
        meta = 'Ban · ' + list.length + ' legal' + (ui.search.trim() ? ' matching' : '') + ' · sorted by opponent comfort';
      }
    }
    $('candidate-meta').textContent = meta;
    $('scout-note').textContent = !editable ? 'Read-only replay' : (turn && turn.type === 'ban' ? 'Choose a ban for this game' : 'Choose an open role, then a champion');

    var selected = null;
    if (editable && ui.selectedId) {
      selected = list.filter(function (c) { return c.id === ui.selectedId; })[0] || null;
    }
    var commitBtn = $('commit-btn');
    var hint = '';
    if (selected) {
      commitBtn.disabled = false;
      commitBtn.className = 'btn ' + (turn.type === 'ban' ? 'bronze' : 'iris');
      commitBtn.textContent = turn.type === 'ban' ? 'Ban ' + selected.name : 'Pick ' + selected.name + ' for ' + roleLabel(ui.activeRole);
      hint = 'Undo reverses this commitment.';
    } else {
      commitBtn.disabled = true;
      commitBtn.className = 'btn iris';
      commitBtn.textContent = !editable ? 'Replay is read-only' : (turn && turn.type === 'ban' ? 'Choose a ban' : 'Choose a champion');
      hint = editable ? 'Select a champion, then confirm. Hover or focus previews role depth.' : (ui.replay ? 'Branch from the replay to edit.' : '');
    }
    $('commit-hint').textContent = hint;

    renderPreview();
  }

  function completionTeamHtml(plan, team) {
    var rows = plan.teams[team] || [];
    if (!rows.length) return '';
    var html = '<div class="cmp-team ' + team + '"><span class="cmp-team-name"><i aria-hidden="true"></i>' + cap(team) + '</span>';
    rows.forEach(function (row) {
      html += '<span class="cmp-role">' + roleIcon(row.role) + '<span>' + roleLabel(row.role) + '</span><b>' + esc(row.championName) + '</b></span>';
    });
    return html + '</div>';
  }

  function completionBlock(plan) {
    if (!plan || !plan.available) return '';
    if (!plan.possible) {
      return '<div class="completion impossible" role="status"><div class="completion-title">No legal completion</div><p>' + esc(plan.reason) + '</p></div>';
    }
    if (!plan.teams.blue.length && !plan.teams.red.length) return '';
    return '<div class="completion" role="group" aria-label="One legal completion of the open roles, with distinct champions across both teams">' +
      '<div class="completion-title">One legal completion</div>' +
      '<div class="completion-note">Open roles, distinct champions across both teams</div>' +
      completionTeamHtml(plan, 'blue') + completionTeamHtml(plan, 'red') + '</div>';
  }

  function renderPreview() {
    var s = S();
    var st = E.getStatus(s);
    if (!canEdit() || !st.turn) {
      $('preview').innerHTML = ui.replay ? 'Replay is read-only. Branch to preview a different choice.' : 'Preview appears when a turn is open.';
      return;
    }
    var turn = st.turn;
    var id = ui.focusId || ui.selectedId;
    var map = championMap();
    if (!id || !map[id]) {
      $('preview').innerHTML = 'Point at, focus, or select a champion to preview the series coverage after the ' + (turn.type === 'ban' ? 'ban' : 'pick') + '.';
      return;
    }
    var champ = map[id];
    var role = turn.type === 'pick' ? ui.activeRole : null;
    var res = E.previewCandidate(s, id, role);
    if (!res.ok) {
      $('preview').innerHTML = '<span class="warn">' + esc(res.error) + '</span>';
      return;
    }
    var cov = res.coverage;
    var critical = cov.deficit > 0;
    var tight = cov.hall && cov.hall.slack <= 1;
    var cls = critical || tight ? 'warn' : 'good';
    var lead = turn.type === 'ban'
      ? 'If ' + cap(turn.team) + ' bans ' + esc(champ.name) + ', ' + cap(res.focusTeam) + ' '
      : 'If ' + cap(turn.team) + ' picks ' + esc(champ.name) + ' for ' + roleLabel(role) + ', ';
    $('preview').innerHTML = '<b>' + lead + '</b>' + esc(res.verdict) + ' <span class="' + cls + '">' + esc(res.warning) + '</span>' + completionBlock(res.completion);
  }

  /* ---------- draft board ---------- */
  var PICK_INDICES = {
    blue: [6, 9, 10, 17, 18],
    red: [7, 8, 11, 16, 19]
  };
  var BAN_INDICES = {
    blue: [0, 2, 4, 13, 15],
    red: [1, 3, 5, 12, 14]
  };

  function renderBoard() {
    var s = S();
    var st = E.getStatus(s);
    var gi = s.games.length - 2 >= 0 && s.complete ? s.games.length - 1 : s.games.length - 1;
    var game = s.games[gi];
    var acts = game.actions;
    var map = championMap();
    var turn = st.turn;
    var currentIndex = turn ? st.actionIndex : -1;
    var html = '';

    ['blue', 'red'].forEach(function (team) {
      html += '<div class="ban-row"><span class="ban-team ' + team + '">' + cap(team) + '</span><div class="ban-slots">';
      BAN_INDICES[team].forEach(function (idx) {
        var a = acts[idx];
        if (a && a.type === 'ban') {
          var c = map[a.champion];
          html += '<span class="ban-slot filled ' + team + '-ban" title="' + esc(cap(team) + ' ban: ' + c.name) + '">' + esc(c ? c.name : a.champion) + '</span>';
        } else {
          html += '<span class="ban-slot' + (idx === currentIndex ? ' current' : '') + '" data-turn-target="' + (idx === currentIndex ? 'true' : 'false') + '">' + (idx === currentIndex ? 'Ban' : '—') + '</span>';
        }
      });
      html += '</div></div>';
    });
    $('board-bans').innerHTML = '<div class="bans">' + html + '</div>';

    var head = '';
    ['blue', 'red'].forEach(function (team) {
      head += '<div class="pick-head ' + team + '"><span class="team-name">' + esc(s[team].name) + '</span><span class="side">' + cap(team) + '</span></div>';
      if (team === 'blue') {
        head += '<div class="pick-head-spacer" aria-hidden="true"></div>';
      }
    });

    var columns = '';
    var rail = '';
    ROLE_IDS.forEach(function (role) {
      rail += '<div class="role-cell" title="' + roleLabel(role) + '">' + roleIcon(role) + '</div>';
    });
    ['blue', 'red'].forEach(function (team) {
      var col = '<div class="pick-col ' + team + '-col">';
      PICK_INDICES[team].forEach(function (idx, k) {
        var a = acts[idx];
        if (a && a.type === 'pick') {
          var c = map[a.champion];
          var comfort = s.strengths[team][a.champion];
          col += '<div class="pick-slot ' + team + '">' +
            '<span class="pick-order">P' + (k + 1) + '</span>' +
            '<span class="pick-body"><span class="pick-champion" title="' + esc(c.name) + '">' + esc(c.name) + '</span>' +
            '<span class="pick-role">' + roleIcon(a.role) + '<span class="role-name">' + roleLabel(a.role) + '</span></span></span>' +
            '<span class="pick-comfort">' + comfort + '/5</span></div>';
        } else {
          var isTurn = idx === currentIndex;
          var isTeamTurn = isTurn && turn && turn.team === team;
          col += '<div class="pick-slot empty ' + team + (isTurn ? ' current' : '') + '" data-turn-target="' + (isTurn ? 'true' : 'false') + '">' +
            '<span class="pick-order">P' + (k + 1) + '</span>' +
            '<span class="pick-body"><span class="pick-champion">' + (isTeamTurn ? 'On the clock' : 'Open') + '</span>' +
            (isTurn && turn.type === 'pick' ? '<span class="pick-role">' + roleIcon(ui.activeRole) + '<span class="role-name">' + roleLabel(ui.activeRole) + '</span></span>' : '') +
            '</span><span class="pick-comfort"></span></div>';
        }
      });
      col += '</div>';
      columns += col;
      if (team === 'blue') columns += '<div class="mid-rail" aria-hidden="true">' + rail + '</div>';
    });
    $('board-picks').innerHTML = head + columns;

    var round = s.complete ? 'Five games closed' : 'Game ' + (gi + 1) + ' · ' + acts.length + ' of 20 actions';
    if (st.awaitingClose) round = 'Game ' + (gi + 1) + ' · 20 of 20 actions · ready to close';
    $('board-round').textContent = round;
    var picked = Object.keys(E.pickedIds(s)).length;
    var bannedNow = E.bansInGame(s, gi).length;
    $('locked-count').textContent = picked + ' pick' + (picked === 1 ? '' : 's') + ' locked for the series' + (bannedNow ? ' · ' + bannedNow + ' ban' + (bannedNow === 1 ? '' : 's') + ' in this game' : '');
    window.requestAnimationFrame(positionBracket);
  }

  function positionBracket() {
    var shell = $('board-shell');
    var bracket = $('turn-bracket');
    if (!shell || !bracket) return;
    var target = shell.querySelector('[data-turn-target="true"]');
    if (!target) {
      bracket.classList.remove('show');
      return;
    }
    var sr = shell.getBoundingClientRect();
    var tr = target.getBoundingClientRect();
    bracket.style.left = (tr.left - sr.left - 1) + 'px';
    bracket.style.top = (tr.top - sr.top - 1) + 'px';
    bracket.style.width = (tr.width + 2) + 'px';
    bracket.style.height = (tr.height + 2) + 'px';
    bracket.classList.add('show');
  }

  /* ---------- timeline ---------- */
  function renderTimeline() {
    var s = S();
    var html = '';
    for (var i = 0; i < MAX_GAMES; i++) {
      var cls = 'timeline-game';
      var status = 'Upcoming';
      var picksText = 'Untouched';
      if (i < s.games.length) {
        var acts = s.games[i].actions;
        var bp = 0;
        var rp = 0;
        acts.forEach(function (a) { if (a.type === 'pick') { if (a.team === 'blue') bp++; else rp++; } });
        var closed = i < s.games.length - 1 ? true : (s.complete === true);
        if (closed) {
          cls += ' done';
          status = 'Closed';
          picksText = 'Blue ' + bp + ' · Red ' + rp + ' picks locked';
        } else if (acts.length === 20) {
          cls += ' current';
          status = 'Ready to close';
          picksText = 'Blue ' + bp + ' · Red ' + rp + ' picks in';
        } else {
          cls += ' current';
          status = 'On the clock';
          picksText = bp + ' blue · ' + rp + ' red picks in';
        }
      }
      html += '<div class="' + cls + '" aria-current="' + (cls.indexOf('current') !== -1 ? 'step' : 'false') + '">' +
        '<div class="tg-num">Game ' + (i + 1) + '</div>' +
        '<div class="tg-status">' + status + '</div>' +
        '<div class="tg-picks">' + picksText + '</div></div>';
    }
    $('timeline-track').innerHTML = html;
  }

  /* ---------- evidence ---------- */
  function compareCandidateList() {
    var s = S();
    var st = E.getStatus(s);
    if (!st.turn) return { list: [], turn: null, reason: 'No turn is open.' };
    var turn = st.turn;
    var recs = E.rankRecommendations(s);
    var scores = {};
    recs.forEach(function (r) {
      if (r.action.type !== turn.type) return;
      if (turn.type === 'pick' && r.role !== ui.activeRole) return;
      if (scores[r.champion.id] == null) scores[r.champion.id] = r.score;
    });
    var list = E.allLegalForTurn(s);
    if (turn.type === 'pick') {
      list = list.filter(function (c) { return ui.activeRole && c.roles.indexOf(ui.activeRole) !== -1; });
    }
    list = list.slice().sort(function (a, b) {
      var sa = scores[a.id] == null ? -999 : scores[a.id];
      var sb = scores[b.id] == null ? -999 : scores[b.id];
      if (sb !== sa) return sb - sa;
      var ta = turn.type === 'pick' ? turn.team : E.other(turn.team);
      if ((s.strengths[ta][b.id] || 0) !== (s.strengths[ta][a.id] || 0)) return (s.strengths[ta][b.id] || 0) - (s.strengths[ta][a.id] || 0);
      return a.name < b.name ? -1 : (a.name > b.name ? 1 : 0);
    });
    return { list: list, turn: turn, reason: list.length ? '' : (turn.type === 'pick' ? 'No legal champion is available for ' + roleLabel(ui.activeRole) + '.' : 'No legal ban is available.') };
  }

  function ensurePaths(cands) {
    var ids = cands.list.map(function (c) { return c.id; });
    if (!ids.length) { ui.pathA = null; ui.pathB = null; return; }
    if (!ui.pathA || ids.indexOf(ui.pathA) === -1) ui.pathA = ids[0];
    if (!ui.pathB || ids.indexOf(ui.pathB) === -1) {
      var otherId = null;
      for (var i = 0; i < ids.length; i++) { if (ids[i] !== ui.pathA) { otherId = ids[i]; break; } }
      ui.pathB = otherId;
    }
  }

  function fillPathSelect(select, cands, value) {
    if (!cands.length) {
      select.innerHTML = '<option value="">No legal choice</option>';
      select.value = '';
      select.disabled = true;
      return;
    }
    select.disabled = false;
    var html = '';
    cands.forEach(function (c) {
      html += '<option value="' + esc(c.id) + '">' + esc(c.name) + '</option>';
    });
    select.innerHTML = html;
    select.value = value || '';
  }

  function renderPathCard(label, id, cands) {
    var turn = cands.turn;
    var s = S();
    var cls = label === 'A' ? 'path path-a' : 'path';
    if (!turn) {
      return '<article class="' + cls + '"><div class="path-tag">Path ' + label + '</div><p class="path-error">No turn is open, so there is nothing to compare. Close the game or undo the last change.</p></article>';
    }
    if (!id) {
      return '<article class="' + cls + '"><div class="path-tag">Path ' + label + '</div><p class="path-error">' + esc(cands.reason || 'No second legal champion is available for this turn. Undo or choose another role.') + '</p></article>';
    }
    var role = turn.type === 'pick' ? ui.activeRole : null;
    var res = E.evaluateCandidate(s, id, role);
    if (!res.ok) {
      return '<article class="' + cls + '"><div class="path-tag">Path ' + label + '</div><p class="path-error">' + esc(res.error) + '</p></article>';
    }
    var cov = res.focusCoverage;
    var hall = cov.hall;
    var verb = turn.type === 'ban' ? 'Ban for ' + cap(res.focusTeam) : 'Pick for ' + roleLabel(role);
    var verdictClass = cov.covered ? 'ok' : 'short';
    var warningClass = !cov.covered ? 'critical' : (hall && hall.slack <= 1 ? 'fragile' : '');
    var rolesHtml = '';
    ROLE_IDS.forEach(function (r) {
      var names = res.availableByRole[r] || [];
      var shown = names.slice(0, 2).map(function (c) { return esc(c.name); });
      var more = names.length - shown.length;
      var champHtml = '<b>' + names.length + '</b> · ' + (names.length ? shown.join(', ') + (more > 0 ? ' <span class="more">+' + more + '</span>' : '') : '<span class="more">none</span>');
      rolesHtml += '<div class="path-role">' + roleIcon(r) + '<span class="rp-role">' + roleLabel(r) + '</span><span class="rp-champs">' + champHtml + '</span></div>';
    });
    return '<article class="' + cls + '">' +
      '<div class="path-tag">Path ' + label + '</div>' +
      '<div class="path-action"><span class="verb">' + esc(verb) + '</span>' + esc(res.champion.name) + '</div>' +
      '<p class="verdict ' + verdictClass + '">' + esc(res.verdict) + '</p>' +
      completionBlock(res.completion) +
      '<div class="path-roles" aria-label="Remaining legal champions by role after Path ' + label + '">' + rolesHtml + '</div>' +
      '<p class="path-warning ' + warningClass + '">' + esc(res.warning) + '</p>' +
      '</article>';
  }

function coachView(resA,resB) {
    const host=$('both-sides');
    host.hidden=!resA || !resB || resA.champion.id===resB.champion.id;
    if(host.hidden)return;
    const rows=[resA,resB].map(res=>({name:res.champion.name, net:E.sharedPool(res.post), completion:res.completion}));
    const turn=E.getStatus(S()).turn;
    const label=turn.type==='ban'?'Ban ':'Pick ';
    const line = ({name,net})=>label+name+' · '+net.matched+'/'+net.total+' slots';
    function reason(net){
      if(net.matched<net.total) return (net.total-net.matched)+' role shortfall across both teams.';
      if(!net.total)return 'Both lineups are complete.';
      if(!net.critical.length)return 'No single champion is essential.';
      return 'Must keep '+net.critical.join(', ')+'.';
    }
    function completionText(plan){
      if(!plan||!plan.available)return 'Current-game completion: not fixed while bans remain.';
      if(!plan.possible)return 'Current-game completion: impossible. '+plan.reason;
      const side=team=>(plan.teams[team]||[]).map(r=>roleLabel(r.role)+' '+r.championName).join(', ');
      const blue=side('blue'),red=side('red');
      if(!blue&&!red)return 'Current-game completion: all ten roles filled.';
      return 'Current-game completion. Blue: '+(blue||'filled')+'. Red: '+(red||'filled')+'.';
    }
    const safe=rows.filter(x=>x.net.matched===x.net.total);
    const title=safe.length===1?label+safe[0].name+' to keep both lineups possible':safe.length?'Both paths leave a legal lineup':'Neither path fills every role';
    host.innerHTML='<h3>'+esc(title)+'</h3><p>Across both teams, each champion counts once. Assumes no further bans.</p>'+
      rows.map(x=>'<div><strong>'+esc(line(x))+'</strong><br>'+esc(reason(x.net))+'<span class="cc-completion">'+esc(completionText(x.completion))+'</span></div>').join('')+
      '<button type="button" class="btn" id="coach-notes">Save comparison</button>';
    $('coach-notes').onclick=()=>{
      const s=S();
      const content=['# Game '+s.games.length+' · '+s.blue.name+' vs '+s.red.name,
        'Turn '+(E.currentGame(s).actions.length+1)+' · '+cap(turn.team)+' to '+turn.type,
        title,'Each champion counts once across both teams. Assumes no further bans.',
        ...rows.map(x=>line(x)+' — '+reason(x.net)+'\n'+completionText(x.completion)),
        'Draft history',...s.games.map((g,i)=>'Game '+(i+1)+' — '+g.actions.map(a=>a.team+' '+a.type+' '+a.champion+(a.role?' ('+a.role+')':'')).join(', '))
      ].join('\n\n');
      const url=URL.createObjectURL(new Blob([content],{type:'text/markdown;charset=utf-8'}));
      const a=document.createElement('a');a.href=url;a.download='game-'+s.games.length+'-comparison.md';a.click();
      setTimeout(()=>URL.revokeObjectURL(url),1500);
    };
  }

  function tryFinalBan(){
    if(!isPristine() || ui.replay || !samplePool())return;
    const session=E.createSession(buildTrainingBase());
    for(const action of F.trainingReplayActions()){
      const result=E.sessionCommit(session,action);
      if(!result.ok){toast(result.error,true);return;}
    }
    ui.session=session;
    resetInteraction();
    // Contrast the tightest and most forgiving legal paths with the same evaluator.
    const paths=E.allLegalForTurn(S()).map(c=>{
      const res=E.evaluateCandidate(S(),c.id,null);
      const net=E.sharedPool(res.post);
      return {id:c.id,slack:net.matched*100-net.critical.length};
    }).sort((a,b)=>a.slack-b.slack);
    ui.pathA=paths[0].id;
    ui.pathB=paths[paths.length-1].id;
    saveAuto();
    renderAll();
    if(window.innerWidth<=1080)setMobileTab('evidence');
    $('both-sides').scrollIntoView({block:'center',inline:'nearest'});
    $('both-sides').focus({preventScroll:true});
    announce('Game five. Compare the last ban across both lineups.');
  }

  function samplePool(){
    const s=S();
    return ['pool','strengths','blue','red'].every(k=>JSON.stringify(s[k])===JSON.stringify(({pool:F.SAMPLE_POOL,strengths:F.DEFAULT_STRENGTHS,blue:F.SAMPLE_ROSTERS.blue,red:F.SAMPLE_ROSTERS.red})[k]));
  }

  function renderEvidence() {
    var s = S();
    var st = E.getStatus(s);
    var cands = compareCandidateList();
    ensurePaths(cands);
    fillPathSelect($('path-a'), cands.list, ui.pathA);
    fillPathSelect($('path-b'), cands.list, ui.pathB);

    $('compare-grid').innerHTML = renderPathCard('A', ui.pathA, cands) + renderPathCard('B', ui.pathB, cands);

    // Availability matrix
    var resA = null, resB = null;
    if (st.turn && ui.pathA) {
      var rA = E.evaluateCandidate(s, ui.pathA, st.turn.type === 'pick' ? ui.activeRole : null);
      if (rA.ok) resA = rA;
    }
    if (st.turn && ui.pathB) {
      var rB = E.evaluateCandidate(s, ui.pathB, st.turn.type === 'pick' ? ui.activeRole : null);
      if (rB.ok) resB = rB;
    }
    var matrixHtml;
    if (!st.turn) {
      matrixHtml = '<table class="matrix"><caption>Availability after each path. No turn is open.</caption><thead><tr><th scope="col">Team</th><th scope="col">Path A</th><th scope="col">Path B</th></tr></thead><tbody><tr><th scope="row">No comparison</th><td>—</td><td>—</td></tr></tbody></table>';
    } else {
      matrixHtml = '<table class="matrix"><caption>Slots covered by distinct legal champions after each path (covered / needed)</caption>' +
        '<thead><tr><th scope="col">Team</th><th scope="col">Path A</th><th scope="col">Path B</th></tr></thead><tbody>';
      ['blue', 'red'].forEach(function (team) {
        var cells = '<th scope="row">' + esc(s[team].name) + '<br><span style="color:var(--muted);font-weight:500">' + cap(team) + '</span></th>';
        [resA, resB].forEach(function (res) {
          if (!res) { cells += '<td>—</td>'; return; }
          var cov = res.coverage[team];
          var text = cov.matched + '/' + cov.total;
          if (!cov.covered) text += ' · short ' + cov.deficit;
          cells += '<td class="' + (cov.covered ? '' : 'short') + '" title="' + esc(E.coverageSummary(cov) + ' ' + E.describeCoverage(cov)) + '">' + esc(text) + '</td>';
        });
        matrixHtml += '<tr>' + cells + '</tr>';
      });
      matrixHtml += '</tbody></table>';
    }
    coachView(resA,resB);
    $('matrix-wrap').innerHTML = matrixHtml;

    renderTrace();
  }

  function renderTrace() {
    var trace = S().trace || [];
    var body = $('trace-body');
    if (!trace.length) {
      body.innerHTML = '<p class="trace-empty">No decisions yet. After each ban or pick, the desk records the heuristic it used, the rank of your choice and the top three alternatives. Scores describe this pool only and never predict a match result.</p>';
      return;
    }
    var slice = trace.slice(-6).reverse();
    var html = '<ol class="trace" aria-label="Recent recommendation decisions">';
    slice.forEach(function (e) {
      var topHtml = '';
      (e.top || []).forEach(function (t) {
        var parts = (t.components || []).map(function (c) { return c.label + ' ' + signed(c.value); }).join(', ');
        topHtml += '<li>' + esc(t.championName) + (t.role ? ' (' + roleLabel(t.role) + ')' : '') + ': ' + esc(String(t.score)) + ' [' + esc(parts) + ']</li>';
      });
      var roleText = e.role ? ' for ' + roleLabel(e.role) : '';
      html += '<li class="trace-item">' +
        '<div class="trace-line"><span class="trace-step">G' + e.gameNumber + ' · ' + esc(e.label) + '</span>' +
        '<span class="trace-action turn-' + e.team + '">' + (e.type === 'ban' ? 'Ban ' : 'Pick ') + esc(e.championName) + roleText + '</span>' +
        '<span class="trace-rank">' + (e.rank ? 'Heuristic #' + e.rank + ' of ' + e.evaluated : 'No heuristic') + '</span></div>' +
        '<p class="trace-reason">' + esc(e.reason) + '</p>' +
        '<details><summary>Score parts and top three</summary><ol class="trace-top">' + (topHtml || '<li>No ranked alternatives.</li>') + '</ol></details>' +
        '</li>';
    });
    html += '</ol>';
    body.innerHTML = html;
  }

  /* ---------- mobile ---------- */
  var tabOrder = ['roster', 'picks', 'evidence'];
  function setMobileTab(tab, fromScroll) {
    if (tabOrder.indexOf(tab) === -1) return;
    ui.mobileTab = tab;
    Array.prototype.forEach.call(document.querySelectorAll('.mobile-tab'), function (btn) {
      btn.setAttribute('aria-selected', btn.getAttribute('data-tab') === tab ? 'true' : 'false');
    });
    if (fromScroll) return;
    var panels = $('panels');
    var panel = $('panel-' + tab);
    if (!panel) return;
    var left = panel.offsetLeft - panels.offsetLeft;
    try { panels.scrollTo({ left: left, behavior: prefersReduced() ? 'auto' : 'smooth' }); }
    catch (e) { panels.scrollLeft = left; }
  }

  function syncMobileTabFromScroll() {
    if (window.innerWidth > 1080) return;
    var panels = $('panels');
    var center = panels.scrollLeft + panels.clientWidth / 2;
    var best = null;
    var bestDist = Infinity;
    tabOrder.forEach(function (tab) {
      var p = $('panel-' + tab);
      if (!p) return;
      var c = p.offsetLeft - panels.offsetLeft + p.offsetWidth / 2;
      var d = Math.abs(c - center);
      if (d < bestDist) { bestDist = d; best = tab; }
    });
    if (best && best !== ui.mobileTab) setMobileTab(best, true);
  }

  /* ---------- full render ---------- */
  function renderAll(focusSelector) {
    ensureRole();
    $('final-ban').hidden=!isPristine() || !!ui.replay || !samplePool();
    renderClock();
    renderRoster();
    renderScout();
    renderBoard();
    renderTimeline();
    renderEvidence();
    $('tab-picks-count').textContent = S().complete ? '5/5' : S().games.length + '/5';
    window.requestAnimationFrame(positionBracket);
    if (focusSelector) {
      window.requestAnimationFrame(function () {
        var el = document.querySelector(focusSelector);
        if (el && !el.disabled) el.focus();
      });
    }
  }

  /* ---------- actions ---------- */
  function afterAction(label) {
    resetInteraction();
    saveAuto();
    var st = E.getStatus(S());
    var focus = null;
    if (st.awaitingClose) focus = '[data-action="complete"]';
    else if (st.turn) focus = '#champ-search';
    else if (st.seriesComplete) focus = '#champ-search';
    renderAll(focus);
    announce(label);
  }

  function commitSelected() {
    if (!canEdit() || !ui.selectedId) return;
    var s = S();
    var st = E.getStatus(s);
    var champ = championMap()[ui.selectedId];
    if (!champ) return;
    var action = { team: st.turn.team, type: st.turn.type, champion: ui.selectedId };
    if (st.turn.type === 'pick') action.role = ui.activeRole;
    var res = E.sessionCommit(ui.session, action);
    if (!res.ok) {
      toast(res.error, true);
      announce(res.error);
      resetInteraction();
      renderAll();
      return;
    }
    var verb = st.turn.type === 'ban' ? 'banned' : 'picked for ' + roleLabel(action.role);
    var next = E.getStatus(S());
    var tail = next.seriesComplete ? 'The series is complete.' : (next.awaitingClose ? 'Game ' + next.gameNumber + ' is ready to close.' : (next.turn ? 'Next: ' + cap(next.turn.team) + ' ' + (next.turn.type === 'ban' ? 'ban' : 'pick') + '.' : ''));
    afterAction(champ.name + ' ' + verb + '. ' + tail);
  }

  function doUndo() {
    if (ui.replay) return;
    var res = E.sessionUndo(ui.session);
    if (!res.ok) { toast(res.error, true); return; }
    resetInteraction();
    saveAuto();
    var st = E.getStatus(S());
    renderAll(st.turn ? '#champ-search' : '[data-action="undo"]');
    var tail = st.seriesComplete ? 'Series complete.' : (st.awaitingClose ? 'Game ' + st.gameNumber + ' is ready to close.' : (st.turn ? 'Now ' + cap(st.turn.team) + ' ' + st.turn.type + 's.' : ''));
    announce('Undid the last change. ' + tail);
    toast('Undid the last change.');
  }

  function doComplete() {
    if (ui.replay) return;
    var s = S();
    var gi = s.games.length - 1;
    var res = E.sessionComplete(ui.session);
    if (!res.ok) { toast(res.error, true); announce(res.error); return; }
    resetInteraction();
    saveAuto();
    var st = E.getStatus(S());
    renderAll(st.turn ? '#champ-search' : '[data-action="undo"]');
    if (st.seriesComplete) announce('Game 5 closed. The five-game series is complete.');
    else announce('Game ' + (gi + 1) + ' closed. Game ' + (gi + 2) + ' opened. Prior picks are locked; bans are clear.');
    toast(st.seriesComplete ? 'Game 5 closed. Series complete.' : 'Game ' + (gi + 1) + ' closed. Game ' + (gi + 2) + ' opened.');
  }

  function selectCandidate(id) {
    if (!canEdit()) return;
    ui.selectedId = id;
    ui.focusId = null;
    ui.pathA = id;
    if (ui.pathB === id) ui.pathB = null;
    renderAll('#commit-btn');
  }

  function selectRole(role) {
    if (!canEdit()) return;
    var st = E.getStatus(S());
    if (!st.turn || st.turn.type !== 'pick') return;
    var open = E.openRoles(S(), st.turn.team);
    if (open.indexOf(role) === -1) return;
    if (ui.activeRole === role) return;
    ui.activeRole = role;
    ui.selectedId = null;
    ui.focusId = null;
    ui.pathA = null;
    ui.pathB = null;
    ui.search = '';
    renderAll('[data-role="' + role + '"]');
  }

  function previewFocus(id) {
    if (ui.focusId === id) return;
    ui.focusId = id;
    renderPreview();
  }
  function clearFocusPreview() {
    if (!ui.focusId) return;
    ui.focusId = null;
    renderPreview();
  }

  /* ---------- training replay ---------- */
  function buildTrainingBase() {
    var raw = {
      version: 1,
      label: 'Training replay · synthetic',
      blue: clone(F.SAMPLE_ROSTERS.blue),
      red: clone(F.SAMPLE_ROSTERS.red),
      pool: clone(F.SAMPLE_POOL),
      strengths: clone(F.DEFAULT_STRENGTHS),
      games: F.trainingPriorGames().map(function (actions) { return { actions: actions, complete: true }; }),
      complete: false
    };
    raw.games.push({ actions: [] });
    var res = E.validateAndRebuild(raw);
    if (!res.ok) throw new Error(res.errors[0] || 'The training replay fixture is not legal.');
    res.state.trace = [];
    return res.state;
  }

  function startReplay() {
    var base;
    try { base = buildTrainingBase(); }
    catch (e) { toast(e.message, true); announce(e.message); return; }
    ui.session = E.createSession(base);
    ui.replay = { actions: F.trainingReplayActions(), index: 0 };
    resetInteraction();
    closeDialog();
    renderAll('[data-action="replay-next"]');
    announce('Training replay started at Game 5, step 0 of 14. Advance one recorded action at a time or fast-forward.');
  }

  function replayStep() {
    if (!ui.replay || ui.replay.index >= ui.replay.actions.length) return;
    var action = ui.replay.actions[ui.replay.index];
    var res = E.sessionCommit(ui.session, action);
    if (!res.ok) {
      toast('Replay stopped at step ' + (ui.replay.index + 1) + ': ' + res.error, true);
      announce('Replay stopped. ' + res.error);
      ui.replay = null;
      resetInteraction();
      renderAll();
      return;
    }
    ui.replay.index++;
    resetInteraction();
    renderAll();
    if (ui.replay && ui.replay.index >= ui.replay.actions.length) {
      var st = E.getStatus(S());
      announce('Replay prefix complete at step ' + ui.replay.index + ' of ' + ui.replay.actions.length + '. Red bans next. Branch here to draft from this point.');
    } else {
      announce('Replay step ' + ui.replay.index + ' of ' + ui.replay.actions.length + '.');
    }
  }

  function replayFastForward() {
    if (!ui.replay) return;
    var guard = 0;
    while (ui.replay && ui.replay.index < ui.replay.actions.length && guard < 30) {
      var before = ui.replay.index;
      var action = ui.replay.actions[ui.replay.index];
      var res = E.sessionCommit(ui.session, action);
      if (!res.ok) {
        ui.replay = null;
        resetInteraction();
        saveAuto();
        renderAll();
        toast('Replay stopped at step ' + (before + 1) + ': ' + res.error, true);
        return;
      }
      ui.replay.index++;
      guard++;
    }
    resetInteraction();
    renderAll('[data-action="replay-branch"]');
    announce('Fast-forwarded to replay step ' + ui.replay.index + ' of ' + ui.replay.actions.length + '. Branch here to edit.');
  }

  function branchReplay() {
    if (!ui.replay) return;
    var step = ui.replay.index;
    ui.replay = null;
    resetInteraction();
    saveAuto();
    var st = E.getStatus(S());
    renderAll(st.turn && st.turn.type === 'pick' ? '[data-role="' + ui.activeRole + '"]' : '#champ-search');
    toast('Editing from replay step ' + step + '.');
    announce('Branched from replay step ' + step + '. The draft is editable. ' + (st.turn ? 'Now ' + cap(st.turn.team) + ' ' + st.turn.type + '.' : ''));
  }

  function exitReplay() {
    if (!ui.replay) return;
    ui.replay = null;
    ui.session = E.createSession(loadAutoState() || freshState());
    resetInteraction();
    renderAll();
    announce('Replay discarded. Returned to the last saved draft.');
    toast('Replay discarded.');
  }

  /* ---------- new / reset ---------- */
  function newSampleSeries(force) {
    if (!force && !isPristine()) {
      if (!window.confirm('Start a new sample series? The current draft will be replaced. Saved scenarios and export files are not affected.')) return;
    }
    ui.replay = null;
    ui.session = E.createSession(freshState());
    resetInteraction();
    saveAuto();
    renderAll('#champ-search');
    toast('Started a new sample series.');
    announce('New sample series. Game 1, Blue bans first.');
  }

  /* ---------- pool editor ---------- */
  function renderPoolTable() {
    var s = S();
    var q = ui.poolSearch.trim().toLowerCase();
    var rows = s.pool.filter(function (c) {
      if (!q) return true;
      var hay = (c.name + ' ' + c.roles.join(' ')).toLowerCase();
      return hay.indexOf(q) !== -1;
    });
    var html = '<table class="pool-table"><thead><tr><th scope="col">Champion</th><th scope="col">Roles</th><th scope="col">Blue 1–5</th><th scope="col">Red 1–5</th></tr></thead><tbody>';
    rows.forEach(function (c) {
      html += '<tr><th scope="row" class="champ-cell">' + esc(c.name) + '</th>' +
        '<td class="role-cell-text">' + c.roles.map(roleLabel).join(', ') + '</td>' +
        '<td><input type="number" min="1" max="5" step="1" inputmode="numeric" data-team="blue" data-champ="' + esc(c.id) + '" value="' + s.strengths.blue[c.id] + '" aria-label="' + esc(c.name) + ' Blue comfort, 1 to 5"></td>' +
        '<td><input type="number" min="1" max="5" step="1" inputmode="numeric" data-team="red" data-champ="' + esc(c.id) + '" value="' + s.strengths.red[c.id] + '" aria-label="' + esc(c.name) + ' Red comfort, 1 to 5"></td></tr>';
    });
    html += '</tbody></table>';
    if (!rows.length) {
      html = '<p class="saved-empty" style="padding:12px">No champion or role matches "' + esc(ui.poolSearch) + '". Clear the filter to see all 64 champions.</p>';
    }
    $('pool-table').innerHTML = html;
    $('pool-count').textContent = rows.length + ' of ' + s.pool.length + ' champions';
  }

  function applyStrengthInput(input) {
    var team = input.getAttribute('data-team');
    var id = input.getAttribute('data-champ');
    var n = Math.round(Number(input.value));
    if (!isFinite(n)) n = S().strengths[team][id];
    n = Math.max(1, Math.min(5, n));
    input.value = n;
    S().strengths[team][id] = n;
    // Strength is an input, not a draft decision. Undoing a draft move must
    // not silently roll the strength back, so update history snapshots too.
    ui.session.past.forEach(function (snap) {
      if (snap && snap.strengths && snap.strengths[team]) snap.strengths[team][id] = n;
    });
    saveAuto();
    renderAll();
    announce('Set ' + championMap()[id].name + ' ' + team + ' comfort to ' + n + ' of 5.');
  }

  /* ---------- saves, import, export ---------- */
  function readSaves() {
    var text = readLocal(STORE_SAVES);
    if (!text) return [];
    try {
      var arr = JSON.parse(text);
      return Array.isArray(arr) ? arr.filter(function (x) { return x && typeof x.name === 'string' && x.scenario; }) : [];
    } catch (e) { return []; }
  }
  function writeSaves(saves) {
    var ok = writeLocal(STORE_SAVES, JSON.stringify(saves));
    if (!ok) toast('Could not write saved scenarios. This browser blocks local storage or it is full.', true);
    return ok;
  }

  function renderSaved() {
    var saves = readSaves();
    var el = $('saved-list');
    if (!saves.length) {
      el.innerHTML = '<p class="saved-empty">No saved scenarios yet. Name this draft above and save it, or import a scenario JSON file on the left.</p>';
      return;
    }
    var html = '<ul class="saved-list">';
    saves.forEach(function (save, i) {
      var when = save.savedAt ? new Date(save.savedAt) : null;
      var whenText = when && !isNaN(when.getTime()) ? when.toLocaleString() : 'saved earlier';
      html += '<li class="saved-item"><span class="saved-name">' + esc(save.name) + '</span>' +
        '<span class="saved-meta">' + esc(whenText) + '</span>' +
        '<button class="btn small" type="button" data-save-load="' + i + '">Load</button>' +
        '<button class="btn small danger" type="button" data-save-delete="' + i + '">Delete</button></li>';
    });
    html += '</ul>';
    el.innerHTML = html;
  }

  function saveNamed() {
    var input = $('save-name');
    var name = input.value.trim();
    if (!name) {
      name = 'Series, ' + (S().complete ? 'complete' : 'Game ' + S().games.length);
    }
    var saves = readSaves();
    var scenario = clone(S());
    var existing = -1;
    saves.forEach(function (s, i) { if (s.name === name) existing = i; });
    var entry = { name: name, savedAt: new Date().toISOString(), scenario: scenario };
    if (existing !== -1) {
      if (!window.confirm('Replace the saved scenario "' + name + '"?')) return;
      saves[existing] = entry;
    } else {
      saves.unshift(entry);
    }
    if (writeSaves(saves)) {
      input.value = '';
      renderSaved();
      toast('Saved "' + name + '".');
      announce('Saved scenario "' + name + '" in this browser.');
    }
  }

  function loadSaved(index) {
    var saves = readSaves();
    var save = saves[index];
    if (!save) return;
    var res = E.validateAndRebuild(save.scenario);
    if (!res.ok) {
      ui.importErrors = ['Saved scenario "' + save.name + '" is not legal: ' + res.errors[0]];
      ui.importSuccess = '';
      closeDialog();
      openDialog('data');
      return;
    }
    ui.replay = null;
    ui.session = E.createSession(res.state);
    resetInteraction();
    saveAuto();
    renderAll('#champ-search');
    closeDialog();
    toast('Loaded "' + save.name + '".');
    announce('Loaded saved scenario "' + save.name + '".');
  }

  function deleteSaved(index) {
    var saves = readSaves();
    var save = saves[index];
    if (!save) return;
    if (!window.confirm('Delete the saved scenario "' + save.name + '"? This cannot be undone.')) return;
    saves.splice(index, 1);
    writeSaves(saves);
    renderSaved();
    toast('Deleted "' + save.name + '".');
  }

  function renderImportFeedback() {
    var errs = $('import-errors');
    if (ui.importErrors.length) {
      errs.innerHTML = '<ul style="margin:0;padding-left:16px">' + ui.importErrors.map(function (e) { return '<li>' + esc(e) + '</li>'; }).join('') + '</ul>';
    } else {
      errs.innerHTML = '';
    }
    $('import-success').textContent = ui.importSuccess || '';
  }

  function importText(text) {
    var res = E.parseScenarioJSON(text);
    ui.importSuccess = '';
    if (!res.ok) {
      ui.importErrors = res.errors || ['The scenario could not be imported.'];
      renderImportFeedback();
      $('import-errors').focus();
      announce('Import failed. ' + ui.importErrors[0]);
      return false;
    }
    ui.importErrors = [];
    ui.replay = null;
    ui.session = E.createSession(res.state);
    resetInteraction();
    var picks = res.state.games.reduce(function (n, g) { return n + g.actions.filter(function (a) { return a.type === 'pick'; }).length; }, 0);
    ui.importSuccess = 'Imported "' + res.state.label + '" with ' + picks + ' picks and ' + res.state.games.length + ' game' + (res.state.games.length === 1 ? '' : 's') + '. It is now the open draft.';
    saveAuto();
    renderAll();
    renderImportFeedback();
    renderSaved();
    announce('Scenario imported. ' + ui.importSuccess);
    toast('Scenario imported.');
    return true;
  }

  function downloadExport() {
    var json = E.exportScenario(S());
    var blob = new Blob([json], { type: 'application/json' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    var slug = String(S().label || 'draftroom').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'draftroom';
    a.href = url;
    a.download = slug + '.json';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    toast('Scenario JSON downloaded.');
    announce('Scenario JSON downloaded as ' + a.download + '.');
  }

  function handleFile(file) {
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      ui.importErrors = ['That file is ' + Math.round(file.size / 1024) + ' KB. Scenario files for this desk should be under 2 MB.'];
      ui.importSuccess = '';
      renderImportFeedback();
      $('import-errors').focus();
      return;
    }
    var reader = new FileReader();
    reader.onload = function () {
      $('import-text').value = String(reader.result || '');
      importText(String(reader.result || ''));
    };
    reader.onerror = function () {
      ui.importErrors = ['The browser could not read that file. Choose it again or paste its JSON into the box.'];
      ui.importSuccess = '';
      renderImportFeedback();
    };
    reader.readAsText(file);
  }

  /* ---------- dialog ---------- */
  function syncDialogTab() {
    Array.prototype.forEach.call(document.querySelectorAll('.dialog-tab'), function (tab) {
      var on = tab.getAttribute('data-dtab') === ui.dialogTab;
      tab.setAttribute('aria-selected', on ? 'true' : 'false');
      tab.tabIndex = on ? 0 : -1;
    });
    Array.prototype.forEach.call(document.querySelectorAll('.dialog-panel'), function (panel) {
      var on = panel.id === 'dpanel-' + ui.dialogTab;
      if (on) panel.removeAttribute('hidden'); else panel.setAttribute('hidden', '');
    });
  }
  function refreshReplayPanel() {
    var status = $('replay-status');
    var detail = $('replay-detail');
    var btn = $('btn-start-replay');
    if (!status) return;
    if (ui.replay) {
      status.textContent = 'Replaying: step ' + ui.replay.index + ' of ' + ui.replay.actions.length + '.';
      detail.textContent = 'Replay is active at the clock. Next step, fast-forward and branch are there. Restarting resets to step 0.';
      btn.textContent = 'Restart training replay';
    } else {
      status.textContent = 'Replay has not started.';
      detail.textContent = 'Start the replay, then use the clock controls to advance one recorded action or fast-forward. Branch whenever you want to take over.';
      btn.textContent = 'Start training replay';
    }
  }
  function openDialog(tab, focusAfter) {
    if (tab) ui.dialogTab = tab;
    syncDialogTab();
    if (ui.dialogTab === 'pool') renderPoolTable();
    if (ui.dialogTab === 'data') { renderSaved(); renderImportFeedback(); }
    if (ui.dialogTab === 'replay') refreshReplayPanel();
    var dialog = $('data-dialog');
    if (!dialog.open) {
      if (typeof dialog.showModal === 'function') dialog.showModal();
      else dialog.setAttribute('open', '');
    }
    if (focusAfter) window.requestAnimationFrame(function () { focusAfter.focus(); });
    else {
      var selected = document.querySelector('.dialog-tab[aria-selected="true"]');
      if (selected) selected.focus();
    }
  }
  function closeDialog() {
    var dialog = $('data-dialog');
    if (dialog.open) dialog.close();
  }

  /* ---------- event wiring ---------- */
  function wire() {
    $('final-ban').addEventListener('click',tryFinalBan);
    $('btn-data').addEventListener('click', function () { openDialog('pool'); });
    $('btn-new').addEventListener('click', function () { newSampleSeries(false); });

    $('clock-actions').addEventListener('click', function (ev) {
      var btn = ev.target.closest('button[data-action]');
      if (!btn) return;
      var action = btn.getAttribute('data-action');
      if (action === 'undo') doUndo();
      else if (action === 'complete') doComplete();
      else if (action === 'replay-next') replayStep();
      else if (action === 'replay-fast') replayFastForward();
      else if (action === 'replay-branch') branchReplay();
      else if (action === 'replay-exit') exitReplay();
    });

    $('role-tabs').addEventListener('click', function (ev) {
      var btn = ev.target.closest('button[data-role]');
      if (!btn || btn.disabled) return;
      selectRole(btn.getAttribute('data-role'));
    });

    var search = $('champ-search');
    search.addEventListener('input', function () {
      ui.search = search.value;
      ui.selectedId = null;
      ui.focusId = null;
      $('clear-search').disabled = !ui.search || !canEdit();
      renderScout();
      renderEvidence();
      window.requestAnimationFrame(positionBracket);
    });
    $('clear-search').addEventListener('click', function () {
      ui.search = '';
      search.value = '';
      ui.selectedId = null;
      ui.focusId = null;
      renderAll(canEdit() ? '#champ-search' : null);
    });

    var list = $('candidate-list');
    list.addEventListener('mouseover', function (ev) {
      var btn = ev.target.closest('button[data-candidate]');
      if (btn) previewFocus(btn.getAttribute('data-candidate'));
    });
    list.addEventListener('mouseleave', function () { clearFocusPreview(); });
    list.addEventListener('focusin', function (ev) {
      var btn = ev.target.closest('button[data-candidate]');
      if (btn) previewFocus(btn.getAttribute('data-candidate'));
    });
    list.addEventListener('click', function (ev) {
      var btn = ev.target.closest('button[data-candidate]');
      if (!btn || btn.disabled) return;
      selectCandidate(btn.getAttribute('data-candidate'));
    });
    $('commit-btn').addEventListener('click', commitSelected);

    $('path-a').addEventListener('change', function () {
      ui.pathA = this.value || null;
      renderEvidence();
    });
    $('path-b').addEventListener('change', function () {
      ui.pathB = this.value || null;
      renderEvidence();
    });

    $('btn-export').addEventListener('click', downloadExport);
    $('btn-choose-file').addEventListener('click', function () { $('import-file').click(); });
    $('import-file').addEventListener('change', function () {
      if (this.files && this.files[0]) handleFile(this.files[0]);
      this.value = '';
    });
    $('btn-import').addEventListener('click', function () {
      ui.importSuccess = '';
      importText($('import-text').value);
    });
    $('btn-show-template').addEventListener('click', function () {
      $('import-text').value = E.exportScenario(S());
      $('import-text').focus();
      ui.importErrors = [];
      ui.importSuccess = 'Filled with the current scenario. Edit it, then choose Import scenario to test validation or replace the draft.';
      renderImportFeedback();
    });
    $('btn-save-named').addEventListener('click', saveNamed);
    $('saved-list').addEventListener('click', function (ev) {
      var loadBtn = ev.target.closest('button[data-save-load]');
      var delBtn = ev.target.closest('button[data-save-delete]');
      if (loadBtn) loadSaved(Number(loadBtn.getAttribute('data-save-load')));
      else if (delBtn) deleteSaved(Number(delBtn.getAttribute('data-save-delete')));
    });

    $('pool-search').addEventListener('input', function () {
      ui.poolSearch = this.value;
      renderPoolTable();
    });
    $('pool-table').addEventListener('change', function (ev) {
      var input = ev.target.closest('input[data-champ]');
      if (input) applyStrengthInput(input);
    });

    $('btn-start-replay').addEventListener('click', startReplay);
    $('btn-replay-example-explain').addEventListener('click', function () {
      var p = $('replay-explain');
      if (p.hasAttribute('hidden')) p.removeAttribute('hidden'); else p.setAttribute('hidden', '');
    });

    Array.prototype.forEach.call(document.querySelectorAll('.dialog-tab'), function (tab) {
      tab.addEventListener('click', function () {
        ui.dialogTab = tab.getAttribute('data-dtab');
        openDialog(ui.dialogTab, tab);
      });
      tab.addEventListener('keydown', function (ev) {
        if (ev.key !== 'ArrowRight' && ev.key !== 'ArrowLeft' && ev.key !== 'Home' && ev.key !== 'End') return;
        var tabs = Array.prototype.slice.call(document.querySelectorAll('.dialog-tab'));
        var i = tabs.indexOf(tab);
        if (ev.key === 'ArrowRight') i = (i + 1) % tabs.length;
        else if (ev.key === 'ArrowLeft') i = (i - 1 + tabs.length) % tabs.length;
        else if (ev.key === 'Home') i = 0;
        else i = tabs.length - 1;
        ev.preventDefault();
        ui.dialogTab = tabs[i].getAttribute('data-dtab');
        openDialog(ui.dialogTab, tabs[i]);
      });
    });
    Array.prototype.forEach.call(document.querySelectorAll('[data-close-dialog]'), function (btn) {
      btn.addEventListener('click', closeDialog);
    });
    $('data-dialog').addEventListener('click', function (ev) {
      if (ev.target === this) closeDialog();
    });

    Array.prototype.forEach.call(document.querySelectorAll('.mobile-tab'), function (btn) {
      btn.addEventListener('click', function () { setMobileTab(btn.getAttribute('data-tab')); });
    });
    var panels = $('panels');
    panels.addEventListener('scroll', function () {
      window.cancelAnimationFrame(syncMobileTabFromScroll.raf);
      syncMobileTabFromScroll.raf = window.requestAnimationFrame(syncMobileTabFromScroll);
    }, { passive: true });

    window.addEventListener('resize', function () {
      positionBracket();
      if (window.innerWidth > 1080) setMobileTab('picks', true);
    });
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(positionBracket);

    document.addEventListener('keydown', function (ev) {
      var tag = (ev.target && ev.target.tagName) || '';
      var inField = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (ev.target && ev.target.isContentEditable);
      var dialogOpen = $('data-dialog').open;
      if ((ev.ctrlKey || ev.metaKey) && !ev.shiftKey && ev.key.toLowerCase() === 'z') {
        if (inField || dialogOpen || ui.replay) return;
        ev.preventDefault();
        doUndo();
      } else if (ev.key === '/' && !inField && !dialogOpen && canEdit()) {
        ev.preventDefault();
        $('champ-search').focus();
      }
    });
  }

  /* ---------- boot ---------- */
  function boot() {
    var saved = loadAutoState();
    ui.session = E.createSession(saved || freshState());
    ensureRole();
    wire();
    ui.mobileTab = 'roster';
    renderAll();
    updateSaveState();
    if (window.innerWidth <= 1080) {
      // The first panel is already at the scroll origin; the tab reflects it.
      setMobileTab('roster', true);
    } else {
      setMobileTab('picks', true);
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
