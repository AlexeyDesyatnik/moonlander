# Moonlander — Design System & Redesign Handoff (`DESIGN.md`)

> **Visual World:** Mission Control / Modern Avionics (*Пульт ЦУП*).
> Precision engineering instrument for classroom physics & computer science lessons — **not** a generic dark-mode SaaS dashboard.
>
> **Mandatory companion docs:** Read [PRODUCT.md](PRODUCT.md), [GLOSSARY.md](GLOSSARY.md), and [AGENTS.md](AGENTS.md) before editing any UI file. Never alter domain terminology from `GLOSSARY.md` or simulation physics in `packages/shared`.

---

## 1. Visual Philosophy

Moonlander is a **lunar landing telemetry console**. Design for 2–3 students sharing a Full HD (`1920×1080`) school monitor in a regular Chromium window. Use the [classroom browser viewport](docs/agents/manual-testing.md#classroom-browser-viewport) for layout checks.

- **Flat, structural console grid** — separate zones with crisp `1px` hairlines (`--border-hairline`), not floating bubble cards with drop shadows.
- **Technical geometry** — sharp corners (`2px` for controls/readouts, `4px` max for outer containers). No `12px–16px` SaaS cards, no `999px` pill soup.
- **Instrument color discipline** — deep neutral graphite surfaces (`#090b0f` / `#101318` / `#161b22`), **one** primary action/thrust accent (Instrument Amber `#f59e0b`), **one** technical telemetry accent (Orbital Cyan `#38bdf8`), and strict semantic green/red only for pass/fail outcomes.
- **Engineered Cyrillic typography** — `IBM Plex Sans` for UI copy and `IBM Plex Mono` with `font-variant-numeric: tabular-nums` for all live telemetry, coordinates, timers, PINs, and tables.

---

## 2. Hard Bans (Do NOT Re-Introduce "AI-Slop")

Any agent editing UI files **MUST NOT**:

1. **No stock Tailwind navy-slate backgrounds** (`#070b14`, `#0f1729`, `#152038`, `#1e2d4d`) or top-left radial glow backdrops (`radial-gradient(circle at 20% 0%, ...)`).
2. **No hardcoded hex or `rgba()` colors outside `:root`** (except transparent black modal backdrop). Canvas components must read tokens via `getComputedStyle(document.documentElement)`.
3. **No stray accent hues** — zero purple (`#9333ea`, `#e9d5ff`), zero indigo (`#4f46e5`, `#a5b4fc`), zero violet (`#a78bfa`), zero glossy multi-stop gradients on buttons (`.submit-series-btn`).
4. **No `border-radius > 4px`** on panels, cards, inputs, tabs, or buttons. Replace `999px` pill badges with flat rectangular instrument tags (`border-radius: 2px`) or hairline-separated key:value strips.
5. **No card-in-card nesting deeper than 1 level** (never put a `.panel` inside a `.panel`).
6. **No fractional pixel font sizes** (`10.5px`, `11.5px`, `12.5px`) and **no telemetry numbers without `font-variant-numeric: tabular-nums`**.
7. **No raw code identifiers in Russian UI labels** — replace `m_dry`, `m_fuel_0`, `m_0`, `F_max`, `v_max`, `m_res`, `dF/dt`, `u_min` with proper typographic subscripts (`m₀`, `mсух`, `mтопл`, `Fₘₐₓ`, `vₘₐₓ`, `mрез`, `dF/dt`, `uₘᵢₙ`) in display labels while keeping exact formula token names inside `<code>` cheatsheets.
8. **No silent destructive clicks** — `Очистить`, `Базовый шаблон`, and `Завершить урок` must require an inline 2-step confirmation.

---

## 3. Design Tokens (Copy-Paste Target)

### 3.1 Fonts & ЕСПД Network Autonomy (`packages/client/index.html`)

**CRITICAL CONSTRAINT (`e2e/moonlander.spec.ts`):** Moonlander runs in Russian school networks (ЕСПД) and has an automated E2E guard (`guard.assertAutonomy()`) enforcing **zero external network requests**.

- **NEVER** add `<link href="https://fonts.googleapis.com/...">` or any external CDN asset to `index.html`.
- Use local/system stacks (`'IBM Plex Sans'`, `'IBM Plex Mono'`, `'JetBrains Mono'`, `'Cascadia Code'`, `'Segoe UI'`, `system-ui`, `ui-monospace`) or self-host `.woff2` files locally in `packages/client/public/fonts/` with `@font-face`.

### 3.2 CSS Custom Properties (`packages/client/src/styles.css`)

All foreground/background pairs below are verified **≥ 4.5:1 (WCAG AA)** — including `--text-muted`, `--status-danger`, and primary buttons:

```css
:root {
  /* Surfaces — neutral graphite console */
  --bg-void: #090b0f;
  --bg-console: #101318;
  --bg-surface: #161b22;
  --bg-surface-hover: #1d242e;

  /* Structural hairlines */
  --border-hairline: #232a35;
  --border-strong: #343f4f;

  /* Text hierarchy (all >= 5.1:1 on --bg-surface) */
  --text-primary: #eef2f6;
  --text-secondary: #a7b4c4;
  --text-muted: #7f8fa4;

  /* Functional accents (strictly 2) */
  --accent-amber: #f59e0b;
  --accent-amber-hover: #fbbf24;
  --accent-amber-ink: #090b0f; /* 9.0:1 on --accent-amber */
  --accent-amber-soft: rgba(245, 158, 11, 0.12);
  --accent-amber-border: rgba(245, 158, 11, 0.45);

  --accent-telemetry: #38bdf8;
  --accent-telemetry-soft: rgba(56, 189, 248, 0.11);
  --accent-telemetry-border: rgba(56, 189, 248, 0.42);

  /* Semantic status (strictly pass / fail) */
  --status-ok: #34d399;
  --status-ok-soft: rgba(52, 211, 153, 0.12);
  --status-ok-border: rgba(52, 211, 153, 0.42);

  --status-danger: #f87171; /* 5.89:1 on --bg-surface */
  --status-danger-soft: rgba(248, 113, 113, 0.13);
  --status-danger-border: rgba(248, 113, 113, 0.45);

  /* Typography */
  --font-sans: 'IBM Plex Sans', system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;
  --font-mono: 'IBM Plex Mono', ui-monospace, 'Cascadia Code', Consolas, monospace;

  /* Strict radius scale */
  --radius-none: 0px;
  --radius-xs: 2px;
  --radius-sm: 4px;

  /* Focus ring */
  --focus-ring: 2px solid var(--accent-telemetry);
}

/* Daylight / High-Contrast Classroom Projector Theme */
[data-theme='daylight'] {
  --bg-void: #f4f5f7;
  --bg-console: #ffffff;
  --bg-surface: #ebeff4;
  --bg-surface-hover: #e2e8f0;
  --border-hairline: #cbd5e1;
  --border-strong: #94a3b8;
  --text-primary: #0f172a;
  --text-secondary: #334155;
  --text-muted: #475569;
  --accent-amber: #b45309;
  --accent-amber-hover: #92400e;
  --accent-amber-ink: #ffffff;
  --accent-amber-soft: rgba(180, 83, 9, 0.1);
  --accent-amber-border: rgba(180, 83, 9, 0.4);
  --accent-telemetry: #0369a1;
  --accent-telemetry-soft: rgba(3, 105, 161, 0.09);
  --accent-telemetry-border: rgba(3, 105, 161, 0.35);
  --status-ok: #15803d;
  --status-ok-soft: rgba(21, 128, 61, 0.1);
  --status-ok-border: rgba(21, 128, 61, 0.38);
  --status-danger: #b91c1c;
  --status-danger-soft: rgba(185, 28, 28, 0.1);
  --status-danger-border: rgba(185, 28, 28, 0.4);
}
```

### 3.3 Global Accessibility Baseline (Add in `styles.css`)

```css
:where(button, a, input, select, textarea, [tabindex]):focus-visible {
  outline: var(--focus-ring);
  outline-offset: 2px;
}

.tabular-nums,
.metric-value,
.throttle-percent,
.scrubber-time,
.pg-memory-val,
.lb-mono,
.place-badge,
.passport-list dd {
  font-variant-numeric: tabular-nums;
}

@media (prefers-reduced-motion: reduce) {
  *,
  *::before,
  *::after {
    animation-duration: 0.01ms !important;
    animation-iteration-count: 1 !important;
    transition-duration: 0.01ms !important;
    scroll-behavior: auto !important;
  }
}
```

---

## 4. Component Grammar

### 4.1 Typography Scale (Integer Sizes Only)
- **Display / Page Title**: `28px–32px`, `font-weight: 700`, `letter-spacing: -0.02em` (`HomePage`, `ProjectorPage`).
- **Section Heading**: `16px–18px`, `font-weight: 600`.
- **Body / Controls**: `14px` (default UI), `13px` (dense cockpit controls).
- **Instrument Labels**: `11px`, `font-weight: 600`, `letter-spacing: 0.06em`, `text-transform: uppercase`, `color: var(--text-muted)`.
- **Telemetry Values**: `18px–22px`, `var(--font-mono)`, `font-weight: 600`, `tabular-nums`.

### 4.2 Strict 3-Tier Button Hierarchy
Eliminate ad-hoc `.btn--cyan` / gradient buttons:
- **`.btn--primary`** (1 per screen/dialog — the main mission CTA, e.g. `Запустить`, `Сдать в зачёт`): solid `var(--accent-amber)`, text `var(--accent-amber-ink)` (`#090b0f`), `border-radius: var(--radius-xs)`.
- **`.btn--secondary`** (all standard actions: `Паспорт`, `На главную`, `CSV`, `Проектор`, `Повторить`): `var(--bg-surface)` fill, `1px solid var(--border-strong)`, text `var(--text-primary)`.
- **`.btn--danger`** (destructive actions after confirmation: `Очистить`, `Завершить урок`, `Скрыть`): `var(--status-danger-soft)` fill, `1px solid var(--status-danger-border)`, text `var(--status-danger)`.
- **`.btn--ghost`** (low-weight utility actions inside toolbars): transparent fill, `1px solid transparent`, hover `var(--bg-surface)`.

### 4.3 Tabular Status Strip (Replaces `.badge-row` / Pill Soup)
Instead of 4–8 rounded `999px` badges, use a single hairline-bordered strip:
- `display: inline-flex; align-items: stretch; border: 1px solid var(--border-hairline); background: var(--bg-surface); border-radius: var(--radius-xs);`
- Each segment separated by `border-right: 1px solid var(--border-hairline); padding: 4px 10px;` showing `LABEL` (`11px uppercase muted`) + `VALUE` (`12px mono primary`).

### 4.4 Unified Segmented Control (Replaces 4 Divergent Tab Styles)
Unify `.team-entry-tab`, `.pg-segmented`, `.lb-league-tab`, `.projector-league-tab`, and `.league-pill-group` into one rectangular segmented control:
- Outer container: `background: var(--bg-void); border: 1px solid var(--border-hairline); border-radius: var(--radius-xs); padding: 2px;`
- Active segment: `background: var(--bg-surface); border: 1px solid var(--border-strong); color: var(--text-primary);` (or subtle `2px` bottom/left amber indicator bar).

---

## 5. Phased Implementation Plan (For Handoff)

Execute **one phase per commit**. After every phase, run:
```bash
npm run build && npm run typecheck && npm test
```
When visually testing with `npm start`, always restart the server after rebuilding (see [AGENTS.md](AGENTS.md)). Verify every screen at the [primary classroom viewport](docs/agents/manual-testing.md#classroom-browser-viewport).

### Phase 1 — Design Tokens, Fonts & Base Primitives
- **Files:** `packages/client/index.html`, `packages/client/src/styles.css`
- **Tasks:**
  1. Add `IBM Plex Sans` + `IBM Plex Mono` `<link>` to `index.html`.
  2. Replace `:root` in `styles.css` with Section 3.2 tokens and add `[data-theme="daylight"]` + Section 3.3 accessibility baseline (`:focus-visible`, `tabular-nums`, `prefers-reduced-motion`).
  3. Replace the `radial-gradient` body background with flat `var(--bg-void)`.
  4. Replace all `border-radius: 999px` (except `.fuel-bar-track` if desired, or make fuel bar `2px` technical bar too) and `12px–16px` radii with `--radius-xs` (`2px`) / `--radius-sm` (`4px`).
  5. Remove `.submit-series-btn` blue-sky gradient and stray purple/indigo colors in `.formula-cheatsheet` and `.pg-memory-strip` (style both with neutral `--bg-surface` + `--border-hairline` + `--accent-telemetry` label).
  6. Migrate `.btn--primary` / `.btn--secondary` / `.btn--danger` to Section 4.2.
- **Done when:** Zero hardcoded Tailwind hexes remain in `styles.css`, all buttons/panels use `2–4px` radii, and contrast on `.btn--primary` & `.metric-label` passes WCAG AA.

### Phase 2 — De-Clutter `HomePage`
- **Files:** `packages/client/src/components/HomePage.tsx`, `TeamEntryPanel.tsx`, `styles.css`
- **Tasks:**
  1. Remove the top `.badge-row` from `HomePage.tsx`.
  2. Replace the single tall `.home-card > .mode-panel` stack with a clean **2-column mission briefing layout** (`max-width: 1120px`, 1px console frame):
     - **Left column**: Brand mark (`MOONLANDER // ЦУП`), concise 1-sentence subtitle, and `TeamEntryPanel` (session code / PIN recovery / active team status).
     - **Right column**: Compact 3-league selector (using tabular spec rows, no card-in-card nesting) + compact craft summary + primary launch CTA visible without scrolling at the primary classroom viewport.
  3. Unify `.team-entry-tab` to the Section 4.4 segmented control.
- **Done when:** At the primary classroom viewport, the entire HomePage (including primary CTA) fits without vertical scrolling and has zero `999px` badges.

### Phase 3 — Cockpit & `AutopilotStagePage`
- **Files:** `packages/client/src/components/AutopilotStagePage.tsx`, `CraftPassportCard.tsx`, `ProvingGroundPanel.tsx`, `MissionStageBar.tsx`, `TrainerFlightPage.tsx`, `EarthControlFlightPage.tsx`, `styles.css`
- **Tasks:**
  1. **Keep `.topbar` on one row at the primary classroom viewport.** Tighten spacing and group controls. Promote `Сдать в зачёт` to `.btn--primary`.
  2. **Always-visible craft spec strip**: Add a compact 1-line engineering bar above Blockly showing the 5 key constants (`m₀`, `Fₘₐₓ`, `g`, `vₘₐₓ`, `mрез`) so teams don't have to toggle `Паспорт аппарата` constantly.
  3. **Chunk `CraftPassportCard.tsx`**: Group the 11–13 rows into 3 labeled blocks (*Масса и топливо*, *Двигатель*, *Условия посадки*) with proper subscripts (`m₀`, `Fₘₐₓ`, `vₘₐₓ`).
  4. **Prevent clipping in shorter windows and layout shifts during editing.**
     - Allow `.autopilot-right-col` and `.center-column` to scroll safely (`overflow-y: auto`) when viewport height `< 760px` instead of clipping behind `.flight-shell { overflow: hidden }`.
     - Remove nested `.panel` inside `.proving-ground-panel` (flatten `TelemetryCharts` container to save horizontal/vertical padding and widen charts beyond 177px).
     - Reserve or overlay `.pg-stale-banner` so editing a block does not vertically jump `LanderCanvas` and charts.
  5. Add keyboard shortcut `Ctrl+Enter` on `AutopilotStagePage` to run/restart Proving Ground.
  6. Show lock reason visibly (or on click) in `MissionStageBar.tsx`, not only in HTML `title`.
- **Done when:** At the primary classroom viewport, opening `Паспорт аппарата` keeps `ProvingGroundPanel` visible, `.topbar` stays on one row, and editing a block does not shift the canvas. In shorter windows, the panels remain reachable by scrolling.

### Phase 4 — Harden: Confirmations, Modal A11y & Bug Fixes
- **Files:** `packages/client/src/components/AutopilotStagePage.tsx`, `TestSeriesResultModal.tsx`, `TeacherPage.tsx`, `styles.css`
- **Tasks:**
  1. Fix dead class bug in `TestSeriesResultModal.tsx:228`: `metric-value--good` → `metric-value--ok`.
  2. Add `Escape` key dismissal, backdrop click dismissal, and focus return/trap to `TestSeriesResultModal.tsx`.
  3. Add inline 2-step confirmation (`Очистить` → `Точно очистить? [Да] [Отмена]`) on `Очистить` and `Базовый шаблон` in `AutopilotStagePage.tsx`, and on `Завершить урок` in `TeacherPage.tsx`. *(Note: update `e2e/helpers.ts:163` when adding confirmation to `Очистить` so E2E tests confirm the second click.)*
  4. Add a one-click `Скопировать код` button next to the 6-char session code in `TeacherPage.tsx`.
  5. Add `role="img"` to all 4 `<canvas>` elements (`LanderCanvas`, `ReturnToEarthCanvas`, `EarthMoonLink`, `TelemetryCharts`).
- **Done when:** No single accidental click can wipe a team's draft or end a live lesson; `Esc` closes the result modal; KPI metric renders green.

### Phase 5 — Canvas ↔ DOM Token Sync
- **Files:** `packages/client/src/utils/canvas.ts`, `LanderCanvas.tsx`, `ReturnToEarthCanvas.tsx`, `EarthMoonLink.tsx`, `TelemetryCharts.tsx`, `AutopilotBlockEditor.tsx`
- **Tasks:**
  1. Create a small helper in `utils/canvas.ts` (`readCanvasTheme()`) that reads `--bg-void`, `--bg-console`, `--border-hairline`, `--text-primary`, `--text-muted`, `--accent-amber`, `--accent-telemetry`, `--status-ok`, `--status-danger`, `--font-mono`, and `--font-sans` via `getComputedStyle(document.documentElement)`.
  2. Replace hardcoded `#334155` / `#64748b` / `#a78bfa` / `'ui-monospace, Consolas'` in the 4 canvas components and Blockly grid with `readCanvasTheme()` values.
  3. Raise `TelemetryCharts.tsx` axis label color from `#64748b` (4.08:1) to `theme.textMuted` (`#7f8fa4`, ≥ 5.1:1).
  4. Extract shared lander silhouette drawing helper so `LanderCanvas` and `ReturnToEarthCanvas` stay visually identical.
- **Done when:** Canvas backgrounds, grids, fonts, and accent colors match the DOM console seamlessly.

### Phase 6 — Projector Daylight Mode, Return-to-Earth Peak & Final Polish
- **Files:** `packages/client/src/components/ProjectorPage.tsx`, `TestSeriesResultModal.tsx`, `LeaderboardPage.tsx`, `styles.css`
- **Tasks:**
  1. Add a theme toggle (`Тёмный ЦУП` / `Светлое табло`) on `ProjectorPage.tsx` setting `data-theme="daylight"` on `.projector-shell` (persisted in `localStorage`) for sunlit classrooms.
  2. Elevate the `return_to_earth` outcome in `TestSeriesResultModal.tsx`: larger `ReturnToEarthCanvas` hero header, prominent tabular КПД readout, clean 2-column summary below.
  3. Add subtle loading indicators on `LeaderboardPage.tsx` and `TeacherPage.tsx` initial fetches.
  4. Check `/`, `/teacher`, `/leaderboard`, and `/projector/:code` at the primary classroom viewport. For fullscreen projection, also check `/projector/:code` at `1920×1080`.

---

## 6. Copy-Paste Prompt Template for Another Agent

Use this prompt for each phase when continuing in another AI agent:

> Read `DESIGN.md`, `GLOSSARY.md`, and `AGENTS.md` first.
> Execute **only Phase N** from `DESIGN.md`.
> Strict rules:
> - Follow all Hard Bans in Section 2 (no hardcoded colors outside `:root`, no `border-radius > 4px`, no pill badges, no gradients, no purple/indigo).
> - Preserve all Russian domain terminology from `GLOSSARY.md` and do not change physics/scoring logic in `packages/shared`.
> - After editing, run `npm run typecheck && npm test && npm run build` and fix any errors.
> - Summarize changed files and confirm all acceptance criteria for Phase N.
