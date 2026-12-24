import { useEffect, useRef } from "preact/hooks";
import { WEAPONS } from "../game/balance";
import {
  aimedTeammate,
  demo,
  detStatus,
  fire,
  gps,
  gun,
  hasGpsFix,
  healing,
  kits,
  lock,
  passMedkit,
  reload,
  safetyBlocked,
  scoped,
  slot,
  startReload,
  swapWeapon,
  toggleScope,
  useMedkit,
} from "../game/state";
import { Anchor, Icons, RingButton, WeaponSwap } from "./hud/parts";

const gpsNote = () =>
  import.meta.env.DEV && demo.value
    ? ""
    : !gps.value
      ? "Waiting for GPS"
      : !hasGpsFix()
        ? "GPS stale"
        : "";

/** FIRE (104 px container, 84 px button). Never disabled (R-46a); it only looks dim until there is a lock. Hold repeats at the weapon's interval. */
function FireButton() {
  const timer = useRef(0);
  const stop = () => {
    clearInterval(timer.current);
    timer.current = 0;
  };
  const down = (e: PointerEvent) => {
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    fire();
    stop();
    timer.current = window.setInterval(fire, WEAPONS[gun.value.id].intervalMs);
  };
  useEffect(() => stop, []);
  const L = lock.value,
    g = gun.value;
  const locked = L.locked && !aimedTeammate();
  const note = safetyBlocked.value
    ? "Stop to aim"
    : gpsNote() || g.mag <= 0
      ? "Reload"
      : reload.value
        ? "Reloading"
        : detStatus.value === "error"
          ? ""
          : "";
  return (
    <div class="fire-wrap" style="left:0;top:0;width:104px;height:104px">
      <svg
        class="ring-spin"
        width="104"
        height="104"
        viewBox="-52 -52 104 104"
        aria-hidden="true"
        style="left:0;top:0"
      >
        <circle r="49" fill="none" stroke="#FF3D81" stroke-opacity=".55" stroke-dasharray="2 7" />
      </svg>
      {locked && <i class="fire-pulse" aria-hidden="true" />}
      <button
        type="button"
        class={`fire ${locked ? "locked" : ""}`}
        aria-label="Fire"
        onPointerDown={down}
        onPointerUp={stop}
        onPointerCancel={stop}
        onContextMenu={(e) => e.preventDefault()}
      >
        <svg width="84" height="84" viewBox="-42 -42 84 84" aria-hidden="true" style="left:0;top:0">
          <polygon
            points="0,-38 33,-19 33,19 0,38 -33,19 -33,-19"
            fill="none"
            stroke="#FFB3CF"
            stroke-opacity=".7"
            stroke-width="1.5"
          />
          <path
            d="M-5 14V-8L0-16L5-8V14Z M-6 17H6"
            fill="none"
            stroke="#fff"
            stroke-width="2"
            stroke-linejoin="round"
          />
        </svg>
        <span class="o fire-t">FIRE</span>
      </button>
      {note && <span class="mi fire-note">{note}</span>}
    </div>
  );
}

function ReloadButton() {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      const r = reload.value;
      ref.current?.style.setProperty(
        "--p",
        r ? String(Math.min(1, 1 - (r.until - Date.now()) / r.total)) : "0",
      );
      raf = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(raf);
  }, []);
  const need = gun.value.mag === 0 && !reload.value;
  return (
    <span ref={ref} class={need ? "need" : ""} style="display:contents">
      <RingButton
        size={46}
        aria="Reload"
        active={!!reload.value}
        handlers={{
          onPointerDown: (e) => {
            e.preventDefault();
            startReload();
          },
        }}
      >
        {Icons.reload}
      </RingButton>
    </span>
  );
}

/** Medic: tap = use a health kit, swipe up while aiming at a teammate = send one (manual list if unsure). */
function MedicButton() {
  const start = useRef<{ y: number; swiped: boolean } | null>(null);
  const handlers = {
    onPointerDown: (e: PointerEvent) => {
      e.preventDefault();
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      start.current = { y: e.clientY, swiped: false };
    },
    onPointerMove: (e: PointerEvent) => {
      const s = start.current;
      if (s && !s.swiped && s.y - e.clientY > 44) {
        s.swiped = true;
        passMedkit();
      }
    },
    onPointerUp: (e: PointerEvent) => {
      const s = start.current;
      start.current = null;
      if (s && !s.swiped && Math.abs(s.y - e.clientY) < 12) useMedkit();
    },
    onPointerCancel: () => (start.current = null),
  };
  return (
    <RingButton
      size={54}
      label="MEDIC"
      aria={`Medic, ${kits.value} medkits. Tap to heal, swipe up to pass.`}
      active={healing.value}
      badge={kits.value}
      handlers={handlers}
    >
      {Icons.medic}
    </RingButton>
  );
}

export function Controls() {
  const g = gun.value;
  return (
    <>
      <Anchor h="l" x={27} y={277} w={86} hgt={86}>
        <RingButton
          size={86}
          label="SCOPE"
          aria="Scope"
          active={scoped.value}
          handlers={{
            onPointerDown: (e) => {
              e.preventDefault();
              toggleScope();
            },
          }}
        >
          {Icons.scope}
        </RingButton>
      </Anchor>
      <Anchor h="l" x={18} y={176} w={140} hgt={38}>
        <WeaponSwap
          name={WEAPONS[g.id].name}
          mag={g.mag}
          reserve={g.reserve}
          slot={(slot.value + 1) as 1 | 2}
          onSwap={swapWeapon}
        />
      </Anchor>
      <Anchor h="l" x={139} y={318} w={54} hgt={54}>
        <MedicButton />
      </Anchor>
      <Anchor h="r" x={54} y={176} w={46} hgt={46}>
        <ReloadButton />
      </Anchor>
      <Anchor h="r" x={50} y={244} w={104} hgt={104}>
        <FireButton />
      </Anchor>
    </>
  );
}
