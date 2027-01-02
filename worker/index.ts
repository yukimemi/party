import { DurableObject } from "cloudflare:workers";
import type { ClientMessage, ServerMessage } from "../src/game/protocol.ts";
import { GAME_IDS } from "../src/games/registry.ts";
import {
  createRoom,
  drop,
  finishTuning,
  gamesOf,
  gamesOn,
  handle,
  join,
  nextAction,
  planTuning,
  restoreRoom,
  type RoomState,
  tick,
  type Update,
  viewFor,
} from "./room.ts";

interface Env {
  ROOMS: DurableObjectNamespace<Room>;
}

/** Rooms nobody has touched for this long give their code back. */
const IDLE_MS = 6 * 60 * 60 * 1000;
/** A paused round is a promise to come back to it. */
const PAUSED_MS = 3 * 24 * 60 * 60 * 1000;

function random(): number {
  return crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32;
}

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);

    if (pathname === "/api/rooms" && request.method === "POST") {
      for (let attempt = 0; attempt < 20; attempt++) {
        const code = String(Math.floor(random() * 10000)).padStart(4, "0");
        if (await env.ROOMS.getByName(code).claim(code)) return Response.json({ code });
      }
      return Response.json({ error: "no free room code" }, { status: 503 });
    }

    const match = /^\/api\/rooms\/(\d{4})\/ws$/.exec(pathname);
    if (match) {
      if (request.headers.get("Upgrade") !== "websocket")
        return new Response("expected a websocket", { status: 426 });
      return env.ROOMS.getByName(match[1]).fetch(request);
    }
    return new Response("not found", { status: 404 });
  },
} satisfies ExportedHandler<Env>;

/** If an alarm lands early, retry at a different instant without cutting the deadline short. */
const ALARM_SLACK_MS = 25;

/**
 * Phones ping every 8 seconds. One that lost its network or went to sleep may
 * never close its socket, so this much silence counts as gone.
 */
const SILENT_MS = 30_000;

/** Kept on each socket, so that it survives hibernation without a storage write. */
interface Seated {
  id: string;
  /** When the phone last pinged. */
  heard: number;
  /** What its build can show; a phone that is sent any other game breaks. */
  games: readonly string[];
}

const seatedOn = (ws: WebSocket) => ws.deserializeAttachment() as Seated | null;

/** One room. All state is in storage, so hibernating mid-round loses nothing. */
export class Room extends DurableObject<Env> {
  private room: RoomState | null = null;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    void ctx.blockConcurrencyWhile(async () => {
      const stored = await ctx.storage.get<Parameters<typeof restoreRoom>[0]>("room");
      this.room = stored ? restoreRoom(stored) : null;
    });
  }

  async claim(code: string): Promise<boolean> {
    if (this.room) return false;
    this.room = createRoom(code, Date.now());
    await this.save();
    return true;
  }

  override fetch(): Response {
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server);
    return new Response(null, { status: 101, webSocket: client });
  }

  override async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer) {
    const now = Date.now();
    let message: ClientMessage;
    try {
      message = JSON.parse(String(raw)) as ClientMessage;
    } catch {
      return send(ws, { t: "denied", reason: "badMessage" });
    }
    if (typeof message !== "object" || message === null)
      return send(ws, { t: "denied", reason: "badMessage" });
    if (message.t === "ping") {
      send(ws, { t: "pong", c: message.c, s: now });
      const seated = seatedOn(ws);
      if (seated) ws.serializeAttachment({ ...seated, heard: now } satisfies Seated);
      if (this.reconcileConnections(now)) await this.commit({ events: [], applyAt: 0 });
      return;
    }

    const { room } = this;
    if (!room) {
      send(ws, { t: "denied", reason: "noRoom" });
      return ws.close(4004, "no such room");
    }

    if (message.t === "hello") {
      if (typeof message.token !== "string" || message.token.length < 16)
        return send(ws, { t: "denied", reason: "badMessage" });
      const games = gamesOf(message.games);
      // Until it is reloaded, the phone keeps retrying and gets in once the room is back on a game it knows.
      if (!gamesOn(room).every((game) => games.includes(game))) {
        send(ws, { t: "denied", reason: "outdated" });
        return ws.close(4005, "outdated");
      }
      const player = join(room, message.token, message.name, message.avatar);
      if (typeof player === "string") {
        send(ws, { t: "denied", reason: player });
        return ws.close(4003, player);
      }
      ws.serializeAttachment({ id: player.id, heard: now, games } satisfies Seated);
      this.reconcileConnections(now);
      return this.commit({ events: [], applyAt: 0 }, { ws, now });
    }

    const id = seatedOn(ws)?.id;
    if (!id) return send(ws, { t: "denied", reason: "badMessage" });

    if (message.t === "soundcheck") {
      for (const peer of this.ctx.getWebSockets())
        if (peer.deserializeAttachment()) send(peer, { t: "soundcheck", at: now + 700 });
      return;
    }

    if (message.t === "tune") {
      const plan = planTuning(room, id, now);
      if (typeof plan === "string") return send(ws, { t: "denied", reason: plan });
      for (const peer of this.ctx.getWebSockets())
        if (peer.deserializeAttachment()) send(peer, { t: "tune", listener: id, ...plan });
      return this.save();
    }

    if (message.t === "tuned") {
      const results = finishTuning(room, id, message, now);
      if (typeof results === "string") return send(ws, { t: "denied", reason: results });
      const faults: Extract<ServerMessage, { t: "tuned" }>["faults"] = [];
      for (const { id, name } of room.players) {
        const fault = results.get(id)?.fault;
        if (fault) faults.push({ name, fault });
      }
      for (const peer of this.ctx.getWebSockets()) {
        const result = results.get(seatedOn(peer)?.id ?? "");
        if (result) send(peer, { t: "tuned", ...result, faults });
      }
      return this.save();
    }

    const picked = message.t === "settings" ? GAME_IDS.find((game) => game === message.game) : undefined;
    if (picked && picked !== room.game) {
      const behind = this.ctx.getWebSockets().some((peer) => {
        const seated = seatedOn(peer);
        return seated && !seated.games.includes(picked);
      });
      if (behind) return send(ws, { t: "denied", reason: "outdated" });
    }

    const result = handle(room, id, message, now, random);
    if (typeof result === "string") return send(ws, { t: "denied", reason: result });
    await this.commit(result);
  }

  override async webSocketClose(ws: WebSocket) {
    const id = seatedOn(ws)?.id;
    if (!id) return;
    // Ignore this socket even if the close/error callback beat the readyState change.
    ws.serializeAttachment(null);
    if (this.reconcileConnections(Date.now())) await this.commit({ events: [], applyAt: 0 });
  }

  override async webSocketError(ws: WebSocket) {
    await this.webSocketClose(ws);
  }

  /** A seat is connected only while at least one of its sockets is still alive. */
  private reconcileConnections(now: number): boolean {
    const { room } = this;
    if (!room) return false;
    const live = new Set<string>();
    const lastHeard = new Map<string, number>();
    for (const ws of this.ctx.getWebSockets()) {
      const seated = seatedOn(ws);
      if (!seated || ws.readyState !== WebSocket.OPEN) continue;
      if (now - seated.heard < SILENT_MS) {
        live.add(seated.id);
        continue;
      }
      ws.serializeAttachment(null);
      ws.close(4002, "silent");
      lastHeard.set(seated.id, Math.max(lastHeard.get(seated.id) ?? 0, seated.heard));
    }
    let dropped = false;
    for (const player of room.players) {
      if (!player.connected || live.has(player.id)) continue;
      drop(room, player.id, lastHeard.get(player.id) ?? now);
      dropped = true;
    }
    return dropped;
  }

  override async alarm() {
    const { room } = this;
    if (!room) return;
    const now = Date.now();
    const dropped = this.reconcileConnections(now);
    const update = tick(room, now, random);
    if (update) return this.commit(update);
    const action = nextAction(room);
    const retryAt = action ? action.at + ALARM_SLACK_MS : undefined;
    if (dropped) return this.commit({ events: [], applyAt: 0 }, undefined, retryAt);
    if (action || room.players.some((p) => p.connected)) return this.save(retryAt);
    this.room = null;
    await this.ctx.storage.deleteAll();
  }

  private async commit(update: Update, joining?: { ws: WebSocket; now: number }, retryAt?: number) {
    const { room } = this;
    if (!room) return;
    const { events, applyAt, fleeting } = update;
    if (events.length) room.pending = update;
    const seated = new Set(room.players.map((p) => p.id));
    for (const ws of this.ctx.getWebSockets()) {
      const id = seatedOn(ws)?.id;
      if (!id) continue;
      if (seated.has(id) && !room.players.find((p) => p.id === id)?.leaving) {
        const pending = room.pending;
        const timing = joining?.ws === ws && pending ? {
          events: pending.events.filter((event) => event.at >= joining.now),
          applyAt: pending.applyAt > joining.now ? pending.applyAt : 0,
        } : { events, applyAt };
        send(ws, { t: "state", view: viewFor(room, id), ...timing });
      } else {
        ws.serializeAttachment(null);
        send(ws, { t: "denied", reason: "removed" });
        ws.close(4001, "removed");
      }
    }
    // The clock has not moved either, so the alarm stands.
    if (!fleeting) await this.save(retryAt);
  }

  /** Persists the room and arms the one alarm for whatever comes next. */
  private async save(retryAt = 0) {
    const { room } = this;
    if (!room) return;
    const now = Date.now();
    if (now >= room.busyUntil) delete room.pending;
    await this.ctx.storage.put("room", room);
    const action = nextAction(room);
    await this.ctx.storage.setAlarm(
      action ? Math.max(action.at, retryAt) : now + (room.paused ? PAUSED_MS : IDLE_MS),
    );
  }
}

function send(ws: WebSocket, message: ServerMessage) {
  // A socket mid-close throws on send; its close handler does the cleanup.
  if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(message));
}
