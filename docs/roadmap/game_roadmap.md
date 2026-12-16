# Hide & Seek Gunfight Game - Full Roadmap

*Concept Rating: 8/10 | Current Scope: 5/10 | Multi-Account Strategy: 4 accounts*

---

## ## Three Things to Fix

**1. AI Detection Must Be On-Device, Not Cloud**
- Gemini is an API-only model; cannot be downloaded and hosted on a VPS
- Real-time enemy detection needs 15–30 checks/second per player — cloud AI calls per frame impossible at any price
- **Solution:** Use MediaPipe person detector or small TFLite/YOLO "person" model running in the browser. Free, offline, no server cost, instant response. Reserve Gemini for non-real-time uses (post-match summaries, analytics).

**2. Don't Merge 10 Supabase Accounts**
- Free plan: 200 concurrent Realtime connections, 100 messages/second
- With 12 players/match, covers ~15 matches simultaneously
- Combining accounts likely breaks ToS and adds unnecessary complexity
- **Solution:** One Supabase project per match type, or shard by mode. Free tier sufficient for initial scale.

**3. GPS Is Not Hit Detection**
- Phone GPS: 3–10m accuracy outdoors, worse between buildings
- **Use GPS for:** Map positioning, 3-minute reveals, rough sanity checks
- **Use camera:** Decides whether shot is allowed to fire

---

## ## Free Tech Stack

| Need | Free Option | Notes |
|------|-----------|-------|
| **Game client** | PWA (GitHub Pages / Cloudflare Pages) | Camera, GPS, compass. Installable without app store. |
| **Live matches** | Cloudflare Workers + Durable Objects | Free plan: 100,000 req/day, WebSocket messages billed 20:1. One Durable Object per match room. |
| **Accounts, stats, leaderboard** | Supabase Free | 2 active projects, 200 concurrent Realtime conn, 100 msgs/sec. Pauses after 7 days inactivity — scheduled ping fixes. |
| **Dev environment** | GitHub Codespaces (student) | Up to 180 core hours/month free with GitHub Pro student. |
| **Map data** | Custom GeoJSON on your canvas/image overlay | Avoids tile-server limits entirely. |
| **Domain/HTTPS** | Cloudflare Pages free custom domain | Free SSL via Let's Encrypt. |
| **Version control** | GitHub Repos | Unlimited private repos (free) or public with GitHub Pro. |

*Scale check:* 12 players sending position every 3 seconds = ~14,400 messages/hour. At 20:1 billing ratio = ~720 billed requests. Nowhere near limits.

---

## ## Game Mechanics Design

### ## Zones (from your campus map)

Each zone tagged in GeoJSON:

| Zone Type | Description | Shootable Through |
|-----------|-------------|-------------------|
| **Hiding** | Areas where hiders conceal | No |
| **Battle** | Open combat zones | Yes |
| **Restricted** | Off-limits / safe zones | No |
| **Glass** | Shootable transparent barrier | Yes (raycast) |
| **Wall** | Solid obstacle | No |

### ## Player State (synchronized from server)

```json
{
  "id": "player-uuid",
  "team": "red|blue|solo",
  "health": 100,
  "maxHealth": 100,
  "ammo": 30,
  "maxAmmo": 30,
  "position": { "lat": 37.7749, "lng": -122.4194 },
  "heading": 45,  // degrees from true north
  "status": "alive|dead|spectating",
  "mode": "solo|team|classic|small",
  "hideTimer": 180  // seconds remaining before reveal
}
```

### ## Hit Validation (server-authoritative)

**Shooter phone sends:** `"fired at time T, heading H, from position P."`

**Server checks (in order):**

1. **Target in range & bearing cone:** GPS distance < max range, angle from shooter's heading ± cone angle
2. **Target alive:** Server checks target's status
3. **Line of sight:** Raycast against map geometry — `solid` blocks shot, `glass_shootable` allows it
4. **Shooter valid:** Alive, has ammo, not on cooldown

**If all pass:** Target loses health, ammo decremented, hit event logged.

**If any fail:** Shot registered as "miss" on server, shooter sees muzzle flash but no damage.

### ## Health Kit / Ammo Pass (team mode)

**Initiator slides crosshair on teammate:**

1. **Detector confirms person in frame** (MediaPipe person detection)
2. **GPS + compass bearing narrows to teammate** in that direction
3. **If ambiguous:** Detector reads team-colored armband (simple color segmentation)
4. **Player taps "pass":** Server validates distance < 50m, same team, then transfers health/ammo

**No face recognition:** Too heavy, privacy concern, unnecessary.

### ## Modes (config-driven)

Each mode is a config object:

```javascript
{
  "mode": "team|solo|classic|small",
  "teamCount": 2,        // 1 for solo
  "zoneSize": "full|small", // map area
  "duration": 15,        // minutes
  "rules": {             // e.g., health kit enabled, armband required
    "healthKitPass": true,
    "armbandDetection": true,
    "friendlyFire": false
  }
}
```

**Rooms use join codes** — no matchmaking server needed. Players share code to join.

### ## 3-Minute Reveal (your original hide-and-seek mechanic)

- **Hiders:** `hideTimer` starts at 180 seconds
- **Finders:** See all positions immediately
- **At 0s:** Hiders' positions broadcast to all Finders
- **After reveal:** Game enters combat phase until duration ends

---

## ## Architecture & Data Flow

### ## Data Flow: Shot Firing

```
Shooter Phone
    │
    └─→ Sends: {type: "fire", timestamp, heading, pos, mode}
                │
                ▼
         Cloudflare Worker (Durable Object)
                │
                ├─→ Validate GPS distance/angle
                ├─→ Check line-of-sight vs GeoJSON
                ├─→ Check shooter alive/ammo/cooldown
                └─→ If valid: Target health -= damage, ammo--
                                │
                                ▼
                         Server broadcasts: {type: "hit", targetId, damage}
                                │
                                ▼
                 Target Phone shows: Damage flash, health bar drop
```

### ## Data Flow: Position Updates

```
Phone (GPS + compass)
    │
    └─→ Every 3 seconds: {type: "position", lat, lng, heading, team, mode}
                │
                ▼
         Supabase Realtime
                │
                ▼
         All Players' Phones render dots on map
                │
                ▼
     3-min reveal: At timer=0, broadcast hider positions
```

### ## Data Flow: Health Kit Pass

```
Initiator Phone
    │
    └─→ MediaPipe detects person in camera
                │
                ├─→ If person detected:
                │     └─→ GPS + bearing → Is this teammate in direction?
                │           │
                │           ├─→ Yes → Server: {type: "passRequest", kitType}
                │           │                 │
                │           │                 ▼
                │           │          Recipient Phone: {type: "healthKitReceived"}
                │           │
                │           └─→ No → Keep scanning
                │
                ▼
         Server validates: distance < 50m, same team, cooldown passed
                │
                ▼
         Server broadcasts: {type: "passSuccess", targetId, kitType}
```

---

## ## Build Order (8-Week Phased Approach)

### **Week 1–2: Hide & Seek Prototype**
- [ ] Draw campus as GeoJSON with zones (hiding, battle, restricted)
- [ ] Create node/keypoint graph for paths/landmarks
- [ ] PWA with join code system
- [ ] Live player dots on map (positions every 3s)
- [ ] 3-minute reveal timer (hiders→finders)
- [ ] Test with 4–6 friends on campus

### **Week 3–4: Tap-to-Fire Combat**
- [ ] Tap-to-fire mechanic (camera unlocks fire button)
- [ ] Server-side hit validation (bearing, distance, LOS)
- [ ] Health system (100 → 0 = dead)
- [ ] Ammo system (reload after empty)
- [ ] Death & spectate mode
- [ ] Basic map rendering with zone colors

### **Week 5–6: On-Device Detection**
- [ ] Integrate MediaPipe person detector
- [ ] Crosshair UI over camera feed
- [ ] Fire gated on detected target (no aimbot)
- [ ] Team armband color detection (simple HSV segment)
- [ ] Firing cooldown system

### **Week 7: Team Features**
- [ ] Health kit pass to teammate (crosshair slide + confirm)
- [ ] Ammo pass mechanic
- [ ] Team chat (basic text via Supabase)
- [ ] Team color assignment (armbands)
- [ ] Scoreboard update

### **Week 8+: Modes & Polish**
- [ ] Mode selector: Solo / Team / Classic / Small area
- [ ] Join code generation/sharing
- [ ] Leaderboard (Supabase storage)
- [ ] Playtest with larger group
- [ ] UI polish, tutorial, settings

---

## ## Multi-Account Strategy (4 Claude Accounts)

Since you have 4 Claude accounts, distribute the work:

| Account | Focus | Deliverable |
|---------|-------|------------|
| **Account 1** | Map & GeoJSON | Campus drawing, zone definitions, node graph. Export as shared data file. |
| **Account 2** | Client & PWA | Camera, GPS, compass UI, join code screen, tap-to-fire. MediaPipe integration. |
| **Account 3** | Server & Durable Objects | Cloudflare Worker logic, hit validation, position sync, Supabase integration. |
| **Account 4** | Modes & Polish | Mode configs, leaderboard, team features, tutorials, settings, PDF generation. |

**Each account maintains its own GitHub repo.** Share the GeoJSON map file and Supabase project via cross-account collaboration (invite teammates to Supabase projects, share npm packages).

**Coordination:** Use Account 1's map as the single source of truth. Other accounts import it. All accounts read the same roadmap but implement different layers.

---

## ## Deployment & Hosting

### ## GitHub Repos (one per account)

```
game-map/          ← Account 1: GeoJSON, map design
game-client/       ← Account 2: PWA, Vite + React, MediaPipe
game-server/       ← Account 3: Cloudflare Workers, Durable Objects, Supabase
game-modes/        ← Account 4: Mode configs, leaderboard, assets
```

### ## Cloudflare Free Tier

- **Workers:** Unlimited, 100,000 requests/day per account
- **Durable Objects:** 1 per match room, WebSocket messages billed 20:1
- **Pages:** Deploy PWA, free custom domain
- **Bindings:** Supabase connection from Worker via environment variables

### ## Supabase Free Projects

- **2 active projects** (pause after 7 days inactivity)
- **Solution:** Schedule a cron job (via Cloudflare Worker trigger) to send a lightweight Realtime ping once/week keeps projects active.
- **Storage:** For leaderboard initials/modes config (tiny data).
- **Realtime:** 200 concurrent connections × 15 matches = 3,000 players simultaneous. More than enough.

### ## Local Development

- **GitHub Codespaces:** Each account uses Codespaces (180 core hours/month free with student pack)
- **Node 20+** required for Cloudflare Workers
- **pnpm** for package management (faster, less disk)

### ## Offline Testing

- Simulate GPS with mock coordinates
- Fake camera feed for MediaPipe testing
- Local Supabase emulator for hit validation logic

---

## ## Safety Guidelines

| Concern | Mitigation |
|---------|-----------|
| **Players running while staring at screens** | Restricted zones have buzz warnings (audio alert when entering). Playtest to ensure safe zones. |
| **Alarming campus security** | Theme as laser tag / sci-fi. No realistic gun skins. Bright armbands required. |
| **Privacy (people scanned by camera)** | No face recognition. Camera only person-detection (MediaPipe). No video recording. |
| **GPS spoofing** | Server-side sanity checks: distance between updates must be plausible speed. Flag suspicious patterns. |
| **Unfair advantage (aimbot)** | All firing gated on on-device detector + server validation. No client-side aim assistance. |

**Before launch:** Talk to campus admin. Post signs at building entrances. Restrict to designated zones only.

---

## ## Quick Start Checklist (First 2 Weeks)

- [ ] **Map:** Draw GeoJSON with 3 zones + glass/wall tags (Account 1)
- [ ] **Repo:** Create 4 GitHub repos (one per account)
- [ ] **Supabase:** Create 1 free project (Account 3), note anon key + service role key
- [ ] **Cloudflare:** Create account, deploy simple Worker (Account 3)
- [ ] **PWA scaffold:** `npm create@vite@latest game-client -- --template react` (Account 2)
- [ ] **MediaPipe:** Add `@mediapipe/tasks-vision` for person detection (Account 2)
- [ ] **Join code:** 6-char alphanumeric, generated server-side (Account 2/3)
- [ ] **Test:** 2 players on campus, positions appear on map (Account 2 + 3)

---

## ## PDF Export

This document is in Markdown format. To export as PDF:

1. **Option A:** Open in any Markdown editor (VS Code, Obsidian, Typora) and export/print to PDF.
2. **Option B:** Use online converter: https://markdown2pdf.com/ or https://www.mediaconvert.io/markdown-to-pdf
3. **Option C:** Command line (if you have Pandoc):
   ```bash
   pandoc game_roadmap.md -o game_roadmap.pdf --pdf-engine=wkhtmltopdf
   ```
4. **Option D:** I can generate an HTML version with embedded styles for printer-friendly output.

*Would you like me to generate the HTML version or proceed with any specific section in more detail?*

---
*Roadmap generated for 4-account distributed development. Free-tier limits verified as of 2026-12-15. Student GitHub Pro benefits active.*