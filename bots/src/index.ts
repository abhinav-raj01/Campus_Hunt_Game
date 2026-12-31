import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  BALANCE,
  PROTOCOL_VERSION,
  STUB_MAP,
  flattenCampusMap,
  parseServerMessage,
  type CampusMapGeoJson,
  type ClientMessage,
  type GameMode,
} from "@campus/shared";
import { MapGraphWalker } from "./graphWalker.js";

export type BotMapId = "campus-stub-v0" | "pilot-v0" | "campus-v1";

export interface BotCliOptions {
  players: number;
  baseUrl: string;
  mode: GameMode;
  mapId: BotMapId;
  durationSec: number;
  testMatch: boolean;
  fire: boolean;
}

export function loadBotMap(mapId: BotMapId): CampusMapGeoJson {
  if (mapId === "campus-stub-v0") {
    return STUB_MAP;
  }
  const here = dirname(fileURLToPath(import.meta.url));
  const mapPath = resolve(here, `../../maps/${mapId}.geojson`);
  return JSON.parse(readFileSync(mapPath, "utf8")) as CampusMapGeoJson;
}

export function parseBotCliArgs(argv: readonly string[]): BotCliOptions {
  let players = 8;
  let baseUrl = "http://127.0.0.1:8787";
  let mode: GameMode = "hide_seek";
  let mapId: BotMapId = "campus-stub-v0";
  let durationSec = 20;
  let testMatch = true;
  let fire = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const next = argv[i + 1];
    if (arg === "--players" && next) {
      players = Math.max(2, Math.min(16, Number(next)));
      i += 1;
    } else if (arg === "--url" && next) {
      baseUrl = next.replace(/\/+$/, "");
      i += 1;
    } else if (
      arg === "--mode" &&
      next &&
      (next === "hide_seek" || next === "team_battle" || next === "solo")
    ) {
      mode = next;
      i += 1;
    } else if (
      arg === "--map" &&
      next &&
      (next === "campus-stub-v0" || next === "pilot-v0" || next === "campus-v1")
    ) {
      mapId = next;
      i += 1;
    } else if (arg === "--duration" && next) {
      durationSec = Math.max(5, Number(next));
      i += 1;
    } else if (arg === "--no-test-match") {
      testMatch = false;
    } else if (arg === "--fire") {
      fire = true;
    }
  }

  return { players, baseUrl, mode, mapId, durationSec, testMatch, fire };
}

function makeUuid(index: number): string {
  return `00000000-0000-4000-9000-${String(index + 1).padStart(12, "0")}`;
}

export async function runBotSimulation(options: BotCliOptions): Promise<void> {
  const rawMap = loadBotMap(options.mapId);
  const flatMap = flattenCampusMap(rawMap);

  const createRes = await fetch(`${options.baseUrl}/api/rooms`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      mode: options.mode,
      scope: "classic",
      mapId: options.mapId,
      testMatch: options.testMatch,
    }),
  });
  if (!createRes.ok) {
    throw new Error(`Failed to create room: HTTP ${createRes.status}`);
  }
  const { roomCode } = (await createRes.json()) as { roomCode: string };
  const wsUrl = `${options.baseUrl.replace(/^http/, "ws")}/api/rooms/${roomCode}/ws`;

  console.log(
    `[bots] Created room ${roomCode} (${options.players} bots, mode=${options.mode}, map=${options.mapId})`,
  );

  let hostStarted = false;
  let lastPhase = "LOBBY";

  const clients = await Promise.all(
    Array.from({ length: options.players }, (_, idx) => {
      const playerId = makeUuid(idx);
      const name = `Bot-${idx + 1}`;
      const walker = new MapGraphWalker(flatMap, idx);
      let posRateMs = BALANCE.network.posRateIdleMs;
      let lastPosSent = 0;
      let lastFireSent = 0;
      let fireSeq = 0;
      let pingId = 0;
      let lastSample = walker.step(0, 0);

      return new Promise<{
        ws: WebSocket;
        tick: (now: number) => void;
      }>((resolve, reject) => {
        const ws = new WebSocket(wsUrl);
        const send = (msg: ClientMessage) => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify(msg));
          }
        };

        ws.addEventListener("open", () => {
          send({
            t: "HELLO",
            pv: PROTOCOL_VERSION,
            playerId,
            name,
            token: null,
            clientTs: Date.now(),
          });
        });

        ws.addEventListener("error", (err) => reject(err));

        ws.addEventListener("message", (ev) => {
          const parsed = parseServerMessage(JSON.parse(String(ev.data)));
          if (!parsed.success) return;
          const msg = parsed.data;

          if (msg.t === "JOIN_OK") {
            send({ t: "ACK_RULES", clientTs: Date.now() });
            send({ t: "READY", ready: true });
            resolve({
              ws,
              tick: (now: number) => {
                if (now - lastPosSent >= posRateMs) {
                  lastPosSent = now;
                  lastSample = walker.step(posRateMs / 1000);
                  send({ t: "POS", ...lastSample, ts: now });
                }
                if (
                  options.fire &&
                  (lastPhase === "HUNT" || lastPhase === "OVERTIME") &&
                  now - lastFireSent >= 1500
                ) {
                  lastFireSent = now;
                  fireSeq += 1;
                  send({
                    t: "FIRE",
                    seq: fireSeq,
                    ts: now,
                    pos: {
                      lat: lastSample.lat,
                      lng: lastSample.lng,
                      acc: lastSample.acc,
                      spd: Math.min(lastSample.spd, BALANCE.safety.fireDisabledAboveMps - 0.1),
                    },
                    heading: lastSample.heading,
                    claim: {
                      v: 1,
                      ai: "online",
                      hasTarget: false,
                      head: false,
                      conf: 0,
                      bboxH: 0,
                      ageMs: 0,
                    },
                  });
                }
                if (pingId === 0 || now % BALANCE.network.pingIntervalMs < 500) {
                  pingId += 1;
                  send({ t: "PING", id: pingId, clientTs: now });
                }
              },
            });
          } else if (msg.t === "LOBBY_STATE" && idx === 0 && !hostStarted) {
            if (
              msg.players.length === options.players &&
              msg.players.every((p) => p.ready && p.rulesAck)
            ) {
              hostStarted = true;
              console.log(`[bots] All ${options.players} bots ready & acked — starting match`);
              send({ t: "START_MATCH" });
            }
          } else if (msg.t === "PHASE" && idx === 0 && msg.phase !== lastPhase) {
            lastPhase = msg.phase;
            console.log(`[bots] Phase -> ${msg.phase}`);
          } else if (msg.t === "STATE") {
            posRateMs = msg.posRateMs;
          } else if (msg.t === "REVEAL" && idx === 0) {
            console.log(`[bots] Reveal received (${msg.circles.length} circles)`);
          }
        });
      });
    }),
  );

  const endAt = Date.now() + options.durationSec * 1000;
  await new Promise<void>((resolve) => {
    const interval = setInterval(() => {
      const now = Date.now();
      for (const client of clients) {
        client.tick(now);
      }
      if (now >= endAt) {
        clearInterval(interval);
        resolve();
      }
    }, 500);
  });

  for (const client of clients) {
    client.ws.close(1000, "Simulation finished");
  }
  console.log(`[bots] Simulation finished for room ${roomCode}`);
}

const isMain = process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/^.*\//, ""));
if (isMain) {
  const opts = parseBotCliArgs(process.argv.slice(2));
  runBotSimulation(opts).catch((err) => {
    console.error("[bots] Fatal error:", err);
    process.exitCode = 1;
  });
}
