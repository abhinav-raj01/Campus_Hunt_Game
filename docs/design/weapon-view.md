# Weapon view, scope, reload and auto-fire (Account A -> Account D), v1.0
Assets in `docs/design/assets/weapon/` (copy to `apps/client/public/weapon/`): `rifle-hip.webp` (40 KB), `rifle-ads.webp` (59 KB), `rifle-reload-sheet.webp` (360 KB, 20 frames, 5x4 grid, 640x360 each), `weapon-manifest.json` (canvas, bounding boxes, anchors, placement formulas). Preview: see `weapon_preview.png` from the owner. Total about 460 KB; cache with the service worker. The sidearm has no art yet: show the rifle art for both slots for now.

## Placement (all sizes derive from screen height H and s = H/1512*k)
- Hip view (default): k = 0.9, dx = 0.1667*H, dy = 0.0556*H. Layer under the HUD, above the camera, `pointer-events:none`.
- Scope view: k = 1.5; place the image so its baked reticle (manifest `scope.anchorCanvas`) sits exactly at the screen centre. The sight window is transparent, so the camera shows through it. Hide the HUD reticle while scoped. Zoom the camera by `scope.zoom` (2.2): use the track `zoom` constraint when available, otherwise `transform: scale(2.2)` on the video around the centre. Transition `scope.transitionMs` (160 ms): crossfade hip to scope while moving/scaling the image with transform and opacity only.
- Reload: show the sheet frames as full 16:9 canvases using the hip mapping (see manifest). Hide the hip image while playing; crossfade 100 ms in and out. Frame index = floor(progress * 20) where progress = (now - reloadStart) / reloadMs, driven by the server `reloadEndsAt`. Draw with one canvas element and `drawImage` from the sheet (or a clipped div moved with transform); update only when the frame index changes (about 8 times per second).

## Hold to fire (rifle) / tap to fire (sidearm)
1. `pointerdown` on FIRE: if allowed, fire at once, then repeat every `weapon.fireIntervalMs` while the pointer is held (use `performance.now()` and a self-correcting timeout chain, not a fixed setInterval; never queue missed shots).
2. Stop on `pointerup`, `pointercancel`, `lostpointercapture`, page `blur`/`visibilitychange`, empty magazine, reload, swap, phase end, pause, or the speed lock (2.5 m/s). Use `setPointerCapture` so sliding the finger off the button does not stop firing.
3. Sidearm (`fireMode: "semi"`): one shot per tap; ignore taps that come sooner than the interval.
4. Each shot sends one FIRE with a new `seq`. Empty magazine + reserve > 0: start the reload automatically (the server does too); empty + no reserve: play a dry-click sound.
5. Per shot: restart the muzzle flash (65 ms) at the muzzle anchor in hip view or at the sight centre in scope view, apply recoil (about 5 px at H = 390, 70 ms), play the shot sound from a pool of at least 6 audio voices, vibrate 8 ms on Android. Restart effects with the Web Animations API (`element.animate`) so overlapping shots stay cheap. Transform and opacity only.
6. Keep HP, ammo and hit results server-authoritative: the HUD ammo number comes from STATE, with the local count only predicted between updates.

## Acceptance
Holding FIRE on the rifle fires about 8 shots per second with a steady rhythm and no stutter on a mid-range phone; lifting the finger stops it within one interval; reload animation ends exactly when the server says reload is done; scope view puts the sight reticle on the screen centre on 16:9, 20:9 and notch phones; frame rate stays smooth while firing.
