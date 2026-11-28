// Meridian Launch — gate validation script (G-1 local check, G-2 determinism, G-4 held-out).
//
// Usage (Node 22, from the entry repo root):
//   NODE22=.../node
//   rm -rf /tmp/radar-v-a /tmp/radar-v-b
//   MAKEFUN_OUTPUT_DIR=/tmp/radar-v-a $NODE22 main.ts --input ../data/snapshot.json
//   MAKEFUN_OUTPUT_DIR=/tmp/radar-v-b $NODE22 main.ts --input ../data/snapshot.json
//   $NODE22 scripts/validate.mjs /tmp/radar-v-a /tmp/radar-v-b
//
// The script never writes to the candidate; it only reads the two output dirs and the
// sealed snapshot (for the watchlist). Exit 0 = all checks pass; exit 1 = a gate fails.
// G-3 (browser), G-5 (independent review), G-6 (rules re-read), G-7/G-8 (bundle),
// G-9 (official check) and G-10 (final review) are NOT covered here — see TEST_PLAN.md.

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { buildDossier } from '../vendor/makefun-board.ts';

const [dirA, dirB] = process.argv.slice(2);
if (!dirA || !dirB) {
  process.stderr.write('usage: node scripts/validate.mjs <out-a> <out-b>\n');
  process.exit(2);
}

const failures = [];
const notes = [];
function check(name, ok, detail = '') {
  process.stdout.write(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}\n`);
  if (!ok) failures.push(name);
}
function note(text) {
  notes.push(text);
  process.stdout.write(`note ${text}\n`);
}

function fileBytes(p) {
  return statSync(p).size;
}
function walk(dir, base = '') {
  const out = [];
  for (const name of readdirSync(join(dir, base))) {
    const rel = base ? `${base}/${name}` : name;
    const st = statSync(join(dir, rel));
    if (st.isDirectory()) out.push(...walk(dir, rel));
    else out.push(rel);
  }
  return out.sort();
}

// ---------------------------------------------------------------- load outputs
const board = JSON.parse(readFileSync(join(dirA, 'board.json'), 'utf8')).rows;
const dataText = readFileSync(join(dirA, 'data.js'), 'utf8');
if (!dataText.startsWith('window.MERIDIAN=')) check('data.js prefix', false, 'not window.MERIDIAN=');
const radar = JSON.parse(dataText.slice('window.MERIDIAN='.length).replace(/;\s*$/, ''));
const dossierBytes = readFileSync(join(dirA, 'dossier.json'));
const dossier = JSON.parse(dossierBytes.toString('utf8'));

// ---------------------------------------------------------------- G-1a board schema
const snap = JSON.parse(readFileSync(new URL('../../data/snapshot.json', import.meta.url), 'utf8'));
const watchlist = new Set(snap.watchlist);
check('G-1 board rows 100-4000', board.length >= 100 && board.length <= 4000, `${board.length} rows`);
let schemaOk = true;
let schemaDetail = '';
const seen = new Set();
const BANNED = ['guaranteed', 'will receive', 'free money', 'risk-free', 'apy', 'tge', 'multi-wallet', 'second wallet', 'minimum deposit $', 'airdrop on', 'snapshot on', 'you will get', 'sure profit'];
for (let i = 0; i < board.length; i++) {
  const r = board[i];
  if (r.rank !== i + 1) { schemaOk = false; schemaDetail = `row ${i + 1} rank ${r.rank}`; break; }
  if (seen.has(r.slug)) { schemaOk = false; schemaDetail = `duplicate ${r.slug}`; break; }
  seen.add(r.slug);
  if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) { schemaOk = false; schemaDetail = `${r.slug} implied ${r.implied_value_usd}`; break; }
  if (i > 0 && r.implied_value_usd > board[i - 1].implied_value_usd) { schemaOk = false; schemaDetail = `row ${i + 1} outranks row ${i}`; break; }
  if (!Array.isArray(r.farm_steps) || r.farm_steps.length < 3 || r.farm_steps.length > 12) { schemaOk = false; schemaDetail = `${r.slug} ${r.farm_steps?.length} steps`; break; }
  let bad = null;
  for (const s of r.farm_steps) {
    const t = s.trim();
    if (t.length < 20 || t.length > 600) { bad = `${r.slug} step ${t.length} chars`; break; }
    const low = t.toLowerCase();
    for (const b of BANNED) {
      const hit = b.length <= 3 ? new RegExp(`\\b${b}\\b`).test(low) : low.includes(b);
      if (hit) { bad = `${r.slug} banned "${b}"`; break; }
    }
    if (bad) break;
    if (/gas[^a-z]*\$|\$\s*\d+(\.\d+)?\s*(gas|gwei)/i.test(t)) { bad = `${r.slug} $ gas figure`; break; }
  }
  if (bad) { schemaOk = false; schemaDetail = bad; break; }
  if (r.farming?.gas !== null || r.farming?.camp !== false) { schemaOk = false; schemaDetail = `${r.slug} gas/camp`; break; }
}
check('G-1 board schema (ranks, order, steps, gas, camp)', schemaOk, schemaDetail);
const missingWl = [...watchlist].filter((s) => !seen.has(s));
check('G-1 all 40 watchlist present', missingWl.length === 0, missingWl.join(','));
const fallback = board.filter((r) => r.farming?.fallback);
const wlFallback = fallback.filter((r) => watchlist.has(r.slug));
note(`fallback farm rows: ${fallback.length}/342 (watchlist: ${wlFallback.length})`);
const bybit = board.find((r) => r.slug === 'bybit');
check('G-1 rank-1 farm plan is category-specific', bybit?.farming?.plan === 'cex-v1', bybit?.farming?.plan ?? 'missing');
check('G-1 implied values not all equal', board.length < 2 || board[0].implied_value_usd !== board[board.length - 1].implied_value_usd);

// ---------------------------------------------------------------- G-1b dossier
check('G-1 dossier <= 1.5 MiB', dossierBytes.length <= 1_572_864, `${dossierBytes.length} bytes`);
const dossierTextBytes = dossier.text ? Buffer.byteLength(dossier.text, 'utf8') : 0;
check('G-1 dossier text <= 65,536 bytes', dossierTextBytes <= 65_536, `${dossierTextBytes} bytes`);
const rebuilt = buildDossier(dirA, { text_max_bytes: 65_536, screenshots: { max: 4, max_bytes: 524_288 }, dashboard: { max_files: 400, max_bytes: 4_194_304 } });
check('G-1 dossier byte-identical to buildDossier output', Buffer.from(rebuilt).toString('utf8') === dossierBytes.toString('utf8'), 'rebuilt differs');

// ---------------------------------------------------------------- G-1c data.js <-> board.json
const rows = radar.rows ?? [];
let agree = rows.length === board.length;
let agreeDetail = `${rows.length} vs ${board.length} rows`;
if (agree) {
  for (let i = 0; i < board.length; i++) {
    if (rows[i].rank !== board[i].rank || rows[i].slug !== board[i].slug || rows[i].implied_value_usd !== board[i].implied_value_usd) {
      agree = false;
      agreeDetail = `row ${i + 1} mismatch`;
      break;
    }
  }
}
check('G-1 data.js agrees with board.json', agree, agreeDetail);
check('G-1 reconciliation 342+416=758', radar.reconciliation?.preToken + radar.reconciliation?.live === 758 && radar.reconciliation?.watchlist + radar.reconciliation?.houseRule + radar.reconciliation?.belowFloor === 342,
  JSON.stringify(radar.reconciliation));

// G-1d no-network scan. RULES.txt line 22 is precise: the scorer refuses a URL in
// an HTML attribute value, an HTML <style> body, an inline <script> import, a CSS
// file, or a JS import/export/require/dynamic-import specifier; "visible text and
// comments may carry URLs". So a URL inside a JSON data string (the snapshot's own
// `source` provenance line in data.js) is allowed — only specifiers, attributes,
// style bodies, CSS and fetch/XHR are refused.
const dashFiles = walk(join(dirA, 'dashboard'));
let netOk = true;
let netDetail = '';
for (const f of [...dashFiles.map((x) => join('dashboard', x)), 'data.js']) {
  const text = readFileSync(join(dirA, f), 'utf8');
  const isHtml = f.endsWith('.html');
  const isCss = f.endsWith('.css');
  const isJs = f.endsWith('.js');
  const hits = [];
  if (/fetch\s*\(/.test(text) || /XMLHttpRequest/.test(text)) hits.push('fetch/XHR');
  if (isHtml) {
    if (/(?:href|src)\s*=\s*["']https?:\/\//i.test(text)) hits.push('attr URL');
    if (/<style[^>]*>[\s\S]*?https?:\/\//i.test(text)) hits.push('style-body URL');
  }
  if (isCss && /https?:\/\//.test(text)) hits.push('CSS URL');
  if (isJs && /(?:from\s+["']|import\s*\(\s*["']|require\s*\(\s*["'])https?:\/\//.test(text)) hits.push('import specifier URL');
  if (hits.length > 0) { netOk = false; netDetail = `${f} (${hits.join(', ')})`; break; }
}
check('G-1 no network (RULES.txt:22) in dashboard/data.js', netOk, netDetail);

// ---------------------------------------------------------------- G-1e budgets
const dashBytes = dashFiles.reduce((s, f) => s + fileBytes(join(dirA, 'dashboard', f)), 0);
check('G-1 dashboard <= 4 MiB, <= 400 files', dashBytes <= 4_194_304 && dashFiles.length <= 400, `${dashBytes} bytes, ${dashFiles.length} files`);
const shots = readdirSync(join(dirA, 'screenshots')).filter((n) => !n.startsWith('.'));
let shotsOk = shots.length >= 3 && shots.length <= 4;
let shotsDetail = `${shots.length} images`;
for (const s of shots) {
  const b = fileBytes(join(dirA, 'screenshots', s));
  if (b > 524_288) { shotsOk = false; shotsDetail = `${s} ${b} bytes`; break; }
  shotsDetail += ` ${s}=${b}B`;
}
check('G-1 screenshots 3-4, each <= 512 KiB', shotsOk, shotsDetail);

// ---------------------------------------------------------------- G-2 determinism
const filesA = walk(dirA);
const filesB = walk(dirB);
let detOk = filesA.length === filesB.length && filesA.every((f, i) => f === filesB[i]);
let detDetail = `${filesA.length} files`;
if (detOk) {
  for (const f of filesA) {
    if (!readFileSync(join(dirA, f)).equals(readFileSync(join(dirB, f)))) { detOk = false; detDetail = `differs: ${f}`; break; }
  }
}
check('G-2 two runs byte-identical', detOk, detDetail);

// ---------------------------------------------------------------- G-4 held-out validation
const v = radar.validation;
const sel = v?.selected;
check('G-4 held-out numbers present', Boolean(sel && v.fit && v.pureLogLog && v.globalMedian),
  `selected LOO med=${sel?.loo?.med} 5fold=${sel?.fivefold?.medMean} LOCO=${sel?.loco?.med}`);
check('G-4 selected beats global-median baseline (LOO med)', sel?.loo?.med < v.globalMedian.loo.med,
  `selected ${sel?.loo?.med} vs median ${v.globalMedian.loo.med}`);
check('G-4 propensity sensitivity rho in [0,1]', typeof v.propensity?.sensitivityRho === 'number' && v.propensity.sensitivityRho >= 0 && v.propensity.sensitivityRho <= 1,
  `rho=${v.propensity?.sensitivityRho}`);
note(`model a=${v.fit.a.toFixed(4)} b=${v.fit.b.toFixed(4)} R2=${v.fit.r2.toFixed(3)} peers=${v.fit.peers}`);
note(`scenario f10=${v.scenario.f10.toFixed(4)} f50=${v.scenario.f50.toFixed(4)} f90=${v.scenario.f90.toFixed(4)} span=${v.scenario.span.toFixed(1)}x`);
note(`top5: ${board.slice(0, 5).map((r) => `${r.slug} $${r.implied_value_usd.toLocaleString('en-US')}`).join(' | ')}`);

process.stdout.write(failures.length === 0 ? 'VALIDATE: ALL CHECKS PASS\n' : `VALIDATE: ${failures.length} FAILURES: ${failures.join(', ')}\n`);
process.exit(failures.length === 0 ? 0 : 1);
