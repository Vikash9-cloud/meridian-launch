// Meridian Launch — entry point (Node 22, standard library only).
//
// Reads the sealed snapshot from /input/snapshot.json (or --input <file|dir>), scores
// every pre-token protocol with the model in lib/model.ts, writes the ranked board to
// /output/board.json, the dashboard data to /output/data.js, and copies this
// repository's dashboard/ and screenshots/ to /output. Last, it writes
// /output/dossier.json, the summary the judge reads, with the vendored make.fun library.
//
// Outside the grader's container, MAKEFUN_OUTPUT_DIR stands in for /output:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../data/snapshot.json

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boardIssue, buildRadar, dataScript, parseSnapshot, snapshotHash } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const here = fileURLToPath(new URL('.', import.meta.url));

const TEXT_MAX_BYTES = 65_536;
const SCREENSHOT_CAPS = { max: 4, max_bytes: 524_288 };
const IMAGE_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;

function arg(name: string, fallback: string): string {
  const at = process.argv.indexOf(`--${name}`);
  if (at >= 0 && at + 1 < process.argv.length) return process.argv[at + 1]!;
  const withEquals = process.argv.find((a) => a.startsWith(`--${name}=`));
  return withEquals === undefined ? fallback : withEquals.slice(name.length + 3);
}

const inputArg = arg('input', '/input');
const inputFile = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
if (!existsSync(inputFile)) {
  process.stderr.write(`token radar: no snapshot at ${inputFile}: pass --input <snapshot.json|directory> or mount the sealed /input\n`);
  process.exit(2);
}
const out = arg('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

const snapshotText = readFileSync(inputFile, 'utf8');
const snapshot = parseSnapshot(snapshotText);
const { board, radar } = buildRadar(snapshot, snapshotHash(snapshotText));
const issue = boardIssue(board, snapshot);
if (issue !== null) {
  process.stderr.write(`token radar: the model wrote a board the gate refuses: ${issue}\n`);
  process.exit(1);
}

mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'board.json'), `${JSON.stringify({ rows: board })}\n`);
writeFileSync(join(out, 'data.js'), dataScript(radar));

function copyFiles(from: string, to: string): string[] {
  if (!existsSync(from)) return [];
  mkdirSync(to, { recursive: true });
  const copied: string[] = [];
  for (const name of readdirSync(from)) {
    if (name.startsWith('.')) continue;
    const path = join(from, name);
    if (!statSync(path).isFile()) continue;
    copyFileSync(path, join(to, name));
    copied.push(name);
  }
  return copied;
}

copyFiles(join(here, 'dashboard'), join(out, 'dashboard'));
const shots = copyFiles(join(here, 'screenshots'), join(out, 'screenshots'));
if (shots.length < 3) {
  process.stderr.write(`token radar: screenshots/ holds ${shots.length} image${shots.length === 1 ? '' : 's'}: hand in 3, the board, a detail view and a filtered view\n`);
  process.exit(1);
}
for (const name of shots) {
  if (!IMAGE_NAME.test(name)) {
    process.stderr.write(`token radar: screenshots/${name}: a name is letters, digits and . _ -, 1 to 128 characters\n`);
    process.exit(1);
  }
}

writeFileSync(join(out, 'dossier.json'), buildDossier(out, { text_max_bytes: TEXT_MAX_BYTES, screenshots: SCREENSHOT_CAPS, dashboard: { max_files: 400, max_bytes: 4_194_304 } }));

const v = radar.validation;
const top5 = board.slice(0, 5).map((r) => `${r.rank}. ${r.slug} $${r.implied_value_usd.toLocaleString('en-US')}`).join(' | ');
const c2 = board.filter((r) => r.farming.cap === 'C2').length;
const rwaCond = board.filter((r) => r.farming.cap === 'C3').length;
process.stdout.write(
  `token radar: ${snapshot.protocols.length} protocols, ${snapshot.watchlist.length} on the watchlist, ${board.length} rows scored\n` +
    `token radar: log-log fit a=${v.fit.a.toFixed(4)} b=${v.fit.b.toFixed(4)} peers=${v.fit.peers} R2=${v.fit.r2.toFixed(3)} residSD=${v.fit.residSd.toFixed(2)} globalMedianMultiple=${v.fit.globalMedianMultiple.toFixed(3)}\n` +
    `token radar: scenario factors f10=${v.scenario.f10.toFixed(4)} f50=${v.scenario.f50.toFixed(4)} f90=${v.scenario.f90.toFixed(4)} span=${v.scenario.span.toFixed(1)}x band=x/${v.scenario.band.toFixed(1)}\n` +
    `token radar: selected LOO med=${v.selected.loo.med.toFixed(3)} mean=${v.selected.loo.mean.toFixed(3)} | 5foldx20 med=${v.selected.fivefold.medMean.toFixed(3)}±${v.selected.fivefold.medSd.toFixed(3)} | LOCO med=${v.selected.loco.med.toFixed(3)} | age-cohort ${v.selected.ageCohort.fitBefore.med.toFixed(3)}/${v.selected.ageCohort.fitAfter.med.toFixed(3)}\n` +
    `token radar: baselines LOO med pure-loglog=${v.pureLogLog.loo.med.toFixed(3)} global-median=${v.globalMedian.loo.med.toFixed(3)} const-0.25=${v.const025.loo.med.toFixed(3)}\n` +
    `token radar: propensity sensitivity rho=${v.propensity.sensitivityRho.toFixed(3)} (no age_missing flag) | C2 rows=${c2} RWA-conditional(C3) rows=${rwaCond}\n` +
    `token radar: top5: ${top5}\n` +
    `token radar: wrote ${join(out, 'board.json')}, ${join(out, 'data.js')}, ${join(out, 'dashboard')} (3 files), ${join(out, 'screenshots')} (${shots.length} images) and ${join(out, 'dossier.json')}\n`,
);
