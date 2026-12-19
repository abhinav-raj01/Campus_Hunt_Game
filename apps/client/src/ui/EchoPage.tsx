import { signal } from "@preact/signals";
import { useEffect, useRef } from "preact/hooks";
import { ECHO_ROOM_CODE, PROTOCOL_VERSION } from "@campus/shared";
import { API_BASE, roomWsUrl } from "../config";
import { WsTransport, type ConnState } from "../game/net";

/** Week-0 dev page (issue #11): proves the handshake, keepalive and echo against the Worker in ECHO00 mode. */
const state = signal<ConnState>("idle");
const detail = signal("");
const you = signal("");
const rtt = signal<number | null>(null);
const offset = signal<number | null>(null);
const log = signal<string[]>([]);
const text = signal("hello from the phone");
const add = (s: string) =>
  (log.value = [`${new Date().toLocaleTimeString()}  ${s}`, ...log.value].slice(0, 40));

export function EchoPage() {
  const t = useRef<WsTransport | null>(null);
  useEffect(() => {
    const tr = new WsTransport(roomWsUrl(ECHO_ROOM_CODE), ECHO_ROOM_CODE, "Echo-D", {
      onState: (s, d) => {
        state.value = s;
        detail.value = d ?? "";
        add(`state: ${s}${d ? ` (${d})` : ""}`);
      },
      onJoin: (m) => {
        you.value = `${m.you.name}${m.you.isHost ? " (host)" : ""} in ${m.roomCode}`;
        add(`JOIN_OK pv=${m.pv}`);
      },
      onError: (m) => add(`ERROR ${m.code}: ${m.msg}`),
      onPong: (r, o) => {
        rtt.value = r;
        offset.value = Math.round(o);
      },
      onEcho: (d, ts) => add(`ECHO back: "${d}" (serverTs ${ts})`),
      onRaw: (dir, s) => add(`${dir === "out" ? "->" : "<-"} ${s.slice(0, 90)}`),
    });
    t.current = tr;
    tr.start();
    return () => tr.stop();
  }, []);
  return (
    <main class="echo">
      <h1>Server echo test</h1>
      <p class="muted">
        Room {ECHO_ROOM_CODE} · protocol pv={PROTOCOL_VERSION} · API {API_BASE}
      </p>
      <div class="echo-row">
        <b>{state.value}</b>
        <span class="muted">{detail.value}</span>
        <span>{you.value}</span>
        <span>RTT {rtt.value ?? "-"} ms</span>
        <span>clock offset {offset.value ?? "-"} ms</span>
      </div>
      <div class="echo-row">
        <input
          value={text.value}
          maxLength={200}
          onInput={(e) => (text.value = (e.target as HTMLInputElement).value)}
          aria-label="Message"
        />
        <button class="primary" onClick={() => t.current?.send({ t: "ECHO", data: text.value })}>
          Send ECHO
        </button>
      </div>
      <pre class="echo-log" aria-live="polite">
        {log.value.join("\n")}
      </pre>
      <a href="./" class="muted">
        Back to the game
      </a>
    </main>
  );
}
