# Architecture

## Layers

1. **Domain** (`src/domain`): the graph document, node definitions and every rule for changing a graph. All functions are pure. Each returns a new document or a `Result` with an error message.
2. **Engine** (`src/engine`): CPU pixel operators on straight RGBA8 buffers, plus `evaluateGraph`. No DOM and no canvas APIs, so it runs in Node tests.
3. **State** (`src/state/editorState.ts`): a reducer holding the current document, undo and redo stacks, the selected node and the last notice. Rejected operations leave the document untouched and set a notice.
4. **Storage** (`src/storage`): IndexedDB through the `idb` package. A versioned migration table and a project repository.
5. **UI** (`src/ui`, `src/App.tsx`): React components. Browser-only helpers (decoding images, PNG encoding, thumbnails) are in `src/app/canvasIO.ts`.

## Data model

`GraphDoc` (`format: "prism-graph"`, `version: 1`):

- `name`, `size` (integer width and height, 16 to 1024).
- `nodes`: `{ id, kind, label, x, y, params }`. `params` values are numbers or strings, checked against the spec in `nodeDefs.ts`.
- `edges`: `{ id, from, to, input }`. A link always leaves the single `out` port of `from`. Each input socket holds at most one link.

Node kinds and inputs: `solid`, `gradient`, `noise`, `image` (no inputs), `blend` (`base`, `top`), `transform` and `blur` (`in`), `output` (`in`, no output socket).

Local images are stored inside `params.src` as a data URL, so the project file and the IndexedDB record are self-contained.

## Domain logic

- **Link validation** (`checkConnection`): both nodes must exist, no self link, the input must exist on the target, no duplicate link, and no loop. Loop detection is a depth-first search from the target looking for the source (`wouldCreateCycle`). It runs before any state change.
- **Replacing a socket:** connecting into an occupied input replaces the old link. Moving a link (`moveEdge`) excludes the link itself when checking.
- **Validation of imports** (`validateGraphDoc`): checks format and version, names, size, node kinds, every parameter against its spec, socket names, duplicate sockets, dangling references and loops. Problems are collected and returned together. Parameters that are omitted get their defaults.

## Evaluation

`evaluateGraph(doc, images)`:

1. Topological order by depth-first search. Input nodes come before consumers.
2. Each node reads its inputs from the outputs map. An unconnected socket or a failed upstream node produces an error on that node, not an exception.
3. Every computation is at document size. Image nodes take pixels from a cache keyed by data URL. Decoding happens in the browser before evaluation, and the engine never decodes images.

Operators (`src/engine/operators.ts`):

- `solid` and `gradient` are closed-form per pixel. The gradient ramp spans the canvas along the angle.
- `noise` is value noise with an integer hash (`Math.imul`), so results match across platforms. Lattice values are smoothstep-interpolated.
- `warp` (transform and image fit) inverse-maps each output pixel and samples bilinearly in premultiplied space. Outside the source is transparent.
- `blend` implements the separable blend function B(Cb, Cs) with standard alpha compositing: `Cr = ((1-αs)·αb·Cb + (1-αb)·αs·Cs + αb·αs·B) / αr`. With the normal mode this reduces to source-over.
- `blur` is three rounds of horizontal and vertical box filters. Each filter uses a sliding-window sum on premultiplied floats, so it runs in O(pixels) regardless of radius. Coordinates past the edge clamp to the edge pixel.

The preview and export both use the Output node's pixels. Export encodes them through the browser's `canvas.toBlob('image/png')`.

## Persistence

- Database name `prism`. `DB_VERSION` is 2.
- `migrations[1]` creates the `projects` object store with `keyPath: "id"`. `migrations[2]` adds the `byUpdated` index on `updatedAt`. `openPrismDb` runs every migration newer than the stored version, in order.
- Records are `{ id, name, updatedAt, doc }`. `loadProject` validates the document again on read, so a damaged record produces a clear error instead of rendering broken data.
- Autosave runs about 400 ms after the last change and is skipped if the document has not changed since the last save. Switching projects saves the pending edits of the project being left first.
- `localStorage` holds only the id of the last opened project, behind try/catch. Nothing else is stored there.

## Testing strategy

- Unit tests check graph rules, validation messages, reducer history semantics and pixel operators. Operator tests compare against values worked out by hand (for example a gradient at pixel centers gives 64 and 191).
- Integration tests use `fake-indexeddb` against the real schema and repository: create, edit, close, reopen, delete, damaged records, and a migration from a version-1 database. PNG tests encode and decode real bytes with `pngjs` and compare them to engine output.
- Browser tests (Playwright, Chromium) run against the production build on port 5201. They cover sample loading, connections and loop rejection, unplugging and relinking, pan and zoom, undo and redo, persistence across reload, switching saved projects, picking a PNG into an image node and exporting it, invalid imports, PNG export compared to a known fixture, reset and delete, and a check that no network requests leave the local origin.

## Reserved systems (not built)

These are the future milestones. Nothing in the MVP blocks them, but none exist in code:

- Nested and reusable graph instances, group ports and a group-aware scheduler.
- Dirty-node invalidation, cache keys from input and settings fingerprints, and execution timing.
- Masks, curves, color-space conversion, convolution kernels and displacement.
- Timeline, keyframes, easing, expressions and frame-deterministic rendering.
- Tiled rendering, worker scheduling, cancellation and memory-bounded caches for large exports.
