/*
 * Sample data only. The rosters, strengths and recorded training draft are
 * fictional and synthetic. Champion names are text references to Riot Games
 * champions; no game art, logos or proprietary assets are included.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.DraftFixtures = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var SAMPLE_ROSTERS = {
    blue: { name: 'Harbor Nine', tag: 'HBR' },
    red: { name: 'Meridian', tag: 'MER' }
  };

  var POOL_ROWS = [
    ['aatrox', 'Aatrox', 'TOP'],
    ['camille', 'Camille', 'TOP'],
    ['darius', 'Darius', 'TOP'],
    ['fiora', 'Fiora', 'TOP'],
    ['gnar', 'Gnar', 'TOP,JUNGLE'],
    ['gragas', 'Gragas', 'TOP,JUNGLE,MID'],
    ['gwen', 'Gwen', 'TOP,JUNGLE'],
    ['jax', 'Jax', 'TOP,JUNGLE'],
    ['ksante', "K'Sante", 'TOP'],
    ['malphite', 'Malphite', 'TOP,MID,SUPPORT'],
    ['ornn', 'Ornn', 'TOP,SUPPORT'],
    ['renekton', 'Renekton', 'TOP'],
    ['rumble', 'Rumble', 'TOP,JUNGLE,MID'],
    ['sett', 'Sett', 'TOP,SUPPORT'],
    ['sion', 'Sion', 'TOP'],
    ['urgot', 'Urgot', 'TOP'],
    ['lee-sin', 'Lee Sin', 'JUNGLE'],
    ['vi', 'Vi', 'JUNGLE'],
    ['viego', 'Viego', 'JUNGLE,MID'],
    ['sejuani', 'Sejuani', 'JUNGLE,TOP'],
    ['xin-zhao', 'Xin Zhao', 'JUNGLE'],
    ['jarvan-iv', 'Jarvan IV', 'JUNGLE,TOP'],
    ['nocturne', 'Nocturne', 'JUNGLE'],
    ['lillia', 'Lillia', 'JUNGLE,TOP'],
    ['wukong', 'Wukong', 'JUNGLE,TOP'],
    ['taliyah', 'Taliyah', 'JUNGLE,MID'],
    ['zyra', 'Zyra', 'JUNGLE,SUPPORT'],
    ['rell', 'Rell', 'JUNGLE,SUPPORT'],
    ['ahri', 'Ahri', 'MID'],
    ['akali', 'Akali', 'MID,TOP'],
    ['azir', 'Azir', 'MID'],
    ['orianna', 'Orianna', 'MID'],
    ['syndra', 'Syndra', 'MID'],
    ['sylas', 'Sylas', 'MID,TOP,JUNGLE'],
    ['yone', 'Yone', 'MID,TOP'],
    ['galio', 'Galio', 'MID,SUPPORT,TOP'],
    ['hwei', 'Hwei', 'MID,BOT,SUPPORT'],
    ['ryze', 'Ryze', 'MID,TOP'],
    ['tristana', 'Tristana', 'MID,BOT'],
    ['kaisa', "Kai'Sa", 'MID,BOT'],
    ['jinx', 'Jinx', 'BOT'],
    ['aphelios', 'Aphelios', 'BOT'],
    ['ashe', 'Ashe', 'BOT,SUPPORT'],
    ['caitlyn', 'Caitlyn', 'BOT'],
    ['ezreal', 'Ezreal', 'BOT,MID'],
    ['jhin', 'Jhin', 'BOT'],
    ['miss-fortune', 'Miss Fortune', 'BOT'],
    ['varus', 'Varus', 'BOT,MID'],
    ['xayah', 'Xayah', 'BOT'],
    ['zeri', 'Zeri', 'BOT'],
    ['smolder', 'Smolder', 'BOT,MID'],
    ['seraphine', 'Seraphine', 'BOT,MID,SUPPORT'],
    ['nautilus', 'Nautilus', 'SUPPORT,JUNGLE'],
    ['leona', 'Leona', 'SUPPORT'],
    ['lulu', 'Lulu', 'SUPPORT'],
    ['milio', 'Milio', 'SUPPORT'],
    ['nami', 'Nami', 'SUPPORT,MID'],
    ['rakan', 'Rakan', 'SUPPORT'],
    ['thresh', 'Thresh', 'SUPPORT'],
    ['braum', 'Braum', 'SUPPORT'],
    ['renata-glasc', 'Renata Glasc', 'SUPPORT'],
    ['alistar', 'Alistar', 'SUPPORT,JUNGLE'],
    ['karma', 'Karma', 'SUPPORT,MID'],
    ['bard', 'Bard', 'SUPPORT,JUNGLE']
  ];

  var SAMPLE_POOL = POOL_ROWS.map(function (row) {
    return { id: row[0], name: row[1], roles: row[2].split(',') };
  });

  function makeDefaultStrengths(pool) {
    var blue = {};
    var red = {};
    pool.forEach(function (champ, i) {
      blue[champ.id] = 2 + ((i * 7 + 3) % 4);
      red[champ.id] = 2 + ((i * 5 + 1) % 4);
    });
    return { blue: blue, red: red };
  }

  var DEFAULT_STRENGTHS = makeDefaultStrengths(SAMPLE_POOL);

  // Five recorded games for the replay example. Bans are written in the order
  // they occur. Picks are written in the order they occur: B1, R1, R2, B2,
  // B3, R3, R4, B4, B5, R5.
  var TRAINING_GAME_SPECS = [
    {
      bans: ['camille', 'fiora', 'renekton', 'syndra', 'varus', 'caitlyn', 'nocturne', 'alistar', 'milio', 'xayah'],
      picks: [
        ['blue', 'zeri', 'BOT'], ['red', 'ryze', 'TOP'], ['red', 'braum', 'SUPPORT'], ['blue', 'karma', 'SUPPORT'],
        ['blue', 'lillia', 'JUNGLE'], ['red', 'xin-zhao', 'JUNGLE'], ['red', 'nami', 'MID'], ['blue', 'azir', 'MID'],
        ['blue', 'ksante', 'TOP'], ['red', 'ezreal', 'BOT']
      ]
    },
    {
      bans: ['renekton', 'syndra', 'varus', 'caitlyn', 'nocturne', 'alistar', 'milio', 'xayah', 'camille', 'fiora'],
      picks: [
        ['blue', 'gragas', 'JUNGLE'], ['red', 'thresh', 'SUPPORT'], ['red', 'sylas', 'MID'], ['blue', 'akali', 'MID'],
        ['blue', 'aphelios', 'BOT'], ['red', 'jarvan-iv', 'JUNGLE'], ['red', 'sett', 'TOP'], ['blue', 'rakan', 'SUPPORT'],
        ['blue', 'aatrox', 'TOP'], ['red', 'jinx', 'BOT']
      ]
    },
    {
      bans: ['varus', 'caitlyn', 'nocturne', 'alistar', 'milio', 'xayah', 'camille', 'fiora', 'renekton', 'syndra'],
      picks: [
        ['blue', 'viego', 'JUNGLE'], ['red', 'hwei', 'BOT'], ['red', 'vi', 'JUNGLE'], ['blue', 'jhin', 'BOT'],
        ['blue', 'malphite', 'TOP'], ['red', 'rumble', 'MID'], ['red', 'sion', 'TOP'], ['blue', 'yone', 'MID'],
        ['blue', 'rell', 'SUPPORT'], ['red', 'nautilus', 'SUPPORT']
      ]
    },
    {
      bans: ['nocturne', 'alistar', 'milio', 'xayah', 'camille', 'fiora', 'renekton', 'syndra', 'varus', 'caitlyn'],
      picks: [
        ['blue', 'bard', 'JUNGLE'], ['red', 'seraphine', 'BOT'], ['red', 'leona', 'SUPPORT'], ['blue', 'kaisa', 'MID'],
        ['blue', 'urgot', 'TOP'], ['red', 'zyra', 'JUNGLE'], ['red', 'galio', 'MID'], ['blue', 'ornn', 'SUPPORT'],
        ['blue', 'tristana', 'BOT'], ['red', 'gwen', 'TOP']
      ]
    }
  ];

  var TRAINING_GAME_FIVE_ACTIONS = [
    { team: 'blue', type: 'ban', champion: 'gnar' },
    { team: 'red', type: 'ban', champion: 'sejuani' },
    { team: 'blue', type: 'ban', champion: 'jax' },
    { team: 'red', type: 'ban', champion: 'renata-glasc' },
    { team: 'blue', type: 'ban', champion: 'smolder' },
    { team: 'red', type: 'ban', champion: 'ashe' },
    { team: 'blue', type: 'pick', champion: 'darius', role: 'TOP' },
    { team: 'red', type: 'pick', champion: 'wukong', role: 'JUNGLE' },
    { team: 'red', type: 'pick', champion: 'lulu', role: 'SUPPORT' },
    { team: 'blue', type: 'pick', champion: 'miss-fortune', role: 'BOT' },
    { team: 'blue', type: 'pick', champion: 'ahri', role: 'MID' },
    { team: 'red', type: 'pick', champion: 'orianna', role: 'MID' },
    { team: 'red', type: 'ban', champion: 'lee-sin' },
    { team: 'blue', type: 'ban', champion: 'taliyah' }
  ];

  function buildGame(spec) {
    var actions = [];
    var bi = 0;
    var pi = 0;
    var order = [
      ['blue', 'ban'], ['red', 'ban'], ['blue', 'ban'], ['red', 'ban'], ['blue', 'ban'], ['red', 'ban'],
      ['blue', 'pick'], ['red', 'pick'], ['red', 'pick'], ['blue', 'pick'], ['blue', 'pick'], ['red', 'pick'],
      ['red', 'ban'], ['blue', 'ban'], ['red', 'ban'], ['blue', 'ban'],
      ['red', 'pick'], ['blue', 'pick'], ['blue', 'pick'], ['red', 'pick']
    ];
    order.forEach(function (turn) {
      if (turn[1] === 'ban') {
        actions.push({ team: turn[0], type: 'ban', champion: spec.bans[bi++] });
      } else {
        var p = spec.picks[pi++];
        actions.push({ team: p[0], type: 'pick', champion: p[1], role: p[2] });
      }
    });
    return actions;
  }

  function trainingPriorGames() {
    return TRAINING_GAME_SPECS.map(buildGame);
  }

  function trainingReplayActions() {
    return TRAINING_GAME_FIVE_ACTIONS.map(function (a) { return Object.assign({}, a); });
  }

  function trainingFinalActions() {
    return [
      { team: 'red', type: 'ban', champion: 'milio' },
      { team: 'blue', type: 'ban', champion: 'fiora' },
      { team: 'red', type: 'pick', champion: 'camille', role: 'TOP' },
      { team: 'blue', type: 'pick', champion: 'nocturne', role: 'JUNGLE' },
      { team: 'blue', type: 'pick', champion: 'alistar', role: 'SUPPORT' },
      { team: 'red', type: 'pick', champion: 'caitlyn', role: 'BOT' }
    ];
  }

  var TRAINING_EXAMPLE = {
    title: 'Training replay: sample series, Game 5',
    provenance: 'synthetic',
    description: 'A generated, rule-checked training draft. The first four games are closed. The replay contains the first 14 actions of Game 5; the six remaining actions are included only as a legality check.',
    replayCount: TRAINING_GAME_FIVE_ACTIONS.length
  };

  return {
    SAMPLE_ROSTERS: SAMPLE_ROSTERS,
    SAMPLE_POOL: SAMPLE_POOL,
    DEFAULT_STRENGTHS: DEFAULT_STRENGTHS,
    makeDefaultStrengths: makeDefaultStrengths,
    TRAINING_EXAMPLE: TRAINING_EXAMPLE,
    trainingPriorGames: trainingPriorGames,
    trainingReplayActions: trainingReplayActions,
    trainingFinalActions: trainingFinalActions
  };
});
