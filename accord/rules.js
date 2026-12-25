// Accord: rules engine. Pure logic, no rendering. Works in the browser (window.Rules) and in node (module.exports).
(function (root) {
  'use strict';

  // An original map of Europe around 1900 on a hex grid. Each region is a group of hex cells grown from a seed cell.
  // MASK: 'l' land, '.' sea. Odd rows are shifted half a cell to the right (odd-r offset layout).
  const MASK = [
  '.........lllllllllllll',
  '.......llll..lllllllll',
  '.......llll..lllllllll',
  '......lllll..lllllllll',
  '...l.....ll..lllllllll',
  '..ll...ll...llllllllll',
  '.l.ll...llllllllllllll',
  'll.ll.llllllllllllllll',
  '......llllllllllllllll',
  '..llllllllllllllllllll',
  '....llllllllllllllllll',
  '.llllllll.lllll....lll',
  '.lllll...l..lll....lll',
  '.llll....ll.l.llllllll',
  '.lll.....ll..l.lllllll',
  '....llll..........llll',
  '..lllllll.........llll',
  ];
  // [name, row, col, supply center, home power]
  const LAND = [
  ['Edinburgh',5,3,1,'B'],['Clyde',5,2],['Liverpool',6,3,1,'B'],['York',6,4],['Wales',7,3],['London',7,4,1,'B'],
  ['Ireland',6,1],
  ['Brest',9,2,1,'F'],['Normandy',9,4],['Paris',9,5,1,'F'],['Lorraine',9,6],['Burgundy',10,6],['Gascony',10,4],['Marseille',11,6,1,'F'],
  ['Galicia',11,1],['Lisbon',14,1,1],['Madrid',13,3,1],['Catalonia',12,5],['Andalusia',14,3],
  ['Holland',7,6,1],['Belgium',8,6,1],
  ['Hamburg',6,8,1,'G'],['Berlin',7,9,1,'G'],['Munich',9,8,1,'G'],['Rhineland',8,7],['Prussia',6,12],['Silesia',7,10],['Saxony',8,9],
  ['Denmark',5,8,1],['Norway',3,8,1],['Sweden',4,9,1],['Lapland',0,11],['Trondelag',1,8],['Finland',2,14],
  ['St Petersburg',3,15,1,'R'],['Moscow',5,18,1,'R'],['Odessa',10,16,1,'R'],['Warsaw',7,12,1],['Livonia',5,13],['Minsk',6,15],['Ukraine',8,16],
  ['Archangel',1,19],['Volga',9,20],['Kazan',4,21],['Karelia',1,15],['Smolensk',6,17],['Kursk',8,19],['Vologda',2,18],['Don',10,19],['Caucasus',12,20],
  ['Vienna',9,10,1,'A'],['Budapest',9,11,1,'A'],['Trieste',10,10,1,'A'],['Bohemia',8,10],['Galicia East',8,13],['Tyrol',9,9],['Transylvania',10,13],
  ['Venice',10,9,1,'I'],['Rome',12,9,1,'I'],['Naples',13,9,1,'I'],['Piedmont',10,8],['Tuscany',11,8],['Apulia',13,10],['Sicily',14,9],
  ['Switzerland',10,7],
  ['Serbia',11,12,1],['Bosnia',11,11],['Dalmatia',11,10],['Romania',11,14,1],['Bulgaria',12,14,1],['Greece',14,13,1],['Albania',12,12],['Macedonia',13,12],
  ['Constantinople',13,14,1,'T'],['Smyrna',14,15,1,'T'],['Ankara',13,16,1,'T'],['Armenia',13,19],['Syria',15,18],['Trebizond',12,19],
  ['Morocco',16,2],['Algeria',15,5],['Tunis',16,8,1],
  ];
  const SEA = [
  ['Norwegian Sea',1,3],['North Atlantic',4,0],['Irish Sea',7,2],['North Sea',5,5],['Skagerrak',4,8],
  ['Gulf of Bothnia',2,11],['Baltic Sea',5,10],['English Channel',8,4],['Celtic Sea',8,1],['Bay of Biscay',10,2],['Mid-Atlantic',13,0],
  ['Alboran Sea',15,2],['Western Med',14,5],['Gulf of Lion',12,6],['Tyrrhenian Sea',13,8],['Adriatic Sea',11,9],['Ionian Sea',14,11],
  ['Central Med',15,10],['Aegean Sea',14,14],['Eastern Med',15,15],['Black Sea',11,16],
  ];
  
  const POWERS = [
    { id: 'B', name: 'Britain', color: '#c63d3d' },
    { id: 'F', name: 'France', color: '#3f70cc' },
    { id: 'G', name: 'Germany', color: '#8a9099' },
    { id: 'A', name: 'Austria-Hungary', color: '#dba339' },
    { id: 'I', name: 'Italy', color: '#3f9d5b' },
    { id: 'R', name: 'Russia', color: '#eee8da' },
    { id: 'T', name: 'Ottoman Empire', color: '#2ea6a3' },
  ];

  function buildMap() {
    const rows = MASK.length, cols = MASK[0].length;
    const nb = (r, c) => ((r & 1)
      ? [[r - 1, c], [r - 1, c + 1], [r, c - 1], [r, c + 1], [r + 1, c], [r + 1, c + 1]]
      : [[r - 1, c - 1], [r - 1, c], [r, c - 1], [r, c + 1], [r + 1, c - 1], [r + 1, c]])
      .filter(([a, b]) => a >= 0 && a < rows && b >= 0 && b < cols);
    const isLand = (r, c) => MASK[r][c] === 'l';
    const provs = {}, list = [];
    for (const [name, r, c, sc, home] of LAND) list.push({ name, r, c, land: true, sc: !!sc, home: home || null });
    for (const [name, r, c] of SEA) list.push({ name, r, c, land: false, sc: false, home: null });
    const owner = {}, q = [];
    for (const p of list) {
      p.id = 'p' + p.r + '_' + p.c; p.cells = []; p.adj = [];
      owner[p.r + ',' + p.c] = p.id; q.push([p.r, p.c]); provs[p.id] = p;
    }
    while (q.length) {
      const [r, c] = q.shift(); const id = owner[r + ',' + c];
      for (const [a, b] of nb(r, c)) { const k = a + ',' + b; if (!owner[k] && isLand(a, b) === provs[id].land) { owner[k] = id; q.push([a, b]); } }
    }
    const cells = [];
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) { const id = owner[r + ',' + c]; if (!id) continue; cells.push({ r, c, prov: id }); provs[id].cells.push([r, c]); }
    for (const cell of cells) for (const [a, b] of nb(cell.r, cell.c)) {
      const o = owner[a + ',' + b]; const p = provs[cell.prov];
      if (o && o !== cell.prov && !p.adj.includes(o)) p.adj.push(o);
    }
    for (const id in provs) { const p = provs[id]; p.coastal = p.land && p.adj.some(q => !provs[q].land); }
    const scCount = Object.values(provs).filter(p => p.sc).length;
    return { provs, cells, owner, nb, rows, cols, scCount, winAt: Math.floor(scCount / 2) + 1 };
  }

  const MAP = buildMap();

  // Can a unit of kind k ('A' army, 'F' fleet) move from a to b?
  function canMove(k, a, b) {
    const P = MAP.provs, pa = P[a], pb = P[b];
    if (!pa || !pb || a === b || !pa.adj.includes(b)) return false;
    if (k === 'A') return pa.land && pb.land;
    if (!pb.land) return true; // fleet into sea
    if (!pb.coastal) return false;
    if (!pa.land) return true; // sea -> coast
    // coast -> coast: must share a sea
    return pa.adj.some(x => !P[x].land && pb.adj.includes(x));
  }

  function initialState() {
    const units = {}, owners = {};
    for (const pw of POWERS) {
      const homes = Object.values(MAP.provs).filter(p => p.home === pw.id);
      const coastal = homes.filter(h => h.coastal);
      const fleetAt = coastal.length ? coastal[coastal.length - 1].id : null;
      for (const h of homes) { units[h.id] = { p: pw.id, k: h.id === fleetAt ? 'F' : 'A' }; owners[h.id] = pw.id; }
    }
    return { year: 1, season: 'Spring', phase: 'orders', units, owners, winner: null, turn: 0, lastReport: null };
  }

  // Normalize an order for the unit at prov in state; return a valid order (invalid -> hold).
  function validate(units, prov, o) {
    const u = units[prov];
    if (!u || !o) return { type: 'H' };
    if (o.type === 'M' && canMove(u.k, prov, o.to)) return { type: 'M', to: o.to };
    if (o.type === 'S' && units[o.sup] && o.sup !== prov) {
      const dest = o.supTo || o.sup;
      if (canMove(u.k, prov, dest)) {
        if (!o.supTo) return { type: 'S', sup: o.sup, supTo: null };
        // supported unit must be able to make that move
        if (canMove(units[o.sup].k, o.sup, o.supTo)) return { type: 'S', sup: o.sup, supTo: o.supTo };
      }
    }
    return { type: 'H' };
  }

  // Movement adjudication (no convoys). orders: prov -> raw order.
  function adjudicate(units, rawOrders) {
    const O = {};
    for (const p in units) O[p] = validate(units, p, rawOrders[p]);
    const own = p => units[p].p;
    // support matches the supported unit's actual order
    const supValid = {};
    for (const p in O) {
      const o = O[p];
      if (o.type !== 'S') continue;
      const t = O[o.sup];
      supValid[p] = o.supTo ? (t.type === 'M' && t.to === o.supTo) : (t.type !== 'M');
    }
    const cutByAttack = {};
    for (const p in O) {
      if (O[p].type !== 'S' || !supValid[p]) continue;
      for (const q in O) {
        if (O[q].type === 'M' && O[q].to === p && own(q) !== own(p) && q !== O[p].supTo) { cutByAttack[p] = true; break; }
      }
    }
    let dislodgedSup = new Set();
    let status, dislodged;
    for (let iter = 0; iter < 6; iter++) {
      const live = p => O[p].type === 'S' && supValid[p] && !cutByAttack[p] && !dislodgedSup.has(p);
      const supsFor = (a) => Object.keys(O).filter(s => live(s) && O[s].sup === a && O[s].supTo === O[a].to);
      const atk = (a) => 1 + supsFor(a).length;
      const atkVs = (a, pw) => 1 + supsFor(a).filter(s => own(s) !== pw).length;
      const holdSup = (d) => Object.keys(O).filter(s => live(s) && O[s].sup === d && !O[s].supTo).length;
      const moves = Object.keys(O).filter(p => O[p].type === 'M');
      status = {};
      let changed = true;
      while (changed) {
        changed = false;
        for (const a of moves) {
          if (a in status) continue;
          const d = O[a].to;
          const others = moves.filter(b => b !== a && O[b].to === d);
          let res;
          const h2h = units[d] && O[d].type === 'M' && O[d].to === a;
          if (h2h) {
            if (own(d) === own(a)) res = false;
            else {
              const my = atkVs(a, own(d));
              res = my > atk(d) && others.every(b => atk(b) < my);
            }
          } else {
            const my = atk(a);
            if (others.some(b => atk(b) >= my)) res = false;
            else if (!units[d]) res = true;
            else if (O[d].type === 'M') {
              if (!(d in status)) continue; // wait
              if (status[d]) res = true;
              else res = own(d) !== own(a) && atkVs(a, own(d)) > 1;
            } else {
              res = own(d) !== own(a) && atkVs(a, own(d)) > 1 + holdSup(d);
            }
          }
          status[a] = res; changed = true;
        }
      }
      for (const a of moves) if (!(a in status)) status[a] = true; // circular movement
      dislodged = {};
      for (const a of moves) {
        if (!status[a]) continue;
        const d = O[a].to;
        if (units[d] && !(O[d].type === 'M' && status[d])) dislodged[d] = a;
      }
      const ds = new Set(Object.keys(dislodged).filter(p => O[p].type === 'S'));
      // a supporter dislodged by the unit it supports against still loses support
      let same = ds.size === dislodgedSup.size && [...ds].every(x => dislodgedSup.has(x));
      if (same) break;
      dislodgedSup = ds;
    }
    // bounced destinations (contested, left empty) can't take retreats
    const contested = new Set();
    const tally = {};
    for (const p in O) if (O[p].type === 'M') (tally[O[p].to] = tally[O[p].to] || []).push(p);
    for (const d in tally) if (tally[d].length > 1 && !tally[d].some(a => status[a])) contested.add(d);
    return { orders: O, status, dislodged, contested };
  }

  // Apply a movement phase. Returns {state, report}.
  function applyMovement(state, rawOrders) {
    const units = state.units;
    const { orders, status, dislodged, contested } = adjudicate(units, rawOrders);
    const next = {};
    const anims = [];
    for (const p in units) {
      if (dislodged[p]) continue;
      const o = orders[p];
      if (o.type === 'M' && status[p]) { next[o.to] = units[p]; anims.push({ kind: 'move', from: p, to: o.to, u: units[p] }); }
      else { next[p] = units[p]; if (o.type === 'M') anims.push({ kind: 'bounce', from: p, to: o.to, u: units[p] }); }
    }
    // automatic retreats
    const P = MAP.provs;
    for (const p of Object.keys(dislodged).sort()) {
      const u = units[p];
      const opts = P[p].adj.filter(q => canMove(u.k, p, q) && !next[q] && q !== dislodged[p] && !contested.has(q));
      const score = q => (P[q].sc ? (state.owners[q] === u.p ? 3 : 2) : 0) + (P[q].land ? 0.5 : 0) -
        P[q].adj.filter(x => next[x] && next[x].p !== u.p).length * 0.3;
      opts.sort((a, b) => score(b) - score(a) || (a < b ? -1 : 1));
      if (opts.length) { next[opts[0]] = u; anims.push({ kind: 'retreat', from: p, to: opts[0], u }); }
      else anims.push({ kind: 'disband', from: p, u });
    }
    const report = { season: state.season, year: state.year, orders, status, dislodged: Object.keys(dislodged), anims, owners: Object.fromEntries(Object.keys(units).map(p => [p, units[p].p])) };
    const s = Object.assign({}, state, { units: next, turn: state.turn + 1, lastReport: report });
    if (state.season === 'Spring') { s.season = 'Fall'; return s; }
    // end of fall: take ownership
    const owners = Object.assign({}, state.owners);
    for (const p in next) if (P[p].sc) owners[p] = next[p].p;
    s.owners = owners;
    const counts = scCounts(owners);
    for (const pw in counts) if (counts[pw] >= MAP.winAt) s.winner = pw;
    s.season = 'Winter';
    return s;
  }

  function scCounts(owners) {
    const c = {}; for (const pw of POWERS) c[pw.id] = 0;
    for (const p in owners) if (owners[p]) c[owners[p]]++;
    return c;
  }

  // Winter: how many builds (+) or disbands (-) each power has, and where it may build.
  function adjustments(state) {
    const counts = scCounts(state.owners);
    const out = {};
    for (const pw of POWERS) {
      const nu = Object.values(state.units).filter(u => u.p === pw.id).length;
      const free = Object.values(MAP.provs).filter(p => p.home === pw.id && state.owners[p.id] === pw.id && !state.units[p.id]).map(p => p.id);
      const diff = counts[pw.id] - nu;
      out[pw.id] = { diff, builds: diff > 0 ? Math.min(diff, free.length) : 0, disbands: diff < 0 ? -diff : 0, free };
    }
    return out;
  }

  // orders per power: {build: [{at,k}], disband: [prov]}
  function applyAdjustments(state, byPower) {
    const adj = adjustments(state);
    const units = Object.assign({}, state.units);
    const anims = [];
    for (const pw of POWERS) {
      const a = adj[pw.id], o = byPower[pw.id] || {};
      if (a.builds > 0) {
        const want = (o.build || []).filter(b => a.free.includes(b.at));
        const used = new Set();
        for (const b of want) {
          if (used.size >= a.builds || used.has(b.at)) continue;
          const k = b.k === 'F' && MAP.provs[b.at].coastal ? 'F' : 'A';
          units[b.at] = { p: pw.id, k }; used.add(b.at); anims.push({ kind: 'build', from: b.at, u: units[b.at] });
        }
      } else if (a.disbands > 0) {
        const mine = Object.keys(units).filter(p => units[p].p === pw.id);
        let chosen = (o.disband || []).filter(p => mine.includes(p)).slice(0, a.disbands);
        if (chosen.length < a.disbands) {
          const homes = Object.values(MAP.provs).filter(p => p.home === pw.id).map(p => p.id);
          const dist = p => Math.min(...homes.map(h => hexDist(p, h)));
          const rest = mine.filter(p => !chosen.includes(p)).sort((x, y) => dist(y) - dist(x));
          chosen = chosen.concat(rest.slice(0, a.disbands - chosen.length));
        }
        for (const p of chosen) { anims.push({ kind: 'disband', from: p, u: units[p] }); delete units[p]; }
      }
    }
    return Object.assign({}, state, { units, season: 'Spring', year: state.year + 1, lastReport: { season: 'Winter', year: state.year, anims } });
  }

  function toCube(id) {
    const p = MAP.provs[id]; const x = p.c - (p.r - (p.r & 1)) / 2; const z = p.r; return [x, z, -x - z];
  }
  function hexDist(a, b) { const A = toCube(a), B = toCube(b); return Math.max(Math.abs(A[0] - B[0]), Math.abs(A[1] - B[1]), Math.abs(A[2] - B[2])); }

  function alive(state, pw) {
    return Object.values(state.units).some(u => u.p === pw) || Object.values(state.owners).includes(pw);
  }

  // Simple bot: grab nearby supply centers, support friends, otherwise hold.
  function botOrders(state, pw, rnd) {
    rnd = rnd || Math.random;
    const P = MAP.provs, units = state.units;
    const mine = Object.keys(units).filter(p => units[p].p === pw);
    const orders = {};
    const claimed = new Set();
    for (const p of mine) {
      const u = units[p];
      const opts = P[p].adj.filter(q => canMove(u.k, p, q) && !claimed.has(q) && !(units[q] && units[q].p === pw));
      let best = null, bs = 0.2 + rnd() * 0.3;
      for (const q of opts) {
        let s = rnd() * 0.4;
        if (P[q].sc && state.owners[q] !== pw) s += 2;
        if (P[q].sc && state.owners[q] === pw) s -= 0.5;
        if (units[q]) s -= 0.8;
        if (P[q].land) s += 0.2;
        if (s > bs) { bs = s; best = q; }
      }
      if (best && state.season === 'Spring' && P[p].sc && state.owners[p] !== pw) best = null; // sit on a fresh center
      if (best) { orders[p] = { type: 'M', to: best }; claimed.add(best); }
      else orders[p] = { type: 'H' };
    }
    // idle units support an attack next to them
    for (const p of mine) {
      if (orders[p].type !== 'H') continue;
      for (const a of mine) {
        const o = orders[a];
        if (o.type === 'M' && units[o.to] && canMove(units[p].k, p, o.to)) { orders[p] = { type: 'S', sup: a, supTo: o.to }; break; }
      }
    }
    return orders;
  }

  function botAdjust(state, pw) {
    const a = adjustments(state)[pw];
    const build = a.free.slice(0, a.builds).map(at => ({ at, k: MAP.provs[at].coastal && Math.random() < 0.35 ? 'F' : 'A' }));
    return { build, disband: [] };
  }

  function phaseName(s) { return s.season + ', year ' + s.year; }

  const api = { MAP, POWERS, canMove, initialState, validate, adjudicate, applyMovement, adjustments, applyAdjustments, scCounts, botOrders, botAdjust, alive, hexDist, phaseName };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Rules = api;
})(typeof window !== 'undefined' ? window : globalThis);
