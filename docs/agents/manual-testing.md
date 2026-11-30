# Manual Testing Workflow

## Classroom browser viewport

For visual checks, start with a regular Chromium window on a Full HD (`1920×1080`) monitor at 100% browser zoom. Keep the browser toolbar and Windows taskbar visible and use the available page area (`window.innerWidth` × `window.innerHeight`). Use `1800×950` CSS pixels as the primary viewport for reproducible screenshots or emulation. The actual page area depends on window size and Windows display scaling.

Use `1280×720` as an additional compact viewport when checking layout and access to controls. For fullscreen projection, also check the projector view at `1920×1080`.

## Why a white screen happens after rebuilding `packages/client`

In production/built mode (`npm start`), Fastify registers `@fastify/static` with `wildcard: false` in `packages/server/src/app.ts`. That option scans `packages/client/dist` **once when the server starts** and creates static routes only for the filenames present at startup.

When `npm run build` (or `vite build`) runs while `npm start` is still alive:
1. Vite replaces `packages/client/dist/assets/index-<oldhash>.js` with `index-<newhash>.js` and updates `index.html`.
2. The already-running Fastify process has no route for `/assets/index-<newhash>.js`.
3. Requests for the new JS/CSS bundle hit the SPA `setNotFoundHandler`, which returns `index.html` instead of JavaScript — producing a blank white screen in the browser.

## Required steps when making fixes during manual testing

### Option A — Built server (`npm start`, port `3000`)

Whenever you edit code while `npm start` is running:
1. **Stop** the running `npm start` background task.
2. **Rebuild** (`npm run build`, or the affected workspaces in order: `@moonlander/shared` → `@moonlander/client` / `@moonlander/server`).
3. **Start** `npm start` again (outside the sandbox on Windows so the user's browser can reach `http://localhost:3000`).
4. Ask the user to refresh (`Ctrl+F5` if a bad response was cached).

### Option B — Live dev servers (for rapid UI iteration)

Run both dev servers so Vite serves updated modules via HMR without static route staleness:
- `npm run dev:server` (API on `http://localhost:3000`)
- `npm run dev:client` (Vite dev server with HMR)

## Server environment (Lesson Sessions)

| Variable | Default | Purpose |
| --- | --- | --- |
| ORGANIZER_PASSWORD | _(unset)_ | Password for the teacher panel at /teacher. When unset, teacher login returns 503. |
| DATABASE_PATH | data/moonlander.db (relative to the server's working directory, i.e. packages/server under 
pm start) | SQLite file (WAL mode). *.db, *.db-wal and *.db-shm are git-ignored. |

Example (PowerShell): $env:ORGANIZER_PASSWORD='teacher123'; npm start. The server uses the built-in 
ode:sqlite module, so Node.js 22.13+ is required.
