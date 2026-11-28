// Meridian Launch — farming plan quality + uniqueness audit (P3-1 evidence).
//
// Usage (Node 22, from the entry repo root):
//   node scripts/audit-farming.mjs <out-dir>
// Reads board.json and prints MEASURED numbers (no adjectives). Exit 0 always;
// the numbers are evidence for the Phase 3A report, not a gate.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = process.argv[2];
if (!dir) {
  process.stderr.write('usage: node scripts/audit-farming.mjs <out-dir>\n');
  process.exit(2);
}
const board = JSON.parse(readFileSync(join(dir, 'board.json'), 'utf8')).rows;
const snap = JSON.parse(readFileSync(new URL('../../data/snapshot.json', import.meta.url), 'utf8'));
const watch = new Set(snap.watchlist);
const top100 = new Set(board.slice(0, 100).map((r) => r.slug));
const union = new Set([...watch, ...top100]);

const step4 = new Set(board.map((r) => r.farm_steps[3]));
const step7 = new Set(board.map((r) => r.farm_steps[6]));
const plans = new Set(board.map((r) => r.farm_steps.join('\n')));
const hand = board.filter((r) => r.farming.researched);
const wlHand = hand.filter((r) => watch.has(r.slug));

// A step counts as protocol-specific when it carries the row's own name, its
// first chain, or its own age in days — figures no other row shares.
let specificSteps = 0;
let totalSteps = 0;
let rowsGe5 = 0;
for (const r of board) {
  let n = 0;
  const firstChain = r.chains[0] ?? '';
  for (const s of r.farm_steps) {
    totalSteps++;
    const hit = s.includes(r.name) || (firstChain !== '' && s.includes(firstChain)) || (r.age_days !== null && s.includes(String(r.age_days)));
    if (hit) {
      specificSteps++;
      n++;
    }
  }
  if (n >= 5) rowsGe5++;
}
let maxLen = 0;
let maxSlug = '';
let minLen = Infinity;
for (const r of board) {
  for (const s of r.farm_steps) {
    if (s.length > maxLen) {
      maxLen = s.length;
      maxSlug = r.slug;
    }
    if (s.length < minLen) minLen = s.length;
  }
}

console.log(`audit researched set (watchlist ∪ top-100): ${union.size} (watchlist 40, top-100 100, overlap ${40 + 100 - union.size})`);
console.log(`audit hand research notes: ${hand.length} rows (watchlist ${wlHand.length}/40)`);
console.log(`audit distinct step-4 (core action) texts: ${step4.size}/342`);
console.log(`audit distinct step-7 (protocol note) texts: ${step7.size}/342`);
console.log(`audit distinct full plans: ${plans.size}/342`);
console.log(`audit steps carrying a protocol-specific fact (name, first chain or age): ${specificSteps}/${totalSteps} (${((100 * specificSteps) / totalSteps).toFixed(1)}%)`);
console.log(`audit rows with >=5 protocol-specific steps: ${rowsGe5}/342`);
console.log(`audit longest farm step: ${maxLen} chars (${maxSlug}); shortest: ${minLen} chars (gate 20-600)`);
console.log(`audit step counts: ${[...new Set(board.map((r) => r.farm_steps.length))].sort().join(', ')} steps/row`);
