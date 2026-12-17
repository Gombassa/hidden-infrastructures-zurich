// lk-data.js — loads the infrastructure layers from their per-Kreis parts.
// Pure logic module: no DOM dependencies. Requires fetch.
//
// The served data is split by Kreis (Zürich district) to keep every response
// under Cloud Run's 32 MiB uncompressed limit:
//   /lk/manifest.json                  — index of every part
//   /lk/<layer>/kreis-<n>.geojson      — one part per Kreis (outside.geojson for
//                                        the few features outside all 12)
// Written by scripts/lib/lk-store.js (keep the manifest shape in sync).
//
// loadLayer() fetches every part of a layer in parallel and returns ONE
// FeatureCollection in the layer's canonical order (sorted by properties._seq)
// — i.e. exactly what the old single /lk-<layer>.geojson file contained, plus
// the _seq property. Callers that parsed the old file need no other change.
//
// Caching: nginx serves .json/.geojson with a 7-day max-age, so the manifest is
// fetched with cache: 'no-cache' (revalidated every load) and each part URL
// carries its content hash (?v=…). A data update therefore can never pair a
// stale manifest with new parts, or vice versa.

export const LK_LAYERS = ['tram', 'water', 'sewage', 'electricity', 'telecom', 'fernwaerme'];

const DEFAULT_MANIFEST_URL = '/lk/manifest.json';
const _manifests = new Map(); // url → Promise<manifest>

export function loadManifest(manifestUrl = DEFAULT_MANIFEST_URL) {
  if (!_manifests.has(manifestUrl)) {
    const p = fetch(manifestUrl, { cache: 'no-cache' }).then((res) => {
      if (!res.ok) throw new Error(`[lk-data] Failed to load ${manifestUrl}: ${res.status}`);
      return res.json();
    });
    p.catch(() => _manifests.delete(manifestUrl)); // allow a retry after failure
    _manifests.set(manifestUrl, p);
  }
  return _manifests.get(manifestUrl);
}

/**
 * @param {string} layer — one of LK_LAYERS
 * @param {object} [opts]
 * @param {string} [opts.manifestUrl]
 * @returns {Promise<{type:'FeatureCollection', features:Array}>}
 */
export async function loadLayer(layer, { manifestUrl = DEFAULT_MANIFEST_URL } = {}) {
  const manifest = await loadManifest(manifestUrl);
  const entry = manifest.layers && manifest.layers[layer];
  if (!entry) throw new Error(`[lk-data] Layer "${layer}" not in ${manifestUrl}`);

  const base = manifestUrl.slice(0, manifestUrl.lastIndexOf('/') + 1);
  const parts = await Promise.all(entry.parts.map(async (part) => {
    const url = `${base}${part.file}?v=${part.hash}`;
    const res = await fetch(url);
    if (!res.ok) throw new Error(`[lk-data] Failed to load ${url}: ${res.status}`);
    return res.json();
  }));

  const features = [];
  for (const fc of parts) for (const f of fc.features) features.push(f);
  features.sort((a, b) => a.properties._seq - b.properties._seq);
  if (features.length !== entry.features) {
    throw new Error(`[lk-data] ${layer}: manifest lists ${entry.features} features, parts hold ${features.length}`);
  }
  return { type: 'FeatureCollection', features };
}
