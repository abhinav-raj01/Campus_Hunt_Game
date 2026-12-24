import { signal } from "@preact/signals";
import { unlockAudio } from "../audio";
import { acquireCamera } from "../camera";
import { askMotionPermission, enterFullscreenLandscape } from "../sensors";

const problem = signal("");
const busy = signal(false);
const name = signal(localStorage.getItem("callsign") ?? "");

export function StartGate({ onStart }: { onStart: (demo: boolean, name: string) => void }) {
  const go = async (demo: boolean) => {
    busy.value = true;
    problem.value = "";
    const callsign = name.value.trim() || "Player";
    localStorage.setItem("callsign", callsign);
    unlockAudio();
    void enterFullscreenLandscape(); // must run on the first tap (a fresh user gesture): hides the address bar
    if (demo) {
      onStart(true, callsign);
      return;
    }
    await askMotionPermission(); // iPhone needs this inside the tap too
    if (!(await acquireCamera())) {
      busy.value = false;
      problem.value = "Camera is blocked. Allow camera access for this site, or try the demo.";
      return;
    }
    onStart(false, callsign);
  };
  const insecure = !window.isSecureContext;
  const iphone = /iPhone|iPad/.test(navigator.userAgent); // Safari has no fullscreen API
  return (
    <main class="gate">
      <section class="gate-card">
        <h1>Campus Hunt</h1>
        <p class="muted">Aim with your camera. Tag them before they tag you.</p>
        <label for="cs">Callsign</label>
        <input
          id="cs"
          value={name.value}
          maxLength={14}
          placeholder="Player"
          onInput={(e) => (name.value = (e.target as HTMLInputElement).value)}
        />
        {iphone && (
          <p class="warn">
            iPhone tip: tap Share, then "Add to Home Screen", and open the game from the icon for full
            screen.
          </p>
        )}
        {insecure && (
          <p class="warn">
            This page is not on HTTPS, so the camera and GPS will be blocked. Use the tunnel or
            deployed link.
          </p>
        )}
        {problem.value && <p class="warn">{problem.value}</p>}
        <button class="primary" disabled={busy.value} onClick={() => go(false)}>
          Start match
        </button>
        <button class="ghost" disabled={busy.value} onClick={() => go(true)}>
          Try demo without camera
        </button>
        <a class="tiny muted" href="?echo">
          Server echo test
        </a>
        <p class="tiny muted">
          Needs camera, location and motion. No video ever leaves your phone.
        </p>
      </section>
    </main>
  );
}
