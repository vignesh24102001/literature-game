// Literature game server. Needs only Node 18 or newer, nothing to install.
//   node server.js            then open http://localhost:3000
'use strict';
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { Game, RuleError } = require('./engine');
const { decide } = require('./bot');

const PORT = Number(process.env.PORT) || 3000;
const BOT_DELAY = Number(process.env.BOT_DELAY) || 3000;       // pause before a computer player moves
const POLL_MS = 20000;                                         // how long an idle browser request is held
const OFFLINE_MS = 12000;
const HOST_AWAY_MS = 45000;
const ROOM_IDLE_MS = 3 * 60 * 60 * 1000;
const MAX_ROOMS = 1000;
const BOT_NAMES = ['Tara', 'Kabir', 'Meera', 'Arjun', 'Diya', 'Rohan', 'Isha', 'Dev', 'Nila'];

const rooms = new Map();
const need = (ok, msg) => { if (!ok) throw new RuleError(msg); };

// ---------- Rooms ----------
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
function newCode() {
  for (;;) {
    let c = '';
    for (let i = 0; i < 4; i++) c += LETTERS[crypto.randomInt(LETTERS.length)];
    if (!rooms.has(c)) return c;
  }
}
const cleanName = s => String(s ?? '').replace(/[\p{C}<>]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 14);
const human = name => ({ token: crypto.randomBytes(16).toString('hex'), name, bot: false, auto: false, seen: Date.now(), online: true });
const computer = name => ({ token: null, name, bot: true, auto: false, seen: 0, online: true });

function uniqueName(room, name) {
  const taken = new Set(room.seats.filter(Boolean).map(s => s.name.toLowerCase()));
  if (!taken.has(name.toLowerCase())) return name;
  for (let i = 2; ; i++) if (!taken.has(`${name} ${i}`.toLowerCase())) return `${name} ${i}`;
}
function botName(room) {
  const free = BOT_NAMES.filter(n => !room.seats.some(s => s && s.name === n));
  return free[crypto.randomInt(free.length)];
}
const plays = s => s && (s.bot || s.auto);                     // is the computer playing this seat?

function changed(room) {
  room.version++;
  room.touched = Date.now();
  for (const w of [...room.waiters]) w.answer();
  scheduleBot(room);
}

function scheduleBot(room) {
  clearTimeout(room.botTimer);
  const g = room.game;
  if (!g || g.phase === 'over' || !plays(room.seats[g.turn])) return;
  if (!room.seats.some(s => s && !s.bot && s.online)) return;  // nobody is watching: wait
  const last = g.events.at(-1);
  const afterClaim = g.events.slice(-2).some(e => e.type === 'claim') && last.type !== 'ask';
  room.botTimer = setTimeout(() => {
    const seat = g.turn;
    if (room.game !== g || g.phase === 'over' || !plays(room.seats[seat])) return;
    try {
      const d = decide(g, seat);
      if (d.type === 'ask') g.ask(seat, d.to, d.card);
      else if (d.type === 'pass') g.pass(seat, d.to);
      else g.claim(seat, d.set);
    } catch (e) {
      console.error('Computer player error', e);
      return;
    }
    changed(room);
  }, afterClaim ? BOT_DELAY * 2 : BOT_DELAY);
}

/** What one player is allowed to see. Other hands never leave the server. */
function view(room, seat) {
  const g = room.game;
  const out = {
    v: room.version, code: room.code, size: room.size, settings: room.settings, you: seat, host: room.host,
    stage: g ? 'game' : 'lobby', round: room.round,
    seats: room.seats.map((s, i) => s && {
      name: s.name, bot: s.bot, auto: s.auto, online: s.bot || s.online, count: g ? g.hands[i].size : 0,
    }),
  };
  if (!g) return out;
  const ev = g.events;
  let i = ev.length - 1;
  while (i >= 0 && ev[i].type !== 'ask' && ev[i].type !== 'claim') i--;
  Object.assign(out, {
    hand: [...g.hands[seat]], turn: g.turn, phase: g.phase, passOptions: g.passOptions,
    results: g.results, score: g.score(),
    moves: ev.length,
    last: ev[i] || null,                                       // only the latest question, as in the real game
    rest: ev.length && ev.at(-1).type === 'rest' ? ev.at(-1) : null,   // sets won because the other team ran out
  });
  if (room.settings.history) out.history = ev.slice(-60);
  return out;
}

function createRoom(name, size) {
  need(rooms.size < MAX_ROOMS, 'The server is full right now. Try again later.');
  need(size === 4 || size === 6, 'Choose 4 or 6 players.');
  const room = {
    code: newCode(), size, settings: { claimAnytime: false, history: false },
    seats: Array(size).fill(null), host: 0, game: null, round: 0, first: 0,
    version: 1, waiters: new Set(), botTimer: null, touched: Date.now(),
  };
  room.seats[0] = human(name);
  rooms.set(room.code, room);
  return { code: room.code, token: room.seats[0].token };
}

function joinRoom(room, name) {
  let seat;
  if (!room.game) {
    // Fill the smaller team first so friends spread out evenly.
    const free = room.seats.map((s, i) => i).filter(i => !room.seats[i]);
    const size = t => room.seats.filter((s, i) => s && i % 2 === t).length;
    free.sort((a, b) => size(a % 2) - size(b % 2) || a - b);
    seat = free[0];
    need(seat !== undefined, 'This room is full.');
  } else {
    seat = room.seats.findIndex(s => s.bot || (s.auto && !s.online));
    need(seat >= 0, 'This game has already started and every seat is taken.');
    room.seats[seat] = null;
  }
  room.seats[seat] = human(uniqueName(room, name));
  changed(room);
  return { code: room.code, token: room.seats[seat].token };
}

function vacate(room, seat) {
  if (room.game) {
    const s = room.seats[seat];
    room.seats[seat] = { ...computer(s.name), name: s.name };
  } else room.seats[seat] = null;
  if (room.host === seat) pickHost(room);
}
function pickHost(room) {
  const next = room.seats.findIndex((s, i) => s && !s.bot && s.online && i !== room.host);
  const any = next >= 0 ? next : room.seats.findIndex(s => s && !s.bot);
  if (any >= 0) room.host = any;
  else closeRoom(room);
}
function closeRoom(room) {
  clearTimeout(room.botTimer);
  rooms.delete(room.code);
  for (const w of [...room.waiters]) w.answer();
}
function startGame(room) {
  need(room.seats.every(Boolean), 'Every seat needs a player first.');
  room.first = room.round === 0 ? crypto.randomInt(room.size) : (room.first + 1) % room.size;
  room.round++;
  room.game = new Game(room.size, { ...room.settings, first: room.first });
}

const hostOnly = {
  addBot(room, seat, m) {
    need(!room.game, 'The game has already started.');
    need(Number.isInteger(m.seat) && m.seat in room.seats && !room.seats[m.seat], 'That seat is taken.');
    room.seats[m.seat] = computer(botName(room));
  },
  fillBots(room) {
    need(!room.game, 'The game has already started.');
    room.seats.forEach((s, i) => { if (!s) room.seats[i] = computer(botName(room)); });
  },
  remove(room, seat, m) {
    need(!room.game, 'The game has already started.');
    need(Number.isInteger(m.seat) && room.seats[m.seat] && m.seat !== seat, 'You can’t remove that seat.');
    room.seats[m.seat] = null;
  },
  settings(room, seat, m) {
    need(!room.game, 'The game has already started.');
    const s = room.settings;
    if (typeof m.claimAnytime === 'boolean') s.claimAnytime = m.claimAnytime;
    if (typeof m.history === 'boolean') s.history = m.history;
  },
  size(room, seat, m) {
    need(!room.game, 'The game has already started.');
    need(m.size === 4 || m.size === 6, 'Choose 4 or 6 players.');
    if (m.size === room.size) return;
    const host = room.seats[room.host];
    const people = room.seats.filter(s => s && !s.bot);
    need(people.length <= m.size, 'There are too many people here for a 4-player game.');
    const seats = Array(m.size).fill(null);
    const homeless = [];
    room.seats.forEach((s, i) => { if (s && !s.bot) { if (i < m.size) seats[i] = s; else homeless.push(s); } });
    for (const s of homeless) seats[seats.indexOf(null)] = s;
    room.seats = seats;
    room.size = m.size;
    room.host = seats.indexOf(host);
  },
  start(room) { need(!room.game, 'The game has already started.'); startGame(room); },
  again(room) { need(room.game && room.game.phase === 'over', 'Finish this game first.'); startGame(room); },
  lobby(room) {
    need(room.game && room.game.phase === 'over', 'Finish this game first.');
    room.game = null;
  },
  standIn(room, seat, m) {
    const s = room.seats[m.seat];
    need(room.game && Number.isInteger(m.seat) && s && !s.bot && !s.online, 'That player is still connected.');
    s.auto = true;
  },
};
const anyone = {
  sit(room, seat, m) {
    need(!room.game, 'The game has already started.');
    need(Number.isInteger(m.seat) && m.seat in room.seats && !room.seats[m.seat], 'That seat is taken.');
    room.seats[m.seat] = room.seats[seat];
    room.seats[seat] = null;
    if (room.host === seat) room.host = m.seat;
  },
  leave(room, seat) { vacate(room, seat); },
  ask(room, seat, m) { need(room.game, 'The game hasn’t started.'); room.game.ask(seat, m.to, m.card); },
  claim(room, seat, m) { need(room.game, 'The game hasn’t started.'); room.game.claim(seat, m.set); },
  pass(room, seat, m) { need(room.game, 'The game hasn’t started.'); room.game.pass(seat, m.to); },
};

// ---------- Who is still here ----------
setInterval(() => {
  const now = Date.now();
  for (const room of rooms.values()) {
    if (now - room.touched > ROOM_IDLE_MS) { closeRoom(room); continue; }
    let dirty = false;
    for (const s of room.seats) {
      if (!s || s.bot) continue;
      const online = [...room.waiters].some(w => w.token === s.token) || now - s.seen < OFFLINE_MS;
      if (online !== s.online) { s.online = online; dirty = true; }
    }
    const host = room.seats[room.host];
    if (host && !host.online && now - host.seen > HOST_AWAY_MS
        && room.seats.some(s => s && !s.bot && s.online)) { pickHost(room); dirty = true; }
    if (dirty) { const t = room.touched; changed(room); room.touched = t; }
  }
}, 4000).unref();

// ---------- HTTP ----------
const PUBLIC = path.join(__dirname, 'public');
const FILES = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/index.html': ['index.html', 'text/html; charset=utf-8'],
  ...Object.fromEntries(['rules', 'strategy', 'about', 'privacy'].map(p => [`/${p}`, [`${p}.html`, 'text/html; charset=utf-8']])),
  '/style.css': ['style.css', 'text/css; charset=utf-8'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
  ...Object.fromEntries(['mukta-latin-400', 'mukta-latin-600', 'mukta-latin-700', 'rozha-one-latin-400']
    .map(f => [`/fonts/${f}-normal.woff2`, [`fonts/${f}-normal.woff2`, 'font/woff2']])),
};

function send(res, status, body) {
  if (res.writableEnded) return;
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.setEncoding('utf8');
    req.on('data', d => { data += d; if (data.length > 5000) { reject(new RuleError('That request is too big.')); req.destroy(); } });
    req.on('end', () => {
      try {
        const o = JSON.parse(data || '{}');
        need(o && typeof o === 'object' && !Array.isArray(o), 'Bad request.');
        resolve(o);
      } catch { reject(new RuleError('Bad request.')); }
    });
    req.on('error', reject);
  });
}

async function api(req, res, route) {
  const m = await readBody(req);
  if (route === 'create' || route === 'join') {
    const name = cleanName(m.name);
    need(name, 'Type your name first.');
    if (route === 'create') return send(res, 200, createRoom(name, m.size));
    const room = rooms.get(String(m.code ?? '').trim().toUpperCase());
    need(room, 'No room has that code. Check it with whoever shared it.');
    return send(res, 200, joinRoom(room, name));
  }

  const room = rooms.get(String(m.code ?? ''));
  const seatOf = () => (room ? room.seats.findIndex(s => s && s.token && s.token === m.token) : -1);
  const seat = seatOf();
  if (seat < 0) return send(res, 410, { error: 'You’re no longer in this room.' });
  const me = room.seats[seat];
  me.seen = Date.now();
  if (!me.online || me.auto) { me.online = true; me.auto = false; changed(room); }

  if (route === 'poll') {
    const answer = () => {
      room.waiters.delete(waiter);
      clearTimeout(timer);
      me.seen = Date.now();
      const now = rooms.has(room.code) ? seatOf() : -1;
      if (now < 0) send(res, 410, { error: 'You’re no longer in this room.' });
      else send(res, 200, view(room, now));
    };
    const waiter = { token: m.token, answer };
    let timer;
    if (m.v !== room.version) return answer();
    timer = setTimeout(answer, POLL_MS);
    room.waiters.add(waiter);
    res.on('close', () => { clearTimeout(timer); room.waiters.delete(waiter); });
    return;
  }
  if (route === 'act') {
    const type = String(m.type);
    if (Object.hasOwn(hostOnly, type)) {
      need(seat === room.host, 'Only the host can do that.');
      hostOnly[type](room, seat, m);
    } else {
      need(Object.hasOwn(anyone, type), 'Unknown action.');
      anyone[type](room, seat, m);
    }
    if (rooms.has(room.code)) changed(room);
    return send(res, 200, { ok: true });
  }
  send(res, 404, { error: 'Not found.' });
}

const server = http.createServer((req, res) => {
  const url = req.url.split('?')[0];
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  if (req.method === 'POST' && url.startsWith('/api/')) {
    api(req, res, url.slice(5)).catch(e => {
      if (e instanceof RuleError) return send(res, 400, { error: e.message });
      console.error(e);
      send(res, 500, { error: 'Something went wrong on the server.' });
    });
    return;
  }
  if (url === '/healthz') { res.writeHead(200); return res.end('ok'); }
  const file = (req.method === 'GET' || req.method === 'HEAD') && Object.hasOwn(FILES, url) && FILES[url];
  if (!file) { res.writeHead(404, { 'Content-Type': 'text/plain' }); return res.end('Not found'); }
  fs.readFile(path.join(PUBLIC, file[0]), (err, data) => {
    if (err) { res.writeHead(500); return res.end('Missing file: ' + file[0]); }
    res.writeHead(200, { 'Content-Type': file[1], 'Cache-Control': 'no-cache' });
    res.end(req.method === 'HEAD' ? undefined : data);
  });
});

server.listen(PORT, () => {
  console.log(`\n  Literature is running.\n\n  On this computer:   http://localhost:${PORT}`);
  for (const list of Object.values(os.networkInterfaces())) {
    for (const a of list || []) if (a.family === 'IPv4' && !a.internal) console.log(`  Same Wi-Fi:         http://${a.address}:${PORT}`);
  }
  console.log('\n  Keep this window open while you play. Press Ctrl+C to stop.\n');
});
