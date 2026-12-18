# CHANGE-001 (CONTRACT-CHANGE) - weapon swap, manual aim, AI-offline fallback
Raised by Account A. Affects: `03-protocol.md` and `packages/shared` (Account C), `apps/client` (Account D). Rules reference: `01-game-rules.md` v0.2 (R-40, R-40a, R-46, R-46a, R-46b, R-47). Status: PROPOSED, Account C please implement and bump `03-protocol.md` to v0.2.

## 1. New client message: SWAP_WEAPON
`{"t":"SWAP_WEAPON","seq":415,"ts":1766000123999}`
Server: cycles the active slot (1 rifle <-> 2 sidearm), blocks FIRE for `weaponSwap.swapMs` (400 ms), cancels an unfinished reload when `weaponSwap.cancelsReload`, replies in the next STATE. Rejected while dead or PAUSED.

## 2. STATE additions (server -> client, about 1 Hz)
`"weapon":{"slot":1,"id":"rifle","mag":12,"reserve":36,"reloading":false,"swapUntil":0}` plus the other slot as `"other":{"id":"sidearm","mag":8,"reserve":16}` so the swap button can show "next weapon".

## 3. FIRE claim additions
`claim.ai` optional: `"online"` (default) or `"offline"`. When `"offline"`, `hasTarget`/`conf`/`bboxH` may be absent; server applies rule R-47 if `fallback.enabled`.
Example: `{"t":"FIRE","seq":416,"ts":..,"pos":{..},"heading":142.3,"claim":{"v":1,"ai":"offline","hasTarget":false,"ageMs":0}}`

## 4. HIT_RESULT additions
`"mode":"ai"` or `"manual"`; `"outcome":"hit|miss|rejected"` unchanged; `reason` required when rejected. A shot that passes preconditions but has no valid claim is `miss` (ammo spent), not `rejected`.

## 5. Lobby setting
`config.allowManualAim` (boolean, default true) maps to `fallback.enabled` and can be changed only by the host in LOBBY.

## 6. balance.json v0.2 schema change (breaking for the loader)
Removed: `roles.*.weapon`, `weapons.blaster_rifle`, `weapons.blaster_rifle_dm`. Added: `roles.loadout`, `roles.*.reserveAmmo{rifle,sidearm}`, `weapons.rifle`, `weapons.sidearm`, `weaponSwap`, `fireRules`, `fallback`. Update the Zod schema and tests.

## 7. Acceptance
Zod schemas and types exported from `@campus/shared`; Vitest covers SWAP_WEAPON, FIRE with no claim (miss, ammo spent), FIRE with `claim.ai:"offline"` (manual resolution); Account D can import the new types.
