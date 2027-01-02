import { effect } from "@preact/signals";
import { useEffect, useRef } from "preact/hooks";
import { flashN, scopeT, scoped, weaponReload } from "../game/state";
import { createWeaponView } from "./weapon/weapon-view";

/** Full-screen animated first-person weapon layer (above camera video, below HUD). */
export function WeaponViewLayer() {
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const debug =
      typeof location !== "undefined" && /(?:^|[?&])debug=1(?:&|$)/.test(location.search);

    const wv = createWeaponView(el, {
      base: `${import.meta.env.BASE_URL}weapon/`,
      debug,
      onScope: (t) => {
        scopeT.value = t;
      },
      onReloaded: () => {},
    });

    let seenShot = flashN.peek();
    let seenReloadId = 0;

    const stopShot = effect(() => {
      const n = flashN.value;
      if (n > seenShot) {
        seenShot = n;
        wv.fire();
      }
    });

    const stopScope = effect(() => {
      wv.setScoped(scoped.value);
    });

    const stopReload = effect(() => {
      const r = weaponReload.value;
      if (!r) {
        wv.cancelReload();
        return;
      }
      if (r.id === seenReloadId) return;
      seenReloadId = r.id;
      wv.reload(r.ms);
    });

    let orientTimer = 0;
    const onResize = () => wv.layout();
    const onOrient = () => {
      clearTimeout(orientTimer);
      orientTimer = window.setTimeout(() => wv.layout(), 200);
    };
    window.addEventListener("resize", onResize);
    window.addEventListener("orientationchange", onOrient);
    window.visualViewport?.addEventListener("resize", onResize);

    return () => {
      clearTimeout(orientTimer);
      window.removeEventListener("resize", onResize);
      window.removeEventListener("orientationchange", onOrient);
      window.visualViewport?.removeEventListener("resize", onResize);
      stopShot();
      stopScope();
      stopReload();
      wv.destroy();
    };
  }, []);

  return <div class="weapon-layer" ref={root} aria-hidden="true" />;
}
