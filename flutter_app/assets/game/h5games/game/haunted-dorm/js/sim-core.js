/* Haunted Dorm - Shared Authoritative Simulation Engine (Node.js Server & Mobile Host) */
(function (root) {
  'use strict';

  function cleanName(raw) {
    return String(raw || '').replace(/[^\w .\-]/g, '').trim().slice(0, 12);
  }

  var CFG = {
    TICK_HZ: 30,
    MAX_HUMANS: 6,
    SURVIVORS: 6,
    MAP: 'map0',
    START_COINS: 0,
    HUMAN_SPEED: 3.4,
    BOT_SPEED: 2.0,
    BODY_R: 0.3,
    SLEEP_REACH: 2.6,
    GHOST_SPAWN_AT: 30,
    GHOST_SPEED0: 3.0,
    GHOST_ATK_INTERVAL: 1.0,
    GHOST_REACH: 1.55,
    GHOST_SPOT_RANGE: 4.0,
    ESCAPE_AT: 0.3,
    HEAL_INTERVAL: 1.0,
    HEAL_STEP: 0.1,
    HEAL_TO: 1.0,
    BED_HP_BASE: 1,
    TIME_LIMIT: 1500,
    REPAIR_COOLDOWN: 20,
    REPAIR_HEAL_FRAC: 0.5,
    GHOST_DMG_MULT: 1
  };

  var BED = { cost: [0, 25, 50, 100, 200, 400, 800, 1600, 3200, 6400], en: [0, 0, 0, 0, 0, 0, 16, 32, 64, 128], out: [1, 2, 4, 8, 16, 32, 64, 128, 256, 512], reqDoor: [null, null, 1, null, 4, null, 7, 9, 10, 11] };
  var DOOR = { cost: [0, 16, 32, 64, 128, 256, 512, 1024, 2048, 4096, 8192, 16384, 32768], en: [0, 0, 0, 0, 0, 0, 16, 32, 64, 128, 256, 512, 1024], hp: [50, 80, 160, 200, 250, 320, 640, 1280, 2560, 5120, 10240, 20480, 40960] };
  var AT = { cost: [8, 16, 32, 64, 256, 512, 1024, 2048, 4096, 8192, 16384, 32768, 65536], en: [0, 0, 0, 0, 0, 0, 32, 64, 128, 256, 512, 1024, 2048], atk: [4, 8, 16, 32, 64, 128, 256, 512, 1024, 2048, 4096, 8192, 16384], range: [4, 4.5, 5, 5.5, 6, 6.5, 7, 7.5, 8, 8.5, 9, 9.5, 10], reqGame: [null, null, null, null, 0, null, 1, null, 2, 3, 4, 5, null] };
  var GAME = { cost: [200, 400, 800, 1600, 3200, 6400, 12800, 25600, 51200, 102400], en: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0], out: [0.5, 2, 4, 6, 8, 10, 15, 20, 25, 30] };
  var MINE = { cost: [0, 0, 0, 0], en: [128, 1024, 2048, 4096], out: [8, 32, 128, 512] };
  var SPECIALS = {
    spell: 32, ice: 64, entrapment: 128, barb: 128, guillotine: 512,
    repair: 32, energyhood: 32, smoney: 64, longrange: 128, particlea: 512, solenoid: 512
  };
  var ROOM_BUILD_LIMIT = {
    spell: 1, ice: 1, entrapment: 1, barb: 1, guillotine: 1,
    repair: 4, energyhood: 1, smoney: 1, longrange: 1, particlea: 1, solenoid: 1
  };
  var GHOST = {
    power: [2, 4, 8, 16, 32, 64, 128, 256, 512, 1024, 2048, 4096, 8192, 16384, 32768, 65536, 131072],
    hp: [300, 400, 800, 1600, 3200, 6400, 12800, 12800, 51200, 51200, 204800, 204800, 819200, 819200, 3276800, 3276800, 13107200],
    up: [30, 50, 60, 60, 60, 65, 70, 75, 80, 85, 90, 95]
  };

  var SPAWN_TILES = [[22.5, 21.5], [23.5, 21.5], [22.5, 22.5], [23.5, 22.5], [22.5, 23.5], [23.5, 23.5]];
  var TROLL_SPAWNS = [[21, 35], [22, 1], [41, 23], [1, 23]];

  var rnd = function (a, b) { return a + Math.random() * (b - a); };
  var r3 = function (v) { return Math.round(v * 1000) / 1000; };

  function buildMap(raw) {
    var rows = raw.length;
    var cols = Math.max.apply(null, raw.map(function (r) { return r.length; }));
    var land = [];
    var floor = new Uint8Array(rows * cols);
    var beds = [], doors = new Map();
    for (var r = 0; r < rows; r++) {
      var line = '';
      for (var c = 0; c < cols; c++) {
        var cell = raw[r][c] || '9_0_0_0';
        var parts = cell.split('_').map(Number);
        var l = parts[0], inb = parts[2];
        line += l;
        if (l === 0 || l === 1) floor[r * cols + c] = 1;
        if (inb === 1) beds.push({ x: c, y: r });
        if (inb === 2) doors.set(r * cols + c, { x: c, y: r });
      }
      land.push(line);
    }
    var idx = function (x, y) { return y * cols + x; };
    var rooms = [];
    var dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    for (var bi = 0; bi < beds.length; bi++) {
      var b = beds[bi];
      var seen = new Set([idx(b.x, b.y)]);
      var q = [b], tiles = [];
      var door = null;
      while (q.length) {
        var t = q.shift();
        tiles.push(t);
        for (var di = 0; di < dirs.length; di++) {
          var nx = t.x + dirs[di][0], ny = t.y + dirs[di][1];
          if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
          var k = idx(nx, ny);
          if (seen.has(k) || !floor[k]) continue;
          seen.add(k);
          if (doors.has(k)) { if (!door) door = { x: nx, y: ny, from: t }; continue; }
          q.push({ x: nx, y: ny });
        }
      }
      if (!door) continue;
      var distFn = function (t0) { return Math.abs(t0.x - door.x) + Math.abs(t0.y - door.y); };
      var free = tiles.filter(function (t0) { return !(t0.x === b.x && t0.y === b.y); }).sort(function (a, c0) { return distFn(a) - distFn(c0); });
      var inside = door.from;
      var outside = null;
      for (var oi = 0; oi < dirs.length; oi++) {
        var ox = door.x + dirs[oi][0], oy = door.y + dirs[oi][1];
        if (ox >= 0 && oy >= 0 && ox < cols && oy < rows && floor[idx(ox, oy)] && !seen.has(idx(ox, oy)) && !doors.has(idx(ox, oy))) {
          outside = { x: ox, y: oy }; break;
        }
      }
      if (!outside) outside = { x: door.x, y: door.y };
      rooms.push({
        bed: b, door: { x: door.x, y: door.y }, inside: inside, outside: outside, tiles: tiles,
        turretPos: free[Math.min(1, free.length - 1)] || b,
        gamePos: free[free.length - 1] || b
      });
    }
    var spawns = TROLL_SPAWNS.map(function (rc) { return { x: rc[1], y: rc[0] }; }).filter(function (p) { return floor[idx(p.x, p.y)]; });
    return { rows: rows, cols: cols, land: land, floor: floor, rooms: rooms, doors: doors, spawns: spawns.length ? spawns : [{ x: rooms[0].outside.x, y: rooms[0].outside.y }], idx: idx };
  }

  function createEngine(rawMap, customCfg) {
    var cfg = Object.assign({}, CFG, customCfg || {});
    var MAP = buildMap(rawMap);
    var ROWS = MAP.rows, COLS = MAP.cols;
    var isFloor = function (x, y) { return x >= 0 && y >= 0 && x < COLS && y < ROWS && MAP.floor[y * COLS + x] === 1; };

    function bfs(sx, sy, tx, ty, sim) {
      if (!isFloor(tx, ty)) return null;
      if (sx === tx && sy === ty) return [];
      var n = ROWS * COLS, prev = new Int32Array(n).fill(-2);
      var s = sy * COLS + sx, t = ty * COLS + tx;
      prev[s] = -1;
      var q = [s];
      var dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
      for (var h = 0; h < q.length; h++) {
        var cur = q[h];
        if (cur === t) break;
        var cx = cur % COLS, cy = (cur / COLS) | 0;
        for (var di = 0; di < 4; di++) {
          var nx = cx + dirs[di][0], ny = cy + dirs[di][1];
          if (!isFloor(nx, ny)) continue;
          var k = ny * COLS + nx;
          if (prev[k] !== -2) continue;
          if (sim && k !== t) {
            var rm = sim.doorAt(nx, ny);
            if (rm && rm.closed && rm.doorHp > 0) continue;
          }
          prev[k] = cur;
          q.push(k);
        }
      }
      if (prev[t] === -2) return null;
      var out = [];
      for (var c = t; c !== s; c = prev[c]) out.push({ x: c % COLS, y: (c / COLS) | 0 });
      return out.reverse();
    }

    function Sim(members, botInfo) {
      botInfo = (botInfo || []).slice();
      this.t = 0;
      this.tick = 0;
      this.over = false;
      this.events = [];
      this.shots = [];
      this.shots2 = [];
      this.buildEv = [];
      this.roomsDirty = true;
      this.players = [];
      this.rooms = MAP.rooms.map(function (m, i) {
        return {
          i: i, owner: -1, bed: 0, door: 0, at: -1, game: -1, builds: [],
          doorHp: DOOR.hp[0], doorMax: DOOR.hp[0], bedHp: cfg.BED_HP_BASE, bedMax: cfg.BED_HP_BASE,
          closed: false, dead: false, repairCd: 0, doorOpenUntil: 0,
          regenT: 0, barbT: 0, shieldUntil: 0, shieldCdUntil: 0, guillotineUsed: false,
          paralysisDone: false, underAttack: false
        };
      });
      this.ghost = {
        x: 0, y: 0, hp: GHOST.hp[0], mhp: GHOST.hp[0], lv: 0, st: 0,
        mode: 'move', cd: 0, path: [], repath: 0,
        targetPlayer: -1, targetKind: 'none', targetRoom: -1,
        atkCount: 0, atkUpNeed: GHOST.up[0],
        atSpeedScale: 1, powerScale: 1, speedScale: 1,
        roomAtkStart: 0, lastRageAt: -99, rageUntil: 0, skillUntil: 0,
        stunUntil: 0, slowUntil: 0, aeTimer: 0, homeHealT: 0,
        turretStunUntil: 0
      };
      var survivorsH = members.slice(0, cfg.SURVIVORS);
      var slots = Math.max(cfg.SURVIVORS, survivorsH.length);
      var free = Array.from({ length: this.rooms.length }, function (_, i) { return i; }).sort(function () { return Math.random() - 0.5; });
      for (var i = 0; i < slots && i < this.rooms.length; i++) {
        var m = survivorsH[i];
        var bi = botInfo[i - survivorsH.length] || {};
        var spTile = SPAWN_TILES[i % SPAWN_TILES.length];
        var p = {
          id: i,
          name: m ? m.name : (bi.name || 'Bot ' + (i + 1 - survivorsH.length)),
          skin: m ? Math.max(0, Math.min(7, m.skin | 0)) : Math.max(0, Math.min(7, bi.skin | 0)),
          human: !!m,
          conn: m ? m.conn : null,
          x: spTile[0], y: spTile[1], state: 0, room: -1, coins: cfg.START_COINS, en: 0,
          path: [], thinkT: rnd(0.8, 1.8), lastPos: 0, bedTickT: 0
        };
        if (!m) { p.room = free.pop(); this.rooms[p.room].owner = i; }
        this.players.push(p);
      }
      var sp = MAP.spawns[(Math.random() * MAP.spawns.length) | 0];
      this.ghost.x = sp.x + 0.5; this.ghost.y = sp.y + 0.5;
      this.spawn = sp;
      this.ev('Game started! Find a room and go to bed!');
    }

    Sim.prototype.ev = function (m) { this.events.push(m); };
    Sim.prototype.doorAt = function (x, y) {
      if (!MAP.doors.has(y * COLS + x)) return null;
      var i = MAP.rooms.findIndex(function (r) { return r.door.x === x && r.door.y === y; });
      return i < 0 ? null : this.rooms[i];
    };
    Sim.prototype.roomHas = function (rm, type) { return rm.builds.some(function (b) { return b.t === type; }); };
    Sim.prototype.roomCount = function (rm, type) {
      var n = 0; for (var i = 0; i < rm.builds.length; i++) if (rm.builds[i].t === type) n++; return n;
    };
    Sim.prototype.roomOfPoint = function (x, y) {
      var tx = Math.floor(x), ty = Math.floor(y);
      for (var i = 0; i < MAP.rooms.length; i++) {
        if (MAP.rooms[i].tiles.some(function (t) { return t.x === tx && t.y === ty; })) return i;
      }
      return -1;
    };
    Sim.prototype.stepAlongPath = function (ent, speed, dt, isGhost) {
      var rem = speed * dt;
      while (ent.path.length && rem > 0.0001) {
        var n = ent.path[0];
        if (isGhost) {
          var dr = this.doorAt(n.x, n.y);
          if (dr && dr.closed && dr.doorHp > 0) return dr;
        }
        var cx = n.x + 0.5, cy = n.y + 0.5;
        var dx = cx - ent.x, dy = cy - ent.y;
        var d = Math.hypot(dx, dy);
        if (d <= rem) { ent.x = cx; ent.y = cy; rem -= d; ent.path.shift(); }
        else { ent.x += (dx / d) * rem; ent.y += (dy / d) * rem; rem = 0; }
      }
      return null;
    };
    Sim.prototype.sleepReq = function (p, room) {
      if (p.state === 2) return 'You have been eliminated';
      if (p.state === 1) return null;
      if (room == null || room < 0) room = p.room;
      if (room == null || room < 0 || room >= this.rooms.length) return 'Select a room first';
      var rm = this.rooms[room];
      if (rm.dead) return 'Room has been destroyed';
      if (rm.owner !== -1 && rm.owner !== p.id) {
        var ownerP = this.players[rm.owner];
        if (p.human && ownerP && !ownerP.human && ownerP.state === 0) {
          var alt = this.rooms.find(function (r2) { return !r2.dead && r2.owner === -1; });
          if (!alt) return 'Room is already occupied';
          alt.owner = ownerP.id; ownerP.room = alt.i; ownerP.path = []; rm.owner = -1;
        } else { return 'Room is already occupied'; }
      }
      var b = MAP.rooms[room].bed;
      if (Math.hypot(b.x + 0.5 - p.x, b.y + 0.5 - p.y) > cfg.SLEEP_REACH) return 'Move closer to the bed';
      if (p.room >= 0 && p.room !== room) this.rooms[p.room].owner = -1;
      rm.owner = p.id; p.room = room;
      p.state = 1; p.x = b.x + 0.5; p.y = b.y + 0.5; p.path = [];
      rm.closed = rm.doorHp > 0; rm.doorOpenUntil = 0; this.roomsDirty = true;
      return null;
    };
    Sim.prototype.doorReq = function (p, ri, open) {
      if (!p || p.state === 2) return;
      if (ri == null || ri < 0 || ri >= this.rooms.length) return;
      var rm = this.rooms[ri];
      if (!rm || rm.dead || rm.doorHp <= 0) return;
      var tx = Math.floor(p.x), ty = Math.floor(p.y);
      var dr = MAP.rooms[ri].door;
      var onDoor = tx === dr.x && ty === dr.y;
      if (p.room !== ri && !this.inRoomIdx(p, ri) && !onDoor) return;
      if (open) { rm.closed = false; rm.doorOpenUntil = this.t + 2.0; this.roomsDirty = true; }
      else {
        var ownerP = rm.owner >= 0 ? this.players[rm.owner] : null;
        rm.doorOpenUntil = 0;
        rm.closed = !!(ownerP && ownerP.state === 1 && rm.doorHp > 0);
        this.roomsDirty = true;
      }
    };
    Sim.prototype.wake = function (p) {
      if (p.state !== 1) return;
      p.state = 0;
      if (p.room >= 0) { this.rooms[p.room].closed = false; this.rooms[p.room].doorOpenUntil = 0; }
      this.roomsDirty = true;
    };
    Sim.prototype.sleep = function (p) { if (p.state === 1) this.wake(p); else this.sleepReq(p, p.room); };
    Sim.prototype.inRoomIdx = function (p, ri) {
      var tx = Math.floor(p.x), ty = Math.floor(p.y);
      return MAP.rooms[ri].tiles.some(function (t) { return t.x === tx && t.y === ty; });
    };
    Sim.prototype.maxLvl = function (rm, t) {
      var m = -1; for (var i = 0; i < rm.builds.length; i++) if (rm.builds[i].t === t && rm.builds[i].lvl > m) m = rm.builds[i].lvl; return m;
    };
    Sim.prototype.freeTile = function (rm, prefer) {
      var R = MAP.rooms[rm.i];
      var used = new Set(rm.builds.map(function (b) { return b.x + ',' + b.y; }));
      used.add(R.bed.x + ',' + R.bed.y); used.add(R.door.x + ',' + R.door.y);
      var c = R.tiles.filter(function (t) { return !used.has(t.x + ',' + t.y); });
      if (!c.length) return null;
      var d = function (t) { return Math.abs(t.x - R.door.x) + Math.abs(t.y - R.door.y); };
      c.sort(function (a, b) { return prefer === 'near' ? d(a) - d(b) : d(b) - d(a); });
      return c[prefer === 'near' ? Math.min(1, c.length - 1) : 0];
    };
    Sim.prototype.quote = function (rm, type, n) {
      if (type === 'bed') {
        if (n >= BED.cost.length) return { err: 'Bed is at max level' };
        var rq = BED.reqDoor[n];
        if (rq !== null && rm.door < rq) return { err: 'Upgrade Door to LV' + (rq + 1) + ' first' };
        return { cost: BED.cost[n], en: BED.en[n] };
      }
      if (type === 'door') {
        if (n >= DOOR.cost.length) return { err: 'Door is at max level' };
        return { cost: DOOR.cost[n], en: DOOR.en[n] };
      }
      if (type === 'at') {
        if (n >= AT.cost.length) return { err: 'Turret is at max level' };
        var rq2 = AT.reqGame[n];
        if (rq2 !== null && rm.game < rq2) return { err: 'Build Game Console LV' + (rq2 + 1) + ' first' };
        return { cost: AT.cost[n], en: AT.en[n] };
      }
      if (type === 'game') {
        if (n >= GAME.cost.length) return { err: 'Game Console is at max level' };
        return { cost: GAME.cost[n], en: GAME.en[n] };
      }
      if (type === 'mine') {
        if (n < 0 || n >= MINE.en.length) return { err: 'Invalid Mine level' };
        return { cost: MINE.cost[n], en: MINE.en[n] };
      }
      if (SPECIALS[type] != null) {
        if (n !== 0) return { err: 'Cannot upgrade this building' };
        return { cost: 0, en: SPECIALS[type], limit: ROOM_BUILD_LIMIT[type] || 1 };
      }
      return { err: 'Building not available' };
    };
    Sim.prototype.recalc = function (rm) { rm.at = this.maxLvl(rm, 'at'); rm.game = this.maxLvl(rm, 'game'); };
    Sim.prototype.doBuild = function (p, rm, type, n, target, tile) {
      var q = this.quote(rm, type, n);
      if (q.err) return q.err;
      if (!target && q.limit != null && this.roomCount(rm, type) >= q.limit) return 'Max limit reached for this building';
      if (p.coins < q.cost) return 'Need ' + Math.ceil(q.cost) + ' Gold Coins';
      if (p.en < q.en) return 'Need ' + q.en + ' Lightning';
      p.coins -= q.cost; p.en -= q.en;
      if (type === 'bed') { rm.bed = n; }
      else if (type === 'door') {
        var old = rm.doorMax; rm.door = n; rm.doorMax = DOOR.hp[n];
        rm.doorHp = rm.doorHp > 0 ? rm.doorHp + rm.doorMax - old : rm.doorMax;
        if (p.state === 1) rm.closed = true;
      } else if (target) { target.lvl = n; this.recalc(rm); }
      else { rm.builds.push({ t: type, lvl: n, x: tile.x, y: tile.y, cd: 0, acc: 0 }); this.recalc(rm); }
      this.buildEv.push([rm.i, type, n, target ? target.x : tile ? tile.x : -1, target ? target.y : tile ? tile.y : -1, target || type === 'bed' || type === 'door' ? 0 : 1]);
      this.roomsDirty = true;
      return null;
    };
    Sim.prototype.dismantleReq = function (p, tx, ty) {
      if (p.state === 2) return 'You have been eliminated';
      if (p.room < 0) return 'Go to bed in a room first';
      var rm = this.rooms[p.room];
      var idx = rm.builds.findIndex(function (b) { return b.x === tx && b.y === ty; });
      if (idx < 0) return 'Nothing to dismantle here';
      var b = rm.builds[idx];
      var q = this.quote(rm, b.t, b.lvl);
      if (!q.err) { p.coins += Math.floor(q.cost / 2); p.en += Math.floor(q.en / 2); }
      rm.builds.splice(idx, 1);
      this.recalc(rm);
      this.buildEv.push([rm.i, b.t, b.lvl, b.x, b.y, -1]);
      this.roomsDirty = true;
      return null;
    };
    Sim.prototype.upgrade = function (p, what) {
      if (p.state === 2) return 'You have been eliminated';
      if (p.room < 0) return 'Go to bed in a room first';
      var rm = this.rooms[p.room];
      if (p.state !== 1 && !this.inRoomIdx(p, p.room)) return 'Enter your room first';
      if (what === 'repair') {
        if (rm.doorHp <= 0) return 'Door has been destroyed!';
        if (rm.repairCd > 0) return 'Repair recharging (' + Math.ceil(rm.repairCd) + 's)';
        if (rm.doorHp >= rm.doorMax) return 'Door is already at full HP';
        rm.doorHp = Math.min(rm.doorMax, rm.doorHp + Math.ceil(rm.doorMax * cfg.REPAIR_HEAL_FRAC));
        rm.repairCd = cfg.REPAIR_COOLDOWN;
        if (p.state === 1) rm.closed = true;
        this.roomsDirty = true; return null;
      }
      if (what === 'bed') return this.doBuild(p, rm, 'bed', rm.bed + 1);
      if (what === 'door') return this.doBuild(p, rm, 'door', rm.door + 1);
      if (what === 'at' || what === 'game') {
        var list = rm.builds.filter(function (b) { return b.t === what; }).sort(function (a, b) { return a.lvl - b.lvl; });
        if (!list.length) {
          var tile = this.freeTile(rm, what === 'at' ? 'near' : 'far');
          if (!tile) return 'No open tile in room';
          return this.doBuild(p, rm, what, 0, null, tile);
        }
        return this.doBuild(p, rm, what, list[0].lvl + 1, list[0]);
      }
      if (what === 'mine' || SPECIALS[what] != null) {
        var tile2 = this.freeTile(rm, 'far');
        if (!tile2) return 'No open tile in room';
        return this.doBuild(p, rm, what, 0, null, tile2);
      }
      return 'Invalid action';
    };
    Sim.prototype.buildReq = function (p, name, tx, ty) {
      if (p.state === 2) return 'You have been eliminated';
      if (p.room < 0) return 'Go to bed in a room first';
      var rm = this.rooms[p.room];
      var m = /^([a-z]+)_(\d+)$/.exec(String(name));
      if (!m) return 'Building not available';
      var type = m[1], n = (+m[2]) - 1;
      if (type === 'bed') return n === rm.bed + 1 ? this.doBuild(p, rm, 'bed', n) : 'Already upgraded';
      if (type === 'door') return n === rm.door + 1 ? this.doBuild(p, rm, 'door', n) : 'Already upgraded';
      var ex = rm.builds.find(function (b) { return b.t === type && b.x === tx && b.y === ty; });
      if (ex) {
        if (type === 'at' || type === 'game') return n === ex.lvl + 1 ? this.doBuild(p, rm, type, n, ex) : 'Already upgraded';
        return 'Already built';
      }
      var R = MAP.rooms[rm.i];
      if (!R.tiles.some(function (t) { return t.x === tx && t.y === ty; }) || (R.bed.x === tx && R.bed.y === ty) || (R.door.x === tx && R.door.y === ty)) return 'Cannot build here';
      if (rm.builds.some(function (b) { return b.x === tx && b.y === ty; })) return 'Tile is occupied';
      if (type === 'mine') return this.doBuild(p, rm, 'mine', n, null, { x: tx, y: ty });
      if (n !== 0) return 'Build level 1 first';
      return this.doBuild(p, rm, type, 0, null, { x: tx, y: ty });
    };
    Sim.prototype.botThink = function (p) {
      var self = this;
      var rm = p.room >= 0 ? this.rooms[p.room] : null;
      if (p.state === 0) {
        var humanInside = rm && this.players.some(function (o) { return o.human && o.state !== 2 && o.room !== rm.i && self.inRoomIdx(o, rm.i); });
        if (!rm || rm.dead || (rm.owner !== -1 && rm.owner !== p.id) || humanInside) {
          var alt = this.rooms.find(function (r2) { return !r2.dead && r2.owner === -1 && !self.players.some(function (o) { return o.human && o.state !== 2 && self.inRoomIdx(o, r2.i); }); });
          if (alt) {
            if (rm && rm.owner === p.id) rm.owner = -1;
            alt.owner = p.id; p.room = alt.i; p.path = []; rm = alt;
          } else if (!rm || rm.dead || (rm.owner !== -1 && rm.owner !== p.id)) return;
        }
        var bed = MAP.rooms[p.room].bed;
        var dist = Math.hypot(bed.x + 0.5 - p.x, bed.y + 0.5 - p.y);
        if (dist <= 1.2 || (dist <= cfg.SLEEP_REACH && this.inRoomIdx(p, p.room))) { this.sleep(p); return; }
        if (!p.path.length) {
          var path = bfs(Math.floor(p.x), Math.floor(p.y), bed.x, bed.y, this) || bfs(Math.floor(p.x), Math.floor(p.y), bed.x, bed.y, null);
          if (path) p.path = path;
        }
        return;
      }
      if (!rm || rm.dead) return;
      if (rm.underAttack && rm.doorHp < rm.doorMax * 0.5) {
        if (this.ghost.st === 1 && rm.repairCd <= 0 && !this.upgrade(p, 'repair')) return;
        if (!this.upgrade(p, 'door')) return;
      }
      var atCount = this.roomCount(rm, 'at');
      var gameCount = this.roomCount(rm, 'game');
      var rqDoor = BED.reqDoor[rm.bed + 1];
      var order = [];
      if (atCount === 0) order.push('at', 'bed', 'door');
      else if (rm.underAttack && rm.doorHp < rm.doorMax * 0.35 && atCount < 3) order.push('door', 'at', 'ice', 'barb', 'energyhood', 'bed');
      else if (gameCount === 0 && rm.bed >= 2) order.push('game', 'door', 'bed', 'at');
      else if (rqDoor !== null && rqDoor !== undefined && rm.door < rqDoor) order.push('door', 'at', 'bed', 'game');
      else {
        var r = Math.random();
        if (r < 0.35) order.push('bed', 'door', 'at', 'game');
        else if (r < 0.65) order.push('door', 'at', 'bed', 'game');
        else if (r < 0.85) order.push('at', 'game', 'door', 'bed');
        else order.push('repair', 'ice', 'barb', 'energyhood', 'smoney', 'longrange', 'particlea', 'mine', 'at');
      }
      if (atCount > 0 && atCount < 3 && rm.bed >= 4 && Math.random() < 0.25) {
        var extraTile = this.freeTile(rm, 'near');
        if (extraTile && !this.doBuild(p, rm, 'at', 0, null, extraTile)) return;
      }
      for (var oi = 0; oi < order.length; oi++) {
        var err = this.upgrade(p, order[oi]);
        if (!err) return;
        if (/Game Console/.test(err) && !this.upgrade(p, 'game')) return;
        if (/Door to LV/.test(err) && !this.upgrade(p, 'door')) return;
      }
    };
    Sim.prototype.ghostSpeed = function () { return cfg.GHOST_SPEED0 * this.ghost.speedScale * (this.t < this.ghost.slowUntil ? 0.7 : 1); };
    Sim.prototype.ghostPower = function () { return GHOST.power[Math.min(this.ghost.lv, GHOST.power.length - 1)] * this.ghost.powerScale * cfg.GHOST_DMG_MULT; };
    Sim.prototype.killPlayer = function (p, why) {
      if (p.state === 2) return;
      if (p.state === 0) this.ghostAtk = true;
      p.state = 2;
      if (p.room >= 0) {
        var rm = this.rooms[p.room];
        rm.closed = false; rm.dead = true; rm.bedHp = 0; rm.underAttack = false;
      }
      this.roomsDirty = true;
      this.deaths = (this.deaths || []).concat([p.id]);
      this.ev('Player: ' + p.name + ' has been eliminated' + (why ? ' (' + why + ')' : ''));
      if (this.ghost.st === 1) this.ghostPickTarget();
    };
    Sim.prototype.ghostLevelUp = function () {
      var g = this.ghost;
      if (g.lv >= GHOST.hp.length - 1) return;
      var oldMax = g.mhp;
      g.lv++;
      g.mhp = GHOST.hp[g.lv];
      g.hp = Math.min(g.mhp, g.hp + Math.max(0, g.mhp - oldMax));
      g.atkCount = 0;
      g.atkUpNeed = GHOST.up[Math.min(g.lv, GHOST.up.length - 1)];
      g.atSpeedScale = 1; g.powerScale = 1;
      this.ev('the Dream Hunter has upgraded: LV.' + (g.lv + 1));
    };
    Sim.prototype.hitDoor = function (rm) {
      var g = this.ghost;
      this.ghostAtk = true;
      rm.underAttack = true;
      if (this.roomHas(rm, 'energyhood') && rm.doorHp / rm.doorMax <= 0.3 && this.t >= rm.shieldCdUntil) {
        rm.shieldUntil = this.t + 3; rm.shieldCdUntil = this.t + 20;
      }
      if (this.t >= rm.shieldUntil) { rm.doorHp -= this.ghostPower(); this.roomsDirty = true; }
      if (!rm.paralysisDone && rm.doorHp > 0 && rm.doorHp / rm.doorMax <= 0.2 && Math.random() <= 0.3) {
        rm.paralysisDone = true;
        g.turretStunUntil = Math.max(g.turretStunUntil, this.t + 4);
        this.ev('the Dream Hunter released Shock skill');
      }
      if (rm.doorHp <= 0) {
        rm.doorHp = 0; rm.closed = false; rm.underAttack = false;
        this.ev((this.players[rm.owner] ? this.players[rm.owner].name + "'s " : '') + 'Door has been destroyed!');
        if (rm.owner >= 0 && this.players[rm.owner] && this.players[rm.owner].state !== 2) this.ghostTargetPlayer(this.players[rm.owner]);
        else this.ghostPickTarget();
      }
    };
    Sim.prototype.hitBed = function (rm) {
      this.ghostAtk = true;
      rm.bedHp -= this.ghostPower();
      this.roomsDirty = true;
      if (rm.bedHp <= 0) {
        rm.bedHp = 0;
        var p = this.players[rm.owner];
        if (p) this.killPlayer(p, 'eliminated in room');
      }
    };
    Sim.prototype.ghostAroundExposedPlayer = function () {
      var g = this.ghost, exposed = [];
      for (var i = 0; i < this.players.length; i++) {
        var p = this.players[i];
        if (p.state === 2) continue;
        if (p.room >= 0 && this.rooms[p.room].closed && this.rooms[p.room].doorHp > 0) continue;
        var curRoom = p.room >= 0 ? p.room : this.roomOfPoint(p.x, p.y);
        if (curRoom >= 0 && this.rooms[curRoom].closed && this.rooms[curRoom].doorHp > 0) continue;
        var d = Math.hypot(p.x - g.x, p.y - g.y);
        if (d < cfg.GHOST_SPOT_RANGE) exposed.push({ p: p, d: d });
      }
      exposed.sort(function (a, b) { return a.d - b.d; });
      return exposed.length ? exposed[0].p : null;
    };
    Sim.prototype.ghostTargetPos = function () {
      var g = this.ghost;
      if (g.targetKind === 'door' && g.targetRoom >= 0) {
        var d = MAP.rooms[g.targetRoom].door;
        return { tx: d.x, ty: d.y, x: d.x + 0.5, y: d.y + 0.5 };
      }
      if (g.targetKind === 'bed' && g.targetRoom >= 0) {
        var b = MAP.rooms[g.targetRoom].bed;
        return { tx: b.x, ty: b.y, x: b.x + 0.5, y: b.y + 0.5 };
      }
      var tp = this.players[g.targetPlayer];
      if (tp && tp.state !== 2) return { tx: Math.floor(tp.x), ty: Math.floor(tp.y), x: tp.x, y: tp.y };
      return null;
    };
    Sim.prototype.ghostTargetPlayer = function (tp) {
      var g = this.ghost;
      for (var i = 0; i < this.rooms.length; i++) this.rooms[i].underAttack = false;
      g.targetPlayer = tp.id; g.mode = 'move'; g.repath = 0; g.atSpeedScale = 1; g.roomAtkStart = 0; g.aeTimer = 0;
      var rm = tp.room >= 0 ? this.rooms[tp.room] : null;
      if (rm && rm.closed && rm.doorHp > 0) { g.targetKind = 'door'; g.targetRoom = rm.i; }
      else if (tp.state === 1 && rm) { g.targetKind = 'bed'; g.targetRoom = rm.i; }
      else { g.targetKind = 'player'; g.targetRoom = -1; }
      var goal = this.ghostTargetPos();
      if (goal) g.path = bfs(Math.floor(g.x), Math.floor(g.y), goal.tx, goal.ty, null) || [];
    };
    Sim.prototype.ghostPickTarget = function () {
      var exposed = this.ghostAroundExposedPlayer();
      if (exposed) { this.ghostTargetPlayer(exposed); return; }
      var alive = this.players.filter(function (p) { return p.state !== 2; });
      if (!alive.length) return;
      this.ghostTargetPlayer(alive[(Math.random() * alive.length) | 0]);
    };
    Sim.prototype.ghostStartEscape = function () {
      var g = this.ghost;
      if (g.st === 2) return;
      for (var i = 0; i < this.rooms.length; i++) this.rooms[i].underAttack = false;
      g.st = 2; g.mode = 'escape'; g.homeHealT = 0;
      g.path = bfs(Math.floor(g.x), Math.floor(g.y), this.spawn.x, this.spawn.y, this) || [];
      g.repath = 0.8;
      if (g.targetRoom >= 0 && this.roomHas(this.rooms[g.targetRoom], 'entrapment')) g.slowUntil = this.t + 2.5;
      this.ev('the Dream Hunter escaped');
    };
    Sim.prototype.ghostAttackTick = function () {
      var g = this.ghost;
      var rm = g.targetRoom >= 0 ? this.rooms[g.targetRoom] : null;
      if (g.atSpeedScale > 0.5) g.atSpeedScale = Math.max(0.5, g.atSpeedScale - 0.05);
      if (this.t < g.rageUntil) g.atSpeedScale = Math.max(0.35, g.atSpeedScale - 0.15);
      if (rm && this.roomHas(rm, 'ice')) g.atSpeedScale = Math.min(1.4, g.atSpeedScale + 0.2);
      g.atkCount++;
      if (g.atkCount > g.atkUpNeed) this.ghostLevelUp();
      if (!g.roomAtkStart) g.roomAtkStart = this.t;
      if (this.t - g.roomAtkStart >= 20 && this.t - g.lastRageAt >= 20) {
        g.lastRageAt = this.t; g.rageUntil = this.t + 8;
        this.ev('the Dream Hunter released Berserk skill');
        if (rm && this.roomHas(rm, 'spell') && Math.random() <= 0.3) g.stunUntil = this.t + 3;
      }
      if (g.targetKind === 'door' && rm) {
        if (!rm.closed || rm.doorHp <= 0) {
          var owner = rm.owner >= 0 ? this.players[rm.owner] : null;
          if (owner && owner.state !== 2) this.ghostTargetPlayer(owner); else this.ghostPickTarget();
          return;
        }
        this.hitDoor(rm); return;
      }
      if (g.targetKind === 'bed' && rm) {
        if (rm.closed && rm.doorHp > 0) { g.targetKind = 'door'; return; }
        this.hitBed(rm); return;
      }
      var tp = this.players[g.targetPlayer];
      if (!tp || tp.state === 2) { this.ghostPickTarget(); return; }
      if (tp.state === 0 && Math.hypot(tp.x - g.x, tp.y - g.y) <= cfg.GHOST_REACH + 0.2) this.killPlayer(tp, 'caught by Dream Hunter');
      else this.ghostTargetPlayer(tp);
    };
    Sim.prototype.isGhostInHealZone = function () {
      var g = this.ghost;
      if (this.roomOfPoint(g.x, g.y) !== -1) return false;
      return MAP.spawns.some(function (sp) { return Math.hypot(g.x - (sp.x + 0.5), g.y - (sp.y + 0.5)) <= 2.35; });
    };
    Sim.prototype.ghostAI = function (dt) {
      var g = this.ghost;
      if (this.t < g.stunUntil) return;
      if (this.t >= g.skillUntil) g.powerScale = 1;
      if (g.st === 2) {
        var hx = this.spawn.x + 0.5, hy = this.spawn.y + 0.5;
        var distHome = Math.hypot(g.x - hx, g.y - hy);
        var inHealZone = this.isGhostInHealZone() || distHome <= 2.35;
        if (distHome > 0.15) {
          var gtx = Math.floor(g.x), gty = Math.floor(g.y);
          if (gtx === this.spawn.x && gty === this.spawn.y) {
            var step = Math.min(distHome, this.ghostSpeed() * dt);
            g.x += ((hx - g.x) / distHome) * step;
            g.y += ((hy - g.y) / distHome) * step;
            g.path = [];
          } else {
            g.repath -= dt;
            if (g.repath <= 0 || !g.path.length) {
              g.path = bfs(gtx, gty, this.spawn.x, this.spawn.y, this) || bfs(gtx, gty, this.spawn.x, this.spawn.y, null) || [];
              g.repath = 0.6;
            }
            var dr = this.stepAlongPath(g, this.ghostSpeed(), dt, true);
            if (dr) {
              g.cd -= dt;
              if (g.cd <= 0) { g.cd = cfg.GHOST_ATK_INTERVAL * g.atSpeedScale; this.hitDoor(dr); }
            }
          }
        }
        if (inHealZone) {
          g.homeHealT += dt;
          while (g.homeHealT >= cfg.HEAL_INTERVAL) {
            g.homeHealT -= cfg.HEAL_INTERVAL;
            g.hp = Math.min(g.mhp, g.hp + g.mhp * cfg.HEAL_STEP);
            if (g.hp >= g.mhp * cfg.HEAL_TO - 0.001) {
              g.hp = g.mhp; g.st = 1; g.mode = 'move'; g.homeHealT = 0; g.targetPlayer = -1;
              this.ghostPickTarget();
              this.ev('The Dream Hunter is back on the hunt!');
              break;
            }
          }
        }
        return;
      }
      var tp = this.players[g.targetPlayer];
      if (!tp || tp.state === 2) { this.ghostPickTarget(); return; }
      var tpRm = tp.room >= 0 ? this.rooms[tp.room] : null;
      if (g.targetKind !== 'door' && tpRm && tpRm.closed && tpRm.doorHp > 0) {
        g.targetKind = 'door'; g.targetRoom = tpRm.i; g.repath = 0;
      }
      var goal = this.ghostTargetPos();
      if (!goal) { this.ghostPickTarget(); return; }
      var dist = Math.hypot(goal.x - g.x, goal.y - g.y);
      if (g.mode === 'move') {
        var exposed = this.ghostAroundExposedPlayer();
        if (exposed && exposed.id !== g.targetPlayer) { this.ghostTargetPlayer(exposed); return; }
        g.repath -= dt;
        if (g.repath <= 0 || !g.path.length) { g.path = bfs(Math.floor(g.x), Math.floor(g.y), goal.tx, goal.ty, null) || []; g.repath = 0.5; }
        if (dist <= cfg.GHOST_REACH) { g.mode = 'attack'; g.path = []; g.cd = 0; g.aeTimer = 0; g.roomAtkStart = this.t; return; }
        var blocker = this.stepAlongPath(g, this.ghostSpeed(), dt, true);
        if (blocker) {
          g.mode = 'attack'; g.targetKind = 'door'; g.targetRoom = blocker.i;
          g.targetPlayer = blocker.owner >= 0 ? blocker.owner : g.targetPlayer;
          g.path = []; g.cd = 0; g.aeTimer = 0; g.roomAtkStart = this.t; return;
        }
        if (Math.hypot(goal.x - g.x, goal.y - g.y) <= cfg.GHOST_REACH) {
          g.mode = 'attack'; g.path = []; g.cd = 0; g.aeTimer = 0; g.roomAtkStart = this.t;
        }
        return;
      }
      if (dist > cfg.GHOST_REACH + 0.25) {
        g.mode = 'move'; g.repath = 0;
        for (var ri = 0; ri < this.rooms.length; ri++) this.rooms[ri].underAttack = false;
        return;
      }
      g.aeTimer += dt;
      var aeNeed = g.lv >= 4 ? 20 : 10;
      if (g.aeTimer >= aeNeed) {
        g.aeTimer = 0;
        if (Math.random() < 0.5) {
          if (g.hp / g.mhp <= 0.5) { this.ghostStartEscape(); return; }
          this.ghostPickTarget(); return;
        }
      }
      g.cd -= dt;
      if (g.cd <= 0) { g.cd = cfg.GHOST_ATK_INTERVAL * g.atSpeedScale; this.ghostAttackTick(); }
    };
    Sim.prototype.hurtGhost = function (dmg, rm) {
      var g = this.ghost;
      g.hp -= dmg;
      if (rm && g.hp > 0 && !rm.guillotineUsed && g.hp / g.mhp <= 0.2 && this.roomHas(rm, 'guillotine')) {
        rm.guillotineUsed = true; g.hp -= g.mhp * 0.1;
      }
      if (g.hp <= 0) { g.hp = 0; this.finish('survivors', 'Dream Hunter defeated!'); return; }
      if (g.st === 1 && g.hp <= g.mhp * cfg.ESCAPE_AT) this.ghostStartEscape();
    };
    Sim.prototype.step = function (dt) {
      var self = this;
      if (this.over) return;
      this.t += dt; this.tick++;
      for (var ri = 0; ri < this.rooms.length; ri++) {
        var rm = this.rooms[ri];
        if (rm.repairCd > 0) rm.repairCd = Math.max(0, rm.repairCd - dt);
        if (rm.dead) continue;
        if (rm.doorOpenUntil && this.t >= rm.doorOpenUntil) {
          var R = MAP.rooms[rm.i];
          var blocked = this.players.some(function (pl) {
            if (pl.state !== 0) return false;
            var d = Math.hypot(pl.x - (R.door.x + 0.5), pl.y - (R.door.y + 0.5));
            var tx = Math.floor(pl.x), ty = Math.floor(pl.y);
            var inOrOn = (tx === R.door.x && ty === R.door.y) || self.inRoomIdx(pl, rm.i);
            return d < (inOrOn ? 1.2 : 0.95);
          });
          if (blocked) rm.doorOpenUntil = this.t + 0.5;
          else {
            var ownerP = rm.owner >= 0 ? this.players[rm.owner] : null;
            rm.doorOpenUntil = 0;
            if (ownerP && ownerP.state === 1 && rm.doorHp > 0) { rm.closed = true; this.roomsDirty = true; }
          }
        }
        if (rm.doorHp > 0 && rm.doorHp < rm.doorMax) {
          rm.regenT += dt;
          if (rm.regenT >= 1.0) {
            rm.regenT -= 1.0;
            var repairFrac = 0.01 * (rm.door + 1) + 0.02 * this.roomCount(rm, 'repair');
            rm.doorHp = Math.min(rm.doorMax, rm.doorHp + rm.doorMax * repairFrac);
            this.roomsDirty = true;
          }
        }
        if (rm.underAttack && this.ghost.st === 1 && this.roomHas(rm, 'barb')) {
          rm.barbT += dt;
          if (rm.barbT >= 1.0) {
            rm.barbT -= 1.0;
            this.hurtGhost(this.ghost.mhp * 0.01, rm);
            if (this.over) return;
          }
        } else { rm.barbT = 0; }
      }
      var g = this.ghost;
      if (g.st === 0 && this.t >= cfg.GHOST_SPAWN_AT) {
        g.st = 1; this.ghostPickTarget();
        this.ev('The Dream Hunter entered the building!');
      }
      for (var pi = 0; pi < this.players.length; pi++) {
        var p = this.players[pi];
        if (p.state === 2) continue;
        var prm = p.room >= 0 ? this.rooms[p.room] : null;
        if (p.state === 0) { if (!p.human) this.stepAlongPath(p, cfg.BOT_SPEED, dt, false); }
        else if (prm && !prm.dead) { p.coins += BED.out[prm.bed] * dt; }
        if (prm && !prm.dead) {
          for (var bi = 0; bi < prm.builds.length; bi++) {
            var b = prm.builds[bi];
            if (b.t === 'game') p.en += GAME.out[b.lvl] * dt;
            else if (b.t === 'mine') p.coins += MINE.out[b.lvl] * dt;
          }
        }
        if (!p.human) {
          p.thinkT -= dt;
          if (p.thinkT <= 0) { p.thinkT = p.state === 0 ? 0.5 : rnd(0.9, 1.8); this.botThink(p); }
        }
      }
      if (g.st !== 0) this.ghostAI(dt);
      if (g.st !== 0 && !this.over && this.t >= g.turretStunUntil && !(g.st === 2 && this.isGhostInHealZone())) {
        for (var rj = 0; rj < this.rooms.length; rj++) {
          var rm2 = this.rooms[rj];
          if (rm2.dead) continue;
          var ownerP2 = rm2.owner >= 0 ? this.players[rm2.owner] : null;
          var rangeMult = this.roomHas(rm2, 'longrange') ? Math.sqrt(1.3) : 1;
          var hasParticlea = this.roomHas(rm2, 'particlea');
          var hasSolenoid = this.roomHas(rm2, 'solenoid');
          var hasSmoney = this.roomHas(rm2, 'smoney');
          for (var bk = 0; bk < rm2.builds.length; bk++) {
            var bl = rm2.builds[bk];
            if (bl.t !== 'at') continue;
            bl.cd -= dt;
            if (bl.cd > 0) continue;
            var rng = AT.range[bl.lvl] * rangeMult;
            var dist2 = Math.hypot(bl.x + 0.5 - g.x, bl.y + 0.5 - g.y);
            if (dist2 <= rng) {
              var baseAtkSpd = 1 + (hasParticlea ? 1 : 0) + (hasSolenoid ? Math.max(0, 1 - dist2 / rng) * 2 : 0);
              bl.cd = 1.0 / baseAtkSpd;
              this.shots.push(rm2.i); this.shots2.push([rm2.i, bl.x, bl.y]);
              if (hasSmoney && ownerP2 && ownerP2.state !== 2) {
                ownerP2.coins += Math.max(1, Math.ceil((BED.out[rm2.bed] / 200) * (bl.lvl + 1)));
              }
              this.hurtGhost(AT.atk[bl.lvl], rm2);
              if (this.over) return;
            }
          }
        }
      }
      if (!this.players.some(function (p) { return p.state !== 2; })) this.finish('ghost', 'All survivors were eliminated');
      else if (this.t >= cfg.TIME_LIMIT) this.finish('survivors', 'Time survived! Survivors win!');
    };
    Sim.prototype.finish = function (winner, msg) {
      if (this.over) return;
      this.over = true;
      this.result = { winner: winner, msg: msg, time: Math.round(this.t), ghostLv: this.ghost.lv + 1, alive: this.players.filter(function (p) { return p.state !== 2; }).map(function (p) { return p.name; }) };
    };
    Sim.prototype.initMsg = function (yourId, role) {
      return {
        t: 'init', role: role, you: yourId, rows: ROWS, cols: COLS, land: MAP.land,
        ghostSkin: this.ghostSkin != null ? this.ghostSkin : 7,
        players: this.players.map(function (p) { return { id: p.id, name: p.name, skin: p.skin | 0, bot: !p.human }; }),
        rooms: MAP.rooms.map(function (r) { return { bed: r.bed, door: r.door, tiles: r.tiles, turret: r.turretPos, game: r.gamePos }; }),
        tables: { BED: BED, DOOR: DOOR, AT: AT, GAME: GAME, MINE: MINE, GHOST: { hp: GHOST.hp, power: GHOST.power }, bedHpBase: cfg.BED_HP_BASE },
        limit: cfg.TIME_LIMIT, spawnAt: cfg.GHOST_SPAWN_AT
      };
    };
    Sim.prototype.snapshot = function () {
      var g = this.ghost;
      var s = {
        t: 's', k: this.tick, time: r3(this.t),
        g: [r3(g.x), r3(g.y), Math.ceil(g.hp), g.mhp, g.lv, g.st],
        p: this.players.map(function (p) { return [p.id, r3(p.x), r3(p.y), p.state, Math.floor(p.coins), Math.floor(p.en), p.room]; })
      };
      if (this.roomsDirty) {
        s.r = this.rooms.map(function (r) {
          return [r.i, r.owner, r.bed, r.door, Math.ceil(r.doorHp), r.doorMax, Math.ceil(r.bedHp), r.bedMax, r.at, r.game, r.closed ? 1 : 0, r.dead ? 1 : 0, r.builds.map(function (b) { return [b.t === 'at' ? 0 : 1, b.lvl, b.x, b.y]; })];
        });
        this.roomsDirty = false;
      }
      if (this.events.length) { s.ev = this.events; this.events = []; }
      if (this.shots.length) { s.f = this.shots; this.shots = []; s.sh = this.shots2; this.shots2 = []; }
      if (this.buildEv.length) { s.b = this.buildEv; this.buildEv = []; }
      if (this.ghostAtk) { s.ga = 1; this.ghostAtk = false; }
      if (this.deaths && this.deaths.length) { s.d = this.deaths; this.deaths = []; }
      return s;
    };
    return { Sim: Sim, MAP: MAP, ROWS: ROWS, COLS: COLS, isFloor: isFloor, bfs: bfs, CFG: cfg };
  }

  var api = {
    CFG: CFG, BED: BED, DOOR: DOOR, AT: AT, GAME: GAME, MINE: MINE,
    SPECIALS: SPECIALS, ROOM_BUILD_LIMIT: ROOM_BUILD_LIMIT, GHOST: GHOST,
    SPAWN_TILES: SPAWN_TILES, TROLL_SPAWNS: TROLL_SPAWNS,
    cleanName: cleanName, buildMap: buildMap, createEngine: createEngine
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.HDSimCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
