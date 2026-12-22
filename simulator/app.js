// AIOSNIS outage simulator: the page. Drawing, controls, replay and the batch run.
{
  const S = window.Sim;
  const $ = id => document.getElementById(id);
  const esc = t => String(t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const CLS_COLOR = { critical: '#c8ff2e', essential: '#8ea2ff', best: '#b8a4ff' };
  const STRATS = ['baseline', 'smart'];
  const SVGNS = 'http://www.w3.org/2000/svg';

  const world = {
    scenario: 'ring', seed: 7, userEvents: [], tick: 0, maxTick: 0,
    playing: true, speed: 500, sims: null, sel: null, scnEvents: [],
  };

  // ---------- Simulation control ----------
  function eventsAt(t) {
    return world.scnEvents.filter(e => e.tick === t).concat(world.userEvents.filter(e => e.tick === t));
  }

  function advance() {
    const t = world.tick + 1;
    for (const k of STRATS) {
      for (const e of eventsAt(t)) S.apply(world.sims[k], e);
      S.step(world.sims[k]);
    }
    world.tick = t;
    if (t > world.maxTick) world.maxTick = t;
  }

  function rebuild(toTick) {
    world.sims = { baseline: S.createSim('baseline', world.seed), smart: S.createSim('smart', world.seed) };
    world.tick = 0;
    while (world.tick < toTick) advance();
  }

  function startScenario() {
    world.scnEvents = world.scenario === 'free' ? [] : S.SCENARIOS[world.scenario].events(world.seed);
    world.userEvents = [];
    world.maxTick = 0;
    rebuild(0);
    advance();
    lastLogKey = '';
    render(true);
  }

  // A judge's change takes effect on the next tick.
  function addEvent(ev) {
    if (world.tick < world.maxTick) {
      // Changing the past: forget the future.
      world.userEvents = world.userEvents.filter(e => e.tick <= world.tick);
      world.maxTick = world.tick;
    }
    world.userEvents.push({ ...ev, tick: world.tick + 1, user: true });
    if (!world.playing) { advance(); render(); }
  }

  let timer = null;
  function loop() {
    clearTimeout(timer);
    if (world.playing) { advance(); render(); }
    timer = setTimeout(loop, world.speed);
  }

  // ---------- Map drawing ----------
  const maps = {};
  function el(tag, attrs, parent) {
    const e = document.createElementNS(SVGNS, tag);
    for (const k in attrs) e.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(e);
    return e;
  }

  function buildMap(k) {
    const svg = $('map-' + k);
    svg.textContent = '';
    const gl = el('g', {}, svg), gn = el('g', {}, svg);
    const parts = { links: {}, nodes: {} };
    for (const l of S.LINKS) {
      const a = S.NODE[l.a], b = S.NODE[l.b];
      const g = el('g', {}, gl);
      const xy = { x1: a.x, y1: a.y, x2: b.x, y2: b.y };
      const base = el('line', { ...xy, 'stroke-linecap': 'round' }, g);
      const flow = el('line', { ...xy, class: 'flow', 'stroke-width': 0.35 }, g);
      const hit = el('line', { ...xy, class: 'hit' }, g);
      hit.addEventListener('click', () => select({ kind: 'link', id: l.id }));
      const t = el('title', {}, hit); t.textContent = S.linkName(l.id);
      parts.links[l.id] = { base, flow };
    }
    for (const n of S.NODES) {
      const g = el('g', { class: 'node', tabindex: 0, role: 'button', 'aria-label': n.name }, gn);
      let shape;
      if (n.kind === 'area') shape = el('circle', { cx: n.x, cy: n.y, r: 2.3 }, g);
      else if (n.kind === 'router') shape = el('rect', { x: n.x - 2.4, y: n.y - 2.4, width: 4.8, height: 4.8, rx: 0.8 }, g);
      else shape = el('rect', { x: n.x - 3.2, y: n.y - 2.4, width: 6.4, height: 4.8, rx: 1.4 }, g);
      shape.setAttribute('stroke-width', 0.6);
      const label = el('text', { x: n.x, y: n.y + (n.y > 88 ? -3.6 : 5.4), 'text-anchor': 'middle' }, g);
      label.textContent = n.name;
      g.addEventListener('click', () => select({ kind: 'node', id: n.id }));
      g.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); select({ kind: 'node', id: n.id }); } });
      parts.nodes[n.id] = { shape, label };
    }
    maps[k] = parts;
  }

  function loadColor(load) {
    if (load > 0.9) return '#ff5b3a';
    if (load > 0.6) return '#ffb020';
    return '#6b6b78';
  }

  function drawMap(k) {
    const s = world.sims[k], m = maps[k];
    for (const l of S.LINKS) {
      const st = s.links[l.id], p = m.links[l.id];
      const up = S.linkUp(s, l.id);
      const w = 0.35 + (l.cap / 600) * 0.9;
      const selected = world.sel?.kind === 'link' && world.sel.id === l.id;
      let color = loadColor(st.load), dash = '';
      if (st.failed) { color = '#ff5b3a'; dash = '1.2 1'; }
      else if (!up) { color = '#55555f'; dash = '1.2 1'; }
      p.base.setAttribute('stroke', selected ? '#8ea2ff' : color);
      p.base.setAttribute('stroke-width', selected ? w + 0.6 : w * Math.max(0.35, st.bw));
      if (dash) p.base.setAttribute('stroke-dasharray', dash); else p.base.removeAttribute('stroke-dasharray');
      const moving = up && st.load > 0.03;
      p.flow.style.display = moving ? '' : 'none';
      if (moving) p.flow.style.animationDuration = Math.max(0.35, 2.4 - st.load * 2) + 's';
    }
    for (const n of S.NODES) {
      const p = m.nodes[n.id];
      const down = s.downNodes.has(n.id);
      const selected = world.sel?.kind === 'node' && world.sel.id === n.id;
      let stroke = '#f6f3ea', fill = '#17171c';
      if (n.kind === 'router') { stroke = '#8ea2ff'; fill = '#1e1e25'; }
      if (n.kind === 'service') { stroke = CLS_COLOR[s.cls[n.id]]; fill = '#1e1e25'; }
      if (down) { stroke = '#ff5b3a'; fill = '#3a1a14'; }
      if (selected) stroke = '#8ea2ff';
      p.shape.setAttribute('stroke', stroke);
      p.shape.setAttribute('fill', fill);
      p.shape.setAttribute('stroke-width', selected ? 1.1 : 0.6);
      p.label.style.fill = down ? '#ff5b3a' : (n.kind === 'service' ? '#f6f3ea' : '');
    }
  }

  // ---------- Figures ----------
  function pct(x) { return Math.round(x * 100) + '%'; }
  function drawFigs(k) {
    const h = world.sims[k].history.at(-1);
    if (!h) return;
    const figs = [
      [pct(h.by.critical.ok), 'Critical working', h.by.critical.ok >= 0.999 ? '#c8ff2e' : '#ff5b3a'],
      [pct(h.by.essential.ok), 'Payments working', h.by.essential.ok >= 0.999 ? '#f6f3ea' : '#ffb020'],
      [pct(h.by.best.ok), 'Video working', '#f6f3ea'],
      [h.by.critical.lat == null ? '–' : Math.round(h.by.critical.lat) + ' ms', 'Critical delay', '#f6f3ea'],
      [String(h.cascades), 'Chain failures', h.cascades ? '#ff5b3a' : '#f6f3ea'],
    ];
    $('figs-' + k).innerHTML = figs.map(([v, l, c]) => `<div class="fig"><div class="num" style="color:${c}">${esc(v)}</div><span>${esc(l)}</span></div>`).join('');
  }

  // ---------- Chart ----------
  function drawChart() {
    const svg = $('chart');
    const W = svg.clientWidth || 600, H = 150, pad = 26;
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    const hb = world.sims.baseline.history, hs = world.sims.smart.history;
    const n = hb.length;
    const from = Math.max(0, n - 240);
    const span = Math.max(40, n - from);
    const x = i => pad + ((i - from) / span) * (W - pad - 8);
    const y = v => 8 + (1 - v) * (H - 8 - 22);
    const line = (h, color) => {
      const pts = [];
      for (let i = from; i < h.length; i++) pts.push(x(i).toFixed(1) + ',' + y(h[i].by.critical.ok).toFixed(1));
      return `<polyline fill="none" stroke="${color}" stroke-width="2.5" stroke-linejoin="round" points="${pts.join(' ')}"/>`;
    };
    const marks = world.scnEvents.concat(world.userEvents)
      .filter(e => e.tick - 1 >= from && e.tick <= world.tick)
      .map(e => `<line x1="${x(e.tick - 1)}" x2="${x(e.tick - 1)}" y1="6" y2="${H - 22}" stroke="#33333c" stroke-width="1.5"/>`).join('');
    svg.innerHTML =
      `<text x="0" y="${y(1) + 4}" fill="#c9c7d2" font-size="12">100%</text>` +
      `<text x="0" y="${y(0.5) + 4}" fill="#c9c7d2" font-size="12">50%</text>` +
      `<line x1="${pad}" x2="${W - 8}" y1="${y(0.5)}" y2="${y(0.5)}" stroke="#26262e"/>` +
      marks + line(hb, '#ff5b3a') + line(hs, '#c8ff2e') +
      `<text x="${W - 8}" y="${H - 4}" fill="#c9c7d2" font-size="12" text-anchor="end">${(world.tick * S.TICK_S).toFixed(0)} s</text>`;
  }
  const chartObserver = new ResizeObserver(() => world.sims && drawChart());
  chartObserver.observe($('chart'));

  // ---------- Logs ----------
  function describe(e) {
    const n = id => S.NODE[id].name;
    switch (e.type) {
      case 'cut': return `Cut ${S.linkName(e.link)}.`;
      case 'restore': return `Restored ${S.linkName(e.link)}.`;
      case 'bw': return `${S.linkName(e.link)} bandwidth set to ${Math.round(e.value * 100)}%.`;
      case 'node': return e.up ? `${n(e.node)} is back online.` : `${n(e.node)} went offline.`;
      case 'surge': return `${e.cls === 'best' ? 'Video' : e.cls === 'essential' ? 'Payments' : 'Critical'} demand set to ${e.value.toFixed(1)}×.`;
      case 'class': return `${n(e.service)} is now ${S.CLASSES[e.cls].label}.`;
    }
    return '';
  }
  const secs = t => (t * S.TICK_S).toFixed(1) + ' s';
  let lastLogKey = '';
  function drawLogs() {
    const sm = world.sims.smart, bl = world.sims.baseline;
    const key = sm.log.length + ':' + bl.log.length + ':' + world.tick;
    if (key === lastLogKey) return;
    lastLogKey = key;
    const why = sm.log.filter(x => ['critical', 'essential', 'best'].includes(x.cls)).slice(-40).reverse();
    $('whyLog').innerHTML = why.length
      ? why.map(x => `<li><time>${secs(x.tick)}</time><span class="${x.cls}">${esc(x.text)}</span></li>`).join('')
      : '<li><time></time><span class="info">Nothing to change yet. Every service has a path with room.</span></li>';

    const happened = [];
    for (const e of world.scnEvents.concat(world.userEvents)) if (e.tick <= world.tick) happened.push({ tick: e.tick, cls: 'info', text: (e.user ? 'You: ' : 'Scenario: ') + describe(e) });
    for (const [k, s] of [['Baseline', bl], ['Smart', sm]]) for (const x of s.log) if (x.cls === 'fail' || x.cls === 'info') happened.push({ tick: x.tick, cls: x.cls, text: k + ': ' + x.text });
    happened.sort((a, b) => b.tick - a.tick);
    $('eventLog').innerHTML = happened.length
      ? happened.slice(0, 40).map(x => `<li><time>${secs(x.tick)}</time><span class="${x.cls}">${esc(x.text)}</span></li>`).join('')
      : '<li><time></time><span class="info">No outages yet. Tap a link on either map to cut it.</span></li>';
  }

  // ---------- Selection panel ----------
  function select(sel) {
    world.sel = sel;
    buildSelControls();
    render();
  }

  function buildSelControls() {
    const ctl = $('selCtl');
    ctl.textContent = '';
    const sel = world.sel;
    if (!sel) return;
    if (sel.kind === 'link') {
      ctl.innerHTML = `<div class="lbars" id="selBars"></div>
        <div class="bar" style="margin-top:6px"><button id="selCut" class="warn"></button></div>
        <div class="lb" style="grid-template-columns:90px minmax(0,1fr) 54px;margin-top:14px"><label for="selBw">Bandwidth</label><input id="selBw" type="range" min="0.1" max="1" step="0.1"><span id="selBwV"></span></div>`;
      $('selCut').addEventListener('click', () => {
        const st = world.sims.smart.links[sel.id], sb = world.sims.baseline.links[sel.id];
        addEvent({ type: st.cut || sb.cut || st.failed || sb.failed ? 'restore' : 'cut', link: sel.id });
      });
      $('selBw').value = world.sims.smart.links[sel.id].bw;
      $('selBw').addEventListener('input', e => { $('selBwV').textContent = Math.round(e.target.value * 100) + '%'; });
      $('selBw').addEventListener('change', e => addEvent({ type: 'bw', link: sel.id, value: +e.target.value }));
    } else {
      ctl.innerHTML = `<div class="bar" style="margin-top:12px"><button id="selNode" class="warn"></button></div>`;
      $('selNode').addEventListener('click', () => {
        const down = world.sims.smart.downNodes.has(sel.id);
        addEvent({ type: 'node', node: sel.id, up: down });
      });
    }
  }

  function drawSel() {
    const sel = world.sel;
    if (!sel) return;
    const sb = world.sims.baseline, sm = world.sims.smart;
    if (sel.kind === 'link') {
      const l = S.LINK[sel.id];
      $('selTitle').textContent = S.linkName(sel.id);
      $('selBody').textContent = `Capacity ${Math.round(S.capOf(sm, sel.id))} of ${l.cap} Mbps · ${l.lat} ms delay`;
      const row = (name, s) => {
        const st = s.links[sel.id];
        let state = pct(st.load) + ' full';
        if (st.failed) state = `failed, repaired in ${((st.repairAt - s.tick) * S.TICK_S).toFixed(0)} s`;
        else if (st.cut) state = 'cut';
        const w = Math.min(100, st.load * 100);
        return `<div class="lb"><span>${name}</span><div class="t"><b style="width:${w}%;background:${loadColor(st.load)}"></b></div><span>${Math.round(st.load * 100)}%</span></div><p class="note" style="margin:0 0 6px 82px">${esc(state)}</p>`;
      };
      $('selBars').innerHTML = row('Baseline', sb) + row('Smart', sm);
      const broken = sm.links[sel.id].cut || sb.links[sel.id].cut || sm.links[sel.id].failed || sb.links[sel.id].failed;
      $('selCut').textContent = broken ? 'Restore this link' : 'Cut this link';
      $('selCut').className = broken ? 'go' : 'warn';
      if (document.activeElement !== $('selBw')) {
        $('selBw').value = sm.links[sel.id].bw;
        $('selBwV').textContent = Math.round(sm.links[sel.id].bw * 100) + '%';
      }
    } else {
      const n = S.NODE[sel.id];
      $('selTitle').textContent = n.name;
      const kind = n.kind === 'area' ? 'An area where people live. Every area needs all five services.'
        : n.kind === 'router' ? 'A core router. Traffic passes through it.'
        : `A service people depend on. Priority now: ${S.CLASSES[sm.cls[n.id]].label}.`;
      $('selBody').textContent = kind;
      const down = sm.downNodes.has(sel.id);
      $('selNode').textContent = down ? 'Bring back online' : 'Take offline';
      $('selNode').className = down ? 'go' : 'warn';
    }
  }

  // ---------- Priorities ----------
  function buildServices() {
    $('svcList').innerHTML = S.SERVICES.map(id => `<div class="svc"><label for="cls-${id}" style="color:var(--ink);font-size:16px">${esc(S.NODE[id].name)}</label>
      <select id="cls-${id}">${Object.entries(S.CLASSES).map(([k, c]) => `<option value="${k}">${c.label}</option>`).join('')}</select></div>`).join('');
    for (const id of S.SERVICES) $('cls-' + id).addEventListener('change', e => addEvent({ type: 'class', service: id, cls: e.target.value }));
  }
  function drawServices() {
    const sm = world.sims.smart;
    for (const id of S.SERVICES) {
      const sel = $('cls-' + id);
      if (document.activeElement !== sel) sel.value = sm.cls[id];
    }
    for (const [cls, inp, out] of [['essential', 'surgeEss', 'surgeEssV'], ['best', 'surgeBest', 'surgeBestV']]) {
      if (document.activeElement !== $(inp)) $(inp).value = sm.surge[cls];
      $(out).textContent = (+$(inp).value).toFixed(1) + '×';
    }
  }

  // ---------- Render everything ----------
  function render() {
    for (const k of STRATS) { drawMap(k); drawFigs(k); }
    drawChart();
    drawLogs();
    drawSel();
    drawServices();
    $('clock').textContent = secs(world.tick);
    $('scrub').max = world.maxTick;
    $('scrub').value = world.tick;
  }

  // ---------- Batch of 100 seeded runs ----------
  function runBatch() {
    const btn = $('batchBtn');
    btn.disabled = true;
    const N = 100, agg = { baseline: {}, smart: {} };
    let seed = 1;
    const chunk = () => {
      for (let i = 0; i < 4 && seed <= N; i++, seed++) {
        const r = S.runHeadless('random', seed);
        for (const k of STRATS) for (const m in r[k]) agg[k][m] = (agg[k][m] || 0) + r[k][m] / N;
      }
      $('batchNote').textContent = `Running seed ${Math.min(seed, N)} of ${N}…`;
      if (seed <= N) return setTimeout(chunk, 0);
      btn.disabled = false;
      $('batchNote').textContent = `Averages over seeds 1 to ${N}, 60 s each. Same outages for both strategies.`;
      const rows = [
        ['Overall score', 'score', v => Math.round(v * 100), true],
        ['Critical working', 'critical', v => pct(v), true],
        ['Payments working', 'essential', v => pct(v), true],
        ['Video working', 'best', v => pct(v), true],
        ['Chain failures per run', 'cascades', v => v.toFixed(1), false],
        ['Recovery time', 'recovery', v => v.toFixed(2) + ' s', false],
      ];
      $('batchOut').innerHTML = rows.map(([label, key, fmt, higher]) => {
        const b = agg.baseline[key], s = agg.smart[key];
        const max = Math.max(b, s, 1e-9);
        const better = higher ? s >= b : s <= b;
        return `<div class="row"><span>${label}${better ? '' : ' (Baseline ahead)'}</span><div class="pair">
          <div><b style="width:${(b / max) * 80}%;background:#ff5b3a"></b>${esc(fmt(b))} Baseline</div>
          <div><b style="width:${(s / max) * 80}%;background:#c8ff2e"></b>${esc(fmt(s))} Smart</div></div></div>`;
      }).join('');
    };
    chunk();
  }

  // ---------- Wire up ----------
  $('scenario').innerHTML = [['free', 'No scenario: break things yourself']]
    .concat(Object.entries(S.SCENARIOS).map(([k, v]) => [k, v.name]))
    .map(([k, n]) => `<option value="${k}">${esc(n)}</option>`).join('');

  $('play').addEventListener('click', () => {
    world.playing = !world.playing;
    if (world.playing && world.tick < world.maxTick) {
      // Playing from a rewound point: the future gets rewritten from here.
      world.userEvents = world.userEvents.filter(e => e.tick <= world.tick);
      world.maxTick = world.tick;
    }
    $('play').textContent = world.playing ? 'Pause' : 'Play';
    $('play').className = world.playing ? 'go' : '';
  });
  $('stepBtn').addEventListener('click', () => {
    if (world.playing) $('play').click();
    advance(); render();
  });
  $('speed').addEventListener('change', e => { world.speed = +e.target.value; });
  $('runScn').addEventListener('click', () => {
    world.scenario = $('scenario').value;
    world.seed = Math.max(1, Math.floor(+$('seed').value || 1));
    startScenario();
    if (!world.playing) $('play').click();
  });
  $('reset').addEventListener('click', () => {
    world.scenario = 'free';
    $('scenario').value = 'free';
    for (const id of S.SERVICES) $('cls-' + id).value = S.NODE[id].cls;
    world.sel = null;
    $('selTitle').textContent = 'Pick a link or node';
    $('selBody').textContent = 'Tap a line on either map to cut it or lower its bandwidth. Tap a circle or square to take that area, router or service offline.';
    $('selCtl').textContent = '';
    startScenario();
  });
  $('scrub').addEventListener('input', e => { $('clock').textContent = secs(+e.target.value); });
  $('scrub').addEventListener('change', e => {
    if (world.playing) $('play').click();
    rebuild(+e.target.value);
    lastLogKey = '';
    render();
  });
  $('surgeEss').addEventListener('change', e => addEvent({ type: 'surge', cls: 'essential', value: +e.target.value }));
  $('surgeBest').addEventListener('change', e => addEvent({ type: 'surge', cls: 'best', value: +e.target.value }));
  $('surgeEss').addEventListener('input', e => { $('surgeEssV').textContent = (+e.target.value).toFixed(1) + '×'; });
  $('surgeBest').addEventListener('input', e => { $('surgeBestV').textContent = (+e.target.value).toFixed(1) + '×'; });
  $('batchBtn').addEventListener('click', runBatch);

  buildMap('baseline');
  buildMap('smart');
  buildServices();

  // Keep the session through a page update.
  const boot = saved => {
    if (saved && saved.scenario) {
      world.scenario = saved.scenario; world.seed = saved.seed; world.playing = saved.playing !== false;
      world.scnEvents = saved.scenario === 'free' ? [] : S.SCENARIOS[saved.scenario].events(saved.seed);
      world.userEvents = saved.userEvents || [];
      world.maxTick = saved.tick || 0;
      rebuild(saved.tick || 0);
      if (world.tick === 0) advance();
    } else {
      startScenario();
    }
    $('scenario').value = world.scenario;
    $('seed').value = world.seed;
    $('play').textContent = world.playing ? 'Pause' : 'Play';
    $('play').className = world.playing ? 'go' : '';
    render();
    loop();
  };
  window.claude?.hot?.snapshot?.(() => ({ scenario: world.scenario, seed: world.seed, userEvents: world.userEvents, tick: world.tick, playing: world.playing }));
  if (window.claude?.hot?.ready) window.claude.hot.ready(boot); else boot(window.claude?.hot?.data);
}
