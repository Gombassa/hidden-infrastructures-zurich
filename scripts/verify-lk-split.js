#!/usr/bin/env node
'use strict';
/**
 * verify-lk-split.js
 *
 * Checks that the per-Kreis parts under public/lk/ hold exactly the same
 * features, in the same order, as the old single-file public/lk-*.geojson
 * layout at a given git revision. Written for the per-Kreis split (2026-12);
 * still useful afterwards against any revision that had the legacy files.
 *
 * Usage:
 *   node scripts/verify-lk-split.js [git-rev]     (default: main)
 *
 * Per layer it compares: feature count; the set of _dedupKey values (and that
 * they're unique); and every feature, position by position, after merging the
 * parts and sorting by _seq — geometry, every property, and property order —
 * ignoring only the _seq property the split added. It also checks _seq runs
 * 0..n-1 with no gaps, and that no part is over the warning threshold.
 * Exits 1 on any mismatch.
 */

const path = require('path');
const { execFileSync } = require('child_process');
const lkStore = require('./lib/lk-store.js');

const ROOT = path.join(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT, 'public');
const rev = process.argv[2] || 'main';

function legacyAtRev(source) {
  const text = execFileSync('git', ['show', `${rev}:public/${source}.geojson`], {
    cwd: ROOT, maxBuffer: 256 * 1024 * 1024, encoding: 'utf8',
  });
  return JSON.parse(text).features;
}

function withoutSeq(feature) {
  const { _seq, ...props } = feature.properties;
  return JSON.stringify({ ...feature, properties: props });
}

let failed = false;
function fail(msg) { failed = true; console.log('  FAIL ' + msg); }

for (const { source, key } of lkStore.LAYERS) {
  console.log(`${key} (${source}.geojson @ ${rev})`);
  const before = legacyAtRev(source);
  const after = lkStore.readLayer(PUBLIC_DIR, source);
  if (!after) { fail('no parts found'); continue; }

  if (before.length !== after.length) fail(`count ${before.length} → ${after.length}`);
  else console.log(`  ok   count ${after.length}`);

  const keysBefore = new Set(before.map(f => f.properties._dedupKey));
  const keysAfter = new Set(after.map(f => f.properties._dedupKey));
  if (keysBefore.size !== before.length) fail(`duplicate _dedupKey in ${rev} (${before.length - keysBefore.size})`);
  if (keysAfter.size !== after.length) fail(`duplicate _dedupKey in parts (${after.length - keysAfter.size})`);
  const missing = [...keysBefore].filter(k => !keysAfter.has(k));
  const added = [...keysAfter].filter(k => !keysBefore.has(k));
  if (missing.length || added.length) fail(`_dedupKey sets differ: ${missing.length} missing, ${added.length} added`);
  else console.log(`  ok   _dedupKey sets identical (${keysAfter.size})`);

  const seqGap = after.findIndex((f, i) => f.properties._seq !== i);
  if (seqGap !== -1) fail(`_seq not 0..n-1: position ${seqGap} has _seq ${after[seqGap].properties._seq}`);

  let firstDiff = -1;
  for (let i = 0; i < Math.min(before.length, after.length); i++) {
    if (JSON.stringify(before[i]) !== withoutSeq(after[i])) { firstDiff = i; break; }
  }
  if (firstDiff !== -1) fail(`features differ from position ${firstDiff} (_dedupKey ${before[firstDiff].properties._dedupKey})`);
  else if (before.length === after.length) console.log('  ok   every feature identical, same order (ignoring _seq)');

  for (const p of lkStore.layerParts(PUBLIC_DIR, source)) {
    if (p.bytes >= lkStore.PART_SIZE_WARN) fail(`part ${p.file} is ${p.bytes} B, over the 24 MiB warning threshold`);
  }
}

console.log(failed ? '\nFAILED' : '\nAll layers identical.');
process.exit(failed ? 1 : 0);
