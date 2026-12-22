// AIOSNIS relay: serves the web simulator and passes messages between it and a phone.
// Plain Node, no packages. Start with: node relay/server.js  (PORT defaults to 8080)
//
// A room is a 4-digit code. The simulator creates it and posts events (alerts, Focus on/off).
// The phone posts its live readings once a second and gets back any new events.
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = Number(process.env.PORT) || 8080;
const SIM_DIR = path.join(__dirname, '..', 'simulator');
const MAX_BODY = 8 * 1024;
const MAX_EVENTS = 200;
const MAX_ROOMS = 500;
const ROOM_TTL_MS = 2 * 60 * 60 * 1000; // idle rooms vanish after 2 hours

const rooms = new Map(); // code -> { seq, events: [{n, ...}], phone: {...} | null, touched }

const STATIC = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/index.html': ['index.html', 'text/html; charset=utf-8'],
  '/engine.js': ['engine.js', 'text/javascript; charset=utf-8'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
};

function send(res, status, body, type = 'application/json; charset=utf-8') {
  res.writeHead(status, {
    'Content-Type': type,
    'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', c => {
      size += c.length;
      if (size > MAX_BODY) { reject(new Error('too large')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); }
      catch (e) { reject(new Error('bad json')); }
    });
    req.on('error', reject);
  });
}

function newCode() {
  for (let i = 0; i < 50; i++) {
    const code = String(1000 + Math.floor(Math.random() * 9000));
    if (!rooms.has(code)) return code;
  }
  return null;
}

function cleanup() {
  const now = Date.now();
  for (const [code, r] of rooms) if (now - r.touched > ROOM_TTL_MS) rooms.delete(code);
}
setInterval(cleanup, 5 * 60 * 1000).unref();

// Keep only plain, short fields from whatever a client sends.
function clean(obj, allowed) {
  const out = {};
  for (const [k, kind] of Object.entries(allowed)) {
    const v = obj[k];
    if (kind === 'num' && typeof v === 'number' && isFinite(v)) out[k] = v;
    else if (kind === 'str' && typeof v === 'string') out[k] = v.slice(0, 400);
    else if (kind === 'bool' && typeof v === 'boolean') out[k] = v;
  }
  return out;
}

const EVENT_FIELDS = { type: 'str', title: 'str', body: 'str', service: 'str', area: 'str', on: 'bool', ok: 'bool', tick: 'num' };
const PHONE_FIELDS = { down: 'num', up: 'num', lat: 'num', name: 'str', focus: 'bool', active: 'str' };

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const p = url.pathname;

  if (req.method === 'OPTIONS') return send(res, 204, '');

  // The simulator page itself, plus a flag that tells it the relay is here.
  if (req.method === 'GET' && p === '/config.js') return send(res, 200, 'window.RELAY = true;', 'text/javascript; charset=utf-8');
  if (req.method === 'GET' && STATIC[p]) {
    const [file, type] = STATIC[p];
    return fs.readFile(path.join(SIM_DIR, file), (err, data) => (err ? send(res, 404, { error: 'not found' }) : send(res, 200, data, type)));
  }
  if (req.method === 'GET' && p === '/healthz') return send(res, 200, { ok: true, rooms: rooms.size });

  // POST /api/room -> { code }
  if (req.method === 'POST' && p === '/api/room') {
    cleanup();
    if (rooms.size >= MAX_ROOMS) return send(res, 503, { error: 'too many rooms, try again later' });
    const code = newCode();
    if (!code) return send(res, 503, { error: 'no free code' });
    rooms.set(code, { seq: 0, events: [], phone: null, touched: Date.now() });
    return send(res, 200, { code });
  }

  const m = p.match(/^\/api\/room\/(\d{4})\/(events|phone)$/);
  if (!m) return send(res, 404, { error: 'not found' });
  const room = rooms.get(m[1]);
  if (!room) return send(res, 404, { error: 'no such room' });
  room.touched = Date.now();

  try {
    // Simulator posts an event for the phone.
    if (m[2] === 'events' && req.method === 'POST') {
      const ev = clean(await readJson(req), EVENT_FIELDS);
      if (!ev.type) return send(res, 400, { error: 'type needed' });
      room.events.push({ n: ++room.seq, at: Date.now(), ...ev });
      if (room.events.length > MAX_EVENTS) room.events.splice(0, room.events.length - MAX_EVENTS);
      return send(res, 200, { n: room.seq });
    }
    // Simulator reads the phone's latest readings.
    if (m[2] === 'phone' && req.method === 'GET') {
      const ph = room.phone;
      return send(res, 200, { phone: ph ? { ...ph, ageMs: Date.now() - ph.at } : null });
    }
    // Phone posts its readings and gets any events after `since`.
    if (m[2] === 'phone' && req.method === 'POST') {
      const body = await readJson(req);
      room.phone = { ...clean(body, PHONE_FIELDS), at: Date.now() };
      const since = Number(url.searchParams.get('since')) || 0;
      return send(res, 200, { events: room.events.filter(e => e.n > since), last: room.seq });
    }
  } catch (e) {
    return send(res, 400, { error: e.message });
  }
  return send(res, 405, { error: 'method not allowed' });
});

server.listen(PORT, () => console.log(`AIOSNIS relay on port ${PORT}`));
