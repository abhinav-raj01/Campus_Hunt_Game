import { SELF, env, evictDurableObject } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { BALANCE, CLOSE_CODES, PROTOCOL_VERSION, parseServerMessage } from "@campus/shared";
import { isLeaderboardOriginAllowed, isOriginAllowed } from "../src/cors.js";
import type { Env } from "../src/env.js";

function nextMessage(ws: WebSocket): Promise<{ data: unknown; raw: string }> {
  return new Promise((resolve, reject) => {
    const onMessage = (ev: MessageEvent) => {
      cleanup();
      const raw = typeof ev.data === "string" ? ev.data : "";
      resolve({ data: JSON.parse(raw), raw });
    };
    const onError = () => {
      cleanup();
      reject(new Error("WebSocket error while waiting for message"));
    };
    const cleanup = () => {
      ws.removeEventListener("message", onMessage);
      ws.removeEventListener("error", onError);
    };
    ws.addEventListener("message", onMessage);
    ws.addEventListener("error", onError);
  });
}

function waitForClose(ws: WebSocket): Promise<{ code: number; reason: string }> {
  return new Promise((resolve) => {
    ws.addEventListener("close", (ev) => {
      resolve({ code: ev.code, reason: ev.reason });
    });
  });
}

async function connectWs(path: string, headers?: Record<string, string>): Promise<WebSocket> {
  const res = await SELF.fetch(`https://example.com${path}`, {
    headers: {
      Upgrade: "websocket",
      ...headers,
    },
  });
  expect(res.status).toBe(101);
  const ws = res.webSocket;
  expect(ws).toBeDefined();
  if (!ws) {
    throw new Error("Missing webSocket on 101 response");
  }
  ws.accept();
  return ws;
}

describe("Origin & CORS allowlist", () => {
  it("allows localhost:5173, trycloudflare.com, pages.dev, and explicit env origins", () => {
    expect(isOriginAllowed("http://localhost:5173")).toBe(true);
    expect(isOriginAllowed("https://my-tunnel.trycloudflare.com")).toBe(true);
    expect(isOriginAllowed("https://campus-hunt.pages.dev")).toBe(true);
    expect(isOriginAllowed("https://custom.campus.edu", "https://custom.campus.edu")).toBe(true);
  });

  it("rejects untrusted origins and suffix spoofing", () => {
    expect(isOriginAllowed("https://evil.com")).toBe(false);
    expect(isOriginAllowed("https://evil.pages.dev.attacker.com")).toBe(false);
    expect(isOriginAllowed("http://campus-hunt.pages.dev")).toBe(false);
    expect(isOriginAllowed("not-a-url")).toBe(false);
  });

  it("restricts leaderboard origins to Pages / explicit HTTPS game domain", () => {
    const allowed = "http://localhost:5173,https://campus-hunt-game.abhinovraj01.workers.dev";
    expect(isLeaderboardOriginAllowed("https://campus-hunt.pages.dev", allowed)).toBe(true);
    expect(
      isLeaderboardOriginAllowed("https://campus-hunt-game.abhinovraj01.workers.dev", allowed),
    ).toBe(true);
    expect(isLeaderboardOriginAllowed("http://localhost:5173", allowed)).toBe(false);
    expect(isLeaderboardOriginAllowed("https://demo.trycloudflare.com", allowed)).toBe(false);
    expect(isLeaderboardOriginAllowed("https://evil.com", allowed)).toBe(false);
  });
});

describe("Worker HTTP & MatchRoom Durable Object", () => {
  it("returns health check with CORS headers for allowed origin", async () => {
    const res = await SELF.fetch("https://example.com/api/health", {
      headers: { Origin: "http://localhost:5173" },
    });
    expect(res.status).toBe(200);
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe("http://localhost:5173");
    const body = (await res.json()) as { ok: boolean; protocolVersion: number };
    expect(body.ok).toBe(true);
    expect(body.protocolVersion).toBe(PROTOCOL_VERSION);
  });

  it("blocks disallowed origin with 403", async () => {
    const res = await SELF.fetch("https://example.com/api/health", {
      headers: { Origin: "https://evil.example" },
    });
    expect(res.status).toBe(403);

    const untrustedWorker = await SELF.fetch("https://example.com/api/health", {
      headers: { Origin: "https://evil.workers.dev" },
    });
    expect(untrustedWorker.status).toBe(403);
  });

  it("handles ECHO00 HELLO -> JOIN_OK, PING -> PONG, ECHO round-trip, and reconnect", async () => {
    const playerId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    const ws = await connectWs("/api/rooms/ECHO00/ws", { Origin: "http://localhost:5173" });

    const joinPromise = nextMessage(ws);
    ws.send(
      JSON.stringify({
        t: "HELLO",
        pv: 1,
        playerId,
        name: "Arjun",
        token: null,
        clientTs: 1766000123000,
      }),
    );
    const joinMsg = parseServerMessage((await joinPromise).data);
    expect(joinMsg.success).toBe(true);
    if (!joinMsg.success || joinMsg.data.t !== "JOIN_OK") {
      throw new Error("Expected JOIN_OK");
    }
    expect(joinMsg.data.roomCode).toBe("ECHO00");
    expect(joinMsg.data.you).toEqual({ id: playerId, name: "Arjun", isHost: true });
    expect(joinMsg.data.mapHash).toBeNull();
    expect(joinMsg.data.config).toBeNull();
    const savedToken = joinMsg.data.token;

    const pongPromise = nextMessage(ws);
    ws.send(JSON.stringify({ t: "PING", id: 1, clientTs: 1000 }));
    const pongMsg = parseServerMessage((await pongPromise).data);
    expect(pongMsg.success).toBe(true);
    if (pongMsg.success && pongMsg.data.t === "PONG") {
      expect(pongMsg.data.id).toBe(1);
      expect(pongMsg.data.clientTs).toBe(1000);
    }

    const echoPromise = nextMessage(ws);
    ws.send(JSON.stringify({ t: "ECHO", data: "hi" }));
    const echoMsg = parseServerMessage((await echoPromise).data);
    expect(echoMsg.success).toBe(true);
    if (echoMsg.success && echoMsg.data.t === "ECHO") {
      expect(echoMsg.data.data).toBe("hi");
    }

    ws.close(1000, "done");

    const ws2 = await connectWs("/api/rooms/ECHO00/ws");
    const rejoinPromise = nextMessage(ws2);
    ws2.send(
      JSON.stringify({
        t: "HELLO",
        pv: 1,
        playerId,
        name: "Arjun",
        token: savedToken,
        clientTs: 1766000124000,
      }),
    );
    const rejoinMsg = parseServerMessage((await rejoinPromise).data);
    expect(rejoinMsg.success).toBe(true);
    if (rejoinMsg.success && rejoinMsg.data.t === "JOIN_OK") {
      expect(rejoinMsg.data.token).toBe(savedToken);
      expect(rejoinMsg.data.you.isHost).toBe(true);
    }
    ws2.close(1000, "done");
  });

  it("closes with 4001 BAD_VERSION on unsupported protocol version", async () => {
    const ws = await connectWs("/api/rooms/ECHO00/ws");
    const msgPromise = nextMessage(ws);
    const closePromise = waitForClose(ws);

    ws.send(
      JSON.stringify({
        t: "HELLO",
        pv: 99,
        playerId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
        name: "Maya",
        token: null,
        clientTs: 1766000123000,
      }),
    );

    const errMsg = parseServerMessage((await msgPromise).data);
    expect(errMsg.success).toBe(true);
    if (errMsg.success && errMsg.data.t === "ERROR") {
      expect(errMsg.data.code).toBe("BAD_VERSION");
    }
    const closed = await closePromise;
    expect(closed.code).toBe(CLOSE_CODES.BAD_VERSION);
  });

  it("closes with 4002 ROOM_NOT_FOUND for unknown room codes", async () => {
    const ws = await connectWs("/api/rooms/ZZZZZZ/ws");
    const msgPromise = nextMessage(ws);
    const closePromise = waitForClose(ws);

    const errMsg = parseServerMessage((await msgPromise).data);
    expect(errMsg.success).toBe(true);
    if (errMsg.success && errMsg.data.t === "ERROR") {
      expect(errMsg.data.code).toBe("ROOM_NOT_FOUND");
    }
    const closed = await closePromise;
    expect(closed.code).toBe(CLOSE_CODES.ROOM_NOT_FOUND);
  });

  it("closes with 4004 BAD_MESSAGE when non-HELLO arrives first", async () => {
    const ws = await connectWs("/api/rooms/ECHO00/ws");
    const msgPromise = nextMessage(ws);
    const closePromise = waitForClose(ws);

    ws.send(JSON.stringify({ t: "ECHO", data: "hi" }));

    const errMsg = parseServerMessage((await msgPromise).data);
    expect(errMsg.success).toBe(true);
    if (errMsg.success && errMsg.data.t === "ERROR") {
      expect(errMsg.data.code).toBe("BAD_MESSAGE");
    }
    const closed = await closePromise;
    expect(closed.code).toBe(CLOSE_CODES.BAD_MESSAGE);
  });

  it("closes with 4006 RATE_LIMIT when exceeding rateLimitMsgPerSec (30 msg/s)", async () => {
    const ws = await connectWs("/api/rooms/ECHO00/ws");
    const joinPromise = nextMessage(ws);
    ws.send(
      JSON.stringify({
        t: "HELLO",
        pv: 1,
        playerId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
        name: "Spammer",
        token: null,
        clientTs: 1766000123000,
      }),
    );
    await joinPromise;

    const errors: string[] = [];
    ws.addEventListener("message", (ev) => {
      const parsed = JSON.parse(String(ev.data)) as { t: string; code?: string };
      if (parsed.t === "ERROR" && parsed.code) {
        errors.push(parsed.code);
      }
    });
    const closePromise = waitForClose(ws);

    for (let i = 0; i < 35; i++) {
      ws.send(JSON.stringify({ t: "PING", id: i, clientTs: 1000 + i }));
    }

    const closed = await closePromise;
    expect(errors).toContain("RATE_LIMIT");
    expect(closed.code).toBe(CLOSE_CODES.RATE_LIMIT);
  });

  it("creates a room via POST /api/rooms and accepts WebSocket HELLO", async () => {
    const createRes = await SELF.fetch("https://example.com/api/rooms", {
      method: "POST",
      headers: { Origin: "https://campus-hunt.pages.dev" },
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as { roomCode: string; expiresAt: number };
    expect(created.roomCode).toMatch(/^[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{6}$/);

    const ws = await connectWs(`/api/rooms/${created.roomCode}/ws`);
    const joinPromise = nextMessage(ws);
    ws.send(
      JSON.stringify({
        t: "HELLO",
        pv: 1,
        playerId: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
        name: "Host",
        token: null,
        clientTs: 1766000123000,
      }),
    );
    const joinMsg = parseServerMessage((await joinPromise).data);
    expect(joinMsg.success).toBe(true);
    if (joinMsg.success && joinMsg.data.t === "JOIN_OK") {
      expect(joinMsg.data.roomCode).toBe(created.roomCode);
      expect(joinMsg.data.you.isHost).toBe(true);
    }
    ws.close(1000, "done");
  });

  it("closes with 4003 ROOM_FULL when exceeding maxPlayersPerRoom (16)", async () => {
    const createRes = await SELF.fetch("https://example.com/api/rooms", { method: "POST" });
    const created = (await createRes.json()) as { roomCode: string };

    const sockets: WebSocket[] = [];
    for (let i = 0; i < BALANCE.match.maxPlayersPerRoom; i++) {
      const ws = await connectWs(`/api/rooms/${created.roomCode}/ws`);
      const joinPromise = nextMessage(ws);
      ws.send(
        JSON.stringify({
          t: "HELLO",
          pv: 1,
          playerId: `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`,
          name: `Player${i}`,
          token: null,
          clientTs: 1766000123000,
        }),
      );
      const join = parseServerMessage((await joinPromise).data);
      expect(join.success).toBe(true);
      sockets.push(ws);
    }

    const extraWs = await connectWs(`/api/rooms/${created.roomCode}/ws`);
    const errPromise = nextMessage(extraWs);
    const closePromise = waitForClose(extraWs);
    extraWs.send(
      JSON.stringify({
        t: "HELLO",
        pv: 1,
        playerId: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
        name: "Extra",
        token: null,
        clientTs: 1766000123000,
      }),
    );

    const errMsg = parseServerMessage((await errPromise).data);
    expect(errMsg.success).toBe(true);
    if (errMsg.success && errMsg.data.t === "ERROR") {
      expect(errMsg.data.code).toBe("ROOM_FULL");
    }
    const closed = await closePromise;
    expect(closed.code).toBe(CLOSE_CODES.ROOM_FULL);

    for (const s of sockets) {
      s.close(1000, "done");
    }
  });

  it("survives Durable Object eviction/hibernation via SQLite and attachments", async () => {
    const ws = await connectWs("/api/rooms/ECHO00/ws");
    const joinPromise = nextMessage(ws);
    ws.send(
      JSON.stringify({
        t: "HELLO",
        pv: 1,
        playerId: "ffffffff-ffff-4fff-8fff-ffffffffffff",
        name: "HibernateTest",
        token: null,
        clientTs: 1766000123000,
      }),
    );
    await joinPromise;

    const typedEnv = env as unknown as Env;
    const stub = typedEnv.MATCH_ROOM.get(typedEnv.MATCH_ROOM.idFromName("ECHO00"));
    await evictDurableObject(stub, { webSockets: "hibernate" });

    const echoPromise = nextMessage(ws);
    ws.send(JSON.stringify({ t: "ECHO", data: "after-eviction" }));
    const echoMsg = parseServerMessage((await echoPromise).data);
    expect(echoMsg.success).toBe(true);
    if (echoMsg.success && echoMsg.data.t === "ECHO") {
      expect(echoMsg.data.data).toBe("after-eviction");
    }

    const swapErrPromise = nextMessage(ws);
    ws.send(JSON.stringify({ t: "SWAP_WEAPON", seq: 1, ts: 1766000123999 }));
    const swapErr = parseServerMessage((await swapErrPromise).data);
    expect(swapErr.success).toBe(true);
    if (swapErr.success && swapErr.data.t === "ERROR") {
      expect(swapErr.data.code).toBe("BAD_MESSAGE");
    }
    ws.close(1000, "done");
  });

  it("allows deployed client origin https://campus-hunt-game.abhinovraj01.workers.dev on HTTP and WS", async () => {
    const clientOrigin = "https://campus-hunt-game.abhinovraj01.workers.dev";
    const health = await SELF.fetch("https://example.com/api/health", {
      headers: { Origin: clientOrigin },
    });
    expect(health.status).toBe(200);
    expect(health.headers.get("Access-Control-Allow-Origin")).toBe(clientOrigin);

    const ws = await connectWs("/api/rooms/ECHO00/ws", { Origin: clientOrigin });
    ws.send(
      JSON.stringify({
        t: "HELLO",
        pv: 1,
        playerId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
        name: "PagesOriginTest",
        token: null,
        clientTs: Date.now(),
      }),
    );
    const join = parseServerMessage((await nextMessage(ws)).data);
    expect(join.success).toBe(true);
    if (join.success && join.data.t === "JOIN_OK") {
      expect(join.data.roomCode).toBe("ECHO00");
    }
    ws.close(1000, "done");
  });

  it("serves GET /api/maps/pilot-v0 with ETag = meta.hash and 304 support, returning 404 for campus-v1 and all others", async () => {
    const res = await SELF.fetch("https://example.com/api/maps/pilot-v0", {
      headers: { Origin: "https://campus-hunt.pages.dev" },
    });
    expect(res.status).toBe(200);
    const expectedHash = "a9918a2f35b90e1cd97cd32bc3c4424cf44cee8cc13125e46bca8e48c024b226";
    expect(res.headers.get("ETag")).toBe(`"${expectedHash}"`);
    expect(res.headers.get("Access-Control-Expose-Headers")).toContain("ETag");
    const json = (await res.json()) as { meta: { id: string; hash: string } };
    expect(json.meta.id).toBe("pilot-v0");
    expect(json.meta.hash).toBe(expectedHash);

    const notModified = await SELF.fetch("https://example.com/api/maps/pilot-v0", {
      headers: {
        Origin: "https://campus-hunt.pages.dev",
        "If-None-Match": `"${expectedHash}"`,
      },
    });
    expect(notModified.status).toBe(304);
    expect(notModified.headers.get("ETag")).toBe(`"${expectedHash}"`);
    expect(notModified.headers.get("Access-Control-Allow-Origin")).toBe(
      "https://campus-hunt.pages.dev",
    );

    const hiddenDraft = await SELF.fetch("https://example.com/api/maps/campus-v1");
    expect(hiddenDraft.status).toBe(404);
    const stubHidden = await SELF.fetch("https://example.com/api/maps/campus-stub-v0");
    expect(stubHidden.status).toBe(404);
    const unknown = await SELF.fetch("https://example.com/api/maps/does-not-exist");
    expect(unknown.status).toBe(404);
  });
});
