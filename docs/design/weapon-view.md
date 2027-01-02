# Weapon view v1.1 (Account A -> Account D)
Replaces v1.0. Reference implementation: `docs/design/reskin/weapon-view.js` (framework-free, about 11 KB, tested against a fake DOM) and the playable demo `rifle-demo.html` (same code). Copy the module to `apps/client/src/ui/weapon/weapon-view.ts` (add types), and the assets in `docs/design/assets/weapon/` to `apps/client/public/weapon/`.

## What changed since v1.0 (owner feedback)
1. **Aim alignment:** the gun is placed so the barrel axis (muzzle tip (866,832), 206 degrees on the 2688x1512 art canvas) points at the screen-centre crosshair at any screen size. No fixed offsets; the module computes them.
2. **Muzzle flash at the barrel tip**, aimed along the barrel: four procedural orange/yellow/red sprites (random rays, hot white core), warm glow, 4 sparks, smoke every third shot. Scope view uses a smaller flash at the sight centre.
3. **Smooth scope transition** (260 ms, eased): the hip gun slides toward the centre while the sight view rises into place around the baked reticle; zoom follows through `onScope(t)`.
4. **Alive:** idle sway, continuous recoil kick (time constant 60 ms) that builds up during auto fire, blended reload frames (20 frames cross-faded, about 60 fps feel).

## API
```
const wv = createWeaponView(rootEl, { base:'/weapon/', onScope:t=>{/* t 0..1: scale the camera video 1 + 1.2*t, fade the HUD reticle */}, onReloaded:()=>{} });
wv.fire()            // once per shot (flash, sparks, recoil); sound and haptics stay in the game
wv.setScoped(bool)   // Scope button
wv.reload(ms)        // 2600 ms for the rifle; use the server's reloadEndsAt: ms = reloadEndsAt - serverNow
wv.layout()          // call on resize / orientation change
wv.debug(true)       // aim guide: orange dashed barrel line and a circle at the muzzle; the line must pass through the crosshair
```
## Rules for integration
- Put the view's root as a full-screen layer under the HUD (`pointer-events:none`), above the camera video. Remove the old SVG gun and CSS flash from `apps/client`.
- FIRE hold loop, ammo, reload timing and hit results stay in game state (server authoritative); the module is visual only.
- Transform and opacity only; respects reduced motion (no sparks/smoke/sway).
- Test: hold FIRE for 5 seconds on a mid-range phone: steady 8 shots per second, no frame drops; barrel points at the crosshair in both 16:9 and 20:9; scope in/out is continuous with no pop.
- Known limits: the reload clip's first and last pose differ slightly from the hip still (hidden by a 110 ms cross-fade); no sidearm art yet (regenerate with the same style; a prompt can be supplied).
