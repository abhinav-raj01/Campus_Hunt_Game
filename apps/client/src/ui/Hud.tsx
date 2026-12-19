import { signal } from "@preact/signals";
import { useEffect, useRef } from "preact/hooks";
import gunUrl from "../assets/gun-rifle.svg";
import { PLAYER, REVEAL } from "../game/balance";
import {
  aimedTeammate,
  flashN,
  gun,
  hp,
  kills,
  lastFeed,
  lock,
  phaseInfo,
  revealBase,
  spotted,
  team,
} from "../game/state";
import { Controls } from "./Controls";
import { MiniMap } from "./MiniMap";
import { Frame, HealthBar, Reticle, Squad, type ReticleState } from "./hud/parts";
import "./hud/hud-theme.css";

const tick = signal(0); // re-render twice a second for the clocks
const mmss = (ms: number) => {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
};

/**
 * Account A's HUD (design-tokens.json): a fixed 844 x 390 stage fitted to the screen with ONE transform.
 * Its centre is the centre of the camera, so the reticle and the lock test line up.
 */
export function Hud() {
  const wrap = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const w = wrap.current!,
      s = stage.current!;
    const fit = () => {
      const r = w.getBoundingClientRect(),
        k = Math.min(r.width / 844, r.height / 390);
      s.style.transform = `translate(${(r.width - 844 * k) / 2}px, ${(r.height - 390 * k) / 2}px) scale(${k})`;
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(w);
    const id = window.setInterval(() => tick.value++, 500);
    return () => {
      ro.disconnect();
      clearInterval(id);
    };
  }, []);

  // ~160 ms recoil + muzzle flash on every shot (R-H4): toggle the "go" class on the stage
  const shots = flashN.value;
  useEffect(() => {
    const s = stage.current;
    if (!s || !shots) return;
    s.classList.remove("go");
    void s.offsetWidth;
    s.classList.add("go");
    const t = window.setTimeout(() => s.classList.remove("go"), 170);
    return () => clearTimeout(t);
  }, [shots]);

  void tick.value;
  const now = Date.now(),
    L = lock.value,
    mate = aimedTeammate();
  const rState: ReticleState = L.locked
    ? mate
      ? "teammate"
      : "locked"
    : spotted.value
      ? "spotted"
      : "idle";
  const label = mate ? mate.name.toUpperCase() : L.head ? "HEAD LOCK" : "BODY LOCK";
  const ph = phaseInfo.value;
  const everyMs = REVEAL.everySec * 1000;
  const revealIn =
    ph && (ph.phase === "HUNT" || ph.phase === "OVERTIME") && revealBase.value
      ? everyMs - ((now - revealBase.value) % everyMs)
      : null;
  const feed = lastFeed.value && now - lastFeed.value.at < 8000 ? lastFeed.value.text : "";
  const me = (localStorage.getItem("callsign") || "You").charAt(0).toUpperCase();
  const squad = [
    { ch: me, hp: hp.value / PLAYER.maxHp },
    ...team.value
      .slice(0, 3)
      .map((m) => ({ ch: m.name.charAt(0).toUpperCase(), hp: m.alive ? m.hp / PLAYER.maxHp : 0 })),
  ];
  const sidearm = gun.value.id === "sidearm";

  return (
    <div class="hud">
      <div class="hud-fit" ref={wrap}>
        <div class="hud-stage" ref={stage}>
          <div class="hud-vignette" />
          {/* held weapon, behind the controls. Sidearm art is TODO (Account A): the rifle is shown smaller. */}
          <div
            class="gun-pos"
            style={`left:272px;top:252px;width:300px;height:150px;transform:${sidearm ? "translateY(26px) scale(.72)" : "none"}`}
            aria-hidden="true"
          >
            <img class="rc" src={gunUrl} width="300" height="150" alt="" />
            <svg
              class="fl"
              width="60"
              height="60"
              viewBox="-30 -30 60 60"
              style="left:120px;top:-26px"
            >
              <path d="M0-28L5-6L28 0L5 6L0 28L-5 6L-28 0L-5-6Z" fill="#FFE9A8" />
              <circle r="6" fill="#fff" />
            </svg>
          </div>
          <Reticle state={rState} label={label} dist={L.locked ? L.distM : null} />

          <Squad members={squad} />
          <div class="hud-a" style="left:304px;top:14px;width:236px;height:36px">
            <Frame w={236} hgt={36} c={9} />
            <span class="mi" style="left:14px;top:5px">
              {ph?.phase ?? "Time"}
            </span>
            <b class="o" style="left:14px;top:15px;font-size:15px">
              {ph?.endsAt ? mmss(ph.endsAt - now) : "--:--"}
            </b>
            <span class="mi" style="left:96px;top:5px">
              Reveal
            </span>
            <b class="o" style="left:96px;top:15px;font-size:15px;color:#FF7BA8">
              {revealIn != null ? mmss(revealIn) : "--:--"}
            </b>
            <span class="mi" style="left:176px;top:5px">
              Kills
            </span>
            <b class="o" style="left:176px;top:15px;font-size:15px">
              {kills.value}
            </b>
          </div>

          <MiniMap />
          <svg
            class="ring-spin"
            width="118"
            height="118"
            viewBox="-59 -59 118 118"
            style="left:708px;top:12px"
            aria-hidden="true"
          >
            <circle
              r="57"
              fill="none"
              stroke="#38D6FF"
              stroke-opacity=".6"
              stroke-dasharray="1.5 5"
            />
          </svg>
          <svg
            class="sweep"
            width="118"
            height="118"
            viewBox="-59 -59 118 118"
            style="left:708px;top:12px"
            aria-hidden="true"
          >
            <path d="M0 0L0-56A56 56 0 0 1 28-48Z" fill="#38D6FF" fill-opacity=".14" />
          </svg>
          <div class="hud-a feed" style="left:590px;top:136px;width:236px" aria-live="polite">
            {feed}
          </div>

          <HealthBar hp={hp.value} />
          <Controls />
        </div>
      </div>
    </div>
  );
}
