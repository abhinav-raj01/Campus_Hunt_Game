# Campus Hunt Game

> **Campus Hide & Seek Gunfight PWA** — Real-world multiplayer game with on-device camera AI target detection, live map GPS reveals, and server-authoritative hit validation.

---

## 📌 Overview

**Campus Hunt Game** is an augmented reality (AR) hide-and-seek gunfight game played on a physical campus map. 
- **Flagship Mode:** 4 Finders vs 8 Hiders (12 players).
- **Position Reveals:** Server broadcasts Hider locations every 3 minutes.
- **Combat:** Aim phone camera at opponent; on-device AI validates target in frame; server calculates line-of-sight and damage.
- **Item Passing:** Slide health kit/ammo towards teammate in scope view to transfer items.

---

## 🏗️ Repository Layout (Monorepo)

```text
Campus_Hunt_Game/
  ├── apps/
  │   ├── client/            # Vite + Preact PWA (Account D)
  │   ├── worker/            # Cloudflare Worker + MatchRoom DO (Account C)
  │   └── map-editor/        # Campus Map Editor & Viewer (Account B)
  ├── packages/
  │   └── shared/            # Zod schemas, types, balance.json (Account A & C)
  ├── maps/                  # campus-v1.geojson & zone layers (Account B)
  ├── bots/                  # Match load-test & bot simulator (Account C)
  └── supabase/migrations/   # Database schema & RLS policies (Account C)
```

---

## 🤖 Four-Account Operating Division

| Account | Role | Primary Responsibility |
| :--- | :--- | :--- |
| **Account A** | Designer & Producer | Game rules (`01-game-rules.md`), `balance.json`, issue board, safety policy. |
| **Account B** | Cartographer | Campus GeoJSON map (`campus-v1.geojson`), map editor, wall raycasting layers. |
| **Account C** | Backend Engineer | Cloudflare Worker, `MatchRoom` Durable Object, Supabase DB & Realtime protocol. |
| **Account D** | Client & AI Engineer | Vite + Preact PWA client, MediaPipe person detector, Scope & Map UI. |

---

## 🚀 Getting Started

1. **Clone the Repository:**
   ```bash
   git clone https://github.com/abhinav-raj01/Campus_Hunt_Game.git
   cd Campus_Hunt_Game
   ```
2. **Install Dependencies:** (Once packages are set up)
   ```bash
   pnpm install
   ```

---

## 📄 License & Roadmap
- Roadmap specification derived from `Campus_Hide_and_Seek_Gunfight_Master_Roadmap.pdf` (v1.0, Dec 2026).
