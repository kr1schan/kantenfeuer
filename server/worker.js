// Relay and referee for Kantenfeuer rooms (Cloudflare Worker + Durable Objects).
// Room: forwards messages between the browsers in a room, decides who the host is, and reads along as a referee:
//   it keeps its own health account for every human player and orders deaths the host does not carry out,
//   checks speed, fire rate, damage and aim statistics, listens to witnesses, and marks cheaters as clowns.
// Vault: keeps every player's experience points, legendary items and clown sentence. Points are granted here,
//   never in the browser, and only for kills on other connected humans (never bots).
import { DurableObject } from 'cloudflare:workers';

const MAX_PLAYERS = 8, ITEM_COUNT = 7;
const PID = /^[a-z0-9]{16,64}$/;
const CLOWN_MS = 12 * 3600 * 1000, CLOWN_FINE = 500; // a caught cheater stays a clown for twelve hours and loses points
const STRIKES = 2, FORGIVE_MS = 90000; // two strikes make a clown; one is forgiven every 90 seconds
const MAX_SPEED = 0.018; // metres per millisecond on foot
const levelOf = (xp) => Math.floor((1 + Math.sqrt(1 + xp / 25)) / 2); // level L needs 100 * L * (L - 1) points

export class Vault extends DurableObject {
  async fetch(request) {
    const url = new URL(request.url), pid = url.searchParams.get('pid') || '';
    if (!PID.test(pid)) return new Response('bad id', { status: 400 });
    const rec = (await this.ctx.storage.get(pid)) || { xp: 0, items: [] };
    if (url.pathname === '/add') {
      const gain = Math.max(0, Math.min(400, +url.searchParams.get('xp') || 0)), before = levelOf(rec.xp);
      rec.xp += gain;
      const after = levelOf(rec.xp), missing = [];
      for (let i = 0; i < ITEM_COUNT; i++) if (!rec.items.includes(i)) missing.push(i);
      let drop = -1; // a legendary item: guaranteed every third level, otherwise a small chance per kill
      if (missing.length && ((after > before && after % 3 === 0) || Math.random() < 0.04)) { drop = missing[Math.floor(Math.random() * missing.length)]; rec.items.push(drop); }
      await this.ctx.storage.put(pid, rec);
      return Response.json({ xp: rec.xp, items: rec.items, gain, drop, levelUp: after > before });
    }
    if (url.pathname === '/clown') {
      rec.clownUntil = Date.now() + CLOWN_MS;
      rec.xp = Math.max(0, rec.xp - CLOWN_FINE);
      rec.caught = (rec.caught || 0) + 1;
      await this.ctx.storage.put(pid, rec);
    }
    return Response.json({ xp: rec.xp, items: rec.items, clown: (rec.clownUntil || 0) > Date.now(), caught: rec.caught || 0 });
  }
}

export class Room extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.rate = new WeakMap(); // per socket: message budget (flood protection)
    this.paid = new Map(); // "killer>victim" -> time of the last paid kill
    this.st = new Map(); // per player id: what the referee remembers
    this.pos = new Map(); // per fighter id (bots too): last known position
    this.led = new Map(); // per human id: the referee's own health account
    this.sus = new Map(); // suspect id -> (witness id -> time): what the other browsers, who know the map, reported
    this.clowns = new Set(); // profile ids caught cheating in this room
    this.round = { run: true, teams: false, time: 0 };
  }

  vault() { return this.env.VAULT.get(this.env.VAULT.idFromName('profiles')); }

  peers(except) {
    const list = [];
    for (const ws of this.ctx.getWebSockets()) {
      const a = ws !== except && ws.deserializeAttachment();
      if (a) list.push({ ws, a });
    }
    return list;
  }

  hostOf(list) { // the longest-connected player who is not a clown
    let h = null;
    for (const p of list) if (!h || (!!p.a.clown !== !!h.a.clown ? !p.a.clown : p.a.joined < h.a.joined)) h = p;
    return h ? h.a.id : null;
  }

  sendAll(list, m) { const out = JSON.stringify(m); for (const p of list) try { p.ws.send(out); } catch { /* socket is closing */ } }

  async fetch(request) {
    const q = new URL(request.url).searchParams, create = q.get('mode') === 'create';
    const pid = PID.test(q.get('pid') || '') ? q.get('pid') : '';
    let sentenced = false;
    if (pid) try { sentenced = (await (await this.vault().fetch(`https://vault/get?pid=${pid}`)).json()).clown; } catch { /* the vault is unreachable: play on */ }
    const list = this.peers();
    const pair = new WebSocketPair();
    const client = pair[0], server = pair[1];
    this.ctx.acceptWebSocket(server);
    const err = create && list.length ? 'taken' : !create && !list.length ? 'notfound' : list.length >= MAX_PLAYERS ? 'full' : null;
    if (err) {
      server.send(JSON.stringify({ t: 'err', e: err }));
      server.close(4000, err);
      return new Response(null, { status: 101, webSocket: client });
    }
    const used = new Set(list.map((p) => p.a.id));
    let n = 0;
    while (used.has('p' + n)) n++;
    const a = { id: 'p' + n, joined: Math.max(Date.now(), ...list.map((p) => p.a.joined + 1)), pid };
    if (sentenced || (pid && this.clowns.has(pid))) a.clown = true; // leaving and coming back does not help
    server.serializeAttachment(a);
    this.st.delete(a.id); this.pos.delete(a.id); this.sus.delete(a.id); this.led.delete(a.id);
    list.push({ ws: server, a });
    server.send(JSON.stringify({ t: 'hello', you: a.id, host: this.hostOf(list), clowns: list.filter((p) => p.a.clown).map((p) => p.a.id) }));
    if (a.clown) this.sendAll(list.filter((p) => p.ws !== server), { t: 'clown', id: a.id });
    return new Response(null, { status: 101, webSocket: client });
  }

  // ---- the referee
  state(id) {
    let s = this.st.get(id);
    if (!s) this.st.set(id, (s = { strikes: 0, sT: 0, shots: 25, dmg: 450, bT: 0, shot: null, projT: -1e9, acc: 0, accT: 0, tele: 0, aim: [], snapT: -1e9, snaps: [], yaw: null, shameT: 0, deadT: 0 }));
    return s;
  }

  strike(ws, a, s, now, weight = 1, why = '') {
    s.strikes = Math.max(0, s.strikes - (now - s.sT) / FORGIVE_MS) + weight;
    s.sT = now;
    if (s.strikes < STRIKES || a.clown) return;
    a.clown = true; a.why = why;
    ws.serializeAttachment(a);
    if (a.pid) { this.clowns.add(a.pid); this.ctx.waitUntil(this.vault().fetch(`https://vault/clown?pid=${a.pid}`).catch(() => {})); }
    const all = this.peers(), wasHost = this.hostOf(all.map((p) => (p.a.id === a.id ? { ...p, a: { ...p.a, clown: false } } : p))) === a.id;
    this.sendAll(all, { t: 'clown', id: a.id, why });
    if (wasHost) { this.left(ws); try { ws.close(4001, 'cheat'); } catch { /* closed */ } } // a cheating host cannot be overruled, so somebody else takes over
  }

  speed(ws, a, s, x, z, now, skip, q) {
    if (skip || s.q !== q || s.pt === undefined) { s.q = q; s.pt = skip ? undefined : now; s.px = x; s.pz = z; s.acc = s.accT = 0; s.yaw = null; return; }
    const step = Math.hypot(x - s.px, z - s.pz);
    s.px = x; s.pz = z;
    if (step > 10) { s.pt = now; if (++s.tele >= 2) { s.tele = 0; this.strike(ws, a, s, now, 1, 'Teleport'); } return; }
    s.acc += step; s.accT += now - s.pt; s.pt = now;
    if (s.accT >= 2000) { if (s.acc / s.accT > MAX_SPEED) this.strike(ws, a, s, now, 1, 'Tempo'); s.acc = s.accT = 0; s.tele = Math.max(0, s.tele - 0.1); }
  }

  turn(s, yaw, now) { // remember sudden turns: an aimbot snaps on to its target
    if (s.yaw !== null) { let d = Math.abs(yaw - s.yaw) % (Math.PI * 2); if (d > Math.PI) d = Math.PI * 2 - d; if (d > 1.4) s.snapT = now; }
    s.yaw = yaw;
  }

  aim(ws, a, s, sh, now) { // every shot: did it end on somebody, and where?
    const range = Math.hypot(sh.b[0] - sh.a[0], sh.b[1] - sh.a[1], sh.b[2] - sh.a[2]);
    let on = 0;
    for (const [id, p] of this.pos) {
      if (id === a.id || p.veh || now - p.t > 600) continue;
      const dy = sh.b[1] - p.y;
      if (Math.hypot(sh.b[0] - p.x, sh.b[2] - p.z) < 0.75 && dy > -0.2 && dy < 2.1) { on = !p.own && !/^p\d+$/.test(id) ? -1 : dy > 1.42 ? 2 : 1; break; }
    }
    if (on < 0) return; // bots are no yardstick
    if (on && now - s.snapT < 200) { // turned sharply and hit at once
      s.snaps = s.snaps.filter((t) => now - t < 90000);
      s.snaps.push(now);
      if (s.snaps.length >= 4) { s.snaps = []; this.strike(ws, a, s, now, STRIKES, 'Aimbot'); }
    }
    if (range < 9) return; // close up everybody hits
    s.aim.push(on);
    if (s.aim.length > 40) s.aim.shift();
    if (s.aim.length < 24) return;
    const hits = s.aim.filter((v) => v > 0).length, heads = s.aim.filter((v) => v === 2).length;
    if (hits / s.aim.length >= 0.8 || (hits >= 12 && heads / hits >= 0.7)) { s.aim = []; this.strike(ws, a, s, now, STRIKES, 'Aimbot'); }
  }

  account(id, now) {
    let L = this.led.get(id);
    if (!L) this.led.set(id, (L = { hp: null, alive: false, dead: true, seq: null, deaths: 0, born: now, lastHit: 0, loot: 110, t: now, order: 0, veto: [], prot: false, veh: false, team: 0 }));
    return L;
  }

  hurt(victim, by, dmg, now, all) { // a checked hit on a human: book it; when the account is empty the player has to die
    const L = this.led.get(victim.a.id), K = this.led.get(by.a.id);
    if (!L || L.hp === null || !L.alive || L.veh || !this.round.run) return;
    if (L.prot && now - L.born < 3200) return; // spawn protection, but only as long as it can really last
    if (this.round.teams && K && K.team === L.team) return;
    L.hp -= dmg * 0.59 * (victim.a.clown ? 3 : 1); // 0.59: the most any vest and talent can take off; clowns are made of paper
    L.lastHit = now;
    L.last = { by: by.a.id, dmg, t: now };
    if (L.hp > 0 || L.order) return;
    L.order = now; L.orderDeaths = L.deaths;
    this.sendAll(all, { t: 'die', v: victim.a.id, k: by.a.id });
  }

  ledger(ws, a, s, d, now, all) { // the host's snapshot: compare its story with the accounts
    const teams = !!d.tm, run = d.run !== 0, restart = Number.isFinite(d.time) && d.time > this.round.time + 5;
    this.round = { run, teams, time: Number.isFinite(d.time) ? d.time : this.round.time };
    const drivers = new Set();
    if (Array.isArray(d.v)) for (const v of d.v) if (Array.isArray(v)) for (const x of v.slice(1)) if (typeof x === 'string' && x) drivers.add(x);
    for (const e of d.f) {
      if (!Array.isArray(e) || typeof e[0] !== 'string' || !Number.isFinite(e[1]) || !Number.isFinite(e[3])) continue;
      const id = e[0], veh = drivers.has(id), old = this.pos.get(id), alive = !!e[6];
      if (id === a.id) { this.speed(ws, a, s, e[1], e[3], now, veh || !alive, 0); if (alive && !veh && Number.isFinite(e[4])) this.turn(s, e[4], now); s.deadT = alive ? 0 : s.deadT || now; }
      if (!old || !old.own || now - old.t > 1000) this.pos.set(id, { x: e[1], y: e[2], z: e[3], t: now, veh });
      if (!all.some((p) => p.a.id === id) || !Number.isFinite(e[5])) continue;
      const L = this.account(id, now), dt = now - L.t, hp = Math.min(150, e[5]), seq = e[15];
      L.t = now; L.veh = veh; L.team = e[11]; L.prot = !!e[10];
      if (L.order && now - L.order > 2500) { // an ordered death has to show up in the host's own story
        if (alive && e[8] === L.orderDeaths && seq === L.seq) return this.strike(ws, a, s, now, STRIKES, 'Unverwundbarkeit');
        L.order = 0;
      }
      if (!alive) { if (!L.deadAt) L.deadAt = now; L.alive = false; L.dead = true; L.deaths = e[8]; continue; }
      L.deadAt = 0;
      if (L.hp === null || ((L.dead || restart || e[8] < L.deaths) && (seq !== L.seq || !L.alive))) { L.hp = hp; L.born = now; L.loot = 110; L.dead = false; L.order = 0; } // a real respawn refills the account
      L.alive = true; L.seq = seq; L.deaths = e[8];
      L.loot = Math.min(110, L.loot + dt * 110 / 18000); // loot boxes can heal, but only so often
      if (hp <= L.hp) L.hp = hp;
      else {
        const regen = now - L.lastHit > 3500 ? dt * 0.027 : 0, extra = Math.min(Math.max(0, hp - L.hp - regen), L.loot);
        L.loot -= extra;
        L.hp = Math.min(hp, L.hp + regen + extra);
      }
    }
  }

  witness(a, d, now, others) { // somebody saw a player inside a wall, hovering, or shrugging off hits
    if (!d || typeof d.id !== 'string' || a.clown) return;
    if (d.t === 'veto') { // the host refused a hit for lack of line of sight: give the health back, but not without limit
      const all = [...others, { a }], L = this.led.get(d.id);
      if (this.hostOf(all) !== a.id || !L || !L.last || L.last.by !== d.by || now - L.last.t > 1500) return;
      L.veto = L.veto.filter((t) => now - t < 20000);
      if (L.veto.length >= 3) return;
      L.veto.push(now);
      L.hp += L.last.dmg * 0.59; L.last = null;
      return;
    }
    if (d.t !== 'sus') return;
    const me = this.state(a.id);
    if (me.strikes - (now - me.sT) / FORGIVE_MS > 0.4) return; // witnesses under suspicion themselves are not heard
    const target = others.find((p) => p.a.id === d.id);
    if (!target || target.a.clown) return;
    const seen = this.sus.get(d.id) || new Map();
    this.sus.set(d.id, seen);
    seen.set(a.id, now);
    let n = 0;
    for (const [id, t] of seen) if (now - t < 30000 && (id === a.id || others.some((p) => p.a.id === id))) n++;
    if (n < Math.min(2, others.length)) return; // two witnesses, or the only other player in the room
    this.sus.delete(d.id);
    this.strike(target.ws, target.a, this.state(d.id), now, STRIKES, d.why === 'god' ? 'Unverwundbarkeit' : 'Versteckspiel');
  }

  inspect(ws, a, d, now, isHost, all) { // false: the message is not passed on
    if (!d || typeof d !== 'object') return true;
    const s = this.state(a.id), num3 = (v) => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite);
    const dt = now - (s.bT || now); s.bT = now;
    s.shots = Math.min(25, s.shots + dt * 0.016); s.dmg = Math.min(450, s.dmg + dt * 0.36);
    if (d.t === 's' && Array.isArray(d.p) && d.p.length >= 4 && d.p.every(Number.isFinite)) {
      const veh = Array.isArray(d.v);
      this.speed(ws, a, s, d.p[0], d.p[2], now, veh, d.q);
      if (!veh) this.turn(s, d.p[3], now);
      this.pos.set(a.id, { x: d.p[0], y: d.p[1], z: d.p[2], t: now, veh, own: true });
    } else if (d.t === 'snap' && isHost && Array.isArray(d.f)) {
      this.ledger(ws, a, s, d, now, all);
    } else if (isHost && (d.t === 'shot' || d.t === 'proj') && d.id !== a.id) {
      return true; // the host passes on other players' and bots' shots
    } else if (d.t === 'shot') {
      if ((s.shots -= 1) < 0) { s.shots = 0; this.strike(ws, a, s, now, 0.5, 'Dauerfeuer'); return false; } // faster than any weapon fires
      if (isHost && s.deadT && now - s.deadT > 1500) this.strike(ws, a, s, now, 1, 'Schüsse als Toter');
      if (num3(d.a) && num3(d.b)) {
        s.shot = { a: d.a, b: d.b, t: now };
        if (!a.clown) this.aim(ws, a, s, s.shot, now);
      }
      if (a.clown && now - s.shameT > 15000) { s.shameT = now; this.sendAll(all, { t: 'shame', id: a.id }); } // the clown apologises in the chat
    } else if (d.t === 'proj') {
      s.projT = now;
    } else if (d.t === 'hit' && !isHost) {
      if (a.clown) return false; // a caught cheater's weapons only make noise
      if (d.v === a.id) return true; // hurting yourself is always allowed
      const L = this.led.get(a.id);
      if (L && L.deadAt && now - L.deadAt > 1500) return false; // the dead do not shoot
      if (!Number.isFinite(d.dmg) || d.dmg < 0 || d.dmg > 300) { this.strike(ws, a, s, now, STRIKES, 'Schaden'); return false; }
      if ((s.dmg -= d.dmg) < 0) { s.dmg = 0; this.strike(ws, a, s, now, 1, 'Schaden'); return false; } // more damage per second than any weapon deals
      const me = this.pos.get(a.id), vic = this.pos.get(d.v), victim = all.find((p) => p.a.id === d.v);
      const thrown = now - s.projT < 12000;
      if (me && !me.veh && !thrown) {
        const near = (p, q, r) => Math.hypot(p[0] - q.x, p[1] - q.y - 1, p[2] - q.z) < r;
        const fresh = vic && !vic.veh && now - vic.t < 1000;
        const melee = fresh && Math.hypot(me.x - vic.x, me.y - vic.y, me.z - vic.z) < 4.5;
        const sh = s.shot; // every hit needs a shot that started at the shooter and ended at the victim
        if (!melee && (!sh || now - sh.t > 600 || !near(sh.a, me, 4) || (fresh && !near(sh.b, vic, 3)))) { this.strike(ws, a, s, now, 0.5, 'Treffer ohne Schuss'); return false; }
      }
      if (victim) this.hurt(victim, { a }, d.dmg, now, all);
    }
    return true;
  }

  webSocketMessage(ws, raw) {
    const a = ws.deserializeAttachment();
    if (!a || typeof raw !== 'string' || raw.length > 16384) return;
    const now = Date.now(), r = this.rate.get(ws) || { v: 300, t: now }; // at most ~150 messages a second, bursts of 300
    r.v = Math.min(300, r.v + (now - r.t) * 0.15); r.t = now;
    this.rate.set(ws, r);
    if (r.v < 1) return;
    r.v -= 1;
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }
    if (!msg || typeof msg.to !== 'string') return;
    const others = this.peers(ws), all = [...others, { ws, a }];
    if (msg.to === '!') return this.witness(a, msg.d, now, others);
    const isHost = this.hostOf(all) === a.id;
    if (!this.inspect(ws, a, msg.d, now, isHost, all)) return;
    if (!ws.deserializeAttachment()) return; // thrown out while being inspected
    const out = JSON.stringify({ from: a.id, d: msg.d });
    for (const p of others) {
      if (msg.to === '*' || msg.to === p.a.id) try { p.ws.send(out); } catch { /* socket is closing */ }
    }
    const d = msg.d;
    if (isHost && msg.to === '*' && d && d.t === 'kill' && typeof d.k === 'string' && typeof d.v === 'string' && d.k !== d.v) { // only the host announces kills
      const s = this.state(a.id);
      if (d.k === a.id && now - s.projT > 12000 && (!s.shot || now - s.shot.t > 2500)) { const m = this.pos.get(a.id); if (m && !m.veh) this.strike(ws, a, s, now, 1, 'Kill ohne Schuss'); } // the host's own kill without a shot
      const killer = all.find((p) => p.a.id === d.k), victim = all.find((p) => p.a.id === d.v); // both must be connected humans: bots have no socket
      if (!killer || !victim || !killer.a.pid || killer.a.clown || killer.a.pid === victim.a.pid) return;
      const key = d.k + '>' + d.v;
      if (now - (this.paid.get(key) || 0) < 4000) return; // the same victim does not pay out twice in a row
      this.paid.set(key, now);
      this.ctx.waitUntil(this.award(killer, (d.head ? 150 : 100) * (victim.a.clown ? 2 : 1))); // hunting clowns pays double
    }
  }

  async award(peer, xp) {
    try {
      const res = await this.vault().fetch(`https://vault/add?pid=${peer.a.pid}&xp=${xp}`);
      peer.ws.send(JSON.stringify({ t: 'xp', ...(await res.json()) }));
    } catch { /* the player left meanwhile */ }
  }

  left(ws) {
    const a = ws.deserializeAttachment();
    if (!a) return;
    ws.serializeAttachment(null);
    const rest = this.peers(ws);
    this.sendAll(rest, { t: 'peer-', id: a.id, host: this.hostOf(rest) });
  }

  webSocketClose(ws) {
    this.left(ws);
    try { ws.close(1000); } catch { /* already closed */ }
  }

  webSocketError(ws) { this.left(ws); }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url), m = url.pathname.match(/^\/ws\/([A-Z0-9]{4})$/);
    if (m) {
      if (request.headers.get('Upgrade') !== 'websocket') return new Response('WebSocket expected', { status: 426 });
      return env.ROOMS.get(env.ROOMS.idFromName(m[1])).fetch(request);
    }
    if (url.pathname === '/api/profile') { // read-only: a player's points and items
      const pid = url.searchParams.get('pid') || '';
      if (!PID.test(pid)) return new Response('bad id', { status: 400 });
      return env.VAULT.get(env.VAULT.idFromName('profiles')).fetch(`https://vault/get?pid=${pid}`);
    }
    return env.ASSETS.fetch(request);
  },
};
