import {
  damage,
  eliminated,
  flashN,
  hitMarker,
  hp,
  picker,
  respawn,
  team,
  toast,
  heading,
  passTo,
  mateDistance,
  demo,
  detStatus,
  safetyBlocked,
} from "../game/state";
import { fmtDist } from "../game/geo";

/** Everything drawn over the camera that is not a button. */
export function Overlays() {
  const d = damage.value,
    h = hitMarker.value,
    t = toast.value;
  const arrow = d ? (d.bearing - heading.value + 360) % 360 : 0;
  return (
    <div class="overlays" aria-live="polite">
      {flashN.value > 0 && <div class="flash" key={flashN.value} />}
      {d && <div class="vignette" key={`v${d.id}`} />}
      {d && (
        <div class="dmg-arrow" key={`a${d.id}`} style={{ "--a": `${arrow}deg` }}>
          <svg viewBox="0 0 40 40" aria-hidden="true">
            <path d="M20 2 L36 30 L20 22 L4 30 Z" fill="#FF5A4D" stroke="#fff" stroke-width="2.5" />
          </svg>
          <span>
            {d.from} -{d.dmg}
          </span>
        </div>
      )}
      {h && (
        <div class={`hitmark ${h.kill ? "kill" : ""}`} key={`h${h.id}`}>
          <i />
          <b>{h.kill ? "Tagged out" : `-${h.dmg}${h.head ? " head" : ""}`}</b>
        </div>
      )}
      {t && (
        <div class="toast" key={t.id}>
          {t.text}
        </div>
      )}
      {detStatus.value === "error" && <div class="chip warn-chip">AI OFFLINE - manual aim</div>}
      {demo.value && <div class="chip">Demo: fake target, fake teammates</div>}
      {safetyBlocked.value && <div class="chip warn-chip">Moving too fast. Stop to aim.</div>}

      {picker.value && (
        <div class="sheet" role="dialog" aria-label="Send a medkit">
          <b>Send a medkit to</b>
          {team.value.map((m) => (
            <button key={m.id} onClick={() => passTo(m)}>
              {m.name}
              <span class="muted"> {fmtDist(mateDistance(m))}</span>
            </button>
          ))}
          <button class="ghost" onClick={() => (picker.value = false)}>
            Cancel
          </button>
        </div>
      )}
      {hp.value <= 0 && (
        <div class="dead" role="alertdialog" aria-label="Eliminated">
          <h2>Eliminated</h2>
          <p class="muted">
            {eliminated.value?.reason === "OUT_OF_BOUNDS"
              ? "You left the play area."
              : eliminated.value?.killerName
                ? `Tagged by ${eliminated.value.killerName}.`
                : "You are out."}{" "}
            You are now a spectator.
          </p>
          {demo.value && (
            <button class="primary" onClick={respawn}>
              Respawn (demo)
            </button>
          )}
        </div>
      )}
    </div>
  );
}
