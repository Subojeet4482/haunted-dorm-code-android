'use strict';
/* Haunted Dorm - Real Multiplayer Server (Normal mode, fully server-authoritative)
   Serves the game files from ./public, Room APIs (/api/*), and WebSocket (/ws) on port 3000. */
const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');
const SimCore = require('./public/h5games/game/haunted-dorm/js/sim-core.js');

const PORT = +process.env.PORT || 3000;
const PUBLIC = path.join(__dirname, 'public');
const GAME_URL = '/h5games/game/haunted-dorm/';
const MAP_FILE = path.join(PUBLIC, 'h5games/game/haunted-dorm/gameAssets/asset/data/mapsData.json');

const cleanName = SimCore.cleanName;
const allMaps = JSON.parse(fs.readFileSync(MAP_FILE, 'utf8'));
const { Sim, CFG, MAP, bfs, isFloor } = SimCore.createEngine(allMaps[SimCore.CFG.MAP], {
  GHOST_SPAWN_AT: +process.env.GHOST_SPAWN_AT || SimCore.CFG.GHOST_SPAWN_AT,
  TIME_LIMIT: +process.env.TIME_LIMIT || SimCore.CFG.TIME_LIMIT,
  GHOST_DMG_MULT: +process.env.GHOST_DMG_MULT || SimCore.CFG.GHOST_DMG_MULT
});

/* ===================== LOBBY / NETWORK ===================== */
const rooms = new Map();
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function newCode() {
  for (let n = 0; n < 50; n++) {
    let c = '';
    for (let i = 0; i < 4; i++) c += CODE_CHARS[(Math.random() * CODE_CHARS.length) | 0];
    if (!rooms.has(c)) return c;
  }
  return null;
}
const send = (ws, o) => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(o)); };

function lobbyState(room) {
  return {
    t: 'room', code: room.code, host: room.host.id, max: CFG.MAX_HUMANS, playing: !!room.sim,
    ghostSkin: room.ghostSkin != null ? room.ghostSkin : -1,
    players: room.members.map((m) => ({ id: m.id, name: m.name, skin: m.skin | 0 }))
  };
}
const broadcast = (room, o) => room.members.forEach((m) => send(m.ws, o));
const pushLobby = (room) => broadcast(room, lobbyState(room));

function leaveRoom(c) {
  const room = c.room;
  if (!room) return;
  c.room = null;
  room.members = room.members.filter((m) => m !== c);
  if (room.sim) {
    const p = room.sim.players.find((x) => x.conn === c);
    if (p) {
      p.human = false; p.conn = null; p.ix = p.iy = 0;
      if (p.state !== 2) room.sim.ev(p.name + ' disconnected (Bot took over)');
    }
  }
  if (!room.members.length) { clearInterval(room.timer); rooms.delete(room.code); return; }
  if (room.host === c) room.host = room.members[0];
  pushLobby(room);
}

function startGame(room, bots) {
  const members = room.members.map((m) => ({ name: m.name, skin: m.skin, conn: m }));
  const needBots = Math.max(0, CFG.SURVIVORS - members.length);
  const botList = [];
  for (let i = 0; i < needBots; i++) {
    const b = (Array.isArray(bots) && bots[i]) || {};
    botList.push({
      name: cleanName(b.name) || ('Bot ' + (i + 1)),
      skin: Math.max(0, Math.min(7, (b.skin != null ? b.skin : Math.floor(Math.random() * 8)) | 0))
    });
  }
  const sim = new Sim(members, botList);
  const rawGhost = room.ghostSkin != null ? room.ghostSkin : -1;
  sim.ghostSkin = (rawGhost >= 0 && rawGhost <= 9) ? rawGhost : Math.floor(Math.random() * 10);
  room.sim = sim;
  room.last = Date.now() + 1200;
  room.acc = 0;
  for (const m of room.members) {
    const p = sim.players.find((x) => x.conn === m);
    send(m.ws, sim.initMsg(p ? p.id : -1, 'survivor'));
  }
  const initSnap = JSON.stringify(sim.snapshot());
  for (const m of room.members) if (m.ws.readyState === 1) m.ws.send(initSnap);
  pushLobby(room);
  room.timer = setInterval(() => {
    const now = Date.now();
    if (now < room.last) return;
    room.acc += Math.min(0.25, (now - room.last) / 1000);
    room.last = now;
    const dt = 1 / CFG.TICK_HZ;
    let stepped = false;
    while (room.acc >= dt) { sim.step(dt); room.acc -= dt; stepped = true; }
    if (!stepped) return;
    const snap = JSON.stringify(sim.snapshot());
    for (const m of room.members) if (m.ws.readyState === 1) m.ws.send(snap);
    if (sim.over) {
      clearInterval(room.timer);
      broadcast(room, { t: 'end', ...sim.result });
      room.sim = null;
      pushLobby(room);
    }
  }, 1000 / CFG.TICK_HZ / 2);
}

function applyIdentity(c, msg) {
  if (msg && msg.name != null) {
    const nm = cleanName(msg.name);
    if (nm) c.name = nm;
  }
  if (msg && msg.skin != null) {
    c.skin = Math.max(0, Math.min(7, msg.skin | 0));
  }
}

function onMessage(c, msg) {
  const room = c.room;
  switch (msg.t) {
    case 'hello':
    case 'prof': {
      applyIdentity(c, msg);
      send(c.ws, { t: 'hello', id: c.id, name: c.name, skin: c.skin });
      if (room) pushLobby(room);
      break;
    }
    case 'create': {
      applyIdentity(c, msg);
      if (room) return;
      if (rooms.size > 300) return send(c.ws, { t: 'err', m: 'Server full, please try again shortly' });
      const code = newCode();
      if (!code) return;
      const r = { code, members: [c], host: c, sim: null, timer: null, ghostSkin: -1 };
      rooms.set(code, r); c.room = r;
      pushLobby(r);
      break;
    }
    case 'ghost': {
      if (!room || room.sim || room.host !== c) return;
      const sk = msg.skin | 0;
      room.ghostSkin = (sk === -1 || (sk >= 0 && sk <= 9)) ? sk : -1;
      pushLobby(room);
      break;
    }
    case 'join': {
      applyIdentity(c, msg);
      if (room) return;
      const code = String(msg.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').trim();
      const r = rooms.get(code);
      if (!r) return send(c.ws, { t: 'err', m: 'Room "' + code + '" not found' });
      if (r.sim) return send(c.ws, { t: 'err', m: 'Match already in progress' });
      if (r.members.length >= CFG.MAX_HUMANS) return send(c.ws, { t: 'err', m: 'Room is full (max ' + CFG.MAX_HUMANS + ')' });
      r.members.push(c); c.room = r;
      pushLobby(r);
      break;
    }
    case 'leave': leaveRoom(c); send(c.ws, { t: 'left' }); break;
    case 'start': {
      if (!room || room.sim || room.host !== c) return;
      const bots = Array.isArray(msg.bots) ? msg.bots.slice(0, 6).map((b, idx) => ({
        name: cleanName(b && b.name) || ('Bot ' + (idx + 1)),
        skin: Math.max(0, Math.min(7, (b && b.skin) | 0))
      })) : [];
      startGame(room, bots);
      break;
    }
    case 'pos': {
      const sim = room && room.sim; const p = sim && sim.players.find((x) => x.conn === c);
      if (!p || p.state !== 0) return;
      const x = +msg.x, y = +msg.y;
      if (!Number.isFinite(x) || !Number.isFinite(y)) return;
      const now = Date.now();
      const first = !p.lastPos;
      const dtp = Math.min(1.5, Math.max(0.05, (now - (p.lastPos || now - 100)) / 1000));
      p.lastPos = now;
      const tx = Math.floor(x), ty = Math.floor(y);
      const dr = sim.doorAt(tx, ty);
      const maxJump = first ? 4.0 : CFG.HUMAN_SPEED * 2.5 * dtp + 0.8;
      if (isFloor(tx, ty) && !(dr && dr.closed && dr.doorHp > 0) && Math.hypot(x - p.x, y - p.y) <= maxJump) { p.x = x; p.y = y; }
      else send(c.ws, { t: 'fix', x: p.x, y: p.y });
      break;
    }
    case 'sleep': {
      const sim = room && room.sim; const p = sim && sim.players.find((x) => x.conn === c);
      if (!p) return;
      let err = null;
      if (msg.on === false) sim.wake(p);
      else if (p.state !== 1) err = sim.sleepReq(p, Number.isInteger(msg.room) ? msg.room : -1);
      if (err) { send(c.ws, { t: 'toast', m: err }); send(c.ws, { t: 'denied', what: 'sleep' }); }
      break;
    }
    case 'door': {
      const sim = room && room.sim; const p = sim && sim.players.find((x) => x.conn === c);
      if (!p) return;
      sim.doorReq(p, Number.isInteger(msg.room) ? msg.room : -1, !!msg.open);
      break;
    }
    case 'build': {
      const sim = room && room.sim; const p = sim && sim.players.find((x) => x.conn === c);
      if (!p) return;
      const err = sim.buildReq(p, msg.name, msg.x | 0, msg.y | 0);
      if (err) { send(c.ws, { t: 'toast', m: err }); send(c.ws, { t: 'denied', what: 'build', name: String(msg.name) }); }
      break;
    }
    case 'dismantle': {
      const sim = room && room.sim; const p = sim && sim.players.find((x) => x.conn === c);
      if (!p) return;
      const err = sim.dismantleReq(p, msg.x | 0, msg.y | 0);
      if (err) send(c.ws, { t: 'toast', m: err });
      break;
    }
    case 'up': {
      const sim = room && room.sim; const p = sim && sim.players.find((x) => x.conn === c);
      if (!p) return;
      const err = sim.upgrade(p, String(msg.w));
      if (err) send(c.ws, { t: 'toast', m: err });
      break;
    }
    default: break;
  }
}

/* ===================== HTTP (API + static) + WS ===================== */
function jsonRes(res, status, obj) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(obj));
}

function handleApi(req, res, p) {
  if (p === '/api/rooms' && req.method === 'GET') {
    const list = [];
    for (const r of rooms.values()) {
      if (r.sim || r.members.length >= CFG.MAX_HUMANS) continue;
      list.push({ code: r.code, hostName: r.host ? r.host.name : 'Host', players: r.members.length, max: CFG.MAX_HUMANS });
    }
    return jsonRes(res, 200, { ok: true, rooms: list });
  }
  return jsonRes(res, 404, { ok: false, error: 'Not found' });
}

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.jpg': 'image/jpeg', '.atlas': 'application/json', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.sk': 'application/octet-stream', '.css': 'text/css', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.zip': 'application/zip' };
const server = http.createServer((req, res) => {
  let p;
  try { p = decodeURIComponent(req.url.split('?')[0]); } catch { res.writeHead(400); return res.end(); }
  if (p === '/health') { res.writeHead(200); return res.end('ok'); }
  if (p.startsWith('/api/')) return handleApi(req, res, p);
  if (p === '/') { res.writeHead(302, { Location: GAME_URL }); return res.end(); }
  if (p === '/multiplayer.html' || p === GAME_URL + 'multiplayer.html') {
    const q = req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '';
    res.writeHead(302, { Location: GAME_URL + (q ? q + '&mp=1' : '?mp=1') });
    return res.end();
  }
  if (p.endsWith('/')) p += 'index.html';
  const file = path.normalize(path.join(PUBLIC, p));
  if (!file.startsWith(PUBLIC + path.sep)) { res.writeHead(403); return res.end('Forbidden'); }
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404); return res.end('Not found'); }
    const ext = path.extname(file).toLowerCase();
    const headers = { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': 'no-cache, must-revalidate' };
    if (ext === '.zip') headers['Content-Disposition'] = 'attachment; filename="' + path.basename(file) + '"';
    res.writeHead(200, headers);
    fs.createReadStream(file).pipe(res);
  });
});

const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 4096 });
let nextId = 1;
const perIp = new Map();
wss.on('connection', (ws, req) => {
  const ip = (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
  const n = (perIp.get(ip) || 0) + 1;
  if (n > 12) { ws.close(1013, 'too many connections'); return; }
  perIp.set(ip, n);
  const c = { ws, id: nextId++, name: 'Player', skin: 0, user: null, room: null, alive: true, tokens: 60, tt: Date.now() };
  ws.isAlive = true;
  send(ws, { t: 'hello', id: c.id, name: c.name });
  ws.on('pong', () => { c.alive = true; ws.isAlive = true; });
  ws.on('message', (data) => {
    const now = Date.now();
    c.tokens = Math.min(80, c.tokens + ((now - c.tt) / 1000) * 50); c.tt = now;
    if (--c.tokens < 0) return;
    let msg;
    try { msg = JSON.parse(data.toString()); } catch { return; }
    if (!msg || typeof msg.t !== 'string') return;
    try { onMessage(c, msg); } catch (e) { console.error('msg error', e); }
  });
  ws.on('close', () => { leaveRoom(c); perIp.set(ip, Math.max(0, (perIp.get(ip) || 1) - 1)); });
  ws.on('error', () => {});
});

if (require.main === module) {
  setInterval(() => {
    wss.clients.forEach((ws) => { if (ws.isAlive === false) return ws.terminate(); ws.isAlive = false; ws.ping(); });
  }, 30000);
  server.listen(PORT, '0.0.0.0', () => console.log('Haunted Dorm MP server on 0.0.0.0:' + PORT + ' | rooms in map: ' + MAP.rooms.length));
}
module.exports = { server, Sim, CFG, MAP, bfs };
