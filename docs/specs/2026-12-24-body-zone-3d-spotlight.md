# Realistic 3D body-zone spotlight (HYR-88)

Replaces the flat SVG spotlight on the public athlete profile (`SponsorCta`) with a lazy-loaded three.js
figure. Builds on spike PR #175 (three exact-pinned, lazy chunk, raycast picking, drag rotate, front/back).

## Model and license

| | |
|---|---|
| Asset | Quaternius **Universal Base Characters [Standard]**, `Superhero_Male_FullBody` |
| License | **CC0 1.0** (public domain, commercial use OK, attribution not required) — verified from the pack's `License_Standard.txt` and the pack page |
| Source | https://quaternius.com/packs/universalbasecharacters.html (free Standard download via itch.io) |
| Shipped file | `web/static/models/athlete-body.glb`, ~102 KB (brotli ~65 KB), meshopt, no textures |
| Credit | Not legally required (CC0). Courtesy credit lives here and in `web/static/models/LICENSE.md`; no footer credit. |

Rejected: Mixamo-derived samples (three.js `Xbot`/`Michelle`/`Soldier`: Adobe terms), Ready Player Me (restrictive
terms), Khronos `CesiumMan` (CC-BY, low-poly, unrelated look). The pack's free tier only ships the Superhero
proportions (broad shoulders); Regular/Teen are paid. Female Superhero is in the same free pack if the owner prefers it.

Optimization: `web/scripts/optimize-athlete-model.mjs` (gltf-transform 4.3.0 + meshoptimizer 0.25.0, run ad hoc, not
project deps). Drops textures and eyebrows, bakes three linear "fields" into `COLOR_0` (hem, neckline, armhole) that
the skin material thresholds in the fragment shader (`fwidth` anti-aliased) to draw a crisp sleeveless top and shorts
in our own cloth colour. Skin tone, cloth colour and lighting are all material-side in `spotlight-scene.ts`.

## Zone mapping

`zone-geometry.ts`: each of the 9 `BodyZone`s owns one or two invisible ellipsoid proxies (`Object3D` nodes attached to
bones: `spine_02/03`, `pelvis`, `upperarm_l/r`, `thigh_l/r`; glutes are two proxies). The model is not edited.
- Glow: a skinned overlay of the body mesh, shader computes distance to each proxy's inverse world matrix, so the glow
  conforms to the body and is occluded correctly. Sponsored: volt + sponsor label with leader line. Available: slow
  white pulse. Hover: boost. Selected: strong volt, faster pulse.
- Picking: raycast the body, then test the hit point against proxies (nearest normalized distance < 1).
- Arms are dropped ~72° from the T-pose at load (world-axis bone rotation); proxies follow the bones.
- Camera eases to the selected zone's `focusY` / `focusAzimuth`.

## Fallbacks and a11y

- SSR renders the SVG fallback (`BodyZoneSvgFallback.svelte`); the client upgrades after mount.
- SVG when: no WebGL2, Save-Data, `hardwareConcurrency <= 2`, `deviceMemory <= 2`, model/scene error, context lost, or
  measured average < 20 fps over the first ~90 frames (`FrameProbe`).
- `prefers-reduced-motion`: still the 3D figure but no idle sway/breathing/pulse, camera snaps, renders on demand.
- Keyboard / screen reader: the zone list is real `<button aria-pressed>` elements named "Left pec, front, Available",
  plus Front/Back and rotate buttons and an `aria-live` status line. Canvas and sponsor labels are `aria-hidden`.
- Rendering pauses when off-screen (IntersectionObserver) or the tab is hidden. Unmount disposes geometries,
  materials, textures, environment map, renderer (`forceContextLoss`), listeners and observers.

## Performance

- Lazy chunk (three + scene, tree-shaken named imports): 673.6 KB raw / 167.6 KB gzip / 138.2 KB brotli, loaded only
  when WebGL2 is available. Page-side cost: ~2.7 KB gzip.
- Model: 102 KB raw, 72 KB gzip, 65 KB brotli.
- FPS measured in headless Chromium with SwiftShader (software GL) on an M2 Pro against the Vite dev server:
  ~51 fps desktop viewport, ~38 fps 390 px viewport. Real GPUs will be faster; not measured on physical phones.

## Data

`BodyZoneSpotlight` takes `zones: SpotlightZone[]` (default: all nine available, no fake sponsors on the public page).
Wire real per-athlete/race availability by passing `zones`. `/dev/body-zones` (dev only) shows the sponsored state.

## Update 2 (owner feedback): slimmer, faceless, scan look

- Same CC0 asset (Superhero Male, license unchanged), but `optimize-athlete-model.mjs` now warps the mesh by bone
  weights (torso 0.8 wide / 0.88 deep, arms/thighs/calves thinned, legs narrowed, arms pulled in) and rebuilds joint
  positions and inverse bind matrices so the rig and zone proxies stay consistent. The head is projected onto a smooth
  ellipsoid (no face, no hair, eyes/eyebrows dropped). Regular/Teen variants are paid-only; Universal Animation Library's
  CC0 mannequin was tested and rejected (robotic, segmented).
- Looks (`look` option / "Scan look" toggle, default **scan**): `scan` = dark body, volt fresnel rim, thin volt
  ring/meridian grid (bind-pose coordinates, anti-aliased with derivatives) and a slow scan sweep; `solid` = neutral
  grey studio figure. Zone glow blends additively in scan, normally in solid.
- Perf: lazy chunk 676 KB raw / 168 KB gzip; model 103 KB (72 KB gzip). Software-GL Chromium (M2 Pro): ~58 fps desktop,
  ~43 fps at 390 px.

## Update 3: arm proportions

Upper arm 0.68, forearm 0.74 (thinning now also covers the shoulder/deltoid end), hands and fingers scaled 0.78 about the wrist; joints and IBMs rebuilt so arm proxies stay aligned. Scan grid on arms is coarser (8 meridians, wider rings).
