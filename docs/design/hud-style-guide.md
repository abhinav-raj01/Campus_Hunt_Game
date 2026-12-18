# HUD style guide v1.0 (Account A)
Source of truth for look and layout. Numbers: `design-tokens.json`. Code sketches: `reskin/reference-components.tsx`, `reskin/hud-theme.css`. Assets: `assets/`.

## Look
FUI / cybernetic: thin neon outlines, hexagons, tick marks, squared numerals (Orbitron), condensed labels (Rajdhani). Dark navy scene, cyan = you and teammates, magenta = enemy, lock, FIRE, low health. Flat line art, drawn once; no blur, no animated shadows, no filters.

## Layout (landscape 844 x 390 stage, scale to fit)
Top-left squad hexes with tiny HP bars | top-centre timer, reveal countdown, kills | top-right radar (118 px) with a one-line kill feed under it | left-middle weapon swap (one button) | bottom-left Scope (86) and Medic (54) | bottom-centre health bar | bottom-right Reload (46) and FIRE (104) | centre reticle with the held rifle rising from the bottom edge behind the controls. No distance-travelled stat.

## Reticle states (rules R-H3)
idle: thin white reticle, FIRE dim. spotted: faint magenta brackets. locked: bright magenta brackets, BODY LOCK or HEAD LOCK + distance, FIRE glows and pulses. teammate: cyan brackets + name, FIRE dim, item pass enabled. FIRE is never disabled; no lock = a miss (ammo spent).

## On every shot (R-H4)
Muzzle flash ~140 ms above the front sight, rifle recoil ~160 ms (6-7 px), shot sound (synthetic only, R-S4). On hit: white hit marker and damage number in magenta; on kill: red marker. Damage taken: red edge vignette, arrow to the shooter, vibration on Android / sound + flash on iPhone.

## Health
Ring badge (number) + slanted striped bar; below 35% the bar and ring turn magenta.

## Weapon swap
Tap = SWAP_WEAPON. Shows the current weapon, two slot dashes (slot 1 or 2 lit) and mag/reserve. Visual height 38 px, hit area 48 px.

## Performance rules
Transform and opacity only; at most three ambient animations (radar sweep, FIRE ring, FIRE pulse while locked); everything off under prefers-reduced-motion; keep DOM small; render the stage once and scale it with a single transform.

## Still to design (Account A, next)
Lobby, briefing + rules-card acknowledgement, full-screen map, restricted-zone warning, pause overlay, death/spectate, results, sidearm view.
