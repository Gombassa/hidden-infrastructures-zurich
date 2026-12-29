# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

Hidden Infrastructures: Zürich - A location-based generative music application that sonifies Zurich's hidden urban infrastructure through spatial audio. Users walk through District 1 (Altstadt) as their smartphone generates real-time procedural soundscapes driven by six layers of invisible systems.

**District 1 (Postal Code 8001) — Phase 2 complete, Phase 3 next:**
- Original prototype route: Stadelhofen → Paradeplatz, 2,682m (drove tram position interpolation during Phase 0–2; the live user experience is free-roam across District 1, not confined to this route — see `docs/Project_Plan_v3_5.md`)
- Six infrastructure layers: tram electrical, water supply, sewage, electricity grid, telecommunications, Fernwärme (district heating)
- Public launch target: October 2026 (see `docs/Project_Plan_v3_5.md`, "Timeline Reality Check" — slipped from the original September target by decision, not by cutting scope)
- Future expansion: Districts 2-6 (2027-2030)

**Technical approach:**
- Progressive Web App (browser-based, platform-agnostic)
- Web Audio API — direct browser-native synthesis is the production audio path. **Max/MSP → RNBO → WebAssembly AudioWorklet was dropped in July 2026** (see `docs/Technical_Architecture_v5.md`, "Architecture Decision: Dropping Max/MSP + RNBO") — do not reintroduce it without checking that document first. Each sonic behaviour is a self-contained JS instrument module with a paired HTML control surface (authoring-only by default); see `docs/Implementation_Plan.md` for the build plan.
- Web Audio API PannerNode (HRTF mode) for spatial audio
- Real-time + static data from Stadt Zürich open data programs
- Zero personal data collection, GPS processed entirely on-device

## Commands

```bash
# Local development (Vite dev server, port 8080)
npx vite --host
# Open http://localhost:8080

# Docker build and run
docker build -t hidden-infrastructures .
docker run -p 8080:80 hidden-infrastructures

# Mobile GPS testing — Cloudflare tunnel (run after Vite or Docker)
npx cloudflared tunnel --url http://localhost:8080

# Route extraction (one-time, output already committed)
node scripts/extract-route-waypoints.js

# Simulated-walk graph rebuild (one-time, output already committed — rerun by
# hand after a GeoShop delivery changes the water layer; not auto-triggered)
node scripts/build-walk-graph.js

# Import new GeoShop tile deliveries
node scripts/import-new-tiles.js

# Check the per-Kreis parts hold exactly the features of the old single files
# at a git revision that still had them (default: main)
node scripts/verify-lk-split.js [git-rev]

```

**Dependencies:** `npm install`

## Architecture

```
index.html         # Main application (root) — GPS + Web Audio API pipeline; runs on src/instrument-layers.js (Step 8, merged to main and live in production as of 2026-10-02)
src/
├── tram-engine.js         # Live tram positions from transport.opendata.ch
├── proximity-engine.js    # Tram ↔ infrastructure distance calculations (all 6 layers)
├── lk-data.js             # Browser loader for the per-Kreis data parts — loadLayer(key) fetches every part via public/lk/manifest.json and returns ONE FeatureCollection in canonical (_seq) order; used by ProximityEngine, infrastructure-map.html and the instrument pages
├── instrument-layers.js   # Orchestrates the 17 src/instruments/*.js instances that voice all 24 behaviours — what index.html actually runs on, confirmed live in production
└── sim-walker.js          # Randomised simulated walk (index.html's "Simulate Walk" toggle) for testing away from Zürich — walks public/data/processed/walk-graph.json, feeding the same handleFix/handleHeading real GPS/compass use
instruments/       # Phase 3: standalone HTML instrument control surfaces — see docs/instrument-reference.html
public/
├── lk/                       # Infrastructure layers, split per Kreis (2026-12) — written by scripts/lib/lk-store.js, never by hand
│   ├── manifest.json         # Index: per layer, every part's file, feature count, bytes, bbox, content hash
│   ├── tram/                 # VBZ tram infrastructure (nodes + trasse)      — kreis-<n>.geojson (1–12) + outside.geojson
│   ├── water/                # WVZ water pipes + fittings                     — same layout
│   ├── sewage/               # ERZ sewage pipes
│   ├── electricity/          # ewz electricity nodes + cables
│   ├── telecom/              # ewz telecom nodes + cables
│   └── fernwaerme/           # District heating pipes
└── data/
    ├── processed/       # substations.geojson, route-waypoints.json, walk-graph.json (street-like graph for sim-walker.js, built by scripts/build-walk-graph.js from the water layer's pipes — regenerate by hand after new water tiles land, not hooked into import-new-tiles.js)
    └── raw/             # route-tram-masts.geojson (archived reference)
data/
├── raw/           # VBZ GeoJSON: feeders, masts, powerlines (source files)
└── processed/     # substations.geojson, route-waypoints.json, maps, lk/ (processed GeoJSON), stadtkreise.geojson (Kreis boundaries used to split public/lk/ — Stadt Zürich OGD, CC0)
scripts/           # One-time data processing (Node.js) — includes build-walk-graph.js (sim-walker.js's walk graph, see above)
docs/              # Phase planning and specifications
Archive/           # Archived prototypes and analysis scripts
├── audio-layers.js # Superseded by src/instrument-layers.js (Step 8, 2026-10-02) — kept, not deleted, as the field-tested reference; ab-compare.html imports it directly for Path A
├── webpd-patches/ # WebPd/PureData prototype work
├── simulation/    # ListenerEngine + simulation test pages and scripts
├── prototype-tests/ # Standalone engine test pages
└── pd-patches/    # PureData patches
Dockerfile         # Multi-stage: node:20-alpine build → nginx:alpine serve
nginx.conf         # COEP/COOP headers, SPA fallback
vite.config.js     # Port 8080, COEP/COOP headers, allowedHosts: true
```

## Key Data

**Infrastructure Layers (all 6 complete since Phase 2):**

1. **Tram electrical:** lk-tram-lk.geojson — nodes (feeders) + trasse (powerlines), full District 1. `area` footprints (LKZ150V-MFU) are excluded at extraction since 2026-11-29 — they were never read by `parseTramLk()`; dropped to keep served files small. Real-time tram positions from transport.opendata.ch API.
2. **Water supply:** lk-water.geojson — pipe LineStrings + fitting Points (WVZ Leitungskataster)
3. **Sewage:** lk-sewage.geojson — pipes only, manholes excluded (ERZ Abwasser-Werkleitungsdaten)
4. **Electricity grid:** lk-electricity.geojson — nodes + cables, area footprints excluded (ewz Werkleitungsdaten)
5. **Telecommunications:** lk-telecom.geojson — nodes + cables (ewz Telecom / Swisscom / UPC). `area` footprints (LKZ163S-MFU) excluded at extraction since 2026-11-29, same as tram above — never read, dropped to keep lk-telecom.geojson under Cloud Run's 32 MiB uncompressed response limit.
6. **Fernwärme:** lk-fernwaerme.geojson — district heating pipes (SIA405 LKMap via GeoShop)

Current per-file counts (regenerated by `scripts/generate-counts.js` — see standing instruction below; do not hand-edit between the markers):
<!-- COUNTS:BEGIN -->
| Layer | Total features | By geomType | Size (all parts) | Parts | Largest part |
|---|---|---|---|---|---|
| `lk/sewage/` | 36,913 | pipe: 36,913 | 13.65 MB (13,648,759 B) | 13 | kreis-1.geojson, 3.09 MB (3,086,687 B) |
| `lk/electricity/` | 71,688 | cable: 52,516, node: 19,172 | 26.95 MB (26,949,235 B) | 13 | kreis-1.geojson, 5.76 MB (5,761,862 B) |
| `lk/water/` | 58,974 | pipe: 42,588, fitting: 16,386 | 20.47 MB (20,467,105 B) | 13 | kreis-3.geojson, 3.82 MB (3,819,532 B) |
| `lk/tram/` | 23,223 | trasse: 17,390, node: 5,833 | 8.01 MB (8,011,783 B) | 13 | kreis-1.geojson, 2.42 MB (2,416,805 B) |
| `lk/telecom/` | 90,027 | cable: 74,012, node: 16,015 | 32.46 MB (32,462,148 B) | 13 | kreis-3.geojson, 5.83 MB (5,830,211 B) |
| `lk/fernwaerme/` | 1,965 | pipe: 1,965 | 833.6 KB (833,638 B) | 13 | kreis-4.geojson, 181.4 KB (181,379 B) |

**198 GeoShop orders processed** (55297–58432) · **282,790 total features** across 6 layers · **102.37 MB (102,372,668 B)** served in 78 per-Kreis parts · largest part `lk/telecom/kreis-3.geojson` at 5.83 MB (5,830,211 B) (17% of the 32 MiB limit).

*Generated by `scripts/generate-counts.js` from `data/processed/.processed-orders.json` and `public/lk/manifest.json` — do not hand-edit the content between the markers above and below.*
<!-- COUNTS:END -->

**Route:**
- 75 waypoints extracted from powerline geometry (A* path-stitching)
- 2,682m total distance: Stadelhofen → Bellevue → Paradeplatz → Rennweg → Bahnhofstrasse/HB

**Data sources:**
- VBZ Infrastruktur OGD
- WVZ Leitungskataster (water)
- ERZ Abwasser-Werkleitungsdaten (sewage)
- ewz Werkleitungsdaten (electricity & telecom)
- transport.opendata.ch API (real-time tram positions)

## Conventions

- GeoJSON coordinates: `[longitude, latitude]`, rounded to 6 decimals (~0.1m) at extraction (`COORD_DP` in `scripts/extract-lk-geojson.js`). Keep every served file under Cloud Run's 32 MiB uncompressed response limit; browsers get gzip, but uncompressed fetches over the limit return 500. That's why the layers are served per Kreis (district) under `public/lk/<layer>/kreis-<n>.geojson` (split 2026-12, branch `data/kreis-split`) — split by Kreis, never by geomType. `scripts/generate-counts.js` warns when any part reaches 24 MiB; if one does, refine the split (e.g. by Quartier within that Kreis) rather than raising the threshold.
- **Per-Kreis data layout.** Each feature goes whole (never clipped) into the Kreis containing its representative point: the Point itself, or a LineString's `coords[floor(n/2)]` — the same vertex ProximityEngine uses as `midLat/midLng`. Features outside all 12 polygons go in `outside.geojson`. Boundaries: `data/processed/stadtkreise.geojson` (Stadt Zürich OGD Stadtkreise WFS, `adm_stadtkreise_a`). Every feature carries `properties._seq`, its position in the layer's append-only insertion order; readers (`src/lk-data.js` in the browser, `scripts/lib/lk-store.js` in Node) merge all parts and sort by it, so consumers see exactly the old single-file order — this matters because `computeSewageJunctions()` is greedy and order-dependent (concatenating per Kreis without `_seq` moved 41 of 14,231 junctions and renumbered every `sj-N`). Read the data through those two modules, never by fetching a part directly. The manifest is fetched with `cache: 'no-cache'` and part URLs carry `?v=<hash>`, because nginx caches `.json`/`.geojson` for 7 days
- Zurich center: ~47.37°N, 8.55°E
- Tram speed assumption: 15 km/h average
- Station queries need URL encoding for "Zürich" characters
- Tram category filter: `'T'`
- Use `gcloud storage`, never `gsutil`, for any GCS operations (2026-09 audit found no prior `gsutil` usage anywhere in this repo's git history or in sampled Cloud Build logs — this is a forward-looking convention, not a migration)

## Known Limitations

- VBZ does not publish substation locations publicly — tram electrical layer uses the tram layer's nodes (`lk/tram/`) as feeder proxies
- Feeder (tram node) attributes are minimal: `layer`, `infraType`, `geomType`, `source`, `_dedupKey`, `accuracyClass` — no `objectid`, no substation_id, no connectivity metadata. (`objectid`/`einbaudatu` described the retired `route-tram-feeders.geojson`; `lk-tram-lk.geojson` doesn't carry either.) `_dedupKey` is a coordinate hash assigned once at extraction (`scripts/extract-lk-geojson.js`) and is the only stable per-feeder identifier — ProximityEngine's own feeder `id` is an array index, not stable across re-extraction
- Infrastructure geodata is static snapshots — only tram positions update in real-time
- Water/sewage/electricity/telecom/Fernwärme layers use static infrastructure positions — no real-time flow/usage data available
- Fernwärme coverage is sparse in District 1 — 20m radius (tightened from 30m, 2026-10-10) means encounters will be even more infrequent (intentional — rare discovery moments)
- `src/instrument-layers.js` orchestrates the real `src/instruments/*.js` classes (all 24 behaviours, built across Steps 1–7) and is what `index.html` runs on in production — Step 8 merged to `main` and deployed 2026-10-02, confirmed live by inspecting the deployed bundle directly (found `InstrumentLayers`, `_dedupKey`, and the tram-hiss throttle fix's `_lastClaimPassMs` in the production asset). `audio-layers.js` is superseded but kept, not deleted — moved to `Archive/audio-layers.js` (untouched otherwise) now that Step 8's parity check has passed, and `ab-compare.html` still imports it directly from there for comparison. Not a placeholder awaiting a Max/MSP + RNBO patch set; that path is dropped
- Tram markers not rendering on map — known cosmetic issue, deprioritised
- ALONGSIDE_RADIUS (20m) and ALONGSIDE_ANGLE (35°) are uniform across all layers — may need per-layer tuning after field testing

## Audio Layers (Phase 2 complete)

**Infrastructure Layers (procedurally generated):**
1. **Tram electrical** — Feeder crackle (HRTF spatial), comb-filtered hiss pool (6 slots, distinct delay times), powerline drone (dual-LFO, reverb)
2. **Water supply** — Proximity-scaled pulse on entry; fitting cluster drip; pipe crossing knock; alongside loop
3. **Sewage** — Deep bass rumble (distance-modulated); rhythmic gurgle below 20m; junction thud; pipe crossing; alongside loop
4. **Electricity grid** — 8-slot sawtooth pool (1490–1510Hz spread + beating); node cluster density gain; cable crossing snap; alongside loop
5. **Telecommunications** — 4-slot LFO-gated burst pool (density-modulated rate); node chirp + dwell handshake; cable crossing click; alongside loop
6. **Fernwärme** — 60Hz sine + tremolo; bearing-panned StereoPanner; 30m radius; crossing burst; alongside loop

**Shared density reverb:** 5 layers feed a shared convolver whose wet level scales with active layer count (`pow((density-1)/5, 1.5) * 0.07`, ≈0.006–0.07 — corrected from a previously-stated 0.007). Dense infrastructure zones feel spatially richer.

**District Musical Theme:** Phase 3 scope — a distinct workstream, not one of the 24 instruments (was 23; see `docs/Implementation_Plan.md` v1.2, Step 9). Not yet built.

**Future Expansion (Districts 2-6):** Each district receives unique musical theme. Same 6 infrastructure layers with district-specific sonic character.

## Engine Modules (src/)

Both are ES modules with no DOM dependencies. Serve from project root via `npx vite --host`.

### TramEngine (`src/tram-engine.js`)
Singleton, default export. Fetches live tram departures from `transport.opendata.ch`, interpolates positions between stop pairs every 10 seconds.

```javascript
import TramEngine from './src/tram-engine.js';
TramEngine.start();                        // begin 10s update loop
TramEngine.stop();                         // halt loop
TramEngine.getState();                     // → { trams: [{line, lat, lng, fromStop, toStop, progress, delay}], lastUpdated: Date, isStale: bool }
TramEngine.onUpdate(cb);                   // cb(state) on each refresh
TramEngine.getDistanceToPoint(lat, lng);   // → [{tram, distance}] sorted nearest-first
TramEngine.setUpdateInterval(ms);          // change refresh rate
```

### ProximityEngine (`src/proximity-engine.js`)
Singleton, default export. Loads all 7 GeoJSON files in parallel, computes proximity results for all 6 infrastructure layers.

**Split into two halves (2026-10-10), decoupling listener-driven layers from the 10s TramEngine tick:**

```javascript
import ProximityEngine from './src/proximity-engine.js';
await ProximityEngine.init();   // loads substations + all per-Kreis parts of the 6 layers (public/lk/, via src/lk-data.js) — each layer arrives merged, in the same order the old single lk-*.geojson files had

// Tram-tick entry point — call on every TramEngine.onUpdate. Tram <-> feeder distance
// only; no listener position needed for `triggered` (that's tram-based). Caches its
// result internally (feeders + substations) so calculateListener() can read it between
// tram ticks without recomputing.
ProximityEngine.calculateTrams(tramState, listenerLat, listenerLng);
// → { substations: [...], feeders: [...annotated with dist/inListenerRange if listener known], allFeeders: [...unannotated] }

// GPS-fix entry point — call on every sufficiently-large GPS fix (index.html throttles
// to EVAL_STEP_M = 1.5m via runListenerPass()). Everything except tram/feeder state:
// drone distance + the five infrastructure layers. Feeders come from the last
// calculateTrams() result, re-annotated with the listener's current distance.
ProximityEngine.calculateListener(listenerLat, listenerLng, heading, speed);
// → {
//     substations, feeders,           // from the cached calculateTrams() result
//     nearestPowerlineDist,            // metres to nearest tram trasse segment
//     water:       { pipes:    [{id, midLat, midLng, dist, triggered, crossing, alongside}],
//                    fittings: [{id, lat, lng, dist, triggered}] },
//     sewage:      { pipes:     [{...crossing, alongside}],
//                    junctions: [{id, lat, lng, dist, triggered}] },
//     electricity: { nodes:  [{id, lat, lng, dist, triggered}],
//                    cables: [{...crossing, alongside}] },
//     telecom:     { nodes:  [{id, lat, lng, dist, triggered}],
//                    cables: [{...crossing, alongside}] },
//     fernwaerme:  { pipes: [{...crossing, alongside, bearing}] },  // bearing = 0–360° from N
//   }
// Layer arrays are empty when listenerLat/Lng is null.

// Combined convenience wrapper (initial snapshot, tests, ab-compare.html) — calls both
// halves in sequence and returns calculateListener()'s shape. Still works exactly as
// before for any caller that hasn't moved to the split API.
ProximityEngine.calculate(tramState, listenerLat, listenerLng, heading, speed);
```

Every feature's `dist` is now rounded to 0.5m resolution (was 1m). Feeder results carry
`inListenerRange` (listener within `FEEDER_LISTENER_RADIUS`) separately from `triggered`
(tram-based) — `InstrumentLayers.updateFeeders()`/`update()` gate audio on
`triggered && inListenerRange === true`, not `triggered` alone. The old `ON_TRAM_SPEED`/
`onTram` speed-mode check was dead code (nothing read it) and has been removed.

**Radii tightened to a uniform 20m almost everywhere (2026-10-10, Robin's own field-by-ear
pass — see "Current State" below):**
- Substation radius: 150m (tramCount = trams within this range) — tram-based, unchanged
- Feeder trigger radius: 50m (tram-only, unchanged) — `FEEDER_LISTENER_RADIUS` (listener-side
  audio gate) narrowed 50m→20m
- Drone fade: 20m→5m linear from nearest tram trasse segment — unchanged
- Water: 20m pipe / 20m fitting (was 50m/25m — the two are now equal, where they used to differ)
- Sewage: 20m pipe (was 80m) — note this is `ProximityEngine`'s crossing/alongside trigger
  gate; `sewage-rumble.js`'s own continuous-bed radius is a separate constant, tightened to
  5m, not 20m — confirmed intentional by Robin (see the instrument-falloff list below)
- Electricity: 20m nodes / 20m cables (was 40m/40m)
- Telecom: 20m nodes / 20m cables (was 25m/30m — 25m itself was only days old, from the
  2026-10-07 tuning pass; now folded into the uniform 20m)
- Fernwärme: 20m pipes (was 30m)

**Per-instrument falloff radii also tightened in the same pass** (independent constants
inside `src/instruments/*.js`, separate from `ProximityEngine`'s trigger gates above — see
`feeder-crackle.js`'s header comment for why that split exists): `feeder-crackle.js`'s
`CRACKLE_FALLOFF_RADIUS` 150m→20m; `electricity-oscillator-pool.js`'s `ELEC_CABLE_RADIUS`
40m→20m and its node-cluster-density gate 30m→20m; `fernwaerme-thermal.js`'s `RADIUS_M`
30m→20m; `telecom-burst-pool.js`'s `CABLE_RADIUS` 30m→20m; `telecom-node-chirp.js`/
`telecom-node-handshake.js`'s falloff radii 25m→20m (the 25m value was itself only days
old); `tram-hiss-pool.js`/`tram-hiss-voice.js`'s `RADIUS` 25m→20m; `water-proximity-pulse.js`
collapsed its pipe/fitting distinction (was 50m/25m) to a flat 20m for both. The one
exception: `sewage-rumble.js`'s `RADIUS_M` went 80m→**5m**, not 20m — tighter than
everything else. **Confirmed intentional by Robin.**

### InstrumentLayers (`src/instrument-layers.js`) — what `index.html` runs on in production
Default export. Orchestrates the 17 `src/instruments/*.js` instances that voice all 24 behaviours across 6 layers (Steps 1–7). Same public shape as the superseded `AudioLayers` module below, so the lifecycle and call pattern are identical:

```javascript
import InstrumentLayers from './src/instrument-layers.js';
InstrumentLayers.init(audioContext);                                    // call on Start — builds the master chain first, then the shared reverb bus, then all 17 instances
InstrumentLayers.update(proximity, listenerLat, listenerLng, heading);  // call on every listener pass (index.html's runListenerPass(), throttled to EVAL_STEP_M=1.5m GPS movement) — proximity is ProximityEngine.calculateListener()'s shape, NOT tied to the 10s TramEngine tick any more (2026-10-10)
InstrumentLayers.updateFeeders(feeders, listenerLat, listenerLng, heading); // call on every TramEngine tick (feeders = ProximityEngine.calculateTrams() result's `.feeders`) — feeder crackle/hiss only, independent of update()'s listener-layer work
InstrumentLayers.onListenerMove(lat, lng, heading);                     // call on GPS fix — updates hiss panner positions between tram ticks
InstrumentLayers.stop();                                                // destroy()s all instances, tears down reverb bus + master chain
InstrumentLayers.LAYER_ENABLED                                          // { tram, water, sewage, electricity, telecom, fernwaerme }
InstrumentLayers.setLayerEnabled(key, bool);                            // mute/unmute — index.html's MUTE buttons
InstrumentLayers.setLayerLevel(key, 0..1);                              // fader — index.html's per-layer vertical sliders
InstrumentLayers.getLayerLevel(key);                                    // → fader value (0-1), never the trim-adjusted gain
InstrumentLayers.getLayerMeter(key);                                    // → current peak (0-1), post-trim/pre-master — index.html's meter bars
InstrumentLayers.setMasterVolume(0..1);                                 // final output-level trim, post-limiter — index.html's rotary knob
InstrumentLayers.getMasterVolume();                                     // → knob value (0-1)
```

**Signal chain (`feature/layer-trim`):** each layer's instruments feed a per-layer `GainNode` bus (the mixer fader, `setLayerLevel`/`getLayerLevel`), whose gain is `fader × LAYER_TRIM_DB[layer]` as a linear multiplier — a fixed, measured-not-tuned per-layer trim from a calibration run (tram -21.3dB, water +7.5dB peak-matched, sewage +4.0dB, electricity -6.0dB (was 0.0dB reference — reduced by Robin's field-by-ear request, 2026-10-07, see "Current State"), telecom -7.3dB, fernwaerme -10.7dB; electricity's own separate `FIELD_TRIM_DB=-9` in `electricity-oscillator-pool.js` is untouched). `getLayerLevel()` still returns the bare fader value (0–1), never the trim-adjusted gain. Every layer bus and the shared reverb's output now join a master chain instead of connecting to `ctx.destination` directly: `_masterMakeup` (fixed `MASTER_MAKEUP_DB=+12`, make-up for the net-negative trims) → `_limiter` (a `DynamicsCompressorNode` run as a fast limiter — threshold -1dB, knee 0, ratio 20:1, 3ms attack, 100ms release; not a true brickwall) → `_masterVolume` (a `GainNode` driven by `index.html`'s rotary knob next to the Listener Position card, `setMasterVolume`/`getMasterVolume`, 0..1 — final output-level trim, deliberately placed AFTER the limiter so turning it down doesn't change what signal the limiter sees, `feature/master-volume-knob`, merged 2026-10-07) → `ctx.destination`. Per-layer meter analysers still tap each bus pre-master (unaffected by the makeup/limiter/master-volume stages), so the mixer's meters now read post-trim levels. Mute is applied at the bus: `setLayerEnabled(key, false)` ramps the layer's bus gain to 0 and back to fader × trim on enable, because muted tram hiss voices are never released by the instrument path (`fix/mute-bus-gain`, merged 2026-10-06). `setLayerLevel` while muted stores the fader without unmuting, and `getLayerMeter` reads zero while muted.

Three things are deliberate redesigns/fixes, not parity ports — see `docs/Implementation_Plan.md` Steps 4/5: tram hiss is a persistent per-feeder-identity pool (`tram-hiss-pool.js`), not production's stateless nearest-N reassignment; sewage's gurgle/alongside retunes its burst to a circle-of-fifths note (`sewage-gurgle.js`) instead of production's fixed 100Hz; and `tram-drone.js` no longer has its own private convolver (the "private convolver reverb" in the AudioLayers description below) — it sends only into the shared density reverb bus now, so that bus is the only reverb anywhere in the live app. Everything else below is strict parity — the per-layer synthesis descriptions still hold, they're just voiced by the new classes now, not `audio-layers.js`'s inline functions.

### AudioLayers (`Archive/audio-layers.js`) — superseded, archived as reference
Singleton, default export. The original Web Audio API synthesis for all 6 layers — `index.html` no longer imports this (`InstrumentLayers` above replaced it in production as of the Step 8 merge, 2026-10-02). Rather than delete it, it was moved untouched from `src/` to `Archive/audio-layers.js` once the field walk passed, kept as the field-tested reference implementation. `ab-compare.html` still imports it directly from its new path for its Path A comparison. Same lifecycle shape as `InstrumentLayers` (`init`/`update`/`onListenerMove`/`stop`/`LAYER_ENABLED`) — the values below describe its design and were the parity target `src/instruments/*.js` was built against.

**Per-layer synthesis:**
- **Tram electrical:** feeder crackle (6-burst noise, HRTF spatial, debounced per feeder ID), comb-filtered hiss pool (6 nodes, distinct delay times 2.3–8.9ms), drone (110/112Hz dual-LFO ±8Hz, powerline proximity 20m→5m), private convolver reverb + shared density reverb send
- **Water:** proximity-scaled bandpass pulse on entry (pipe 800Hz / fitting 1200Hz, 30s cooldown, gain 0.04–0.18 by distance); fitting cluster drip rate (2800Hz, ±25% jitter, up to 3Hz); pipe crossing knock (380Hz); alongside knock loop (~3.5s ±30%)
- **Sewage:** looped lowpass rumble (gain by distance, 80m); rhythmic gurgle below 20m (100Hz, random 1.25–5s); junction thud on entry (55Hz, 10s cooldown); pipe crossing transient (200Hz); alongside loop (~4s ±35%); shared density reverb send
- **Electricity:** 8-slot sawtooth pool (1490–1510Hz spread, +3Hz beating per slot, LFO amplitude modulation); node cluster density gain multiplier (1.0–1.8× at 5+ nodes within 30m); cable crossing snap (2200Hz); alongside loop (~5s ±40%); shared density reverb send
- **Telecom:** 4-slot LFO-gated burst pool (5000–6800Hz HP, 22/38/54/78Hz gate rates); cable density modulates rate 0.5–2.0×; node-entry chirp (2→4kHz, debounced); node dwell handshake after 5s (1→8kHz, 8s cooldown); cable crossing click (3500→6000Hz); alongside loop (~4s ±45%); shared density reverb send
- **Fernwärme:** 60Hz sine + tremolo LFO (0.3Hz, ±0.4 carrier gain — multiplicative, prevents bleed); StereoPanner driven by `nearestSegmentBearing` relative to heading; 30m radius, 0.4s ramp-in; crossing burst (60Hz, 0.5s) through panner; alongside loop (~6s ±40%); shared density reverb send

**Shared density reverb (`_initSharedReverb`):**
- 5 continuous-gain nodes (drone, sewage, elecMaster, telecomBurstMaster, fernMaster) all connect to `_sharedReverbBus` → ConvolverNode (1.8s IR) → `_sharedReverbOut` → destination
- `_sharedReverbOut.gain` = `pow((density−1)/5, 1.5) × 0.07`, computed each tick from active layer count (0–6); kicks in at 2+ overlapping layers; slow TC 2.5s

**Line-crossing / alongside detection (`extendLinesWithMovement`):**
- Applied to all 5 LineString layers (water pipes, sewage pipes, electricity cables, telecom cables, fernwärme pipes)
- `crossing`: cross-product sign test on listener movement vector vs each segment (`segsCross`)
- `alongside`: acute angle between movement vector and nearest segment < 35°, within 20m (`nearestSegAngleDeg`)
- All extended computations happen BEFORE `_prevCalcLat/Lng` is updated each tick
- `MIN_MOVE_METRES = 0.5` — prevents spurious events on GPS jitter

**Note on `_sharedReverbBus` init order:** `_initSharedReverb()` must be called first in `init()` — all layer inits reference `_sharedReverbBus` when connecting their send.

### GPS Listener (inline in `index.html`)
Note: `index.html` contains **no audio synthesis code**. All synthesis (including tram electrical) lives in the `src/instruments/*.js` classes, orchestrated by `instrument-layers.js` as of Step 8. GPS fix calls `InstrumentLayers.onListenerMove(lat, lng, heading)` to update hiss panner positions between tram ticks.
Live GPS via `navigator.geolocation.watchPosition()`. No separate module. The watch is created by `startGpsWatch()`: once at page load (so the map centres before Start) and again from the Start handler whenever Stop has cleared it. It is idempotent — a live watch id is never replaced — so repeated Stop/Start cycles cannot stack watchers. Stop clears it with `clearWatch` (`fix/restart-gps-watch`, merged 2026-10-06).

**Listener proximity pass, decoupled from the TramEngine tick (2026-10-10):** `handleFix()` calls `runListenerPass()` whenever the listener has moved ≥`EVAL_STEP_M` (1.5m) since the last pass — this calls `ProximityEngine.calculateListener()` and `InstrumentLayers.update()`, so the five listener-driven layers (water/sewage/electricity/telecom/fernwärme) and the feeder-crackle/hiss audibility check now refresh on every sufficiently-large GPS fix, not just every 10s `TramEngine` tick like before. `TramEngine.onUpdate()`'s own handler now calls `ProximityEngine.calculateTrams()` and `InstrumentLayers.updateFeeders()` instead — tram↔feeder state only (feeder marker colours, `triggered`), decoupled from everything listener-driven. The `[PROXIMITY]`/`[FIRST TICK]` log lines and the trigger overlays moved from the tram-tick handler into `runListenerPass()` accordingly, since they describe listener-side state.

- Updates `realLat` / `realLng` / `realSpeed` on every fix
- `realHeading` updated via `deviceorientation` event (`event.alpha`, 0–360°)
- Moves listener marker on Leaflet map
- Follows position at zoom 19 while `following = true` (Start → Stop)
- Logs each fix to on-screen log panel via `appendLog`
- "Simulate Walk" toggle button (`feature/simulated-walk`) replaces real GPS/compass with `src/sim-walker.js`'s randomised walk along `public/data/processed/walk-graph.json` (a street-like graph built from water pipes by `scripts/build-walk-graph.js`) — real `watchPosition`/`deviceorientation` callbacks early-return while a `simActive` flag is set, so simulated and real fixes can't fight each other; everything downstream of the fix (map marker, `ProximityEngine`, `InstrumentLayers`, overlays, mixer) is unchanged either way. `TramEngine` still polls live tram data regardless.

## RNBO Integration — DEPRECATED (July 2026)

**This section is historical. Do not follow it.** Max/MSP → RNBO → WASM/AudioWorklet was dropped as the production audio path in July 2026. See `docs/Technical_Architecture_v5.md` ("Architecture Decision: Dropping Max/MSP + RNBO") for why, and `docs/Implementation_Plan.md` for what replaced it — self-contained Web Audio instrument modules authored directly in JavaScript, with paired HTML control surfaces. The Max/MSP + RNBO licence budget line was removed entirely, not deferred (`docs/Project_Plan_v3_5.md`). The 19 Max for Live patches that existed before this pivot are archived at `docs/archive/max/` and `max/` (all headed "superseded, retained as sonic specification").

The workflow that used to be described here (design in Max/MSP with RNBO objects → export Web target → `createDevice` from RNBO JS API → connect to `pannerNode` → control via `device.parametersById`) is not in use and should not be reintroduced without re-reading the architecture decision above first — it was dropped for stated reasons (cost, and single-runtime authoring/deployment), not lost or forgotten.

**Current state:**

- Web Audio API direct synthesis is the confirmed production path — not a placeholder, not pending a native-audio toolchain
- All tram audio (crackle, hiss pool, drone, reverb) lives in the `src/instruments/*.js` classes, orchestrated by `src/instrument-layers.js` and that's what's live in `index.html`, which contains no synthesis code itself. `audio-layers.js` is superseded and has been moved to `Archive/audio-layers.js`, kept as the reference implementation rather than deleted (see the "InstrumentLayers"/"AudioLayers" entries in Engine Modules, above)
- Cloud Run service URL: https://hidden-infrastructures-zurich-50944718104.europe-west2.run.app/ — **production traffic has been on Step 8's change since 2026-10-02**: `step-8-reintegration` merged to `main` (commit `646b8a3`) after two field-walk rounds (electricity -9dB trim, tram-hiss throttle fix) came back clean; confirmed live by inspecting the deployed bundle directly, not just by the build reporting success (see `docs/Implementation_Plan.md` Step 8, and the standing gotcha below for why that extra check matters here specifically). The `step8`-tagged test revision (predated the merge, had gone redundant) has been cleaned up: tag removed via `gcloud run services update-traffic ... --remove-tags=step8` and the orphaned revision deleted, 2026-10-02
- **Since then (2026-10-03), three more feature branches merged to `main` and deployed**, each confirmed live via `gcloud builds describe` reaching `SUCCESS` and `status.traffic` showing `latestRevision: true` (not just a successful build — see the standing gotcha below): the single-reverb-bus fix (`fix/single-reverb-bus`, commit `76bfc77` — `tram-drone.js`'s private convolver removed, the shared density reverb bus is now the only reverb); the per-layer mixer's calibration trims + master makeup/limiter (`feature/layer-trim`, merged in the same push as the next two — see the "InstrumentLayers" entry in Engine Modules, above, for the signal chain and trim table); the "Simulate Walk" toggle (`feature/simulated-walk` — see the GPS Listener entry below); and a mixer styling tweak (`feature/mixer-colour` — bold channel labels, fader `accent-color` matched to layer colour). Final pushed commit: `116f6dd`, live revision `hidden-infrastructures-zurich-00072-rkj`. **Onsite check, 2026-10-06:** Robin reports the app works after the mute-bus fix (`fix/mute-bus-gain`) and the GPS re-subscribe fix (`fix/restart-gps-watch`), both deployed as `hidden-infrastructures-zurich-00074-xjw`. The items below — the trims, the limiter, the simulated walk and `accent-color` rendering — are still not confirmed by ear or by browser check — the trims, the limiter, the simulated walk's marker/audio behaviour, and whether `accent-color` even renders on a `slider-vertical` input in Chromium are all still open field-test items (see Next Steps, below). `feature/layer-calibration` (the measurement tool these trims came from) is deliberately NOT merged — it's a dev-only tool, not part of the live app
- **Standing gotcha — "deploy succeeded" is not proof production updated.** Found 2026-09-27: this service's Cloud Run traffic target can get pinned to a fixed revision name instead of tracking `latestRevision: true` — when that happens, the Cloud Build trigger's `gcloud run services update` step keeps building and deploying healthy new revisions on every push to `main`, but none of them ever receive traffic. This ran silently for three weeks (Sep 3–27) before being noticed and fixed. Check `gcloud run services describe hidden-infrastructures-zurich --project hidden-infrastructures-zurich --region europe-west2 --format="yaml(status.traffic)"` any time someone reports "I don't see the change" despite a successful deploy — the 100% entry must show `latestRevision: true`, not a bare `revisionName`. Fix: `gcloud run services update-traffic hidden-infrastructures-zurich --project hidden-infrastructures-zurich --region europe-west2 --to-latest`

---

## Current State (October 2026)

Phase 2 complete on `main` branch, deployed to Cloud Run. Phase 3 (instrument architecture rebuild, replacing `audio-layers.js` — see `docs/Implementation_Plan.md`) is **complete and merged**: interface contract resolved (Option A, Step 1); electricity, water, tram, sewage, telecom, and Fernwärme (Steps 2–7) fully rebuilt as `src/instruments/*.js` classes, all 24 behaviours built; `index.html` reintegrated onto them via `src/instrument-layers.js` (Step 8). **`step-8-reintegration` merged to `main` on 2026-10-02 (commit `646b8a3`) and is live in production** — two field-walk rounds found real issues and both were fixed before merging: the electricity layer read as too loud overall, trimmed -9dB at its master gain stage (`src/instruments/electricity-oscillator-pool.js`, `FIELD_TRIM_DB`); and audio glitched while riding a tram, traced to unthrottled claim/steal churn in the tram-hiss pool at GPS-fix frequency, fixed with a 500ms rate limit (`src/instruments/tram-hiss-pool.js`, `CLAIM_THROTTLE_MS`). The second round came back clean, satisfying Step 8's "Done means" gate. Deployment was verified by inspecting the live production JS bundle directly for code fingerprints (`InstrumentLayers`, `_dedupKey`, `_lastClaimPassMs`) — not just by the build reporting success, since a prior Cloud Run traffic-pinning bug had silently decoupled "build succeeded" from "users see it" for three weeks (see the "standing gotcha" bullet under RNBO Integration → Current state, above). The list below still describes the per-layer sound design as built (values, not implementation) — the design values are unchanged between `Archive/audio-layers.js` (archived reference, superseded, moved from `src/` once the field walk passed) and `src/instruments/*.js` (parity ports now live, with two flagged deliberate redesigns — see the "InstrumentLayers" entry in Engine Modules, above).

**Four more things merged to `main` since Step 8** (2026-10-02 through 2026-10-03), stacked on top of the above. Robin's onsite check on 2026-10-06 reports the app works after the mute and GPS fixes below; the detailed checks of the trims, limiter and simulated walk are still open (see Next Steps): (1) `tram-drone.js`'s private convolver reverb was removed — the shared density reverb bus is now the only reverb anywhere in the app (`fix/single-reverb-bus`); (2) a per-layer mixer strip replaced the old on/off layer toggles — mute, a 0–1 fader, and a live meter per layer (`feature/layer-mixer`, see `setLayerEnabled`/`setLayerLevel`/`getLayerLevel`/`getLayerMeter` in the "InstrumentLayers" entry under Engine Modules); (3) each layer's fader now carries a fixed, *measured* calibration trim (`LAYER_TRIM_DB` — tram -21.3dB, water +7.5dB peak-matched, sewage +4.0dB, electricity 0.0dB reference at the time, telecom -7.3dB, fernwaerme -10.7dB — electricity's value has since changed, see below), and every layer bus plus the shared reverb output now feeds a master chain (+12dB makeup gain → a `DynamicsCompressorNode` run as a fast limiter → destination) instead of connecting to destination directly (`feature/layer-trim` — the trims came from `calibrate-layers.html`, a dev-only measurement tool on the separate, deliberately-unmerged `feature/layer-calibration` branch); (4) a "Simulate Walk" toggle button drives the whole app from `src/sim-walker.js`'s randomised walker instead of real GPS/compass, for testing away from Zürich (`feature/simulated-walk`, see the GPS Listener entry below). See the "standing gotcha" area under RNBO Integration → Current state, above, for exactly which commits/revisions this corresponds to.

**Five more things merged to `main` and deployed 2026-10-07**, on top of the mute-bus (`fix/mute-bus-gain`) and GPS re-subscribe (`fix/restart-gps-watch`) fixes Robin confirmed onsite 2026-10-06: (1) electricity's mixer trim dropped from the 0.0dB reference above to **-6.0dB**, per Robin's field-by-ear request (`tune/electricity-telecom`, commit `e62b0c0` — `electricity-oscillator-pool.js`'s own separate `FIELD_TRIM_DB=-9` is untouched); (2) telecom's node-trigger radius (`TELECOM_NODE_RADIUS` in `src/proximity-engine.js`) narrowed 40m → 25m, and both `telecom-node-chirp.js` and `telecom-node-handshake.js` — previously fixed peak gain anywhere in range, no distance scaling at all — gained a squared proximity falloff curve matching `feeder-crackle.js`'s established precedent (same commit `e62b0c0`); (3) a follow-up commit (`c3ba72b`, same branch) cut both instruments' peak gain a further **-9dB** (0.08→~0.0284 chirp, 0.18→~0.0639 handshake), also per Robin's field-by-ear request; (4) a master-volume rotary knob next to the Listener Position card (`feature/master-volume-knob`, commit `f64fb8a`) — drag vertically (Pointer Events) or arrow keys, wired to a new `_masterVolume` GainNode inserted *after* `_limiter`, before `ctx.destination` (see the "InstrumentLayers" signal-chain paragraph above) — and in the same commit, the "Trams within 150m" and "Nearest Feeder Dist" cards were removed from `index.html`, since Robin no longer wanted them in the UI; (5) the "HISS VOICE INSTRUMENT →" link was removed from the main page (`fix/remove-hiss-voice-link`, commit `623b690`) — `instruments/hiss-voice.html` itself is untouched, still reachable directly. All four branches merged cleanly (no conflicts) via `git merge --no-edit`, pushed as `fed1532..79ca3f8`, confirmed live: Cloud Build `9c14571a` → `SUCCESS`, Cloud Run revision `hidden-infrastructures-zurich-00075-h7f` at 100% traffic with `latestRevision: true` (not just a successful build — see the standing gotcha below). **None of this batch has been confirmed by ear or by browser check yet** — same open-field-test status as the trims/limiter/simulated-walk items below (see Next Steps).

**2026-10-10 — Robin's own direct field-tuning pass on `main`** (not a branch merge — edited and committed directly), two changes:

1. **Nearly every proximity radius tightened to a uniform 20m.** `ProximityEngine`'s trigger gates (`FEEDER_LISTENER_RADIUS`, water, sewage, electricity, telecom, fernwärme — see the ProximityEngine entry under Engine Modules, above, for the full before/after table) and most per-instrument falloff-radius constants (`feeder-crackle.js`, `electricity-oscillator-pool.js`, `fernwaerme-thermal.js`, `telecom-burst-pool.js`, `telecom-node-chirp.js`, `telecom-node-handshake.js`, `tram-hiss-pool.js`, `tram-hiss-voice.js`, `water-proximity-pulse.js`) all converged on 20m — a sharp reduction from the varied 25–150m values each had carried individually (some only days old, from the 2026-10-07 tuning pass). One exception: `sewage-rumble.js`'s own continuous-bed radius went to 5m, not 20m — **confirmed intentional by Robin**.
2. **`ProximityEngine.calculate()` split into `calculateTrams()` + `calculateListener()`**, decoupling the five listener-driven layers (and feeder-crackle/hiss audibility) from the 10s `TramEngine` tick they were previously stuck waiting for. `index.html` now runs a `runListenerPass()` on every GPS fix that moves the listener ≥1.5m (`EVAL_STEP_M`), calling `InstrumentLayers.update()` far more often than every 10s; `TramEngine.onUpdate()`'s handler now only updates tram↔feeder state via the new `InstrumentLayers.updateFeeders()`. `calculate()` is kept as a combined wrapper for any caller (`ab-compare.html`) that hasn't moved to the split API — unaffected. Also: feature distances now round to 0.5m (was 1m), and feeders carry `triggered` (tram-based) separately from `inListenerRange` (listener-based) — audio gates on both together, not `triggered` alone. Dead `ON_TRAM_SPEED`/`onTram` code (unread anywhere) was removed in the same pass.

Committed directly to `main`, build-verified (`npx vite build`, `node --check` on all 13 touched files) — **not yet deployed or field-tested by ear**; this is a significant behavioural change (most layers now trigger roughly 10× closer than before, and far more responsively between tram ticks) that needs an actual walk to confirm before it's trusted.

All 6 audio layers implemented with event-driven synthesis:
- Feeder hiss (6-node comb-filter pool, HRTF spatial) ✅
- Feeder crackle (debounced per feeder ID, speed-mode detection) ✅
- Drone (powerline proximity 20m→5m, dual-LFO, reverb) ✅
- Water (proximity-scaled pulse, fitting drip, crossing knock, alongside loop) ✅
- Sewage (rumble, gurgle, junction thud, crossing, alongside) ✅
- Electricity (8-slot pool, density gain, crossing snap, alongside) ✅
- Telecom (burst pool, dwell handshake, crossing click, alongside) ✅
- Fernwärme (bearing panner, 20m radius — was 30m, see "Current State", crossing, alongside) ✅
- Shared density reverb (0–6 layers → 0–0.07 wet) ✅
- Line-crossing/alongside detection on all 5 LineString layers ✅
- Tram markers not rendering on map — known cosmetic issue, deprioritised

<!-- COUNTS:BEGIN -->
| Layer | Total features | By geomType | Size (all parts) | Parts | Largest part |
|---|---|---|---|---|---|
| `lk/sewage/` | 36,913 | pipe: 36,913 | 13.65 MB (13,648,759 B) | 13 | kreis-1.geojson, 3.09 MB (3,086,687 B) |
| `lk/electricity/` | 71,688 | cable: 52,516, node: 19,172 | 26.95 MB (26,949,235 B) | 13 | kreis-1.geojson, 5.76 MB (5,761,862 B) |
| `lk/water/` | 58,974 | pipe: 42,588, fitting: 16,386 | 20.47 MB (20,467,105 B) | 13 | kreis-3.geojson, 3.82 MB (3,819,532 B) |
| `lk/tram/` | 23,223 | trasse: 17,390, node: 5,833 | 8.01 MB (8,011,783 B) | 13 | kreis-1.geojson, 2.42 MB (2,416,805 B) |
| `lk/telecom/` | 90,027 | cable: 74,012, node: 16,015 | 32.46 MB (32,462,148 B) | 13 | kreis-3.geojson, 5.83 MB (5,830,211 B) |
| `lk/fernwaerme/` | 1,965 | pipe: 1,965 | 833.6 KB (833,638 B) | 13 | kreis-4.geojson, 181.4 KB (181,379 B) |

**198 GeoShop orders processed** (55297–58432) · **282,790 total features** across 6 layers · **102.37 MB (102,372,668 B)** served in 78 per-Kreis parts · largest part `lk/telecom/kreis-3.geojson` at 5.83 MB (5,830,211 B) (17% of the 32 MiB limit).

*Generated by `scripts/generate-counts.js` from `data/processed/.processed-orders.json` and `public/lk/manifest.json` — do not hand-edit the content between the markers above and below.*
<!-- COUNTS:END -->

**Standing instruction — counts are generated, not hand-maintained.**

`scripts/generate-counts.js` reads `data/processed/.processed-orders.json` and every per-Kreis part under `public/lk/` (via `public/lk/manifest.json`), and rewrites the content between every matching pair of COUNTS marker comments it finds across the target docs (see `TARGET_DOCS` in that script — currently this file, `README.md`, `docs/Technical_Architecture_v5.md`, `docs/Project_Plan_v3_5.md`). It runs automatically at the end of both `scripts/import-new-tiles.js` and `scripts/extract-lk-geojson.js`, so counts regenerate whenever the data changes — there is no manual step left for anything inside a marker pair. It also prints a warning (does not fix) if a geomType that documentation says should be excluded from a file is nonetheless present — see `DOCUMENTED_EXCLUSIONS` in that script — and a warning if any served part reaches 24 MiB (75% of the Cloud Run limit), the script's one size threshold, added with the per-Kreis split.

Two things this script cannot reach, and still need a human:

- **Un-marked mentions.** `docs/Project_Plan_v3_5.md`'s Technical Stack → Data Sources (order count) and Critical Path → Phase 2 (order count/range) state figures inline in prose rather than in a marker block — correct these by hand when they drift; wrapping them individually wasn't done here because a fragment of a sentence isn't a natural home for a whole counts table.
- **Derived claims.** Any prose that computes something *from* these totals (a culling ratio, a "reduces from X to Y" claim) is not regenerated by this script even where it's marker-adjacent, because the script only knows the file counts, not what a document does with them. Re-check those by hand too.

Do **not** add `docs/phase2-data-layer.md` to `TARGET_DOCS` — it's an intentionally frozen iteration log, not a live figure; its staleness is flagged elsewhere rather than corrected.

**Standing instruction — version history goes in `docs/CHANGELOG.md`, not the document header.**

`docs/Project_Plan_v3_5.md` and `docs/Technical_Architecture_v5.md` each carry only their *current* version's "Changes from vX.Y" note near the top of the document, followed by a one-line pointer to `docs/CHANGELOG.md`. Every prior version's entry lives in `docs/CHANGELOG.md` instead (one section per document, newest-first, one subsection per version) — moved there verbatim, meta-commentary included, when this convention was introduced (2026-09). When either document's version bumps again: add the new entry to `docs/CHANGELOG.md` at the top of that document's section, and replace the header's "Changes from..." note with the new one (the old one moves to the changelog, it doesn't accumulate in the header). Footers keep only `Document Version` / `Last Updated` (plus, for Technical Architecture, `Author`/`Contact`/`Repository`/`Deployed`) — no changelog content there.

Audio lifecycle:
- Unlock Audio: ProximityEngine.init() + AudioContext.resume() only — no synthesis nodes
- Start: InstrumentLayers.init(ctx) — creates all nodes incl. shared reverb bus first; TramEngine.start()
- Stop: InstrumentLayers.stop() — full teardown of all layers + timers + cooldown maps; TramEngine.stop()

## Architecture decisions (confirmed)

- WebPd and Three.js dropped entirely
- RNBO/Max MSP **dropped entirely** (July 2026, not merely deferred) — Web Audio API instruments authored directly in JavaScript are the production path; see `docs/Technical_Architecture_v5.md`
- ListenerEngine simulation stripped out; live GPS via `watchPosition()` only
- pole-ping sound layer dropped
- district-theme: was deferred through Phase 1–2, now Phase 3 scope (see Key Data → District Musical Theme, and `docs/Project_Plan_v3_5.md`) — not deferred anymore
- Two-stage Docker build implemented (node:20-alpine → nginx:alpine)
- GeoJSON data files served via `public/` directory
- Cloudflare Tunnel used for HTTPS on Android Chrome during field testing

## Repo structure

`Archive/` directory holds deprecated WebPd/PureData patches, simulation engine, and prototype tests.
`public/` directory serves GeoJSON data to Vite build output.
`STARTUP.md` documents the two-terminal launch sequence.

## Key learnings from field testing

- GPS accuracy in urban environments settles to <1m with patience but starts at 20-30m — proximity radii need to tolerate this startup drift. **Open concern as of 2026-10-10:** most radii are now 20m (tightened from 25-150m, see "Current State") — the same size as, or smaller than, the GPS startup drift itself. Not yet field-tested; may mean nothing triggers reliably until GPS settles, or things flicker in/out of range on drift alone. Worth watching for specifically on the next field walk.
- TramEngine API URL required full Zürich prefix with encodeURIComponent on the complete station name
- ProximityEngine.calculate() must receive realLat/realLng explicitly — null defaults bypass the listener gate entirely and return empty arrays for all new layers. As of 2026-10-10, prefer calculateTrams()/calculateListener() (the split API) for new call sites — calculate() is now a combined wrapper kept for backward compatibility, not the primary path
- InstrumentLayers.update() (formerly AudioLayers.update()) key shape must match ProximityEngine.calculate() return shape — nested (proximity.water.pipes) not flat (proximity.waterPipes)
- InstrumentLayers lifecycle: init() on Start (not on Unlock Audio), full teardown in stop() with _initialized sentinel to guard against in-flight TramEngine ticks after Stop — same lifecycle AudioLayers used, carried forward deliberately in Step 8's reintegration
- Fernwärme tremolo: LFO must modulate a carrier gain (multiplicative), not the master gain (additive) — additive LFO bleeds through when master=0, producing sound before Start and after Stop
- Hiss pool comb delay times must be assigned per-slot at init — assigning them only at max buffer creation makes all slots sound identical
- onListenerMove() must be called on GPS fix to update hiss panner positions between 10s tram ticks — without it, panning freezes at last tram-tick heading
- The five listener-driven layers don't need to wait for the 10s TramEngine tick at all — only feeder/tram state does. 2026-10-10's split (calculateTrams()/calculateListener(), InstrumentLayers.update()/updateFeeders()) decoupled them, so water/sewage/electricity/telecom/fernwärme now refresh on every GPS fix that's moved the listener far enough (EVAL_STEP_M), not just every 10s
- extendLinesWithMovement() calls must all happen BEFORE `_prevCalcLat = listenerLat` update — otherwise crossing detection uses the wrong prev position
- _initSharedReverb() must be called first in init() — all 5 layer inits reference _sharedReverbBus when connecting their send; null reference if order is wrong
- Telecom cables were initially wired through plain proximityLines (no crossing/alongside); fixed by switching to extendLinesWithMovement — verify all LineString layers use the extended path
- GeoShop manifest must live in a tracked directory (data/processed/) not gitignored raw/ — otherwise import-new-tiles.js changes are lost on clone
- StereoPanner vs PannerNode HRTF for bass: Fernwärme uses StereoPanner (not HRTF PannerNode) because HRTF provides poor directional cues below ~200Hz — a 60Hz fundamental won't localise meaningfully with head-related transfer functions. StereoPanner gives usable left/right separation at bass frequencies. Apply this whenever adding spatial positioning to sub-200Hz sources

- **Stop clears the GPS watch, so Start must re-subscribe.** Caught after the first Stop → Start cycle lost location until a page reload. `startGpsWatch()` is idempotent and is called from both page load and Start.
- **Mute must act on the bus, not just the instruments.** Instrument silencing alone left tram hiss sounding after mute, because hiss voices are only released by `update()`, which is skipped while the layer is disabled.

## Next Steps (as of October 2026)

See `docs/Project_Plan_v3_5.md` (phase calendar, Timeline Reality Check) and `docs/Implementation_Plan.md` (instrument build order) for the current plan. In brief:

- Phase 3: interface contract resolved (Option A, ratified Step 1), both pool-paradigm checkpoints closed (Steps 4, 6); electricity, water, tram, sewage, telecom, and Fernwärme (Steps 2–7) fully rebuilt as real instrument classes — all 24 behaviours built (see `docs/instrument-reference.html`). Of the crossing/alongside consolidation's original 8 candidate rows, only electricity's and water's actually share `LineCrossingVoice` end-to-end — sewage's alongside (different sound) and telecom's crossing+alongside (different synthesis topology) each needed their own class, for unrelated reasons; see `docs/Implementation_Plan.md` Decision Point 4 for the full record. **Step 8 (reintegration) is done and merged**: `index.html` runs on `src/instrument-layers.js` in production as of 2026-10-02 (commit `646b8a3`), confirmed live in the deployed bundle. Two field-walk rounds found and fixed real issues (electricity -9dB trim, tram-hiss throttle) before the gate closed clean. `audio-layers.js` has been kept (not deleted) and moved to `Archive/audio-layers.js`, where `ab-compare.html` still imports it for Path A comparison; the now-redundant `step8` Cloud Run tag and its orphaned test revision have been cleaned up (2026-10-02)
- **New since Step 8, all merged to `main` and deployed 2026-10-02 to 2026-10-06** (see "Current State" and the "standing gotcha" area above for the full detail and commit hashes): the single-reverb-bus fix; the per-layer mute/fader/meter mixer; per-layer calibration trims + a master makeup-gain/limiter stage; the "Simulate Walk" toggle; and a mixer styling tweak (bold labels, fader `accent-color`). Confirmed onsite 2026-10-06 (Robin): the mute-bus fix and the GPS re-subscribe fix both work. The actual field-test work still open from this batch: confirm the six layers sound balanced against each other (that's what the calibration trims were for), confirm the limiter is transparent rather than audibly pumping, confirm a real Stop → Start cycle is click-free, watch whether the Simulate Walk marker stays on streets and triggers layers sensibly, and check whether `accent-color` even renders on a `slider-vertical` input in the browsers actually used (Android Chrome in the field, desktop Chrome for dev)
- **New since 2026-10-07, all merged to `main` and deployed** (see "Current State" above for the full detail and commit hashes): electricity's mixer trim cut to -6.0dB; telecom's node-trigger radius narrowed 40m→25m with a new sharper (squared) proximity falloff added to the chirp and handshake instruments, which previously had none; those same two instruments' peak gain cut a further -9dB; a master-volume rotary knob next to Listener Position (`setMasterVolume`/`getMasterVolume`, post-limiter `_masterVolume` GainNode); and two UI removals (the tram/feeder count cards, the Hiss Voice Instrument link). Confirmed deployed (Cloud Build `9c14571a` SUCCESS, Cloud Run revision `-00075-h7f` at 100% traffic) but **not yet confirmed by ear or by browser check** — the field-test work here is: does electricity now sit right against the other five layers, do the telecom node sounds actually feel "closer" with a sharper cutoff, does the knob's drag gesture feel usable on a touchscreen, and does the top bar look right with the two cards/link gone
- `calibrate-layers.html` (the measurement tool the trims came from) stays on its own `feature/layer-calibration` branch, deliberately not merged — it's a dev-only tool, not part of the live app. Re-run it if any instrument's gain-affecting constants change, so the trims stay matched to what's actually shipping
- **New since 2026-10-10, committed directly to `main` and deployed** (Robin's own edit, not a branch merge — see "Current State" above): nearly every proximity radius tightened to a uniform 20m (was 25-150m, varying per layer/instrument), and `ProximityEngine.calculate()` split into `calculateTrams()`/`calculateListener()` so the five listener-driven layers refresh on every GPS fix instead of waiting for the 10s TramEngine tick. **Not yet confirmed by ear or by browser check at all** — this is a bigger behavioural change than most prior tuning passes (radii collapsed to roughly a third of their previous size, on top of a responsiveness change), so the field-test priorities are: does 20m actually read as "close" rather than "GPS-noise-unreliable" (see the Key Learnings entry about the 20-30m GPS startup drift), and does the more-frequent listener-layer updates introduce any new audio glitching the old 10s-tick cadence happened to avoid. Sewage's rumble radius sitting at 5m rather than the uniform 20m is confirmed intentional (Robin), not an open question
- Field test the rebuilt layers + shared density reverb on the full Stadelhofen → Paradeplatz route (supersedes the old "field test Phase 2" item — Phase 2's implementation is what's being replaced)
- Calibrate alongside/crossing sensitivity and density reverb wet levels from real-world positions
- Fix tram markers not rendering on map (deprioritised cosmetic)
- District musical theme — deferred, unchanged
- Phase 4: PWA (Service Worker, manifest, offline caching), user testing, documentation, public launch — expected October 2026
