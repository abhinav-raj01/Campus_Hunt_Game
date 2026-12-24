import { gps, gpsAt, heading, headingOffset, origin, speed, traveled } from "./game/state";
import { haversine } from "./game/geo";
import type { Fix } from "./game/types";

// ---------- compass ----------
let smooth = 0,
  have = false;
function setHeading(h: number) {
  if (!have) {
    smooth = h;
    have = true;
  } else smooth = (smooth + (((h - smooth + 540) % 360) - 180) * 0.25 + 360) % 360; // circular low-pass
  heading.value = (smooth + headingOffset.value + 360) % 360;
}

/** Compass heading of the BACK camera from device orientation angles (W3C formula). */
function cameraHeading(alpha: number, beta: number, gamma: number) {
  const r = Math.PI / 180,
    a = alpha * r,
    b = beta * r,
    g = gamma * r;
  const vx = -Math.cos(a) * Math.sin(g) - Math.sin(a) * Math.sin(b) * Math.cos(g);
  const vy = -Math.sin(a) * Math.sin(g) + Math.cos(a) * Math.sin(b) * Math.cos(g);
  return ((Math.atan2(vx, vy) * 180) / Math.PI + 360) % 360;
}

/** iPhone only: must be called from a tap. Returns false if the player says no. */
export async function askMotionPermission(): Promise<boolean> {
  const D = (
    window as unknown as { DeviceOrientationEvent?: { requestPermission?: () => Promise<string> } }
  ).DeviceOrientationEvent;
  if (D && typeof D.requestPermission === "function") {
    try {
      return (await D.requestPermission()) === "granted";
    } catch {
      return false;
    }
  }
  return true;
}

export async function enterFullscreenLandscape() {
  try {
    if (!document.fullscreenElement)
      await document.documentElement.requestFullscreen?.({ navigationUI: "hide" });
  } catch {
    /* not allowed on iPhone */
  }
  try {
    await (screen.orientation as unknown as { lock?: (o: string) => Promise<void> }).lock?.(
      "landscape",
    );
  } catch {
    /* needs fullscreen/PWA */
  }
}

export function startSensors(): () => void {
  const cleanups: Array<() => void> = [];

  // GPS: drop poor fixes, accumulate distance travelled, estimate speed
  let last: Fix | null = null,
    lastTs = 0,
    first = true;
  let sm: Fix | null = null,
    P = 0; // smoothed fix and its variance (1-D Kalman style, weighted by accuracy)
  const id = navigator.geolocation?.watchPosition(
    (p) => {
      const f: Fix = { lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy };
      if (f.acc > 40) return;
      if (first) {
        origin.value = { lat: f.lat, lng: f.lng };
        first = false;
      }
      if (last) {
        const d = haversine(last, f),
          dt = Math.max(0.5, (p.timestamp - lastTs) / 1000);
        if (d > Math.max(3, f.acc * 0.3) && d < 60) traveled.value += d;
        speed.value = p.coords.speed ?? Math.min(15, d / dt);
      }
      const dtS = lastTs ? Math.max(0.1, (p.timestamp - lastTs) / 1000) : 1;
      if (!sm) {
        sm = { ...f };
        P = f.acc ** 2;
      } else {
        P += (Math.max(speed.value, 1) * dtS) ** 2; // we may have moved since the last fix
        const k = P / (P + f.acc ** 2);
        sm = { lat: sm.lat + k * (f.lat - sm.lat), lng: sm.lng + k * (f.lng - sm.lng), acc: 0 };
        P = (1 - k) * P;
      }
      sm.acc = Math.max(3, Math.min(f.acc, Math.sqrt(P)));
      last = f;
      lastTs = p.timestamp;
      gps.value = { ...sm };
      gpsAt.value = Date.now();
    },
    () => {
      /* GPS denied: the map and travel stay empty */
    },
    { enableHighAccuracy: true, maximumAge: 1000, timeout: 15000 },
  );
  if (id !== undefined) cleanups.push(() => navigator.geolocation.clearWatch(id));

  // Compass
  const onAbs = (e: DeviceOrientationEvent) => {
    if (e.alpha == null || e.beta == null || e.gamma == null) return;
    setHeading(cameraHeading(e.alpha, e.beta, e.gamma));
  };
  const onAny = (e: DeviceOrientationEvent) => {
    const w = (e as unknown as { webkitCompassHeading?: number }).webkitCompassHeading;
    if (typeof w === "number")
      setHeading(w); // iPhone
    else if (e.absolute) onAbs(e);
  };
  if ("ondeviceorientationabsolute" in (window as object)) {
    window.addEventListener("deviceorientationabsolute", onAbs as EventListener);
    cleanups.push(() =>
      window.removeEventListener("deviceorientationabsolute", onAbs as EventListener),
    );
  } else {
    window.addEventListener("deviceorientation", onAny);
    cleanups.push(() => window.removeEventListener("deviceorientation", onAny));
  }

  // Keep the screen awake during a match
  let lock: WakeLockSentinel | null = null;
  const wake = async () => {
    try {
      lock = (await navigator.wakeLock?.request("screen")) ?? null;
    } catch {
      /* ignore */
    }
  };
  const onVis = () => {
    if (document.visibilityState === "visible") void wake();
  };
  void wake();
  document.addEventListener("visibilitychange", onVis);
  cleanups.push(() => {
    document.removeEventListener("visibilitychange", onVis);
    void lock?.release();
  });

  return () => cleanups.forEach((f) => f());
}

/** Desk testing: fake slow compass sweep, no GPS. */
export function startDemoSensors(): () => void {
  const t0 = performance.now();
  const id = window.setInterval(
    () => setHeading((Math.sin((performance.now() - t0) / 5000) * 70 + 360) % 360),
    50,
  );
  return () => clearInterval(id);
}

/**
 * Keeps the game full-screen and landscape: when the player leaves fullscreen (swipe, back gesture) the next tap
 * puts it back, because browsers only allow fullscreen from a user gesture. No-op where unsupported (iPhone Safari).
 */
export function keepFullscreen(): () => void {
  const again = () => {
    if (!document.fullscreenElement) void enterFullscreenLandscape();
  };
  document.addEventListener("pointerdown", again, { passive: true });
  return () => document.removeEventListener("pointerdown", again);
}
