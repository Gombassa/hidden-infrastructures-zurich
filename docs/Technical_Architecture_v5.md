# Hidden Infrastructures: Zürich — Technical Architecture

**Document version:** v5.13 — October 2026

**Changes from v5.12 (control-surface deployment claim corrected — un-reopens Decision #2):** The "Open questions — status" entry below for HTML control surfaces claimed they were "reachable on the deployed URL," reopening a decision that had been resolved as authoring-only by default. Checked directly against the live site (2026-10-11): `vite.config.js` only declares `index.html`/`infrastructure-map.html` as build entries, so `instruments/*.html` never reaches the Docker image. Hitting an instrument path on the live URL returns HTTP 200, but that's `nginx.conf`'s SPA fallback serving `index.html`, not the real file — confirmed by checking the response content (title, length), not just the status code. The claim was false; the decision reverts to resolved. See `docs/instrument-reference.html` for the same correction at its source.

**Prior version history moved to `docs/CHANGELOG.md`.**

---

# Executive Summary

This document describes the technical architecture for Hidden Infrastructures: Zürich, a location-based generative music application that sonifies six layers of urban infrastructure through spatial audio. The system combines real-time municipal data, procedural audio synthesis, and privacy-by-design principles to create an accessible public artwork requiring only a smartphone and headphones.

Coding and advanced technical implementations have been developed with the assistance of Anthropic Claude's coding agent. All sound design is conceived and created from the outset by the artist, with some code reviews and assistance from AI.

This document reflects the current implemented state as of July 2026. For code, see the [GitHub repository](https://github.com/Gombassa/hiddeninfrastructures-zurich).

The piece is an homage to the City and the principles enshrined in the Open By Default resolution of the City Council of 2021, enhancing accessibility and transparency through:

* Zero personal data collection — FADP/GDPR compliant by design
* Browser-based Progressive Web App — no app store barriers
* Real-time procedural audio synthesis via Web Audio API — no large data transfers
* Six infrastructure layers with spatial audio and interactive layer toggles
* Real-time data integration from [www.stadt-zuerich.ch](http://www.stadt-zuerich.ch) open data sources
* Offline-capable after initial load (planned — see Future Development Work)

---

# Development Status (July 2026)

All Phase 2 components are built, integrated, and deployed. The production audio path has narrowed from a two-toolchain plan (Web Audio placeholder + Max/MSP → RNBO production patches) to a single toolchain: browser-native Web Audio instruments authored and deployed in the same runtime. See "Audio Instrument Architecture" below for what that means and what's still an open decision.

## 1. Audio Synthesis Pipeline

**Production path: direct Web Audio API synthesis**

All six infrastructure layers are implemented as procedural synthesis in `src/audio-layers.js`. This is field-tested, confirmed working, and — as of July 2026 — the sole production audio path. Max/MSP and RNBO (Cycling '74) are no longer part of the toolchain (see "Architecture Decision: Dropping Max/MSP + RNBO" below).

**Spatial Audio**

Spatial positioning uses the Web Audio API PannerNode in HRTF mode for per-feeder hiss positioning (tram layer). Fernwärme uses a StereoPanner driven by the computed bearing from listener to the nearest pipe segment (relative to listener heading) — StereoPanner rather than HRTF because HRTF provides poor directional cues below ~200Hz; a 60Hz fundamental won't localise meaningfully with head-related transfer functions, and this reasoning applies to any future sub-200Hz source. GPS coordinates and compass heading from `DeviceOrientationEvent` determine bearing and distance to each source.

## 2. Core Engine Modules

**TramEngine** (`src/tram-engine.js`)

Polls transport.opendata.ch every 10 seconds for live tram departure times, then interpolates positions between stops at 15 km/h average speed. Built as a singleton with observer pattern. Handles API failures gracefully by retaining last known positions.

**ProximityEngine** (`src/proximity-engine.js`)

Loads all 7 GeoJSON files in parallel on `init()`. Calculates distances from listener to infrastructure elements using haversine and nearest-point-on-segment math. Returns structured proximity results for all 6 layers each `calculate()` call.

Key capabilities added in Phase 2:

- **Nearest-point-on-segment distance** for all LineString features — more accurate than endpoint or midpoint checks
- **Spatial culling** (`cullBounds`) — bounding-box pre-filter eliminates distant features before precise distance math
- **`extendLinesWithMovement()`** — applied to all 5 LineString layers (water pipes, sewage pipes, electricity cables, telecom cables, fernwärme pipes); adds `crossing` and `alongside` boolean flags per feature each tick using cross-product sign test (`segsCross`) and acute angle threshold (35°, ALONGSIDE_RADIUS 20m, MIN_MOVE_METRES 0.5)
- **Sewage junction clustering** — `computeSewageJunctions()` clusters pipe endpoints within 8m at init; junction proximity triggers distinct thud events
- **`nearestSegmentBearing()`** — computes bearing (0–360° from N) from listener to nearest point on nearest fernwärme pipe segment; returned in the pipe proximity result for stereo panning
- **Hydrant exclusion** — LKZ1322-MSU- water features filtered at parse time

**AudioLayers** (`src/audio-layers.js`)

All six audio layers as a single ES module singleton. Lifecycle: `init(ctx)` on Start creates all nodes; `stop()` performs full teardown. `onListenerMove(lat, lng, heading)` updates hiss panner positions on GPS fix between 10-second tram ticks. This is the module the instrument-architecture rebuild (below) will decompose.

**GPS Listener** (inline in `index.html`)

Live GPS via `navigator.geolocation.watchPosition()`. Compass heading via `DeviceOrientationEvent`. No synthesis code in `index.html`.

## 3. Audio Layer Implementations (current, pre-rebuild)

This section documents what `src/audio-layers.js` does today. It is the baseline the instrument rebuild in `docs/Implementation_Plan.md` works from — not a target architecture. Per-behaviour granularity is discussed below.

### Tram Electrical

- **Hiss pool**: 6 comb-filtered noise nodes, distinct delay times per slot (2.3–8.9ms), HRTF-positioned PannerNodes updated on GPS fix
- **Crackle**: debounced one-shot per feeder ID, proximity-scaled gain via a (1−t)² falloff over `CRACKLE_FALLOFF_RADIUS` (150m), speed-mode detection
- **Drone**: dual 110/112Hz oscillators, dual LFO sweep (0.017/0.023Hz ±8Hz), gain ramp on powerline proximity (20m→5m); private convolver reverb (2.0s, 3% wet)
- **Sends to shared density reverb bus**

### Water

- **Proximity pulse**: proximity-scaled bandpass burst on entry (pipe 800Hz 0.25s / fitting 1200Hz 0.08s), 30s cooldown; gain 0.04–0.18 by distance
- **Fitting cluster drip**: 2800Hz bursts at rate proportional to fitting count within 15m (up to 3Hz), ±25% jitter
- **Pipe crossing**: 380Hz knock one-shot, 3s cooldown
- **Alongside loop**: 380Hz knock at ~3.5s ±30% jitter while walking parallel to pipe within 20m

### Sewage

- **Continuous rumble**: looped lowpass noise (180Hz LP), gain ramped by nearest pipe distance (80m threshold, TC 1.5s)
- **Rhythmic gurgle**: 100Hz bandpass burst, random 1.25–5s interval, active below 20m
- **Junction thud**: 55Hz burst (0.6s, gain 0.14) on junction entry, 10s cooldown per junction
- **Pipe crossing**: 200Hz transient, 3s cooldown
- **Alongside loop**: gurgle rhythm ~4s ±35% jitter
- **Sends to shared density reverb bus**

### Electricity

- **Oscillator pool**: 8 slots, paired sawtooth oscillators per slot (1490–1510Hz spread, +3Hz beating), LFO amplitude modulation (0.4Hz ±0.008); slots claimed/released per node ID via a persistent `Set`-backed model (`_elecClaim`/`_elecRelease`) — first free slot wins, no swap-on-exhaustion logic
- **Node cluster density**: count nodes within 30m → gain multiplier 1.0–1.8× (5+ nodes = maximum density)
- **Master gain**: gates on node proximity, boosted by cable proximity (40m threshold)
- **Cable crossing snap**: 2200Hz bandpass noise (0.08s, gain 0.10), 3s cooldown
- **Alongside loop**: snap at ~5s ±40% jitter
- **Sends to shared density reverb bus**

### Telecom

- **Burst pool**: 4 noise sources, HP filtered at 5000/5600/6200/6800Hz per slot; each amplitude-gated by a slot-specific LFO (22/38/54/78Hz base rates); master gain from nearest cable proximity (30m threshold). Unlike the electricity pool, these 4 slots are always running — there is no per-feature claim/release, only collective proximity gating and rate modulation
- **Density modulation**: cable count within 30m scales LFO rates 0.5–2.0× (simulates data traffic density)
- **Node-entry chirp**: sine sweep 2000→4000Hz, 0.2s, per-node debounce
- **Node dwell handshake**: 5s dwell triggers 1000→8000Hz sweep (0.4s, gain 0.18), 8s cooldown per node
- **Cable crossing click**: 3500→6000Hz sweep (0.06s, gain 0.10), 3s cooldown
- **Alongside loop**: click at ~4s ±45% jitter
- **Sends to shared density reverb bus**

### Fernwärme

- **Continuous tone**: 60Hz sine + 0.3Hz tremolo LFO modulating carrier gain (±0.4, multiplicative — prevents bleed when master=0)
- **StereoPanner**: bearing from listener to nearest pipe segment (relative to heading) drives pan value; `sin(relBearing)` → −1 (left) to +1 (right); 1s time constant
- **Proximity**: 30m radius (tightened from 60m for dramatic rare encounters); 0.4s ramp-in time constant
- **Pipe crossing**: 60Hz burst (0.5s, gain 0.15) routed through StereoPanner so it localises in the pipe's direction, 3s cooldown
- **Alongside loop**: thermal burst at ~6s ±40% jitter
- **Sends to shared density reverb bus**

### Shared Density Reverb

- **Bus**: 5 continuous-gain outputs (tram drone, sewage, electricity master, telecom burst master, fernwärme master) all send into a shared GainNode → ConvolverNode (1.8s impulse response) → wet GainNode → destination
- **Density score**: each `update()` tick counts enabled layers with triggered features (0–6)
- **Wet level**: `pow((density−1)/5, 1.5) × 0.07`, kicks in at 2+ overlapping layers (≈0.006 wet), peaks at all 6 layers (0.07 wet); slow TC 2.5s — spatial accumulation, not a switch
- **Effect**: Bahnhofstrasse (tram+water+elec+telecom = 4 layers) reaches ≈0.033 wet on top of the tram's private reverb, making dense infrastructure overlap perceptibly richer

---

# Architecture Decision: Dropping Max/MSP + RNBO

**Decision (July 2026):** production sound design will not go through Max/MSP → RNBO → WASM/AudioWorklet. Each sonic behaviour is authored directly as a self-contained Web Audio instrument in JavaScript, with an accompanying HTML control surface for hands-on sound design and MIDI-driven auditioning.

**Why:**

- A CHF 9,000 funding application (Ideenfindung und Konzeptentwicklung, ref 2026/KTR 24950) was refused in June 2026. Avoiding non-essential spend is now a live constraint. The Max/MSP (CHF 354) and RNBO (CHF 265) permanent licences — CHF 619 total — are removed from the budget entirely (see `docs/Project_Plan_v3_5.md`).
- Browser-native Web Audio synthesis is already field-validated across all six layers. Every risk-mitigation section in prior planning docs already named direct Web Audio synthesis as the sanctioned fallback if RNBO proved problematic. This pivot promotes that fallback to the primary path — a narrowing of the toolchain, not a change of technology or of the artistic concept.
- Authoring in the browser means the authoring environment and the deployment target are the same runtime. What is heard while designing is exactly what ships. No export step, no compilation stage, no toolchain drift between patch and product.
- It reinforces the browser-only, no-app-store principle already core to the project.

This is a simplification of an already-working path, not a rescue or a reinvention. `max/` and `docs/archive/max/` retain the Max for Live patch specifications as sonic reference — signal chains, envelope shapes, proximity mappings, and pool structures translate directly into the new instruments even though the Max-specific object notes (`line~` syntax, `adsr~`/`comb~`/`reson~` limitations) do not.

---

# Audio Instrument Architecture

## Granularity: one instrument per sonic behaviour

**Resolved: consolidate** — with a mixed, per-layer outcome, not the uniform "hold at 24" or "consolidate all 8" this decision originally expected. `instruments/crossing-family.html` — built to cover 8 of the inventory's crossing/alongside items in one page — reported exactly the duplication signal this decision was waiting for: one detection path, one voicing function, 8 parameter presets, not 8 instruments. See `docs/Implementation_Plan.md` Decision Point 4 for the full per-layer record, and the note after the inventory table below for how it actually played out and the resulting effective instrument-class count. Outside the crossing/alongside family, each sonic behaviour still gets its own instrument module — not one instrument per infrastructure layer. Water's proximity pulse and fitting-cluster drip (#1/#2), for example, are still two separate classes, not folded into one "water instrument." This mirrors how `audio-layers.js` is already internally organised (distinct trigger/schedule functions per behaviour) and matches the Max for Live patch boundaries in `docs/archive/max/patch-inventory.md`.

**Behaviour inventory** (derived from `src/audio-layers.js`, cross-checked against the 19 archived M4L patches):

| Layer | Behaviours | Count | M4L patches available |
|---|---|---|---|
| Tram electrical | feeder crackle, hiss pool, drone | 3 | 3 |
| Water | proximity pulse, fitting drip, pipe-crossing knock, alongside loop | 4 | 2 (crossing/alongside have no patch) |
| Sewage | continuous rumble, rhythmic gurgle, junction thud, pipe crossing, alongside loop | 5 | 5 |
| Electricity | oscillator pool (density gain folded in), cable crossing snap, alongside loop | 3 | 3 |
| Telecom | burst pool (density modulation folded in), node chirp, node dwell handshake, cable crossing click, alongside loop | 5 | 5 |
| Fernwärme | tone + tremolo + panner, pipe crossing burst, alongside loop | 3 | 1 (crossing/alongside have no patch) |
| Water (new) | continuous flow bed | 1 | 0 — no spec, invented during instrument-build, not present in `audio-layers.js` either |
| **Total** | | **24** | **19** |

Water's and Fernwärme's crossing/alongside behaviours were added to the JS after their Max patches were authored — those 4 instruments have no Max-era signal-chain spec to translate from and were built directly from the current `audio-layers.js` implementation instead (as `instruments/crossing-family.html` and `instruments/fernwaerme-thermal.html` respectively — see `docs/instrument-reference.html`).

Density-gain and rate-modulation (electricity's node-count multiplier, telecom's cable-count LFO scaling) are treated as **parameters of the pool instrument**, not separate instruments — they modulate an existing sound rather than producing an independent one.

The District 1 musical theme is now Phase 3 scope (`docs/Project_Plan_v3_5.md`) rather than deferred indefinitely — but it is deliberately **not** a 24th entry in the table above. It's a continuous ambient foundation the six layers perform atop, architecturally closer to the shared density reverb bus (a piece of infrastructure the layers all relate to) than to a per-behaviour instrument tied to proximity events from one layer's geodata. The 24-instrument count and the granularity decision above are unaffected by the theme's schedule move.

**This happened, not just "if":** the risk this section flagged as a later possibility — 23 (now 24) per-behaviour modules producing unmanageable duplication — is what `crossing-family.html` found in practice for the 8 crossing/alongside items (most behaviours do share the one-shot-with-cooldown or randomised-loop-with-jitter shape already documented in `docs/archive/max/patch-inventory.md`). `src/instruments/line-crossing-voice.js` is the shared realization: built in Step 2 for electricity's cable-crossing snap (#6) and alongside loop (#7), extended in Step 3 to water's pipe-crossing knock (#3) and alongside loop (#4), and extended again in Step 5 to sewage's pipe-crossing knock (#13) — each via its own preset in `src/instruments/line-crossing-presets.js` (`ELECTRICITY_CROSSING`, `WATER_CROSSING`, `SEWAGE_CROSSING`). It stops there: sewage's alongside loop (#15) re-fires a different sound instead (`sewage-gurgle.js`, a Step 5 finding), and telecom's cable-crossing click/alongside (#19/#20, Step 6) never reach this class at all — that pair's swept-sine synthesis doesn't fit `LineCrossingVoice`'s noise+bandpass `_fire()`, so both live in their own class, `telecom-click-voice.js`, with no `TELECOM_CROSSING` preset. **Net effect:** `line-crossing-voice.js` fully serves 2 of the 4 crossing/alongside layers (electricity, water — both crossing and alongside), partially serves a 3rd (sewage — crossing only), and doesn't reach the 4th (telecom) at all — 5 of the original 8 candidate rows consolidate onto one class, not all 8. This resolves under the Option A contract below (a preset-parameterized single class, not Option B's generic runner) — see the ratification note under "The interface contract" for why B was already eliminated on pool-fit grounds unrelated to this question.

**Effective instrument-class count vs. the 24-behaviour inventory — two different numbers.** As of Step 8, 23 of the 24 inventory behaviours above are realised by a real class under `src/instruments/`; behaviour #24, Water Flow, has none — it exists only as the pre-Step-1 exploratory `instruments/water-flow.html` surface (see its row in the table above) and was never assigned a build step in `docs/Implementation_Plan.md`, so it is not instantiated by `src/instrument-layers.js` and is not part of the live app. Those 23 behaviours are realised by **15 distinct classes**, not 23 and not 24: 11 classes that each cover exactly one behaviour (`water-proximity-pulse.js`, `water-fitting-drip.js`, `electricity-oscillator-pool.js`, `feeder-crackle.js`, `tram-hiss-pool.js`, `tram-drone.js`, `sewage-rumble.js`, `sewage-junction-thud.js`, `telecom-burst-pool.js`, `telecom-node-chirp.js`, `telecom-node-handshake.js`), `line-crossing-voice.js` (covering 5 behaviours across 3 layers via the 3 presets above), and 3 more that each cover a small same-layer group — `sewage-gurgle.js` (#14 + #15), `telecom-click-voice.js` (#19 + #20), `fernwaerme-thermal.js` (#21 + #22 + #23). `src/instrument-layers.js` instantiates 17 objects from those 15 classes (`line-crossing-voice.js` is instantiated three times, once per preset — see its constructor calls in that file's `init()`).

## The interface contract — decided (Step 1, ratified)

**Ratified: Option A** (class-per-instrument, uniform lifecycle), built for real against both Step 1 proof instruments — `WaterProximityPulse` (`src/instruments/water-proximity-pulse.js`) and `ElectricityOscillatorPool` (`src/instruments/electricity-oscillator-pool.js`), sharing `src/instruments/instrument-base.js` and `src/instruments/pool-allocator.js`. Option B was eliminated before build on documented pool-fit grounds (see its trade-off paragraph below) — electricity was deliberately chosen as the proof instrument because it's a persistent-claim pool, which is exactly the case Option B is weakest against. Option C was evaluated by inspection against the real Option A build rather than built in parallel: it's close to what `audio-layers.js` already did informally, and the concrete evidence against it arrived unprompted — `instruments/hiss-voice.html` and `instruments/electricity-hum.html` had already independently reinvented an identical claim/steal/margin/refuse allocator (byte-identical FNV-1a hash + mulberry32 RNG helpers) before this decision was made, which is Option C's "23 modules can drift" risk actually occurring rather than a hypothetical. `src/instruments/pool-allocator.js` is the fix for that duplication.

**Pool-exhaustion policy, also decided in this step**: steal-furthest + margin (20% margin) — see the "Pool-exhaustion behaviour" bullet below, and `PoolAllocator.claim()` in `src/instruments/pool-allocator.js` for the implementation. This replaces production's accidental silent-drop (`audio-layers.js`'s `_elecClaim`: `if (!slot) return;`) as a deliberate choice, not a preserved accident.

**Step 1 is done**, per `docs/Implementation_Plan.md`'s done-means criteria — unblocking Steps 2–7 (`docs/Implementation_Plan.md` line 132: "Step 1 hard-blocks Steps 2–7").

**Step 2 extends the same contract with a second shared-extraction pattern.** Where `PoolAllocator` extracted claim/steal/margin/refuse bookkeeping once real duplication had already occurred (two prototypes independently reinventing it), `LineCrossingVoice` (`src/instruments/line-crossing-voice.js`) extracts the crossing/alongside detection-and-voicing shape once a real *consolidation opportunity* was confirmed (`crossing-family.html`'s finding, Decision Point 4, above) rather than assumed. Both are instances of the same Option A discipline: instantiate a class per behaviour-family, let a preset or allocator config carry what varies, don't split further than the evidence supports.

**Step 4 adds a third shared-extraction module, `src/instruments/tram-spatial.js`** — the HRTF coordinate transform (`feederToXYZ`) both `feeder-crackle.js` and `tram-hiss-voice.js` need, ported verbatim from production's `_feederToXYZ` (`audio-layers.js`) but as a pure function taking listener state as parameters rather than production's module-closure `_lastListenerLat/Lng/Heading`. HRTF `PannerNode` construction itself stayed un-shared (inline per instrument) — too small and lifecycle-divergent (one-shot burst-group vs. persistent per-voice) to be worth a helper. `tram-spatial.js`'s docblock also carries forward, unfixed, a pre-existing production quirk worth recording here: `index.html`'s `deviceorientation` handler independently rotates `ctx.listener.forward{X,Y,Z}` from the same device heading that `feederToXYZ` also bakes into panner position — a real double-rotation of heading, present in production today, not introduced or corrected by this port (`index.html` stays untouched).

**Step 4 also confirmed the Option A contract generalises to a third, materially different pool shape.** Tram's hiss pool (`tram-hiss-pool.js` + `tram-hiss-voice.js`) is a deliberate departure from production (see the Instrument Inventory table and `docs/Implementation_Plan.md` Step 4 for the full reasoning) — a persistent per-feeder-identity redesign, not a parity port — yet it reuses `PoolAllocator` from Step 1 completely unchanged, with the same steal-furthest+margin policy as electricity. This is arguably a harder test of the allocator's generality than electricity was: tram's voices carry hashed timbre synthesis and per-voice HRTF positioning that the allocator itself never needs to know about, confirming the claim/release bookkeeping really is decoupled from what a "voice" does.

**Step 6 closed the pool-paradigm risk, and found the escape hatch this section already anticipated.** Telecom's burst pool (`telecom-burst-pool.js`) doesn't use `PoolAllocator` at all — its 4 slots are built once at construction and run continuously, gated collectively by aggregate proximity stats (nearest cable distance, cable count within radius), with no per-feature claim/release/steal at any point. This is the always-on collective-gating shape flagged above as most likely to need a contract change — it needed one, but a narrow one: the `Instrument` base class lifecycle (`update()`/`destroy()`) holds for `TelecomBurstPool` exactly as it does for every other instrument, so the contract itself (the actual Step 1 decision) is unaffected. Only the *allocator*, a Step 1 sub-component built for claim/release-by-id, doesn't generalise to a pool with no per-feature identity to claim — which was always a narrower claim than "the pool paradigm contract." Both Step 1-anticipated pool checkpoints (Step 4, Step 6) are now closed with no contract changes needed.

The comparison below is kept as the record of *why* — every instrument still needs a common way to be instantiated, fed the parameters ProximityEngine already emits (distance, density, crossing, alongside, bearing, dwell), triggered for discrete events, and torn down. Three candidate shapes were considered, each grounded in what the codebase already did:

### Option A — Class-per-instrument, uniform lifecycle — RATIFIED

Each instrument is a small class: `new WaterProximityPulse(ctx, outputNode)`, with `.update(params)`, `.trigger(params)` (for one-shots), and `.destroy()`. Pools (electricity, telecom, tram hiss) become a thin wrapper class that owns N instrument instances and implements its own claim/release policy internally.

- **Lifecycle:** explicit and uniform — matches `AudioLayers.init()`/`stop()` today, just distributed across more objects.
- **Parameter passing:** `.update(params)` takes the same shape ProximityEngine already returns per feature; no translation layer needed.
- **Pool fit:** each pool type keeps its own claim model (electricity's persistent `Set`, telecom's always-on slots, tram's stateless reassignment) inside its wrapper — the three existing paradigms don't need to be forced into one.
- **HTML control surface:** binds directly to the same class — instantiate it standalone, feed it a MIDI CC stream instead of ProximityEngine output.
- **Score archive:** logging is a matter of wrapping `.trigger()`/`.update()` calls; straightforward to intercept at the call site.
- **Trade-off:** 23 classes is more files and more boilerplate than today's single module, even with a shared base class factoring out the common node-graph teardown logic.

### Option B — Behaviour-as-config, one generic instrument runner — ELIMINATED (poor pool-fit)

A single generic runner takes a declarative spec per behaviour (oscillator/noise source type, filter chain, envelope shape, parameter-to-gain mapping) and produces the Web Audio graph from it. Most behaviours already fit one of two shapes documented in the archived Max notes — "one-shot with cooldown" and "randomised loop with jitter" — so the spec format could be small.

- **Lifecycle:** one runner type to init/destroy; behaviours differ only in their config object.
- **Parameter passing:** the mapping from ProximityEngine fields to synthesis parameters lives in the config, declaratively — easy to audit all 23 mapping curves in one place (relevant given the note below on unaudited curves).
- **Pool fit:** awkward. Pools aren't just "many of the same instrument" — electricity's persistent claim/release and telecom's always-on collective gating are different *behaviours*, not just multiple instances. Pooling would need to be a property the runner understands, which pulls it back toward Option A's complexity for exactly the cases where pooling matters most.
- **HTML control surface:** binds to the runner generically, which could make a single generic control UI reusable across instruments — but might also make it harder to expose per-behaviour idiosyncrasies (e.g. Fernwärme's bearing-driven pan) cleanly.
- **Score archive:** logging is uniform across all behaviours almost for free, since they all go through one code path.
- **Trade-off:** if per-behaviour granularity gets consolidated later (see above), this option absorbs that change easily — the config just grows a "mode" field. That flexibility comes at the cost of more upfront design work on the config schema before writing any instrument at all.

### Option C — Keep `audio-layers.js`'s current shape, extract per-behaviour modules without a shared base — EVALUATED BY INSPECTION, NOT BUILT

Each behaviour becomes its own small module (a factory function returning `{ update, trigger, destroy }`) but there is no shared interface enforced beyond that duck-typed shape — closest to a mechanical refactor of what exists today, just split into 23 files instead of 6 layer-sections in one file.

- **Lifecycle:** whatever each module wants, as long as it exposes `update`/`trigger`/`destroy`. Fast to build, since it's mostly a cut-and-paste of existing functions.
- **Parameter passing:** unchanged from today — `AudioLayers.update()`'s per-layer proximity shape stays the caller's job to unpack.
- **Pool fit:** no change to the three existing paradigms; each pool wrapper keeps doing what it does today.
- **HTML control surface:** each surface is bespoke per module, since there's no shared contract to bind against generically.
- **Score archive:** logging has to be added per module rather than once, since there's no shared entry point to intercept.
- **Trade-off:** cheapest to build first, but the least future-proof — with no enforced contract, 23 modules can drift into 23 slightly different shapes over time, and the HTML control surfaces won't be reusable across instruments.

**Resolved as of Step 1.** `docs/Implementation_Plan.md` ("Decision Points," item 1) laid out the comparison criteria (code volume, pool-fit, control-surface reusability, score-archive logging fit, mapping-curve-audit fit) applied here once the two Step 1 proof instruments — water proximity pulse and electricity oscillator pool — existed for real. Option A won primarily on pool-fit (proven directly against `ElectricityOscillatorPool`, the paradigm case) and on control-surface reusability (`PoolAllocator` is now shared, not reinvented per surface) — see the ratification note above for the full reasoning.

## Open questions — status

- **Does the HTML control surface ship in the production build, or stay authoring-only?** **Resolved: authoring-only by default**, as originally decided. All 24 instruments get a control surface as a dev tool for sound design and MIDI-driven auditioning, with any specific control promoted into the production UI only per-control, later, once it exists and can be tried, and only with schedule headroom to harden it for production use. **Correction, 2026-10-11:** this was marked "Reopened" on the strength of a claim — "the built surfaces are reachable on the deployed URL and one is linked from `index.html`" — that turned out to be false. `vite.config.js` only builds `index.html`/`infrastructure-map.html`; `instruments/*.html` never reaches the deployed image, and the HTTP 200 an instrument path returns on the live URL is `nginx.conf`'s SPA fallback serving `index.html`, not the real file. The Hiss Voice Instrument link this claim also referenced was itself removed from `index.html` on 2026-10-07, independently. See `docs/Implementation_Plan.md`, Decision Points, item 2, for the matching correction.
- **Pool-exhaustion behaviour.** **Resolved.** Steal-furthest + margin (20% margin), decided in Step 1 against the electricity pool proof instrument and implemented in `src/instruments/pool-allocator.js`'s `PoolAllocator.claim()`. Applies as the single policy for all three pools (electricity now; tram hiss and telecom burst when they're built in Steps 4 and 6) rather than three separate per-pool decisions. Replaces electricity's previous silent-drop, which was production's accidental default, never a chosen policy.
- **Mapping-curve audit.** Still open, and it's a task rather than a decision. Feeder crackle's (1−t)² falloff *shape* is validated and should be carried forward as-is — its radius, however, is no longer 150m: tightened to 20m in the 2026-10-10 field-tuning pass (see Data Layer, above), along with most other instruments' falloff radii. The other layers' proximity-to-gain curves (mostly linear) have not had the same scrutiny — flagged in `docs/archive/max/TECHNICAL_NOTES.md` and repeated here so it doesn't get lost in the pivot.

---

# System Architecture Overview

## Data Flow (production / `main`)

**Two independent ticks, decoupled 2026-10-10** (previously one pipeline driven only by the 10s TramEngine tick):

```
TRAM TICK (every 10s)                      LISTENER TICK (every GPS fix moving
                                            ≥ EVAL_STEP_M = 1.5m — index.html's
transport.opendata.ch API                  runListenerPass())
        ↓
   TramEngine.js                           listener lat/lng/heading (GPS, or
        ↓                                  src/sim-walker.js's randomised walk —
ProximityEngine.calculateTrams()           "Simulate Walk" toggle)
  (tram <-> feeder distance only;                  ↓
   caches result for the listener tick     ProximityEngine.calculateListener()
   to read between tram ticks)             (drone + 5 infrastructure layers;
        ↓                                   reads the cached tram-tick result
   InstrumentLayers.updateFeeders()         for feeders, re-annotated with the
   (feeder crackle + hiss pool only)        listener's current distance)
        ↓                                          ↓
   feeder marker colours on the map         InstrumentLayers.update(proximity,
                                             lat, lng, heading, speed)
                                                    ↓
                                             Web Audio API (per-layer bus →
                                             master makeup/limiter/volume →
                                             destination → headphones — see
                                             Audio Graph, below)
```

`ProximityEngine.calculate()` still exists as a combined wrapper (calls both halves, returns `calculateListener()`'s shape) for callers that haven't moved to the split API — `ab-compare.html` still uses it this way, unaffected by the split. `InstrumentLayers.onListenerMove()` (hiss panner repositioning) is unaffected by either tick and still fires on every raw GPS fix, independent of both `update()` and `updateFeeders()`.

This split exists because the five infrastructure layers (water/sewage/electricity/telecom/fernwärme) have nothing to do with tram position — they were only ever waiting on the 10s tram tick because `calculate()` computed everything in one call. Before this split (as of the Step 8 merge, 2026-10-02, commit `646b8a3`, through 2026-10-07), this was one pipeline: `TramEngine` tick → `ProximityEngine.calculate()` → `InstrumentLayers.update()`, with `AudioLayers.update()` as the pre-Step-8 equivalent. The GPS/compass source became swappable earlier (`feature/simulated-walk`, merged 2026-10-03) — `index.html`'s real `watchPosition`/`deviceorientation` callbacks early-return while `sim-walker.js` drives `handleFix`/`handleHeading` instead, unaffected by this split. Start re-creates the real GPS watch if Stop cleared it (`fix/restart-gps-watch`, merged 2026-10-06). See the Audio Graph section below for what's underneath the `InstrumentLayers.update()`/`updateFeeders()` calls.

## ProximityEngine Output Shape

Below is `calculateListener()`'s shape (and `calculate()`'s, since it's a thin wrapper
around both halves) — what `InstrumentLayers.update()` receives. `calculateTrams()`
returns a narrower `{ substations, feeders, allFeeders }`, where `feeders` is annotated
with the listener-side fields only if a listener position was passed in, and `allFeeders`
never is (used for the one-time feeder-marker setup in `index.html`, before any GPS fix
exists).

```javascript
{
  substations: [{id, lat, lng, tramCount, nearestTramDist}],
  feeders:     [{id, lat, lng, triggered, triggeringTram, dist, inListenerRange}],
  // `triggered` = tram-based (tram within FEEDER_TRIGGER_RADIUS of this node).
  // `dist`/`inListenerRange` = listener-based (added by calculateListener(), re-annotating
  // the cached calculateTrams() result with the listener's CURRENT distance). Audio should
  // gate on `triggered && inListenerRange === true`, not `triggered` alone.
  nearestPowerlineDist,          // metres to nearest tram trasse
  water:       { pipes: [{id, midLat, midLng, dist, triggered, crossing, alongside}],
                 fittings: [{id, lat, lng, dist, triggered}] },
  sewage:      { pipes: [{...crossing, alongside}],
                 junctions: [{id, lat, lng, dist, triggered}] },
  electricity: { nodes: [{id, lat, lng, dist, triggered}],
                 cables: [{...crossing, alongside}] },
  telecom:     { nodes: [{id, lat, lng, dist, triggered}],
                 cables: [{...crossing, alongside}] },
  fernwaerme:  { pipes: [{...crossing, alongside, bearing}] },
}
```

## Audio Graph (simplified, production / `main`)

```
TramEngine tick / GPS fix
        ↓
InstrumentLayers.update() / onListenerMove()
        ↓
src/instruments/*.js classes (17 instances, 15 classes — orchestrated by instrument-layers.js)
  ├── Tram: TramDrone's gain → tramBus + sharedReverbBus
  ├── Water: WaterProximityPulse / WaterFittingDrip / LineCrossingVoice → waterBus (no reverb send)
  ├── Sewage: SewageRumble's gain → sewageBus + sharedReverbBus
  ├── Electricity: ElectricityOscillatorPool's master gain (-9dB field trim applied) → electricityBus + sharedReverbBus
  ├── Telecom: TelecomBurstPool's master gain → telecomBus + sharedReverbBus
  └── Fernwärme: FernwaermeThermal's gain → StereoPanner → fernwaermeBus + sharedReverbBus
        ↓
each <layer>Bus (GainNode): gain = fader (0-1) × LAYER_TRIM_DB[layer] (linear) — the per-layer mixer fader and
                             calibration trim (feature/layer-mixer, feature/layer-trim) — then on to:
        ↓
sharedReverbBus → Convolver (1.8s IR) → sharedReverbOut (density-driven wet) ─┐
                                                                               ├→ _masterMakeup (+12dB)
                           every <layer>Bus above ───────────────────────────┘        ↓
                                                                              _limiter (DynamicsCompressorNode,
                                                                              run as a fast limiter: threshold
                                                                              -1dB, knee 0, ratio 20:1, 3ms
                                                                              attack, 100ms release)
                                                                                       ↓
                                                                              _masterVolume (GainNode, 0-1 —
                                                                              index.html's rotary knob next to
                                                                              Listener Position; AFTER the
                                                                              limiter, so it doesn't change what
                                                                              signal the limiter sees)
                                                                                       ↓
                                                                                destination
```

**Historical note — this is the second generation of this graph, not a hypothetical.** Until the Step 8 merge (2026-10-02, commit `646b8a3`), production ran `AudioLayers.update()`/`.onListenerMove()` with all five continuous-gain nodes inline in one file (`audio-layers.js`), same topology, no per-instrument class boundaries — same five nodes feeding the same `sharedReverbBus` → `Convolver` (1.8s IR) → `sharedReverbOut` chain shown above, which in that generation connected straight to `destination`. That file is kept, not deleted, now archived at `Archive/audio-layers.js` as the field-tested reference those classes were built against (`ab-compare.html`'s Path A imports it from there), but `index.html` no longer does. Two node values above have no counterpart in `audio-layers.js` — both are field-walk fixes made during the Step 8 branch's own validation, not parity ports: electricity's master gain carries an additional **-9dB trim** (`FIELD_TRIM_DB = -9` in `electricity-oscillator-pool.js`, applied after the density/proximity formula, before both the layer bus and `sharedReverbBus` sends, so it scales the whole layer uniformly); and the tram-hiss pool's claim/release/steal pass is rate-limited to 500ms (`CLAIM_THROTTLE_MS` in `tram-hiss-pool.js`, not visible in this simplified diagram) to stop audio glitching at tram speed.

**Third generation, added since (`feature/layer-mixer`, `feature/layer-trim`, both merged to `main` 2026-10-02/03):** the per-layer buses and the master makeup/limiter stage didn't exist in the Step 8 generation above — every instrument connected straight to `destination`, and `sharedReverbOut` did too. `LAYER_TRIM_DB` (tram -21.3dB, water +7.5dB peak-matched, sewage +4.0dB, electricity 0.0dB reference at the time, telecom -7.3dB, fernwaerme -10.7dB — electricity's value has since changed, see below) is a fixed, *measured* value per layer — from a calibration run on `calibrate-layers.html` (`feature/layer-calibration`, a dev-only tool, deliberately not merged) — not a tuning knob, and separate from electricity's own `FIELD_TRIM_DB` above. `_masterMakeup`'s +12dB exists because several of those trims are negative, so the net mix would otherwise sit quieter than before calibration; `_limiter` is a safety net against that makeup gain (or several loud layers at once) clipping — a `DynamicsCompressorNode` configured aggressively approximates a limiter, since the Web Audio API has no true brickwall node. Per-layer meter analysers (not shown above) tap each `<layer>Bus` *before* the master stage, so they read post-trim, pre-makeup levels. Mute gates each bus (`fix/mute-bus-gain`, merged 2026-10-06): `setLayerEnabled(key, false)` ramps the layer's bus to 0. Robin's 2026-10-06 onsite check reports the app works after this and the GPS fix; the trims and limiter were not yet confirmed by ear at that point.

**Fourth generation, added since (`tune/electricity-telecom`, `feature/master-volume-knob`, both merged to `main` 2026-10-07):** `LAYER_TRIM_DB.electricity` dropped from the 0.0dB reference above to **-6.0dB**, per Robin's field-by-ear request — `electricity-oscillator-pool.js`'s own separate `FIELD_TRIM_DB=-9` is untouched. `ProximityEngine`'s `TELECOM_NODE_RADIUS` narrowed 40m→25m (not shown in this diagram, which covers the audio graph rather than trigger gating — see the Data Layer table below), and `telecom-node-chirp.js`/`telecom-node-handshake.js` each gained a squared proximity falloff (neither had any distance-based gain scaling before, just a fixed peak gain anywhere in the trigger radius) plus a further -9dB cut to that peak gain. A new `_masterVolume` GainNode joins the master chain after `_limiter` (see the Audio Graph diagram above) — driven by a rotary knob in `index.html` next to the Listener Position card, dragged via Pointer Events or nudged with arrow keys, `setMasterVolume`/`getMasterVolume` (0..1) in `src/instrument-layers.js`. Separately, the "Trams within 150m"/"Nearest Feeder Dist" cards and the Hiss Voice Instrument link were removed from `index.html`'s UI — no audio-graph effect, just two things Robin no longer wanted visible. All confirmed deployed (Cloud Build `9c14571a` SUCCESS, Cloud Run revision `-00075-h7f` at 100% traffic) but not yet confirmed by ear or by browser check.

## Performance Optimisation

**Spatial culling:** `cullBounds()` computes a bounding box at 100m radius; `cullLines()` and `cullPoints()` pre-filter features before distance math. `docs/phase2-data-layer.md`'s old feature-count figures (see its banner — a frozen historical snapshot) are long superseded; see the counts table above for the current total, which keeps growing with each GeoShop ingestion. The post-cull "~50–200 nearby" figure was never formally measured (`docs/Project_Plan_v3_5.md`'s Phase 3 checklist says as much) and isn't corrected here since there's nothing to recompute it from — it needs an actual field measurement, not a document edit.

**Movement detection:** `extendLinesWithMovement()` only fires crossing/alongside logic when `moveDist > MIN_MOVE_METRES (0.5m)` and a previous position exists — prevents spurious events on GPS jitter.

**Audio pooling:** Electricity oscillator pool (8 slots) and telecom burst pool (4 slots) are pre-allocated at init; slots are claimed/released (electricity) or run continuously and gated collectively (telecom) without creating new Web Audio nodes per feature. Tram hiss pool (6 slots) is reassigned to the nearest-N feeders each tick rather than claimed by ID.

**Timer-based scheduling:** All alongside loops and rhythmic patterns use `setTimeout` recursion with jitter (not `setInterval`) — self-cancelling when layer is disabled or stopped.

---

# Data Layer

Extraction pipeline: `scripts/extract-lk-geojson.js` processes GeoShop DXF tile orders tracked in `data/processed/.processed-orders.json`; new tile ingestion is automated via `scripts/import-new-tiles.js`. Both scripts call `scripts/generate-counts.js` at the end of their run, which rewrites the counts below directly from the served per-Kreis parts — see `CLAUDE.md`'s standing instruction.

**Served layout — per Kreis (2026-12).** A single citywide file per layer outgrew Cloud Run's 32 MiB uncompressed response limit (telecom reached 30.4 MB, growing ~0.2 MB per GeoShop order), so each layer is served as one file per Stadtkreis: `public/lk/<layer>/kreis-<n>.geojson` (n = 1–12) plus `outside.geojson` for the few features beyond all 12 polygons, indexed by `public/lk/manifest.json` (per part: file, feature count, bytes, bbox, content hash). Split by Kreis rather than by geomType, to line up with the Districts 2–6 expansion. Each feature goes whole into the Kreis containing its representative point (the Point, or a LineString's middle vertex `coords[floor(n/2)]`); boundaries come from Stadt Zürich OGD Stadtkreise (`data/processed/stadtkreise.geojson`, CC0). Every feature carries `properties._seq`, its position in the layer's append-only order, and both readers — `src/lk-data.js` (browser: `ProximityEngine`, `infrastructure-map.html`, the instrument pages) and `scripts/lib/lk-store.js` (Node: extractor, counts, walk graph) — merge all parts and sort by it, so every consumer sees exactly what the old single files held, in the same order. All parts are loaded at startup; loading only nearby Kreise is possible later from the manifest's per-part bboxes but would need cross-border and sewage-junction handling. `scripts/verify-lk-split.js` checks parity against a revision that still had the single files.

| Layer | Content | ProximityEngine radius |
|---|---|---|
| `lk/water/` | Pipes + fittings (WVZ, hydrants excluded) | 20m pipe / 20m fitting (was 50m/25m before 2026-10-10) |
| `lk/sewage/` | Pipes only (manholes, Nebenleitung excluded) | 20m pipe (was 80m) / 15m junction (unchanged) |
| `lk/electricity/` | Cables + nodes (area footprints excluded) | 20m nodes / 20m cables (was 40m/40m) |
| `lk/tram/` | Trasse + nodes (overhead excluded — area is not, see counts/warnings below) | 50m feeders (tram-side `FEEDER_TRIGGER_RADIUS`, unchanged) / 5m drone (unchanged) — listener-side `FEEDER_LISTENER_RADIUS` (gates audio, not `triggered`) is 20m, was 50m before 2026-10-10 |
| `lk/telecom/` | Cables + nodes (overhead excluded — area is not, see counts/warnings below) | 20m nodes / 20m cables (was 25m/30m — the 25m value was itself only days old, from 2026-10-07) |
| `lk/fernwaerme/` | District heating pipes | 20m pipes (was 30m before 2026-10-10) |

All radii above are `ProximityEngine`'s trigger/annotation gates. Most (but not all) `src/instruments/*.js` classes carry an independent falloff-radius constant of their own — see `feeder-crackle.js`'s header comment for why that split exists — and those were tightened in the same 2026-10-10 pass to match (also 20m), with one exception: `sewage-rumble.js`'s continuous-bed radius is 5m, not 20m — confirmed intentional by Robin.

Current per-file counts (plus `substations.geojson`, 71 features, loaded separately — see ProximityEngine Output Shape above):
<!-- COUNTS:BEGIN -->
| Layer | Total features | By geomType | Size (all parts) | Parts | Largest part |
|---|---|---|---|---|---|
| `lk/sewage/` | 36,173 | pipe: 36,173 | 13.36 MB (13,364,123 B) | 12 | kreis-1.geojson, 3.09 MB (3,086,687 B) |
| `lk/electricity/` | 69,828 | cable: 51,147, node: 18,681 | 26.26 MB (26,264,667 B) | 12 | kreis-1.geojson, 5.76 MB (5,761,862 B) |
| `lk/water/` | 57,511 | pipe: 41,494, fitting: 16,017 | 19.96 MB (19,957,619 B) | 12 | kreis-3.geojson, 3.80 MB (3,798,147 B) |
| `lk/tram/` | 23,174 | trasse: 17,355, node: 5,819 | 7.99 MB (7,994,032 B) | 12 | kreis-1.geojson, 2.42 MB (2,416,805 B) |
| `lk/telecom/` | 88,320 | cable: 72,554, node: 15,766 | 31.83 MB (31,833,088 B) | 12 | kreis-3.geojson, 5.79 MB (5,793,926 B) |
| `lk/fernwaerme/` | 1,864 | pipe: 1,864 | 773.5 KB (773,532 B) | 11 | kreis-4.geojson, 181.4 KB (181,379 B) |

**194 GeoShop orders processed** (55297–58428) · **276,870 total features** across 6 layers · **100.19 MB (100,187,061 B)** served in 71 per-Kreis parts · largest part `lk/telecom/kreis-3.geojson` at 5.79 MB (5,793,926 B) (17% of the 32 MiB limit).

*Generated by `scripts/generate-counts.js` from `data/processed/.processed-orders.json` and `public/lk/manifest.json` — do not hand-edit the content between the markers above and below.*
<!-- COUNTS:END -->

See `docs/phase2-data-layer.md` for the extraction pipeline and decision history — a frozen historical snapshot (see its banner), not a live figure; its counts are not kept current against the totals above.

# Deployment

**Hosting:** Google Cloud Platform, Cloud Run. Current URL: https://hidden-infrastructures-zurich-50944718104.europe-west2.run.app/

**Docker:** Multi-stage build — Node.js build stage (Vite) → Nginx serve stage. `nginx.conf` and `vite.config.js` both set `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: credentialless`. This pair enables cross-origin isolation, which is required for `SharedArrayBuffer` and high-resolution timers — **not** for AudioWorklet itself, which does not require cross-origin isolation. As of this writing, neither SharedArrayBuffer nor AudioWorklet is actually used anywhere in the codebase, so these headers are currently retained without an active requirement. Kept in case a future instrument needs off-main-thread processing via AudioWorklet combined with SharedArrayBuffer for shared memory between the audio thread and main thread — a legitimate forward-looking reason, but distinct from what was previously stated here.

**Dev workflow:** `npx vite --host` (port 8080) + Cloudflare Tunnel for HTTPS on Android Chrome field testing.

**CI/CD:** Push to `main` → GitHub → Cloud Run picks up automatically.

---

# Future Development Work

See `docs/Project_Plan_v3_5.md` for the phased timeline to public launch and `docs/Implementation_Plan.md` for the instrument build plan specifically. In brief, ahead of launch:

- Instrument architecture: interface contract resolved (Option A, Step 1), both pool-paradigm checkpoints closed (Steps 4, 6); electricity, water, tram, sewage, telecom, and Fernwärme (Steps 2–7) fully rebuilt against it — all 24 behaviours built (see `docs/instrument-reference.html`). `index.html` is reintegrated onto the new `src/instrument-layers.js` orchestrator in place of `audio-layers.js` (Step 8) — **merged to `main` and live in production since 2026-10-02** (commit `646b8a3`). Two field-walk rounds found and fixed real issues before the gate closed: electricity read too loud, trimmed -9dB; and audio glitched riding a tram, fixed with a claim-rate throttle in the tram-hiss pool. `audio-layers.js` stays in the repo, untouched, as reference — no longer imported by `index.html`, moved to `Archive/audio-layers.js` rather than deleted
- Post-Step-8 additions, all merged to `main` and deployed 2026-10-02/03, Robin's onsite check (2026-10-06) reports the app works after the mute-bus and GPS re-subscribe fixes; the trims, limiter and simulated walk specifics are still to confirm: single reverb bus (tram drone's private convolver removed); per-layer mute/fader/meter mixer; per-layer calibration trims + master makeup gain/limiter (see Audio Graph, above); "Simulate Walk" toggle for testing away from Zürich. Field-test work ahead of launch now includes: confirm the six layers are actually balanced against each other, confirm the limiter doesn't audibly pump, confirm Stop → Start stays click-free, and confirm the Simulate Walk marker/audio behave sensibly
- 2026-10-07 additions, also merged to `main` and deployed, also not yet confirmed by ear/browser: electricity's mixer trim cut a further -6dB; telecom's node-trigger radius narrowed to 25m with a new sharper proximity falloff and a further -9dB cut on the chirp/handshake instruments; a master-volume rotary knob (post-limiter `_masterVolume` stage, see Audio Graph, above); and two UI removals (tram/feeder count cards, Hiss Voice Instrument link). Field-test work: does electricity now balance against the other five, do the telecom node sounds read as "closer" with the sharper cutoff, is the knob's drag gesture usable on a touchscreen
- 2026-10-10: Robin's own direct edit on `main` (not a branch merge) — nearly every proximity radius tightened to a uniform 20m (was 25–150m, see Data Layer, above, and System Architecture Overview's Audio Graph section), and `ProximityEngine.calculate()` split into `calculateTrams()`/`calculateListener()` so the five infrastructure layers now update on every GPS fix instead of waiting for the 10s TramEngine tick (see Data Flow, above). Deployed; not yet confirmed by ear or in the field. Field-test work: does 20m read as "close" rather than unreliable against GPS's own 20-30m startup drift (see `CLAUDE.md`'s Key Learnings), and does the higher update frequency introduce any new glitching. Sewage's 5m rumble radius (the one layer that didn't converge on 20m) is confirmed intentional
- PWA: Service Worker, Web App Manifest, offline caching — not yet started
- User testing across District 1
- Documentation and launch materials

## District Expansion (2027–2030)

Scale to postal codes 8002–8006 with a unique musical theme per district. Auto-switch based on GPS-detected postal code. Unchanged by this pivot.

---

**Document Version:** 5.13
**Last Updated:** October 2026
**Author:** Robin Pender
**Contact:** robinpender23@gmail.com
**Repository:** https://github.com/Gombassa/hiddeninfrastructures-zurich
**Deployed:** https://hidden-infrastructures-zurich-50944718104.europe-west2.run.app/
