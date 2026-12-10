# Fencefall (防线危城)

Zero-dependency 3D WebGL 2 PBR vertical bastion roguelike auto-shooter inspired by *BangBang Survivor* (《向僵尸开炮》), playable directly in mobile and desktop browsers (`https://chuqonu.github.io/fencefall/`).

## Highlights

- **200-Stage Campaign & Endless Mode**: 20 themed chapters × 10 stages (20 waves per stage) with handcrafted enemy rosters, automatic elite supplies on waves 5/10/15, and milestone Boss encounters across 30 ground, ranged, burrowing, shielded, healing, and airborne species.
- **Primary Firearm + 13 Active Skills**: 4-active-skill tactical loadout cap with Tier-2 branches, Tier-3 evolutions, cross-skill elemental resonance combos, 6 damage types (`Physical`, `Fire`, `Ice`, `Electric`, `Wind`, `Energy`), and elemental reactions (`Steam`, `Overload`, `Shatter`).
- **Deep Meta-Progression**: Commander Lv.1–150, 6-slot Gear reinforcing & rarity forging (`Common` → `Supreme`), 18-socket Gem crafting (`3-to-1` synthesis, stacked inventory, two-step keep/replace washing), Bastion Defense Wall skills, and 8-hour Idle Patrol + Quick Sweeps.
- **Mobile-First WebGL 2 PBR Pipeline + Canvas 2D Fallback**:
  - 32-bit `R11F_G11F_B10F` HDR framebuffers, TBDR `invalidateFramebuffer` tile-memory optimization, ring-streamed instanced actor batches, Dual-Kawase bloom, ACES filmic tone mapping, and CAS perceptual sharpening with 4-tier adaptive DPR scaling (`Ultra` / `High` / `Balanced` / `Lite`) and automatic `webglcontextrestored` recovery.
  - Procedural Web Audio synthesizer & adaptive multi-state BGM (`menu`, `battle`, `draft`, `boss`).
- **Cross-Device Cloud Sync**: Optional Cloudflare Workers (`KV` or `D1` SQLite with PBKDF2 PIN auth & monotonic `rev` anti-rollback protection) and GitHub Gist sync, plus offline JSON export/import.

## Quick Start

The game and bundler require Node.js 20+. The release browser test uses Node.js 22+ and Chrome or Chromium. Set `CHROME_BIN` to use a custom Chrome installation.

```bash
# Run the full automated test suite (Node built-in test runner)
npm test

# Build standalone offline bundle into dist/index.html & dist/static/
npm run build
```

Run `npm run dev` and open `http://127.0.0.1:4173/`. To compare boss encounters near the recommended power, run `node scripts/balance.mjs --readiness`.

## Controls

- **Drag / Hold on Battlefield**: Manual-aim laser lock (`+15%` Crit Rate) with dynamic camera-zoom compensation.
- **Tap an enemy** to focus the gun on it for three seconds. **`T`** locks a priority target. Interrupt a thrower while it winds up.
- **`1` / `2` / `3`**: Select a card while drafting, or set combat speed during battle.
- **`E`**: Trigger Fever Overdrive burst when charged to `100%`.
- **`Space`**: Pause / Resume battle.
