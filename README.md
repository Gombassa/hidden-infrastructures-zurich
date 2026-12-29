# Hidden Infrastructures: Zürich

Location-aware generative audio Progressive Web App that sonifies Zürich's
urban infrastructure as users move through the downtown District 1 area. All audio procedurally
generated via Web Audio API. No samples or pre-rendered assets. 

**Live:** https://hidden-infrastructures-zurich-50944718104.europe-west2.run.app/

## Current Status

Phase 2 complete. All 6 infrastructure layers working with event-driven audio and shared spatial depth.

| Layer | Synthesis | Events |
|---|---|---|
| Tram electrical | HRTF hiss pool (6 comb-filter slots), powerline drone (dual LFO), feeder crackle | Feeder entry crackle, drone on trasse proximity |
| Water | Proximity-scaled bandpass pulse (800Hz pipe / 1200Hz fitting), fitting drip rate | Entry pulse, pipe crossing knock, alongside loop, drip density |
| Sewage | Looped lowpass rumble (distance-modulated), rhythmic gurgle | Junction thud, pipe crossing, alongside loop, gurgle below 20m |
| Electricity | 8-slot sawtooth pool (1490–1510Hz spread, per-slot beating), density gain | Node entry, cable crossing snap, alongside loop |
| Telecom | 4-slot LFO-gated burst pool (22–78Hz), density-modulated rate | Node chirp, 5s dwell handshake, cable crossing click, alongside loop |
| Fernwärme | 60Hz sine + tremolo, StereoPanner driven by pipe bearing | Entry (20m, tightened from 30m 2026-10-10), pipe crossing burst, alongside loop |

**Shared density reverb:** active layer count (0–6) drives a shared convolver wet level (0→0.07). Dense infrastructure overlap — Bahnhofstrasse has tram + water + electricity + telecom — feels noticeably richer spatially.

**Line-crossing detection:** all 5 LineString layers (water pipes, sewage pipes, electricity cables, telecom cables, fernwärme pipes) detect when the walker's path crosses or runs alongside a line, firing layer-appropriate one-shot transients and looping alongside events.

## Audio architecture

All synthesis *shipped in production* is direct Web Audio API code — no Max/MSP, no RNBO, no compiled WASM patches; this is the confirmed production path, not a placeholder pending a native-audio toolchain. Each of the 24 sonic behaviours across the six layers (proximity pulses, crossing transients, alongside loops, oscillator/burst pools, continuous drones) is built as a self-contained instrument module (`src/instruments/*.js`) with a paired HTML control surface for hands-on sound design and MIDI-driven auditioning — Phase 3 is **complete**: the interface contract (Option A, ratified Step 1), all 24 behaviours across all six layers (Steps 2–7), and reintegration (Step 8) are all done. `index.html` runs on the new orchestrator, `src/instrument-layers.js`, in production — `step-8-reintegration` merged to `main` on 2026-10-02 after two field-walk rounds found and fixed real issues (electricity read too loud, trimmed -9dB; audio glitched riding a tram, fixed with a claim-rate throttle in the tram-hiss pool), both confirmed clean before merging. The original `src/audio-layers.js` is superseded; kept rather than deleted, it has moved to `Archive/audio-layers.js` as a field-tested reference. The District 1 musical theme remains a separate, not-yet-started workstream (Step 9). See `docs/Technical_Architecture_v5.md` for the interface contract writeup and `docs/Implementation_Plan.md` for the build plan. `max/` holds archived Max for Live specifications retained as sonic reference — not part of the current toolchain.

**Since Step 8 (2026-10-02/03):** `tram-drone.js`'s own private reverb was removed — the shared density reverb bus is now the only reverb in the app. A per-layer mixer strip (mute, 0–1 fader, live meter per layer) replaced the old on/off toggles, and each layer's fader now carries a fixed, *measured* calibration trim (tram -21.3dB, water +7.5dB peak-matched, sewage +4.0dB, electricity 0.0dB reference at the time, telecom -7.3dB, fernwaerme -10.7dB — electricity's value has since changed, see below) — every layer bus and the reverb output feed a master makeup-gain (+12dB) then a limiter (`DynamicsCompressorNode`) before destination, instead of connecting to it directly. A "Simulate Walk" toggle can drive the whole app from a randomised walker (`src/sim-walker.js`) along a street-like graph built from water-pipe geometry, for testing away from Zürich. The mute fix and GPS re-subscribe fix (2026-10-06) are confirmed working onsite; the trims, limiter and simulated-walk specifics are still to be confirmed. The dev-only measurement tool these trims came from (`calibrate-layers.html`) lives on its own `feature/layer-calibration` branch, deliberately not merged.

**Since 2026-10-07:** electricity's mixer trim was cut a further -6dB by ear. Telecom's node-triggered sounds (chirp, dwell handshake) — previously fixed-gain anywhere within a flat 40m trigger radius — now fade in over a narrower 25m radius with a sharper (squared) proximity curve, and their peak gain is cut a further -9dB. A rotary master-volume knob sits next to the Listener Position readout, dragged with mouse/touch or nudged with arrow keys, wired as a final output-level stage after the limiter. The "Trams within 150m"/"Nearest Feeder Dist" readouts and the Hiss Voice Instrument link are both gone from the main page. All deployed and confirmed live on Cloud Run, not yet confirmed by ear.

**Since 2026-10-10 (Robin's own direct edit on `main`, not a branch merge):** nearly every proximity radius across every layer collapsed to a uniform 20m — water, sewage, electricity, telecom, and fernwärme's trigger gates were previously 25–80m each, and most per-instrument falloff radii (feeder crackle, electricity, telecom, tram hiss) came down from 25–150m to match. One exception: sewage's continuous rumble bed sits at 5m, tighter than everything else — confirmed intentional. Separately, `ProximityEngine.calculate()` was split into `calculateTrams()` (tram↔feeder state, driven by the 10s TramEngine tick) and `calculateListener()` (the five infrastructure layers, now driven by GPS fixes instead of waiting on the tram tick) — the app should feel noticeably more responsive between tram updates. Deployed; not yet confirmed by ear or in the field — this is a bigger change than most prior tuning passes, both in how close things need to be and in how often they can now update.

## Running locally

See STARTUP.md for full instructions.

```bash
npm install
npx vite --host   # http://localhost:8080
```

For mobile GPS testing — push to main; Cloud Run redeploys automatically.

## Docker

```bash
docker build -t hidden-infrastructures .
docker run -p 8080:80 hidden-infrastructures
```

## Data

Infrastructure layers are served from `public/lk/`, one GeoJSON file per Kreis (district) per layer, indexed by `public/lk/manifest.json` — this keeps every response under Cloud Run's 32 MiB uncompressed limit. Load them through `src/lk-data.js` (`loadLayer('telecom')` etc.), which merges a layer's parts back into one FeatureCollection in canonical order. Figures below are regenerated by `scripts/generate-counts.js` (see `CLAUDE.md`'s standing instruction), run automatically at the end of `import-new-tiles.js` and `extract-lk-geojson.js`:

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

`public/data/processed/route-waypoints.json` — 75 pts, 2,682m route, Stadelhofen → Paradeplatz (legacy — drives tram interpolation, not the free-roam user experience).

To ingest new GeoShop tile deliveries:
```bash
node scripts/import-new-tiles.js
```

**Provenance:** all infrastructure geodata originates from Stadt Zürich's Open Government Data program (VBZ, WVZ, ERZ, ewz, SIA405 LKMap via GeoShop) and transport.opendata.ch; the Kreis boundaries used to split it (`data/processed/stadtkreise.geojson`) are Stadt Zürich OGD's Stadtkreise dataset (CC0). **Code license:** All rights reserved — see `LICENSE`. No open-source licence is granted; use, copying, modification, or distribution requires the copyright holder's express written permission.

## Architecture

```
src/
├── tram-engine.js         # Live tram positions (transport.opendata.ch, 10s poll)
├── proximity-engine.js    # Distance calc for all 6 layers; crossing/alongside detection — split into calculateTrams()/calculateListener() (2026-10-10)
├── instrument-layers.js   # Orchestrates src/instruments/*.js — what index.html runs on in production
├── sim-walker.js          # Randomised simulated walk ("Simulate Walk" toggle) for testing away from Zürich
└── instruments/           # One self-contained class per sonic behaviour (24 total)
```

`Archive/audio-layers.js` — original monolithic synthesis, superseded; kept (not deleted) as a reference, imported directly by `ab-compare.html`.

Key ProximityEngine capabilities: nearest-point-on-segment distance, spatial bounding-box culling, `extendLinesWithMovement()` (crossing + alongside detection for all LineString layers), `nearestSegmentBearing()` (Fernwärme panning), sewage junction clustering.

## Tech stack

- Web Audio API (synthesis, spatial audio, StereoPanner, PannerNode HRTF)
- Leaflet + Swisstopo basemap
- Vite (build)
- Docker + Nginx (containerised deployment)
- Google Cloud Run (hosting)
- transport.opendata.ch (live tram positions)
- Stadt Zürich open data / GeoShop (infrastructure geodata — see the counts table above for the current order count, which grows with each ingestion)

## Repository

https://github.com/Gombassa/hiddeninfrastructures-zurich
