// Relay for Kantenfeuer rooms (Cloudflare Worker + Durable Objects).
// Room: forwards messages between the browsers in a room and decides who the host is (the player who has been there longest).
// Vault: keeps every player's experience points and legendary items. Points are granted here, not in the browser:
// the room watches the host's kill announcements and only pays out for kills on other connected humans (never bots).
import { DurableObject } from 'cloudflare:workers';

const MAX_PLAYERS = 8, ITEM_COUNT = 7;
const PID = /^[a-z0-9]{16,64}$/;
const levelOf = (xp) => Math.floor((1 + Math.sqrt(1 + xp / 25)) / 2); // level L needs 100 * L * (L - 1) points

export class Vault extends DurableObject {
  async fetch(request) {
    const url = new URL(request.url), pid = url.searchParams.get('pid') || '';
    if (!PID.test(pid)) return new Response('bad id', { status: 400 });
    const rec = (await this.ctx.storage.get(pid)) || { xp: 0, items: [] };
    if (url.pathname === '/add') {
      const gain = Math.max(0, Math.min(200, +url.searchParams.get('xp') || 0)), before = levelOf(rec.xp);
      rec.xp += gain;
      const after = levelOf(rec.xp), missing = [];
      for (let i = 0; i < ITEM_COUNT; i++) if (!rec.items.includes(i)) missing.push(i);
      let drop = -1; // a legendary item: guaranteed every third level, otherwise a small chance per kill
      if (missing.length && ((after > before && after % 3 === 0) || Math.random() < 0.04)) { drop = missing[Math.floor(Math.random() * missing.length)]; rec.items.push(drop); }
      await this.ctx.storage.put(pid, rec);
      return Response.json({ xp: rec.xp, items: rec.items, gain, drop, levelUp: after > before });
    }
    return Response.json(rec);
  }
}

export class Room extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.rate = new WeakMap(); // per socket: message budget (flood protection)
    this.paid = new Map(); // "killer>victim" -> time of the last paid kill
    this.st = new Map(); // per player id: what the referee remembers
    this.pos = new Map(); // per fighter id (bots too): last known position
    this.sus = new Map(); // suspect id -> (witness id -> time): what the other browsers, who know the map, reported
    this.clowns = new Set(); // profile ids caught cheating: stays for as long as the room lives
  }

  peers(except) {
    const list = [];
    for (const ws of this.ctx.getWebSockets()) {
      const a = ws !== except && ws.deserializeAttachment();
      if (a) list.push({ ws, a });
    }
    return list;
  }

  hostOf(list) {
    let h = null;
    for (const p of list) if (!h || p.a.joined < h.a.joined) h = p;
    return h ? h.a.id : null;
  }

  async fetch(request) {
    const q = new URL(request.url).searchParams, create = q.get('mode') === 'create';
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
    const pid = q.get('pid') || '';
    const a = { id: 'p' + n, joined: Math.max(Date.now(), ...list.map((p) => p.a.joined + 1)), pid: PID.test(pid) ? pid : '' };
    if (a.pid && this.clowns.has(a.pid)) a.clown = true; // leaving and coming back does not help
    server.serializeAttachment(a);
    this.st.delete(a.id); this.pos.delete(a.id); this.sus.delete(a.id);
    list.push({ ws: server, a });
    server.send(JSON.stringify({ t: 'hello', you: a.id, host: this.hostOf(list), clowns: list.filter((p) => p.a.clown).map((p) => p.a.id) }));
    if (a.clown) for (const p of list) if (p.ws !== server) try { p.ws.send(JSON.stringify({ t: 'clown', id: a.id })); } catch { /* closing */ }
    return new Response(null, { status: 101, webSocket: client });
  }

  // ---- the referee: reads along and checks what can be checked without knowing the map
  state(id) {
    let s = this.st.get(id);
    if (!s) this.st.set(id, (s = { strikes: 0, sT: 0, shots: 25, dmg: 450, bT: 0, shot: null, projT: -1e9, acc: 0, accT: 0, tele: 0 }));
    return s;
  }

  strike(ws, a, s, now, weight = 1) {
    s.strikes = Math.max(0, s.strikes - (now - s.sT) / 45000) + weight; // one strike is forgiven every 45 seconds
    s.sT = now;
    if (s.strikes < 3 || a.clown) return;
    a.clown = true;
    ws.serializeAttachment(a);
    if (a.pid) this.clowns.add(a.pid);
    const all = this.peers(), out = JSON.stringify({ t: 'clown', id: a.id });
    for (const p of all) try { p.ws.send(out); } catch { /* closing */ }
    if (this.hostOf(all) === a.id) { this.left(ws); try { ws.close(4001, 'cheat'); } catch { /* closed */ } } // a cheating host cannot be overruled, so somebody else takes over
  }

  speed(ws, a, s, x, z, now, skip, q) { // nobody runs faster than 24 m/s on foot
    if (skip || s.q !== q || s.pt === undefined) { s.q = q; s.pt = skip ? undefined : now; s.px = x; s.pz = z; s.acc = s.accT = 0; return; }
    const step = Math.hypot(x - s.px, z - s.pz);
    s.px = x; s.pz = z;
    if (step > 12) { s.pt = now; if (++s.tele >= 3) { s.tele = 0; this.strike(ws, a, s, now); } return; } // teleporting
    s.acc += step; s.accT += now - s.pt; s.pt = now;
    if (s.accT >= 2000) { if (s.acc / s.accT > 0.024) this.strike(ws, a, s, now); s.acc = s.accT = 0; s.tele = Math.max(0, s.tele - 0.2); }
  }

  witness(a, d, now, others) { // somebody saw a player inside a wall, hovering, or shrugging off hits
    if (!d || d.t !== 'sus' || typeof d.id !== 'string' || a.clown) return;
    const me = this.state(a.id);
    if (me.strikes - (now - me.sT) / 45000 > 0.4) return; // witnesses under suspicion themselves are not heard
    const target = others.find((p) => p.a.id === d.id);
    if (!target || target.a.clown) return;
    const seen = this.sus.get(d.id) || new Map();
    this.sus.set(d.id, seen);
    seen.set(a.id, now);
    let n = 0;
    for (const [id, t] of seen) if (now - t < 30000 && others.some((p) => p.a.id === id) || id === a.id) n++;
    if (n < Math.min(2, others.length)) return; // two witnesses, or the only other player in the room
    this.sus.delete(d.id);
    this.strike(target.ws, target.a, this.state(d.id), now, 3);
  }

  inspect(ws, a, d, now, isHost) { // false: the message is not passed on
    if (!d || typeof d !== 'object') return true;
    const s = this.state(a.id), num3 = (v) => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite);
    const dt = now - (s.bT || now); s.bT = now;
    s.shots = Math.min(25, s.shots + dt * 0.016); s.dmg = Math.min(450, s.dmg + dt * 0.36);
    if (d.t === 's' && Array.isArray(d.p) && d.p.length >= 4 && d.p.every(Number.isFinite)) {
      const veh = Array.isArray(d.v);
      this.speed(ws, a, s, d.p[0], d.p[2], now, veh, d.q);
      this.pos.set(a.id, { x: d.p[0], y: d.p[1], z: d.p[2], t: now, veh, own: true });
    } else if (d.t === 'snap' && isHost && Array.isArray(d.f)) {
      const drivers = new Set();
      if (Array.isArray(d.v)) for (const v of d.v) if (Array.isArray(v)) for (const x of v.slice(1)) if (typeof x === 'string' && x) drivers.add(x);
      for (const e of d.f) {
        if (!Array.isArray(e) || typeof e[0] !== 'string' || !Number.isFinite(e[1]) || !Number.isFinite(e[3])) continue;
        const veh = drivers.has(e[0]), old = this.pos.get(e[0]);
        if (e[0] === a.id) this.speed(ws, a, s, e[1], e[3], now, veh || !e[6], 0);
        if (!old || !old.own || now - old.t > 1000) this.pos.set(e[0], { x: e[1], y: e[2], z: e[3], t: now, veh });
      }
    } else if (isHost && (d.t === 'shot' || d.t === 'proj') && d.id !== a.id) {
      return true; // the host passes on other players' and bots' shots
    } else if (d.t === 'shot') {
      if ((s.shots -= 1) < 0) { s.shots = 0; this.strike(ws, a, s, now, 0.25); return false; } // faster than any weapon fires
      if (num3(d.a) && num3(d.b)) s.shot = { a: d.a, b: d.b, t: now };
    } else if (d.t === 'proj') {
      s.projT = now;
    } else if (d.t === 'hit' && !isHost) {
      if (a.clown) return false; // a caught cheater's weapons only make noise
      if (d.v === a.id) return true; // hurting yourself is always allowed
      if (!Number.isFinite(d.dmg) || d.dmg < 0 || d.dmg > 300) { this.strike(ws, a, s, now); return false; }
      if ((s.dmg -= d.dmg) < 0) { s.dmg = 0; this.strike(ws, a, s, now, 0.5); return false; } // more damage per second than any weapon deals
      const me = this.pos.get(a.id), vic = this.pos.get(d.v);
      if (!me || me.veh || now - s.projT < 15000) return true; // vehicles and thrown things are not checked further
      const near = (p, q, r) => Math.hypot(p[0] - q.x, p[1] - q.y - 1, p[2] - q.z) < r;
      const fresh = vic && !vic.veh && now - vic.t < 1000;
      if (fresh && Math.hypot(me.x - vic.x, me.y - vic.y, me.z - vic.z) < 5) return true; // close enough for the knife
      const sh = s.shot; // every hit needs a shot that started at the shooter and ended at the victim
      if (!sh || now - sh.t > 700 || !near(sh.a, me, 5) || (fresh && !near(sh.b, vic, 4))) { this.strike(ws, a, s, now, 0.5); return false; }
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
    if (!this.inspect(ws, a, msg.d, now, isHost)) return;
    const out = JSON.stringify({ from: a.id, d: msg.d });
    for (const p of others) {
      if (msg.to === '*' || msg.to === p.a.id) try { p.ws.send(out); } catch { /* socket is closing */ }
    }
    const d = msg.d;
    if (isHost && msg.to === '*' && d && d.t === 'kill' && typeof d.k === 'string' && typeof d.v === 'string' && d.k !== d.v) { // only the host announces kills
      const s = this.state(a.id);
      if (d.k === a.id && now - s.projT > 15000 && (!s.shot || now - s.shot.t > 3000)) { const m = this.pos.get(a.id); if (m && !m.veh) this.strike(ws, a, s, now); } // the host's own kill without a shot
      const killer = all.find((p) => p.a.id === d.k), victim = all.find((p) => p.a.id === d.v); // both must be connected humans: bots have no socket
      if (!killer || !victim || !killer.a.pid || killer.a.clown || killer.a.pid === victim.a.pid) return;
      const key = d.k + '>' + d.v;
      if (now - (this.paid.get(key) || 0) < 4000) return; // the same victim does not pay out twice in a row
      this.paid.set(key, now);
      this.ctx.waitUntil(this.award(killer, d.head ? 150 : 100));
    }
  }

  async award(peer, xp) {
    try {
      const res = await this.env.VAULT.get(this.env.VAULT.idFromName('profiles')).fetch(`https://vault/add?pid=${peer.a.pid}&xp=${xp}`);
      peer.ws.send(JSON.stringify({ t: 'xp', ...(await res.json()) }));
    } catch { /* the player left meanwhile */ }
  }

  left(ws) {
    const a = ws.deserializeAttachment();
    if (!a) return;
    ws.serializeAttachment(null);
    const rest = this.peers(ws);
    const out = JSON.stringify({ t: 'peer-', id: a.id, host: this.hostOf(rest) });
    for (const p of rest) try { p.ws.send(out); } catch { /* socket is closing */ }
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
