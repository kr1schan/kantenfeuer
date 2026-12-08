// Relay for Kantenfeuer rooms (Cloudflare Worker + Durable Object).
// It only forwards messages between the browsers in a room and decides who the host is:
// always the player who has been in the room the longest. All game logic stays in the browsers.
import { DurableObject } from 'cloudflare:workers';

const MAX_PLAYERS = 8;

export class Room extends DurableObject {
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
    const create = new URL(request.url).searchParams.get('mode') === 'create';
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
    const a = { id: 'p' + n, joined: Math.max(Date.now(), ...list.map((p) => p.a.joined + 1)) };
    server.serializeAttachment(a);
    list.push({ ws: server, a });
    server.send(JSON.stringify({ t: 'hello', you: a.id, host: this.hostOf(list) }));
    return new Response(null, { status: 101, webSocket: client });
  }

  webSocketMessage(ws, raw) {
    const a = ws.deserializeAttachment();
    if (!a || typeof raw !== 'string' || raw.length > 16384) return;
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }
    if (!msg || typeof msg.to !== 'string') return;
    const out = JSON.stringify({ from: a.id, d: msg.d });
    for (const p of this.peers(ws)) {
      if (msg.to === '*' || msg.to === p.a.id) try { p.ws.send(out); } catch { /* socket is closing */ }
    }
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
    const m = new URL(request.url).pathname.match(/^\/ws\/([A-Z0-9]{4})$/);
    if (m) {
      if (request.headers.get('Upgrade') !== 'websocket') return new Response('WebSocket expected', { status: 426 });
      return env.ROOMS.get(env.ROOMS.idFromName(m[1])).fetch(request);
    }
    return env.ASSETS.fetch(request);
  },
};
