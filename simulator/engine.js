// AIOSNIS network outage simulator: the simulation engine.
// Pure logic, no drawing. Runs in the browser and in Node (for tests and batch checks).
(function (root) {
  'use strict';

  // ---------- Service classes ----------
  // minShare: share of the demand a flow must get to count as working.
  const CLASSES = {
    critical: { label: 'Critical', maxLat: 80, minShare: 0.95, rank: 0 },
    essential: { label: 'Essential', maxLat: 150, minShare: 0.9, rank: 1 },
    best: { label: 'Best effort', maxLat: 1000, minShare: 0.5, rank: 2 },
  };
  const DEMAND = { critical: 6, essential: 15, best: 90 }; // Mbps per area, per service

  // ---------- Topology: a city with 7 areas, 5 core routers, 5 services ----------
  // x, y are positions on a 100 x 100 map.
  const NODES = [
    { id: 'GCB', name: 'Gachibowli', kind: 'area', x: 10, y: 42 },
    { id: 'KPY', name: 'Kukatpally', kind: 'area', x: 20, y: 18 },
    { id: 'SEC', name: 'Secunderabad', kind: 'area', x: 62, y: 12 },
    { id: 'UPL', name: 'Uppal', kind: 'area', x: 90, y: 34 },
    { id: 'LBN', name: 'LB Nagar', kind: 'area', x: 84, y: 70 },
    { id: 'OLD', name: 'Old City', kind: 'area', x: 54, y: 78 },
    { id: 'SMS', name: 'Shamshabad', kind: 'area', x: 30, y: 90 },

    { id: 'CW', name: 'Core West', kind: 'router', x: 30, y: 44 },
    { id: 'CN', name: 'Core North', kind: 'router', x: 46, y: 26 },
    { id: 'CE', name: 'Core East', kind: 'router', x: 70, y: 40 },
    { id: 'CS', name: 'Core South', kind: 'router', x: 52, y: 62 },
    { id: 'HUB', name: 'Central hub', kind: 'router', x: 50, y: 44 },

    { id: 'E112', name: '112 Emergency', kind: 'service', cls: 'critical', x: 14, y: 66 },
    { id: 'HOSP', name: 'Govt hospital', kind: 'service', cls: 'critical', x: 92, y: 54 },
    { id: 'UPI', name: 'UPI switch', kind: 'service', cls: 'essential', x: 38, y: 6 },
    { id: 'BANK', name: 'Bank core', kind: 'service', cls: 'essential', x: 88, y: 12 },
    { id: 'VID', name: 'Video CDN', kind: 'service', cls: 'best', x: 72, y: 92 },
  ];

  // [from, to, capacity Mbps, latency ms]
  const LINKS = [
    ['GCB', 'CW', 300, 4], ['GCB', 'E112', 100, 3], ['KPY', 'CW', 300, 5], ['KPY', 'CN', 200, 6],
    ['KPY', 'UPI', 100, 4], ['SEC', 'CN', 300, 4], ['SEC', 'CE', 200, 6], ['SEC', 'BANK', 120, 5],
    ['UPL', 'CE', 300, 4], ['UPL', 'BANK', 120, 4], ['UPL', 'HOSP', 80, 5], ['LBN', 'CE', 200, 7],
    ['LBN', 'CS', 200, 6], ['LBN', 'HOSP', 100, 4], ['OLD', 'CS', 300, 4], ['OLD', 'E112', 80, 6],
    ['SMS', 'CS', 200, 8], ['SMS', 'VID', 150, 5], ['SMS', 'CW', 100, 10],
    ['CW', 'CN', 400, 5], ['CN', 'CE', 400, 6], ['CE', 'CS', 300, 7], ['CS', 'CW', 300, 6],
    ['HUB', 'CW', 600, 3], ['HUB', 'CN', 600, 3], ['HUB', 'CE', 600, 3], ['HUB', 'CS', 600, 3],
    ['E112', 'CW', 200, 3], ['HOSP', 'CE', 200, 4], ['UPI', 'CN', 300, 3], ['BANK', 'CE', 250, 4],
    ['VID', 'CS', 700, 4],
  ].map(([a, b, cap, lat]) => ({ id: a + '-' + b, a, b, cap, lat }));

  const NODE = Object.fromEntries(NODES.map(n => [n.id, n]));
  const LINK = Object.fromEntries(LINKS.map(l => [l.id, l]));
  const AREAS = NODES.filter(n => n.kind === 'area').map(n => n.id);
  const SERVICES = NODES.filter(n => n.kind === 'service').map(n => n.id);

  // ---------- Timing ----------
  const TICK_S = 0.5;            // one tick is half a second
  const OVERLOAD_TICKS = 3;      // a link over 100% for 1.5 s fails
  const REPAIR_TICKS = 40;       // a failed link is repaired after 20 s
  const DETECT = { baseline: 6, smart: 2 }; // ticks before routing notices a change (3 s vs 1 s)
  const HEADROOM = 0.9;          // Smart keeps best-effort traffic under 90% of a link

  // ---------- Seeded random numbers (mulberry32) ----------
  function rng(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  const linkName = id => { const l = LINK[id]; return NODE[l.a].name + ' – ' + NODE[l.b].name; };
  const pathName = p => p.nodes.map(n => NODE[n].name).join(' → ');

  // ---------- Shortest path (Dijkstra on latency) ----------
  // ok(link) decides whether a link may be used.
  function shortest(src, dst, ok, downNodes) {
    const dist = { [src]: 0 }, prev = {}, done = new Set();
    const adj = adjacency();
    while (true) {
      let u = null, best = Infinity;
      for (const n in dist) if (!done.has(n) && dist[n] < best) { best = dist[n]; u = n; }
      if (u === null) return null;
      if (u === dst) break;
      done.add(u);
      for (const [v, l] of adj[u]) {
        if (done.has(v) || !ok(l)) continue;
        // Traffic can't pass through areas, services or failed nodes, only end there.
        if (v !== dst && (NODE[v].kind !== 'router' || downNodes.has(v))) continue;
        if (downNodes.has(v)) continue;
        const d = dist[u] + l.lat;
        if (dist[v] === undefined || d < dist[v]) { dist[v] = d; prev[v] = [u, l.id]; }
      }
    }
    const nodes = [dst], links = [];
    let n = dst;
    while (n !== src) { const [p, lid] = prev[n]; links.unshift(lid); nodes.unshift(p); n = p; }
    return { nodes, links, lat: dist[dst] };
  }
  let ADJ = null;
  function adjacency() {
    if (ADJ) return ADJ;
    ADJ = Object.fromEntries(NODES.map(n => [n.id, []]));
    for (const l of LINKS) { ADJ[l.a].push([l.b, l]); ADJ[l.b].push([l.a, l]); }
    return ADJ;
  }

  // Extra delay when a link is busy: none below 70%, rising steeply past 100%.
  function queueDelay(util) {
    if (util <= 0.7) return 0;
    if (util <= 1) return 20 * (util - 0.7) / 0.3;
    return Math.min(200, 20 + 120 * (util - 1));
  }

  // ---------- One simulated network, run by one strategy ----------
  function createSim(strategy, seed) {
    const rand = rng(seed * 7919 + (strategy === 'smart' ? 1 : 2) * 0); // same noise for both strategies
    const s = {
      strategy, tick: 0,
      links: Object.fromEntries(LINKS.map(l => [l.id, {
        cut: false, failed: false, bw: 1, over: 0, repairAt: 0, load: 0, offered: 0,
      }])),
      downNodes: new Set(),
      surge: { critical: 1, essential: 1, best: 1 },
      cls: Object.fromEntries(SERVICES.map(id => [id, NODE[id].cls])),
      view: new Set(),        // links the router thinks are down
      viewAt: 0,              // tick when the view next catches up
      flows: [],              // per-flow results this tick
      prevRoutes: {},         // smart: last route per flow, to stay stable
      log: [],                // smart's explanations, and failures
      cascades: 0,
      history: [],            // per-tick summary
      noise: rand,
    };
    return s;
  }

  const linkUp = (s, id) => {
    const st = s.links[id], l = LINK[id];
    return !st.cut && !st.failed && !s.downNodes.has(l.a) && !s.downNodes.has(l.b) && st.bw > 0;
  };
  const capOf = (s, id) => LINK[id].cap * s.links[id].bw;

  function actualDown(s) {
    const d = new Set();
    for (const l of LINKS) if (!linkUp(s, l.id)) d.add(l.id);
    return d;
  }

  // ---------- Events from judges or scenarios ----------
  function apply(s, ev) {
    const before = actualDown(s);
    if (ev.type === 'cut') s.links[ev.link].cut = true;
    else if (ev.type === 'restore') {
      const st = s.links[ev.link];
      st.cut = false; st.failed = false; st.over = 0; st.bw = Math.max(st.bw, ev.bw ?? st.bw);
    } else if (ev.type === 'bw') s.links[ev.link].bw = ev.value;
    else if (ev.type === 'node') { if (ev.up) s.downNodes.delete(ev.node); else s.downNodes.add(ev.node); }
    else if (ev.type === 'surge') s.surge[ev.cls] = ev.value;
    else if (ev.type === 'class') s.cls[ev.service] = ev.cls;
    topologyChanged(s, before);
  }

  function topologyChanged(s, before) {
    const after = actualDown(s);
    const same = before.size === after.size && [...before].every(x => after.has(x));
    if (!same) s.viewAt = s.tick + DETECT[s.strategy];
  }

  // ---------- Demands this tick ----------
  function demands(s) {
    const out = [];
    for (const a of AREAS) for (const v of SERVICES) {
      const cls = s.cls[v];
      const jitter = 0.9 + 0.2 * s.noise();
      out.push({ id: a + '>' + v, src: a, dst: v, cls, demand: DEMAND[NODE[v].cls] * s.surge[cls] * jitter });
    }
    return out;
  }

  // ---------- Baseline: shortest path, everyone shares equally ----------
  function routeBaseline(s, flows) {
    const ok = l => !s.view.has(l.id);
    for (const f of flows) {
      if (s.downNodes.has(f.src) || s.downNodes.has(f.dst)) { f.parts = []; continue; }
      const p = shortest(f.src, f.dst, ok, s.downNodes);
      f.parts = p ? [{ path: p, rate: f.demand }] : [];
    }
    // Offered load on each link is everything routed onto it.
    const offered = {};
    for (const f of flows) for (const pt of f.parts) for (const lid of pt.path.links) offered[lid] = (offered[lid] || 0) + pt.rate;
    for (const f of flows) for (const pt of f.parts) {
      let share = 1;
      for (const lid of pt.path.links) {
        if (!linkUp(s, lid)) { share = 0; break; } // routing still sends traffic into a dead link
        share = Math.min(share, capOf(s, lid) / Math.max(offered[lid], 1e-9));
      }
      pt.rate = pt.rate * Math.min(1, share);
    }
    return offered;
  }

  // ---------- Smart: priority first, room-aware, multi-path, keeps headroom ----------
  function routeSmart(s, flows) {
    const residual = {};
    for (const l of LINKS) residual[l.id] = s.view.has(l.id) ? 0 : capOf(s, l.id);
    const notes = [];
    const order = flows.slice().sort((x, y) => CLASSES[x.cls].rank - CLASSES[y.cls].rank);

    for (const f of order) {
      f.parts = [];
      if (s.downNodes.has(f.src) || s.downNodes.has(f.dst)) continue;
      const C = CLASSES[f.cls];
      const isBest = f.cls === 'best';
      const room = lid => isBest ? residual[lid] - capOf(s, lid) * (1 - HEADROOM) : residual[lid];
      let need = f.demand;

      // Keep last route if it still fits: fewer changes, less flapping.
      const prev = s.prevRoutes[f.id];
      if (prev && prev.links.every(lid => !s.view.has(lid) && room(lid) >= need) && prev.lat <= C.maxLat) {
        take(prev, need);
        continue;
      }
      // Up to 3 paths, each the fastest one that still has room.
      for (let k = 0; k < 3 && need > 0.01; k++) {
        const p = shortest(f.src, f.dst, l => !s.view.has(l.id) && room(l.id) > 0.5, s.downNodes);
        if (!p || p.lat > C.maxLat) break;
        const bottleneck = Math.min(...p.links.map(room));
        take(p, Math.min(need, bottleneck));
      }

      function take(p, amount) {
        f.parts.push({ path: p, rate: amount });
        for (const lid of p.links) residual[lid] -= amount;
        need -= amount;
      }
    }

    // Explain what changed since last tick.
    for (const f of flows) {
      const main = f.parts[0];
      const prev = s.prevRoutes[f.id];
      const got = f.parts.reduce((a, p) => a + p.rate, 0);
      const was = s.prevRate?.[f.id] ?? got;
      if (f.cls !== 'best') {
        if (!main && prev) notes.push({
          cls: f.cls,
          text: reachable(s, f.src, f.dst)
            ? `No path with room for ${NODE[f.src].name} → ${NODE[f.dst].name} within ${CLASSES[f.cls].maxLat} ms. Trying again every half second.`
            : `No working route left from ${NODE[f.src].name} to ${NODE[f.dst].name}. It reconnects as soon as a link comes back.`,
        });
        else if (main && prev && main.path.links.join() !== prev.links.join()) {
          const gone = prev.links.find(lid => s.view.has(lid));
          const why = gone ? `because ${linkName(gone)} is down` : 'because the old path ran out of room';
          const dLat = Math.round(main.path.lat - prev.lat);
          notes.push({ cls: f.cls, text: `Moved ${CLASSES[f.cls].label.toLowerCase()} ${NODE[f.src].name} → ${NODE[f.dst].name} to ${pathName(main.path)} (${dLat >= 0 ? '+' : ''}${dLat} ms) ${why}.` });
        }
        if (f.parts.length > 1 && (!prev || prev.split !== f.parts.length)) notes.push({ cls: f.cls, text: `Split ${NODE[f.src].name} → ${NODE[f.dst].name} over ${f.parts.length} paths: no single path had room for ${f.demand.toFixed(0)} Mbps.` });
      } else if (got < was * 0.85 && was - got > 5) {
        const tight = main ? main.path.links.reduce((a, b) => (residual[a] < residual[b] ? a : b)) : null;
        notes.push({ cls: 'best', text: `Slowed video for ${NODE[f.src].name} from ${was.toFixed(0)} to ${got.toFixed(0)} Mbps${tight ? ` to keep ${linkName(tight)} under 90%` : ''}, so critical and essential traffic keep their room.` });
      }
    }
    s.prevRate = Object.fromEntries(flows.map(f => [f.id, f.parts.reduce((a, p) => a + p.rate, 0)]));
    s.prevRoutes = Object.fromEntries(flows.filter(f => f.parts[0]).map(f => [f.id, { ...f.parts[0].path, split: f.parts.length }]));

    // Group repeated video notes so the log stays readable.
    const videos = notes.filter(n => n.cls === 'best');
    const rest = notes.filter(n => n.cls !== 'best');
    if (videos.length > 2) rest.push({ cls: 'best', text: `Slowed video for ${videos.length} areas to protect critical and essential traffic.` });
    else rest.push(...videos);
    return rest;
  }

  // ---------- One tick ----------
  function step(s) {
    s.tick++;
    // Repairs come back on their own.
    for (const l of LINKS) {
      const st = s.links[l.id];
      if (st.failed && s.tick >= st.repairAt) {
        const before = actualDown(s);
        st.failed = false; st.over = 0;
        topologyChanged(s, before);
        s.log.push({ tick: s.tick, cls: 'info', text: `Crew repaired ${linkName(l.id)}.` });
      }
    }
    // Routing catches up with reality after its detection delay.
    if (s.tick >= s.viewAt) s.view = actualDown(s);

    const flows = demands(s);
    let offered;
    if (s.strategy === 'baseline') offered = routeBaseline(s, flows);
    else {
      const notes = routeSmart(s, flows);
      for (const n of notes.slice(0, 8)) s.log.push({ tick: s.tick, ...n });
      offered = {};
      for (const f of flows) for (const p of f.parts) for (const lid of p.path.links) offered[lid] = (offered[lid] || 0) + p.rate;
      // Until Smart notices a cut, traffic sent into it is lost too.
      for (const f of flows) for (const p of f.parts) if (p.path.links.some(lid => !linkUp(s, lid))) p.rate = 0;
    }

    // Link loads, overloads and chain-reaction failures.
    for (const l of LINKS) {
      const st = s.links[l.id];
      const cap = capOf(s, l.id);
      st.offered = offered[l.id] || 0;
      st.load = linkUp(s, l.id) && cap > 0 ? st.offered / cap : 0;
      if (linkUp(s, l.id) && st.load > 1) st.over++; else st.over = 0;
      if (st.over >= OVERLOAD_TICKS) {
        const before = actualDown(s);
        st.failed = true; st.repairAt = s.tick + REPAIR_TICKS; st.over = 0;
        s.cascades++;
        topologyChanged(s, before);
        s.log.push({ tick: s.tick, cls: 'fail', text: `${linkName(l.id)} ran at ${Math.round(st.load * 100)}% for ${OVERLOAD_TICKS * TICK_S} s and failed. Its traffic now falls on other links.` });
      }
    }

    // Per-flow results.
    for (const f of flows) {
      f.rate = f.parts.reduce((a, p) => a + p.rate, 0);
      let lat = Infinity;
      for (const p of f.parts) if (p.rate > 0) {
        const q = p.path.links.reduce((a, lid) => a + queueDelay(s.links[lid].load), 0);
        lat = Math.min(lat, p.path.lat + q);
      }
      f.lat = lat;
      const C = CLASSES[f.cls];
      f.ok = f.rate >= C.minShare * f.demand && f.lat <= C.maxLat;
    }
    s.flows = flows;

    const sum = summarize(s, flows);
    s.history.push(sum);
    if (s.log.length > 400) s.log.splice(0, s.log.length - 400);
    return sum;
  }

  function summarize(s, flows) {
    const by = {};
    for (const c of Object.keys(CLASSES)) {
      const fs = flows.filter(f => f.cls === c);
      const lats = fs.filter(f => isFinite(f.lat)).map(f => f.lat);
      by[c] = {
        ok: fs.length ? fs.filter(f => f.ok).length / fs.length : 1,
        lat: lats.length ? lats.reduce((a, b) => a + b, 0) / lats.length : null,
        delivered: fs.reduce((a, f) => a + f.rate, 0),
        demand: fs.reduce((a, f) => a + f.demand, 0),
      };
    }
    const cut = flows.filter(f => f.rate < 0.01).length;
    const score = 0.5 * by.critical.ok + 0.3 * by.essential.ok + 0.2 * by.best.ok;
    return { tick: s.tick, by, cut, score, cascades: s.cascades };
  }

  // Seconds from an event until critical traffic settles at its new level.
  // Traffic that no path can ever carry (a cut-off area) doesn't count against it.
  function recoveryTime(s, eventTick, nextTick) {
    const h = s.history;
    const end = Math.min(nextTick ? nextTick - 1 : Infinity, eventTick + 40, h.length ? h[h.length - 1].tick : 0);
    const last = h.find(x => x.tick === end);
    if (!last || end < eventTick) return null;
    const settled = last.by.critical.ok;
    for (const x of h) {
      if (x.tick < eventTick || x.tick > end) continue;
      if (x.by.critical.ok >= settled - 1e-9) return (x.tick - eventTick) * TICK_S;
    }
    return null;
  }

  // ---------- Scenarios ----------
  const SCENARIOS = {
    ring: {
      name: 'Fibre cut at the central hub',
      events: () => [
        { tick: 8, type: 'cut', link: 'HUB-CS' },
        { tick: 8, type: 'cut', link: 'HUB-CW' },
        { tick: 24, type: 'surge', cls: 'best', value: 1.5 },
      ],
    },
    cyclone: {
      name: 'Cyclone hits the south',
      events: () => [
        { tick: 8, type: 'node', node: 'CS', up: false },
        { tick: 18, type: 'cut', link: 'LBN-HOSP' },
        { tick: 30, type: 'bw', link: 'SMS-VID', value: 0.3 },
        { tick: 40, type: 'cut', link: 'OLD-E112' },
      ],
    },
    festival: {
      name: 'Festival traffic surge',
      events: () => [
        { tick: 8, type: 'surge', cls: 'best', value: 1.8 },
        { tick: 8, type: 'surge', cls: 'essential', value: 2 },
        { tick: 24, type: 'cut', link: 'CN-CE' },
        { tick: 36, type: 'bw', link: 'HUB-CE', value: 0.5 },
      ],
    },
    random: {
      name: 'Random outages',
      events: seed => {
        const r = rng(seed * 104729 + 17);
        const out = [];
        const cores = LINKS.filter(l => NODE[l.a].kind === 'router' || NODE[l.b].kind === 'router');
        for (let i = 0; i < 5; i++) {
          const tick = 6 + Math.floor(r() * 50);
          const pick = r();
          if (pick < 0.5) out.push({ tick, type: 'cut', link: cores[Math.floor(r() * cores.length)].id });
          else if (pick < 0.7) out.push({ tick, type: 'bw', link: cores[Math.floor(r() * cores.length)].id, value: 0.3 + 0.4 * r() });
          else if (pick < 0.85) out.push({ tick, type: 'node', node: ['CW', 'CN', 'CE', 'CS', 'HUB'][Math.floor(r() * 5)], up: false });
          else out.push({ tick, type: 'surge', cls: r() < 0.5 ? 'best' : 'essential', value: 1.4 + r() });
        }
        return out.sort((a, b) => a.tick - b.tick);
      },
    },
  };

  // Run one scenario start to finish without drawing. Used by the batch button.
  function runHeadless(scenario, seed, ticks = 120) {
    const evs = SCENARIOS[scenario].events(seed);
    const res = {};
    for (const strat of ['baseline', 'smart']) {
      const s = createSim(strat, seed);
      let scoreSum = 0, critSum = 0;
      for (let t = 1; t <= ticks; t++) {
        for (const e of evs) if (e.tick === t) apply(s, e);
        const sum = step(s);
        scoreSum += sum.score; critSum += sum.by.critical.ok;
      }
      const times = [...new Set(evs.map(e => e.tick))];
      const recs = times.map((t, i) => recoveryTime(s, t, times[i + 1])).filter(r => r !== null);
      res[strat] = {
        score: scoreSum / ticks,
        critical: critSum / ticks,
        essential: s.history.reduce((a, h) => a + h.by.essential.ok, 0) / ticks,
        best: s.history.reduce((a, h) => a + h.by.best.ok, 0) / ticks,
        recovery: recs.reduce((a, b) => a + b, 0) / Math.max(recs.length, 1),
        cascades: s.cascades,
      };
    }
    return res;
  }

  // Is there any working route at all, ignoring how full links are?
  function reachable(s, src, dst) {
    if (s.downNodes.has(src) || s.downNodes.has(dst)) return false;
    return !!shortest(src, dst, l => linkUp(s, l.id), s.downNodes);
  }

  const api = {
    CLASSES, DEMAND, NODES, LINKS, NODE, LINK, AREAS, SERVICES, TICK_S, HEADROOM, DETECT,
    SCENARIOS, rng, createSim, apply, step, recoveryTime, runHeadless, linkName, linkUp, capOf, reachable,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Sim = api;
})(typeof window !== 'undefined' ? window : globalThis);
