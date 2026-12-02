# Moonlander — Design System (`DESIGN.md`)

> **Visual World:** Tactile Mission Control 2026 (*Тёмный тактильный ЦУП 2026*).
> Precision aerospace telemetry console inspired by automatic unmanned lunar sample-return missions (*Луна-16*) — built for classroom physics & computer science competitions, **not** a generic flat dark-mode SaaS dashboard.
>
> **Mandatory companion docs:** Read [PRODUCT.md](PRODUCT.md), [GLOSSARY.md](GLOSSARY.md), and [AGENTS.md](AGENTS.md) before editing any UI file. Never alter domain terminology from `GLOSSARY.md` or simulation physics in `packages/shared`.

---

## 1. Visual Philosophy

Moonlander is a **tactile lunar landing console** designed for 2–3 students sharing a Full HD (`1920×1080`) school monitor in a regular Chromium window (`1800×950` primary viewport; `1280×720` compact fallback; `1920×1080` fullscreen projector).

- **4-level physical elevation ladder** — separate planes with directional top lighting instead of flat single-plane boxes:
  1. **Level 0 — Recessed displays & troughs (`#05070b`):** flight viewport, telemetry charts, Blockly canvas, segmented troughs, inputs, and throttle rail (`--shadow-recessed` with inner top shadow + faint bottom-lip reflection).
  2. **Level 1 — Console chassis (`#0f1520`):** `.home-console`, `.topbar`, `.panel`, `.projector-hero`, `.projector-board` lifted above the `32×32 px` coordinate plotting grid with top-edge light catch (`--border-top-catch`, `--surface-sheen`, `--shadow-console`).
  3. **Level 2 — Instrument plates (`#17202e`):** `.home-route`, `.metric-card`, `.throttle-box`, `.league-option`.
  4. **Level 3 — Raised tactile controls (`#233044`):** buttons, active segmented tabs, keycaps, latched stage pills, and machined throttle handle (`--control-sheen`, `--shadow-control`).
- **Milled aerospace geometry** — precision corners (`4px` `--radius-xs` for controls/readouts, `8px` `--radius-sm` for major consoles/viewports/modals). No bubbly `12px–16px` SaaS cards, no `999px` pill soup.
- **Unmanned «Луна-16» authenticity** — the Moon is untouched natural regolith and ridges. **Never** add artificial landing pads, ground beacons, or man-made markings on the lunar surface. Flight cues (velocity vector, touchdown `КОНТАКТ` brackets) belong strictly to onboard HUD/telemetry.
- **Three-voice Cyrillic typography** — **Tektur** (self-hosted variable `.woff2`) for mission titles, league ranks, hero KPI/efficiency figures, and projector codes; **IBM Plex Sans** for prose, labels, and Blockly UI; **IBM Plex Mono** (`tabular-nums`) for all live telemetry, formulas, timers, PINs, and tables.
- **Disciplined color hierarchy** — obsidian-slate surfaces, **Instrument Amber** (`#f59e0b`) for thrust/primary CTA/active rank, **Orbital Cyan** (`#38bdf8`) for telemetry/Earth-Moon link, strict semantic **Emerald** (`#34d399`) and **Coral Red** (`#f87171`) for pass/fail & safety corridors, plus a dedicated high-contrast dark-avionics palette for Blockly categories.

---

## 2. Hard Bans

Any agent editing UI files **MUST NOT**:

1. **No external network assets (`guard.assertAutonomy()`):** Moonlander runs in Russian school networks (ЕСПД). **Never** add Google Fonts `<link>` tags, external CDNs, or remote images. All fonts (`.woff2`) and media live locally under `packages/client/src/fonts/` or `packages/client/public/`.
2. **No hardcoded colors outside `:root`:** Keep palette tokens in `:root` and `[data-theme='daylight']` in `packages/client/src/styles.css`. Canvas and Blockly components read tokens via `readCanvasTheme()`. Keep `--border-hairline`, `--border-strong`, and Blockly fills as solid `#rrggbb` hex values for Blockly parser compatibility.
3. **No stray neon/purple slop:** Zero violet/indigo/purple accents, zero zero-offset neon halos, zero artificial ground structures on the Moon.
4. **No `border-radius > 8px`** on panels, cards, inputs, tabs, or buttons.
5. **No card-in-card nesting deeper than 1 level** (never put a `.panel` inside a `.panel`).
6. **No fractional pixel font sizes** and **no telemetry numbers without `font-variant-numeric: tabular-nums`**.
7. **No raw code identifiers in Russian display labels** — use proper typographic subscripts (`m₀`, `mсух`, `mтопл`, `Fₘₐₓ`, `vₘₐₓ`, `mрез`, `dF/dt`, `uₘᵢₙ`) in labels while preserving exact formula token names inside `<code>` cheatsheets.
8. **No silent destructive clicks** — `Очистить`, `Базовый шаблон`, and `Завершить урок` require inline 2-step confirmation.

---

## 3. Design Tokens (`packages/client/src/styles.css`)

### 3.1 Self-Hosted Fonts (`packages/client/src/fonts/`)
- `Tektur-cyrillic.woff2` + `Tektur-latin.woff2` (variable weight `500..800`, OFL) → `--font-display`
- `IBMPlexSans-{Regular,SemiBold,Bold,Italic}.woff2` → `--font-sans`
- `IBMPlexMono-{Regular,SemiBold,Bold}.woff2` → `--font-mono`

### 3.2 Core Surface, Depth & Accent Tokens
- **Surfaces:** `--bg-void: #05070b`, `--bg-console: #0f1520`, `--bg-surface: #17202e`, `--bg-surface-hover: #202c3f`, `--bg-elevated: #233044`
- **Hairlines:** `--border-hairline: #263347`, `--border-strong: #3b4e6b`, `--border-top-catch: #3d5270`
- **Atmosphere:** `32×32 px` coordinate grid (`--bg-grid-line` + `--bg-grid-dot`) with subtle cool orbital canopy (`--bg-ambient-top`)
- **Text (all ≥ 5.5:1 on `--bg-surface`):** `--text-primary: #eef2f7`, `--text-secondary: #aec0d6`, `--text-muted: #8a9eb8`
- **Accents & Status:** `--accent-amber: #f59e0b`, `--accent-telemetry: #38bdf8`, `--status-ok: #34d399`, `--status-danger: #f87171`
- **Blockly Avionics Palette (all ≥ 7.8:1 text contrast):** burned amber (Control), cobalt-slate (Logic), orbital cyan (Sensors), titanium-slate (Passport), emerald-teal (Formula `ƒ`), teal-slate (Math), warm bronze (Variables/Memory).
- **Daylight Projector Theme (`[data-theme='daylight']`):** Full token override on `html` and `.projector-shell` for high-contrast sunlit classroom projection, including podium medals (`--podium-gold-*`, `--podium-silver-*`, `--podium-bronze-*`).

---

## 4. Key Surface Patterns

- **Home (`HomePage.tsx` + `HomeHeroCanvas.tsx` + `LeaguePatchIcon.tsx`):** Integrated animated lunar descent panorama of the *Луна-16* craft over untouched regolith with Earth in the sky, connected `01 → 02 → 03` mission route badges, and unified 1 / 2 / 3-chevron hexagonal mission patches for *Курсанты*, *Пилоты*, and *Испытатели*. Fits `1800×950` and `1280×720` without scrolling.
- **Flight Cockpit (`LanderCanvas.tsx` + `ManualFlightControls.tsx` + `TelemetryCharts.tsx`):**
  - Curved multi-layer plasma engine plume with streaming particles, ground-clamped impingement on the regolith, radially streaming vacuum dust wisps & ballistic grains below `135 m`, onboard vertical velocity vector (without redundant directional text arrow), and impact/touchdown feedback (`prefers-reduced-motion` compliant).
  - Custom tactile aerospace throttle lever overlaying an accessible native `<input type="range">` with graduated 10% scale ticks, dual commanded-vs-actual thrust display, and hatched `uₘᵢₙ` zone.
  - Synchronous telemetry charts with subtle interior gridlines, green safe-speed landing corridor (`0..vₘₐₓ`), gradient area fills, and glowing live head dots.
- **Autopilot & Test Series (`AutopilotBlockEditor.tsx` + `TestSeriesResultModal.tsx`):**
  - Blockly `zelos` renderer forced onto `IBM Plex Sans` / `IBM Plex Mono` with post-font-load SVG re-render and dark-ink contrast on selected toolbox categories.
  - 5-run telemetry status strip (`№1..№5`) at the top of `TestSeriesResultModal`, custom replay scrubber on failures, and elevated *Посадка с возвратом* trophy readout with `ReturnToEarthCanvas`.
- **Classroom Projector & Leaderboard (`ProjectorPage.tsx` + `LeaderboardTable.tsx`):**
  - Clean 3-column projector header with centered large `Tektur` session code (`52px`), league chevron tabs, large `Tektur` efficiency readouts, and metallic Top-3 podium badges/row highlights in both Dark ЦУП and Daylight modes.

---

## 5. Verification Checklist

After UI changes:
1. Run `npm run build && npm run typecheck && npm test` (and `npm run test:e2e` for full autonomy + flow validation).
2. Restart `npm start` after rebuilding `packages/client` (see `AGENTS.md`).
3. Verify at `1800×950` (primary classroom viewport), `1280×720` (compact), and `1920×1080` (Projector Dark & Daylight).
