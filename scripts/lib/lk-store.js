'use strict';
/**
 * lk-store.js — read/write the served infrastructure data as per-Kreis parts.
 *
 * Layout (all under public/):
 *   lk/manifest.json                    — index of every part (see writeLayers)
 *   lk/<key>/kreis-<n>.geojson          — features whose representative point
 *                                         falls inside Stadtkreis n (1–12)
 *   lk/<key>/outside.geojson            — features outside all 12 polygons
 *
 * Why per Kreis: a single citywide file per layer outgrows Cloud Run's 32 MiB
 * uncompressed response limit (above it, uncompressed fetches return HTTP 500).
 * Split by district, not by geomType — Robin's decision, and it lines up with
 * the Districts 2–6 expansion.
 *
 * Assignment rule: each feature goes whole into exactly one part, never
 * clipped (clipping would change geometry and _dedupKey). The representative
 * point is the Point itself, or for a LineString coords[floor(n/2)] — the same
 * vertex ProximityEngine uses as midLat/midLng. Boundaries: Stadt Zürich OGD
 * "Stadtkreise" (adm_stadtkreise_a, CC0), committed at
 * data/processed/stadtkreise.geojson so extraction needs no network.
 *
 * Order: every feature carries properties._seq, its position in the layer's
 * insertion order (the order the old single-file layout had). Readers sort by
 * it after merging parts, so consumers see exactly the old order — this
 * matters because ProximityEngine's computeSewageJunctions() is a greedy,
 * order-dependent clustering whose ids are positional.
 *
 * The browser counterpart is src/lk-data.js — keep the manifest shape in sync.
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.join(__dirname, '..', '..');
const KREISE_PATH = path.join(ROOT, 'data', 'processed', 'stadtkreise.geojson');
const LK_DIR_NAME = 'lk';
const MANIFEST_NAME = 'manifest.json';
const MANIFEST_FORMAT = 1;

// Cloud Run returns 500 above 32 MiB uncompressed; warn well before that.
const PART_SIZE_LIMIT = 32 * 1024 * 1024;
const PART_SIZE_WARN = 24 * 1024 * 1024;

// source = the extractor's historical file name (still its internal layer id);
// key = served directory name, matching InstrumentLayers' layer keys.
const LAYERS = [
  { source: 'lk-sewage',      key: 'sewage' },
  { source: 'lk-electricity', key: 'electricity' },
  { source: 'lk-water',       key: 'water' },
  { source: 'lk-tram-lk',     key: 'tram' },
  { source: 'lk-telecom',     key: 'telecom' },
  { source: 'lk-fernwaerme',  key: 'fernwaerme' },
];
const KEY_BY_SOURCE = Object.fromEntries(LAYERS.map(l => [l.source, l.key]));

// ── Kreis assignment ────────────────────────────────────────────────────────

let _kreise = null;
function loadKreise() {
  if (_kreise) return _kreise;
  const fc = JSON.parse(fs.readFileSync(KREISE_PATH, 'utf8'));
  _kreise = fc.features.map(f => {
    if (f.geometry.type !== 'Polygon') {
      throw new Error(`stadtkreise.geojson: expected Polygon, got ${f.geometry.type} for ${f.properties.bezeichnung}`);
    }
    const rings = f.geometry.coordinates;
    const outer = rings[0];
    const bbox = [Infinity, Infinity, -Infinity, -Infinity];
    for (const [x, y] of outer) {
      if (x < bbox[0]) bbox[0] = x;
      if (y < bbox[1]) bbox[1] = y;
      if (x > bbox[2]) bbox[2] = x;
      if (y > bbox[3]) bbox[3] = y;
    }
    return { n: Number(f.properties.name), rings, bbox };
  }).sort((a, b) => a.n - b.n);
  return _kreise;
}

function pointInRing(x, y, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / (yj - yi) + xi)) inside = !inside;
  }
  return inside;
}

function pointInPolygon(x, y, rings) {
  if (!pointInRing(x, y, rings[0])) return false;
  for (let h = 1; h < rings.length; h++) if (pointInRing(x, y, rings[h])) return false;
  return true;
}

function representativePoint(geom) {
  if (geom.type === 'Point') return geom.coordinates;
  if (geom.type === 'LineString') return geom.coordinates[Math.floor(geom.coordinates.length / 2)];
  throw new Error(`unsupported geometry type ${geom.type}`);
}

/** Kreis number 1–12 for a feature, or 0 if it lies outside every Kreis. */
function kreisOf(feature) {
  const [x, y] = representativePoint(feature.geometry);
  for (const k of loadKreise()) {
    if (x < k.bbox[0] || x > k.bbox[2] || y < k.bbox[1] || y > k.bbox[3]) continue;
    if (pointInPolygon(x, y, k.rings)) return k.n;
  }
  return 0;
}

function partFileName(kreis) {
  return kreis === 0 ? 'outside.geojson' : `kreis-${kreis}.geojson`;
}

// ── Reading ─────────────────────────────────────────────────────────────────

function manifestPath(publicDir) {
  return path.join(publicDir, LK_DIR_NAME, MANIFEST_NAME);
}

function readManifest(publicDir) {
  const p = manifestPath(publicDir);
  if (!fs.existsSync(p)) return null;
  return JSON.parse(fs.readFileSync(p, 'utf8'));
}

function legacyPath(publicDir, source) {
  return path.join(publicDir, `${source}.geojson`);
}

function bySeq(a, b) {
  return a.properties._seq - b.properties._seq;
}

/**
 * All features of one layer, merged across parts and sorted by _seq.
 * Falls back to the legacy single file public/<source>.geojson when no
 * manifest exists yet (first run after the split), assigning _seq from file
 * position — which is exactly the order every consumer saw before.
 * Returns null when the layer has no data at all.
 */
function readLayer(publicDir, source) {
  const manifest = readManifest(publicDir);
  const key = KEY_BY_SOURCE[source];
  if (!key) throw new Error(`unknown layer ${source}`);

  if (manifest && manifest.layers && manifest.layers[key]) {
    const entry = manifest.layers[key];
    const features = [];
    for (const part of entry.parts) {
      const fc = JSON.parse(fs.readFileSync(path.join(publicDir, LK_DIR_NAME, part.file), 'utf8'));
      for (const f of fc.features) features.push(f);
    }
    features.sort(bySeq);
    if (features.length !== entry.features) {
      throw new Error(`${key}: manifest says ${entry.features} features, parts hold ${features.length}`);
    }
    return features;
  }

  const legacy = legacyPath(publicDir, source);
  if (fs.existsSync(legacy)) {
    const fc = JSON.parse(fs.readFileSync(legacy, 'utf8'));
    fc.features.forEach((f, i) => {
      f.properties = f.properties || {};
      f.properties._seq = i;
    });
    return fc.features;
  }
  return null;
}

/** Sizes of a layer's parts as recorded in the manifest, for reporting. */
function layerParts(publicDir, source) {
  const manifest = readManifest(publicDir);
  const key = KEY_BY_SOURCE[source];
  if (!manifest || !manifest.layers[key]) return null;
  return manifest.layers[key].parts;
}

// ── Writing ─────────────────────────────────────────────────────────────────

function bboxOf(features) {
  const b = [Infinity, Infinity, -Infinity, -Infinity];
  for (const f of features) {
    const g = f.geometry;
    const cs = g.type === 'Point' ? [g.coordinates] : g.coordinates;
    for (const [x, y] of cs) {
      if (x < b[0]) b[0] = x;
      if (y < b[1]) b[1] = y;
      if (x > b[2]) b[2] = x;
      if (y > b[3]) b[3] = y;
    }
  }
  return b;
}

/**
 * Write every layer as per-Kreis parts plus lk/manifest.json, and remove the
 * legacy single files and any part left over from a previous run.
 *
 * @param {string} publicDir
 * @param {Object<string, Array>} featuresBySource — source → features, each
 *   with properties._seq set; order within the array doesn't matter.
 * @returns the manifest written
 */
function writeLayers(publicDir, featuresBySource) {
  const lkDir = path.join(publicDir, LK_DIR_NAME);
  fs.mkdirSync(lkDir, { recursive: true });

  const manifest = {
    format: MANIFEST_FORMAT,
    description:
      'Per-Kreis parts of the infrastructure layers. Load every part of a layer, ' +
      'concatenate, and sort by properties._seq to get the layer in its canonical order. ' +
      'Written by scripts/lib/lk-store.js — do not edit by hand.',
    boundaries: {
      source: 'Stadt Zürich OGD, Stadtkreise (WFS adm_stadtkreise_a), CC0',
      file: 'data/processed/stadtkreise.geojson',
    },
    assignment: 'Whole feature, by its Point or by LineString vertex coords[floor(n/2)]; kreis 0 = outside all Kreise.',
    layers: {},
  };

  for (const { source, key } of LAYERS) {
    const features = featuresBySource[source];
    if (!features) continue;

    const sorted = [...features].sort(bySeq);
    for (let i = 1; i < sorted.length; i++) {
      if (sorted[i].properties._seq === sorted[i - 1].properties._seq) {
        throw new Error(`${key}: duplicate _seq ${sorted[i].properties._seq}`);
      }
    }

    const buckets = new Map();
    for (const f of sorted) {
      const k = kreisOf(f);
      if (!buckets.has(k)) buckets.set(k, []);
      buckets.get(k).push(f);
    }

    const layerDir = path.join(lkDir, key);
    fs.mkdirSync(layerDir, { recursive: true });

    const parts = [];
    const kreisOrder = [...buckets.keys()].sort((a, b) => (a === 0) - (b === 0) || a - b);
    for (const k of kreisOrder) {
      const partFeatures = buckets.get(k);
      const text = JSON.stringify({ type: 'FeatureCollection', features: partFeatures });
      const name = partFileName(k);
      fs.writeFileSync(path.join(layerDir, name), text, 'utf8');
      parts.push({
        kreis: k,
        file: `${key}/${name}`,
        features: partFeatures.length,
        bytes: Buffer.byteLength(text, 'utf8'),
        bbox: bboxOf(partFeatures),
        hash: crypto.createHash('sha1').update(text).digest('hex').slice(0, 12),
      });
    }

    // Remove parts a previous run wrote that this run didn't (e.g. a Kreis
    // whose last feature moved) so they can't be served stale.
    const keep = new Set(parts.map(p => path.basename(p.file)));
    for (const name of fs.readdirSync(layerDir)) {
      if (name.endsWith('.geojson') && !keep.has(name)) fs.unlinkSync(path.join(layerDir, name));
    }

    manifest.layers[key] = { source, features: sorted.length, parts };

    const legacy = legacyPath(publicDir, source);
    if (fs.existsSync(legacy)) fs.unlinkSync(legacy);
  }

  fs.writeFileSync(manifestPath(publicDir), JSON.stringify(manifest, null, 2) + '\n', 'utf8');
  return manifest;
}

module.exports = {
  LAYERS, KEY_BY_SOURCE, LK_DIR_NAME, PART_SIZE_LIMIT, PART_SIZE_WARN,
  kreisOf, readLayer, readManifest, layerParts, writeLayers, partFileName,
};
