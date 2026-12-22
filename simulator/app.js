// AIOSNIS outage simulator: the page. Drawing, controls, replay and the batch run.
{
  const S = window.Sim;
  const $ = id => document.getElementById(id);
  const esc = t => String(t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  // One colour for trouble; everything else is ink and greys. Classes differ by fill.
  const CLS_FILL = { critical: ['var(--ink)', 'var(--ink)'], essential: ['var(--soft)', 'var(--soft)'], best: ['var(--bg)', 'var(--soft)'] };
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
    if (world.playing) { advance(); render(); phoneCheck(); }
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
    // The linked phone, drawn beside its area when it's online.
    const ph = el('g', { style: 'display:none', 'pointer-events': 'none' }, svg);
    parts.phone = {
      g: ph,
      body: el('rect', { width: 2.6, height: 4.2, rx: 0.6, style: 'fill:var(--ink)' }, ph),
      label: el('text', { 'text-anchor': 'start' }, ph),
    };
    parts.phone.label.style.fill = 'var(--ink)';
    maps[k] = parts;
  }

  function loadColor(load) {
    if (load > 0.9) return 'var(--red)';
    if (load > 0.6) return 'var(--ink)';
    return 'var(--quiet)';
  }

  function drawMap(k) {
    const s = world.sims[k], m = maps[k];
    for (const l of S.LINKS) {
      const st = s.links[l.id], p = m.links[l.id];
      const up = S.linkUp(s, l.id);
      const w = 0.35 + (l.cap / 600) * 0.9;
      const selected = world.sel?.kind === 'link' && world.sel.id === l.id;
      let color = loadColor(st.load), dash = '';
      if (st.failed) { color = 'var(--red)'; dash = '1.2 1'; }
      else if (!up) { color = 'var(--quiet)'; dash = '1.2 1'; }
      p.base.style.stroke = selected ? 'var(--ink)' : color;
      p.base.setAttribute('stroke-width', selected ? w + 0.6 : w * Math.max(0.35, st.bw));
      if (dash) p.base.setAttribute('stroke-dasharray', dash); else p.base.removeAttribute('stroke-dasharray');
      const moving = up && st.load > 0.03;
      p.flow.style.display = moving ? '' : 'none';
      if (moving) p.flow.style.animationDuration = Math.max(0.35, 2.4 - st.load * 2) + 's';
      if (moving) p.flow.style.stroke = color === 'var(--quiet)' ? 'var(--ink)' : 'var(--bg)';
    }
    for (const n of S.NODES) {
      const p = m.nodes[n.id];
      const down = s.downNodes.has(n.id);
      const selected = world.sel?.kind === 'node' && world.sel.id === n.id;
      let stroke = 'var(--ink)', fill = 'var(--bg)';
      if (n.kind === 'router') fill = 'var(--ink)';
      if (n.kind === 'service') [fill, stroke] = CLS_FILL[s.cls[n.id]];
      if (down) { stroke = 'var(--red)'; fill = 'var(--red)'; }
      p.shape.style.stroke = stroke;
      p.shape.style.fill = fill;
      p.shape.setAttribute('stroke-width', selected ? 1.4 : 0.6);
      p.label.style.fill = down ? 'var(--red)' : (n.kind === 'service' || selected ? 'var(--ink)' : '');
    }
    const ph = m.phone, online = link.code && link.phone && link.phone.ageMs < 10000;
    ph.g.style.display = online ? '' : 'none';
    if (online) {
      const a = S.NODE[link.area];
      ph.body.setAttribute('x', a.x + 3); ph.body.setAttribute('y', a.y - 6.5);
      ph.label.setAttribute('x', a.x + 6.4); ph.label.setAttribute('y', a.y - 3.6);
      ph.label.textContent = 'Phone ↓ ' + human(link.phone.down || 0);
    }
  }

  // ---------- Figures ----------
  function pct(x) { return Math.round(x * 100) + '%'; }
  function drawFigs(k) {
    const h = world.sims[k].history.at(-1);
    if (!h) return;
    const figs = [
      [pct(h.by.critical.ok), 'Critical working', h.by.critical.ok >= 0.999 ? 'var(--ink)' : 'var(--red)'],
      [pct(h.by.essential.ok), 'Payments working', h.by.essential.ok >= 0.999 ? 'var(--ink)' : 'var(--red)'],
      [pct(h.by.best.ok), 'Video working', 'var(--ink)'],
      [h.by.critical.lat == null ? '–' : Math.round(h.by.critical.lat) + ' ms', 'Critical delay', 'var(--ink)'],
      [String(h.cascades), 'Chain failures', h.cascades ? 'var(--red)' : 'var(--ink)'],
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
    const line = (h, color, w) => {
      const pts = [];
      for (let i = from; i < h.length; i++) pts.push(x(i).toFixed(1) + ',' + y(h[i].by.critical.ok).toFixed(1));
      return `<polyline fill="none" style="stroke:${color}" stroke-width="${w}" stroke-linejoin="round" points="${pts.join(' ')}"/>`;
    };
    const marks = world.scnEvents.concat(world.userEvents)
      .filter(e => e.tick - 1 >= from && e.tick <= world.tick)
      .map(e => `<line x1="${x(e.tick - 1)}" x2="${x(e.tick - 1)}" y1="6" y2="${H - 22}" style="stroke:var(--red)" stroke-opacity=".5" stroke-width="1" stroke-dasharray="3 3"/>`).join('');
    svg.innerHTML =
      `<text x="0" y="${y(1) + 4}" style="fill:var(--soft)" font-size="12">100%</text>` +
      `<text x="0" y="${y(0.5) + 4}" style="fill:var(--soft)" font-size="12">50%</text>` +
      `<line x1="${pad}" x2="${W - 8}" y1="${y(1)}" y2="${y(1)}" style="stroke:var(--rule)"/>` +
      `<line x1="${pad}" x2="${W - 8}" y1="${y(0.5)}" y2="${y(0.5)}" style="stroke:var(--rule)"/>` +
      marks + line(hb, 'var(--quiet)', 2.5) + line(hs, 'var(--ink)', 3) +
      `<text x="${W - 8}" y="${H - 4}" style="fill:var(--soft)" font-size="12" text-anchor="end">${(world.tick * S.TICK_S).toFixed(0)} s</text>`;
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
          <div><b style="width:${(b / max) * 80}%;background:var(--quiet)"></b>${esc(fmt(b))} Baseline</div>
          <div><b style="width:${(s / max) * 80}%;background:var(--ink)"></b>${esc(fmt(s))} Smart</div></div></div>`;
      }).join('');
    };
    chunk();
  }

  // ---------- Phone link ----------
  // Works only where the relay serves this page (window.RELAY). Inside Claude,
  // pages can't reach outside servers, so the panel explains that instead.
  // state: what the phone was last told per service; lastSent: last tick the live state matched it.
  const link = { code: null, area: 'GCB', state: {}, lastSent: {}, focus: false, phone: null, poll: null };
  const FRIENDLY = { E112: '112 Emergency', HOSP: 'Hospital services', UPI: 'UPI payments', BANK: 'Banking', VID: 'Video' };
  function human(bps) {
    if (bps >= 1048576) return (bps / 1048576).toFixed(1) + ' MB/s';
    if (bps >= 1024) return Math.round(bps / 1024) + ' KB/s';
    return Math.round(bps) + ' B/s';
  }
  async function api(path, body) {
    const r = await fetch(path, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {});
    if (!r.ok) throw new Error('relay answered ' + r.status);
    return r.json();
  }
  function sendEvent(ev) {
    if (!link.code) return;
    api('/api/room/' + link.code + '/events', ev).catch(() => {});
  }

  function drawPhone() {
    const ph = link.phone;
    let text = 'Waiting for the phone to join…';
    if (ph && ph.ageMs < 10000) {
      text = `Linked · ↓ ${human(ph.down || 0)} · ↑ ${human(ph.up || 0)}` +
        (ph.lat ? ` · ${Math.round(ph.lat)} ms to the internet` : '') +
        (ph.active ? ` · Focus: ${ph.active}` : ph.focus ? ' · Focus on' : '');
    } else if (ph) text = `Phone last seen ${Math.round(ph.ageMs / 1000)} s ago`;
    $('linkPhone').textContent = text;
  }

  async function pollPhone() {
    try { link.phone = (await api('/api/room/' + link.code + '/phone')).phone; }
    catch (e) { link.phone = null; }
    drawPhone();
  }

  // After each live tick: tell the phone when a service in its area breaks or comes back.
  function phoneCheck() {
    if (!link.code) return;
    const sm = world.sims.smart;
    const areaName = S.NODE[link.area].name;
    for (const svc of S.SERVICES) {
      const f = sm.flows.find(x => x.src === link.area && x.dst === svc);
      if (!f) continue;
      // Tell the phone only when a change has lasted 1 s, so a blip that Smart fixes at once stays quiet.
      if (link.state[svc] === undefined) { link.state[svc] = f.ok; link.lastSent[svc] = world.tick; continue; }
      if (f.ok === link.state[svc]) { link.lastSent[svc] = world.tick; continue; }
      if (world.tick - link.lastSent[svc] < 2) continue;
      link.state[svc] = f.ok;
      link.lastSent[svc] = world.tick;
      const svcName = S.NODE[svc].name;
      const why = sm.log.slice().reverse().find(x => x.tick >= world.tick - 8 && x.text.includes(areaName) && x.text.includes(svcName));
      let body;
      if (why) body = why.text;
      else if (sm.downNodes.has(link.area)) body = `${areaName}'s network is offline, so nothing can reach it.`;
      else if (sm.downNodes.has(svc)) body = `${svcName} itself is offline. No route can fix that.`;
      else if (f.ok) body = `Smart found a route with room. Delay is now ${Math.round(f.lat)} ms.`;
      else if (!S.reachable(sm, link.area, svc)) {
        const last = world.scnEvents.concat(world.userEvents).filter(e => e.tick <= world.tick).sort((a, b) => b.tick - a.tick)[0];
        body = `Every route from ${areaName} to ${svcName} is broken${last ? ' after this: ' + describe(last) : '.'} No rerouting can help until a link comes back.`;
      } else body = `Routes exist, but they're full. Smart is giving critical traffic the room first.`;
      sendEvent({
        type: 'alert', service: svc, area: link.area, ok: f.ok, tick: world.tick,
        title: f.ok ? `${FRIENDLY[svc]} back in ${areaName}` : `${FRIENDLY[svc]} down in ${areaName}`,
        body,
      });
    }
  }

  function setupLink() {
    $('linkArea').innerHTML = S.AREAS.map(id => `<option value="${id}">${esc(S.NODE[id].name)}</option>`).join('');
    $('linkArea').value = link.area;
    if (!window.RELAY) {
      $('linkBtn').hidden = true;
      $('linkNote').innerHTML = 'The phone link works on the hosted copy at <a href="https://aiosnis-simulator.onrender.com">aiosnis-simulator.onrender.com</a>, because pages inside Claude can\'t reach outside servers. Everything else works here.';
      return;
    }
    $('linkBtn').addEventListener('click', async () => {
      $('linkBtn').disabled = true;
      try {
        link.code = (await api('/api/room', {})).code;
        link.state = {}; link.lastSent = {};
        $('linkCode').textContent = link.code;
        $('linkBody').hidden = false;
        $('linkBtn').textContent = 'New room';
        clearInterval(link.poll);
        link.poll = setInterval(pollPhone, 1000);
        pollPhone();
      } catch (e) {
        $('linkNote').textContent = 'Couldn\'t reach the relay: ' + e.message + '. Try again in a moment.';
      }
      $('linkBtn').disabled = false;
    });
    $('linkArea').addEventListener('change', e => { link.area = e.target.value; link.state = {}; render(); });
    $('linkFocus').addEventListener('click', () => {
      link.focus = !link.focus;
      sendEvent({
        type: 'focus', on: link.focus,
        title: link.focus ? 'The simulator gave this phone priority' : 'Priority switched off',
        body: link.focus ? 'Focus mode is on: your important apps get all the internet while they\'re open.' : 'Every app shares the internet again.',
      });
      $('linkFocus').textContent = link.focus ? 'Take priority back' : 'Give the phone priority';
      $('linkFocus').className = link.focus ? 'go' : '';
    });
    $('linkTest').addEventListener('click', () => sendEvent({ type: 'alert', title: 'Test from the simulator', body: 'If you can read this, the phone link works.' }));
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
    advance(); render(); phoneCheck();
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
  setupLink();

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
