# Prism

Prism is an offline, CPU-only browser editor for procedural images. You build a graph of image nodes (solid, gradient, noise, local image, blend, transform, blur, output), watch each node's preview update as you edit, and export the result as PNG.

Everything runs in the browser. There are no accounts, no remote assets, no WebGL and no external APIs.

## Features implemented

- **Graph editor:** pan (drag the background or middle-drag), zoom (wheel, buttons or Fit), move nodes by dragging, select a node to edit it.
- **Connections:** drag from an output dot to an input dot. Invalid links are refused with a message: self links, unknown or duplicate sockets, and any link that would close a loop. Dragging from a connected input moves that link to another input, or drops it on empty canvas to unplug it.
- **Nodes (7 CPU processing nodes plus Output):**
  - Solid: color and alpha.
  - Gradient: two colors and an angle.
  - Noise: deterministic value noise with seed and cell size.
  - Local image: PNG, JPEG or WebP picked from disk, up to 2 MB, embedded in the project so it persists.
  - Blend: normal, multiply, screen, add and difference, with opacity.
  - Transform: offset, scale and rotation with bilinear, premultiplied sampling.
  - Blur: alpha-aware three-pass box blur with edge clamping.
  - Output: the node shown in the preview and written by PNG export.
- **Inspector:** parameters (sliders and typed values with range checks), node name, incoming links with Unplug, delete, and canvas width and height (16 to 1024 px). A live output preview sits at the top.
- **Live previews:** every node shows a thumbnail of its own output. The whole graph re-evaluates after each change.
- **Persistence:** projects autosave to IndexedDB about 400 ms after each change. The sidebar lists projects with open, new and delete; the name field in the toolbar renames the current one. Reopening the page returns to the last project.
- **Undo and redo:** Ctrl/Cmd+Z and Ctrl/Cmd+Shift+Z (or Y). Slider drags collapse into one step. Up to 200 steps.
- **Import and export:** PNG export of the Output node at canvas size; JSON project export and import. Imports are validated and every problem in the file is listed in the message.
- **Three original sample graphs:** Sunset Poster, Tinted Noise Texture and Framed Image Collage (the collage embeds a small synthetic PNG). "Reset to samples" restores them.

## MVP requirements and where they are tested

Verified by `npm run build`, `npm run test:unit` (61 tests) and `npm run test:e2e` (13 browser tests), all passing at the time of writing.

| Requirement or check | Proof |
| --- | --- |
| Graph canvas with pan and zoom | e2e: canvas pans by background drag and zooms by buttons and wheel |
| Inspector edits | e2e: a parameter edit persists across a full page reload |
| Connect and reconnect nodes; reject loops | unit `graph.test.ts` (loop, duplicate, self and output links, move); e2e: connect, loop refusal, unplug and relink |
| Undo and redo | unit `editorState.test.ts`; e2e: undo and redo of a link |
| Save and reopen graphs | integration `storage.test.ts` (create, edit, close, reopen); e2e: reload and switching saved projects |
| Local import; save and open | e2e: JSON import, picked PNG in an image node; saved project switching |
| Solid, gradient, noise, image, blend, transform, blur | unit `operators.test.ts` (exact values); unit `evaluate.test.ts` (PNG pixels pass through the image node) |
| Small known pixel fixtures | unit `operators.test.ts`; integration `export.test.ts` (decoded PNG bytes); e2e: imported 16x16 red fixture |
| Three original sample graphs | unit and integration: every sample evaluates and exports; e2e: sample loading and reset |
| PNG export of a working poster | e2e: Sunset Poster exports an opaque 512x512 PNG; integration: PNG equals engine output |
| Invalid imports explained | unit `graph.test.ts` (every problem listed at once); integration (invalid JSON); e2e: rejected import saves nothing |

Stop boundary: whole-graph evaluation with basic typed values. Nested or reusable graph instances and incremental caching are not implemented.

## Limitations

- Evaluation runs on the main thread, not in Web Workers. Large canvases (around 1024 px with many blur nodes) can make edits feel slow.
- Only a single `image` type flows between nodes. There are no masks, curves or color spaces.
- Only one selected node at a time. There is no multi-select, copy and paste, or node grouping.
- Bilinear sampling gives a faint half-pixel fade on the rim of transformed images.
- Layout is desktop-first. It is usable down to about 1100 px wide; phone widths are not supported.
- Undo history is per session and is not stored with the project.

## Reserved for future milestones (not implemented)

See `ARCHITECTURE.md` for the design notes. Reserved areas: nested or reusable graph instances, dependency-aware scheduling and caching, advanced masking and compositing, animation and time, tiled and memory-bounded export, and recovery of incomplete graphs.

## Requirements

- Node 22 or newer (developed on Node 25) and npm.
- Chromium for the browser tests. Install it once with `npx playwright install chromium`.

## Commands

```bash
npm ci                       # install exact dependencies from package-lock.json
npm run dev                  # development server on http://127.0.0.1:5201
npm run start                # production build, then preview server on http://127.0.0.1:5201
npm run build                # typecheck (tsc --noEmit) and production build into dist/
npm run test:unit            # Vitest: unit and integration tests (no browser)
npm run test:e2e             # Playwright: builds, starts the preview server on 5201, runs browser workflows
npm test                     # both of the above
npm run reset:samples        # with the app running, deletes the local database and restores the samples
```

`npm run reset:samples` needs the app already running (`npm run start`), because it uses a headless Chromium to clear the database for that origin.

## Offline note

After the page has loaded, the app makes no network requests. The Playwright suite checks this. Fonts are system fonts, and every image is either synthetic or user-selected from disk.

## Data and privacy

The sample data is original and synthetic. The sample PNG was generated for this project. No personal data is stored. Projects live only in this browser's IndexedDB (database name `prism`).

## Project layout

```
src/domain/     graph model, node definitions, validation (pure TypeScript)
src/engine/     CPU pixel operators and whole-graph evaluator (pure TypeScript)
src/state/      editor reducer with undo/redo history (pure TypeScript)
src/storage/    versioned IndexedDB schema, migrations and project repository
src/samples/    three original sample graphs and the blank-project factory
src/ui/         React components (canvas, nodes, inspector, sidebar, toolbar)
tests/unit/     Vitest unit tests
tests/integration/  Vitest tests against real storage and real PNG bytes
tests/e2e/      Playwright browser workflows
docs/screenshots/   screenshots produced by the browser suite
```

## License

MIT. See `LICENSE`.
