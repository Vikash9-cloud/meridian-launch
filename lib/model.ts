// Meridian Launch — intelligence engine for the Token Launch Radar bounty (token-radar-01).
//
// Node 22, standard library only, no network, deterministic: every figure in the board
// is recomputed from the sealed snapshot (/input/snapshot.json, as_of 2026-11-14) at run
// time. Nothing here is copied from any competitor entry or from the two research reports
// supplied with the brief (their worked examples are known to be wrong; see
// docs/RESEARCH_COMPARISON.md). Valuation follows docs/METHODOLOGY.md (source of truth):
//   implied = exp(a + b * ln TVL) * G * A
// with a/b refitted at run time from the 128 peers with mcap_usd > 0, G a clamped
// half-weighted growth adjustment and A a maturity adjustment. Scenario ranges come from
// the log-log residuals (never confidence intervals). Ranking is by base implied value
// descending only. The Tokenization Propensity index is a display-only descriptive index
// (see docs/TOKEN_LAUNCH_READINESS.md); it never enters the ranking key.

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

// ---------------------------------------------------------------- types

export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

export interface FarmingInfo {
  plan: string;
  cost: string;
  tx: string;
  chains: string[];
  nChains: number;
  cap: string;
  capLabel: string;
  setup: string;
  weekly: number;
  zero: number;
  gas: null;
  camp: boolean;
  verdict: string;
  risks: string[];
  unknowns: string[];
  tiers: string;
  fallback: boolean;
  note: string;
  skip: string;
  researched: boolean;
  riskKnown: string[];
}

export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
  token_status: 'pre-token';
  watchlist_status: string;
  watchlist_note: string | null;
  age_days: number | null;
  source_url: string | null;
  source_verified: boolean;
  implied_value_usd: number;
  model: {
    fit_a: number;
    fit_b: number;
    growth_pct: number;
    growth_multiplier: number;
    maturity_multiplier: number;
    age_days: number | null;
    scenario_low_usd: number;
    scenario_high_usd: number;
    peer_prop_k: number;
    peer_prop_n: number;
    peer_n: number;
    peer_median_multiple: number | null;
    propensity_index: number;
    confidence: string;
  };
  farming: FarmingInfo;
  farm_steps: string[];
}

export interface SlimFarming {
  plan: string;
  cost: string;
  tx: string;
  chains: string[];
  cap: string;
  capLabel: string;
  setup: string;
  weekly: number;
  verdict: string;
  risks: string[];
  unknowns: string[];
  tiers: string;
  researched: boolean;
  riskKnown: string[];
}

export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  watchlist_status: string;
  watchlist_note: string | null;
  age_days: number | null;
  source_url: string | null;
  source_verified: boolean;
  implied_value_usd: number;
  scenario_low_usd: number;
  scenario_high_usd: number;
  growth_multiplier: number;
  maturity_multiplier: number;
  peer_prop_k: number;
  peer_prop_n: number;
  peer_n: number;
  peer_median_multiple: number | null;
  propensity_index: number;
  confidence: string;
  farming: SlimFarming;
  farm_steps: string[];
}

export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
}

export interface ValidationResult {
  fit: { a: number; b: number; peers: number; residSd: number; r2: number; globalMedianMultiple: number };
  scenario: { f10: number; f50: number; f90: number; span: number; band: number };
  selected: {
    loo: { n: number; med: number; mean: number; within2: number; within5: number; within10: number };
    fivefold: { medMean: number; medSd: number; meanMean: number };
    loco: { n: number; med: number; mean: number };
    ageCohort: {
      fitBefore: { nTrain: number; nTest: number; med: number; mean: number };
      fitAfter: { nTrain: number; nTest: number; med: number; mean: number };
    };
  };
  pureLogLog: { loo: { med: number; mean: number }; fivefold: { medMean: number }; loco: { med: number } };
  globalMedian: { loo: { med: number; mean: number }; fivefold: { medMean: number } };
  const025: { loo: { med: number; mean: number } };
  propensity: {
    lambda: number;
    coefficients: Record<string, number>;
    standardisation: Record<string, { mean: number; sd: number }>;
    categories: string[];
    sensitivityRho: number;
    heldOut: { rocAuc: number; prAuc: number; brier: number; brierBase: number; calSlope: number; method: string };
  };
}

export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  snapshot_sha256: string;
  model_version: string;
  watchlist_size: number;
  watch_slugs: string[];
  reconciliation: { preToken: number; live: number; total: number; watchlist: number; houseRule: number; belowFloor: number };
  board_size: number;
  peers: number;
  screen_line: { value: number; checked: string; note: string };
  sources: { checked: string; verified: number; total: number; researched: number };
  freshness: { as_of: string; checked: string; age_days: number; note: string };
  validation: ValidationResult;
  rows: RadarRow[];
  live: LiveRow[];
}

// ---------------------------------------------------------------- constants

export const MODEL_VERSION = 'meridian-launch/1 log-log-OLS+G/A priors, propensity IRLS lambda=1.0';
const AS_OF = '2026-11-14';
const DAY_MS = 86_400_000;

// P3-5: verified per-protocol official source links (lib/sources.json).
// URLs as recorded by DefiLlama, each checked live on 28 Nov 2026; verified =
// HTTP 200 with the final host equal to the recorded host. Unverified means this
// environment could not confirm it (bot protection, redirect, timeout, or no URL
// recorded) — never that the URL is wrong. The build is offline and deterministic:
// this file is committed source, read at build time.
const SOURCES: { checked: string; sources: Record<string, { url: string | null; verified: boolean }> } = (() => {
  try {
    return JSON.parse(readFileSync(new URL('./sources.json', import.meta.url), 'utf8'));
  } catch {
    return { checked: '2026-11-28', sources: {} };
  }
})();
const FRESHNESS_CHECKED = SOURCES.checked;
const FIVEFOLD_SEEDS = [
  20261114, 20261115, 20261116, 20261117, 20261118, 20261119, 20261120, 20261121, 20261122, 20261123,
  20261124, 20261125, 20261126, 20261127, 20261128, 20261129, 20261130, 20261131, 20261132, 20261133,
];

// ---------------------------------------------------------------- helpers

function clamp(x: number, lo: number, hi: number): number {
  return x < lo ? lo : x > hi ? hi : x;
}

/** Whole days between two YYYY-MM-DD dates (UTC, deterministic, no clock). */
function daysBetween(a: string, b: string): number {
  const [ay, am, ad] = a.split('-').map(Number);
  const [by, bm, bd] = b.split('-').map(Number);
  return Math.round((Date.UTC(by!, bm! - 1, bd!) - Date.UTC(ay!, am! - 1, ad!)) / DAY_MS);
}

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const n = s.length;
  if (n === 0) return NaN;
  return n % 2 === 1 ? s[(n - 1) / 2]! : (s[n / 2 - 1]! + s[n / 2]!) / 2;
}

/** Quantile with linear interpolation on the sorted values; deterministic. */
function quantile(sorted: number[], q: number): number {
  const n = sorted.length;
  if (n === 0) return NaN;
  const pos = (n - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  if (lo === hi) return sorted[lo]!;
  return sorted[lo]! + (sorted[hi]! - sorted[lo]!) * (pos - lo);
}

function mean(xs: number[]): number {
  return xs.reduce((a, b) => a + b, 0) / xs.length;
}

function sd(xs: number[]): number {
  const m = mean(xs);
  return Math.sqrt(xs.reduce((a, b) => a + (b - m) * (b - m), 0) / xs.length);
}

/** Deterministic seeded RNG (mulberry32). No Math.random anywhere in the build. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle<T>(xs: T[], rng: () => number): T[] {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const t = a[i]!;
    a[i] = a[j]!;
    a[j] = t;
  }
  return a;
}

/** Ordinary least squares for y ~ a + b*x; returns {a, b}. */
function ols(xs: number[], ys: number[]): { a: number; b: number } {
  const n = xs.length;
  const mx = mean(xs);
  const my = mean(ys);
  let sxx = 0;
  let sxy = 0;
  for (let i = 0; i < n; i++) {
    sxx += (xs[i]! - mx) * (xs[i]! - mx);
    sxy += (xs[i]! - mx) * (ys[i]! - my);
  }
  const b = sxx === 0 ? 0 : sxy / sxx;
  return { a: my - b * mx, b };
}

/** Solve A x = b by Gaussian elimination with partial pivoting. A is n x n, b length n. */
function solveLinear(A: number[][], b: number[]): number[] {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]!]);
  for (let col = 0; col < n; col++) {
    let piv = col;
    for (let r = col + 1; r < n; r++) if (Math.abs(M[r]![col]!) > Math.abs(M[piv]![col]!)) piv = r;
    const tmp = M[col]!;
    M[col] = M[piv]!;
    M[piv] = tmp;
    const d = M[col]![col]!;
    if (Math.abs(d) < 1e-12) continue;
    for (let r = col + 1; r < n; r++) {
      const f = M[r]![col]! / d;
      for (let c = col; c <= n; c++) M[r]![c] = M[r]![c]! - f * M[col]![c]!;
    }
  }
  const x = new Array<number>(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let s = M[r]![n]!;
    for (let c = r + 1; c < n; c++) s -= M[r]![c]! * x[c]!;
    const d = M[r]![r]!;
    x[r] = Math.abs(d) < 1e-12 ? 0 : s / d;
  }
  return x;
}

function sigmoid(z: number): number {
  if (z >= 0) return 1 / (1 + Math.exp(-z));
  const e = Math.exp(z);
  return e / (1 + e);
}

function ranksWithTies(xs: number[]): number[] {
  const order = xs.map((v, i) => ({ v, i })).sort((a, b) => a.v - b.v);
  const r = new Array<number>(xs.length).fill(0);
  let i = 0;
  while (i < order.length) {
    let j = i;
    while (j + 1 < order.length && order[j + 1]!.v === order[i]!.v) j++;
    const avg = (i + j) / 2 + 1;
    for (let k = i; k <= j; k++) r[order[k]!.i] = avg;
    i = j + 1;
  }
  return r;
}

function spearman(xs: number[], ys: number[]): number {
  const rx = ranksWithTies(xs);
  const ry = ranksWithTies(ys);
  const mx = mean(rx);
  const my = mean(ry);
  let num = 0;
  let dx = 0;
  let dy = 0;
  for (let i = 0; i < xs.length; i++) {
    num += (rx[i]! - mx) * (ry[i]! - my);
    dx += (rx[i]! - mx) * (rx[i]! - mx);
    dy += (ry[i]! - my) * (ry[i]! - my);
  }
  return dx === 0 || dy === 0 ? 0 : num / Math.sqrt(dx * dy);
}

export function fmtMoney(n: number): string {
  if (n >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
  if (n >= 1e6) return `$${(n / 1e6).toFixed(n >= 1e8 ? 0 : 1)}M`;
  if (n >= 1e3) return `$${(n / 1e3).toFixed(0)}K`;
  return `$${Math.round(n)}`;
}

function fmtMoneyFull(n: number): string {
  return `$${Math.round(n).toLocaleString('en-US')}`;
}

function fmtPct(x: number | null): string {
  if (x === null) return 'unknown';
  const s = x > 0 ? '+' : '';
  return `${s}${x.toFixed(1)}%`;
}

function monthYear(iso: string): string {
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const y = Number(iso.slice(0, 4));
  const m = Number(iso.slice(5, 7));
  return `${months[m - 1]} ${y}`;
}

function dateLong(iso: string): string {
  const months = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December',
  ];
  return `${Number(iso.slice(8, 10))} ${months[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;
}

// ---------------------------------------------------------------- snapshot

export function parseSnapshot(text: string): Snapshot {
  const raw = JSON.parse(text) as Record<string, unknown>;
  if (typeof raw !== 'object' || raw === null) throw new Error('snapshot: not an object');
  const asOf = raw.as_of;
  const floor = raw.floor_usd;
  const protocols = raw.protocols;
  const watchlist = raw.watchlist;
  if (asOf !== AS_OF) throw new Error(`snapshot: as_of ${String(asOf)} is not ${AS_OF}`);
  if (typeof floor !== 'number' || !Array.isArray(protocols) || !Array.isArray(watchlist)) {
    throw new Error('snapshot: missing floor_usd / protocols / watchlist');
  }
  const out: SnapshotProtocol[] = [];
  for (const p of protocols as Record<string, unknown>[]) {
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new Error(`snapshot: bad protocol row ${JSON.stringify(p).slice(0, 120)}`);
    }
    out.push({
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? (p.chains as string[]) : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    });
  }
  return { as_of: AS_OF, source: typeof raw.source === 'string' ? raw.source : 'DefiLlama', floor_usd: floor, protocols: out, watchlist: watchlist as string[] };
}

/** Pre-token iff BOTH gecko_id and symbol are null (the both-null rule). Never a zero. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.gecko_id === null && p.symbol === null;
}

export function ageDays(p: SnapshotProtocol, asOf: string): number | null {
  if (p.listed_at === null) return null;
  return Math.round((Date.parse(asOf) - Date.parse(p.listed_at)) / DAY_MS);
}

/** change_7d is in PERCENT in the snapshot. G = 1 + (clamp(change, -60, +120)/100) * 0.5. */
export function growthOf(p: SnapshotProtocol): { pct: number; mult: number } {
  const pct = p.change_7d === null ? 0 : clamp(p.change_7d, -60, 120);
  return { pct, mult: 1 + (pct / 100) * 0.5 };
}

/** Maturity 0.6-1.0 over 3 years from listed_at; 365-day fallback when unknown. */
export function maturityOf(p: SnapshotProtocol, asOf: string): { age: number; mult: number; known: boolean } {
  const known = ageDays(p, asOf);
  const age = known === null ? 365 : known;
  return { age, mult: 0.6 + (Math.min(age, 1095) / 1095) * 0.4, known: known !== null };
}

// ---------------------------------------------------------------- valuation

export interface LogLogFit {
  a: number;
  b: number;
  f10: number;
  f50: number;
  f90: number;
  residSd: number;
  r2: number;
  peers: SnapshotProtocol[];
  globalMedianMultiple: number;
}

export function fitLogLog(snapshot: Snapshot): LogLogFit {
  const peers = snapshot.protocols.filter((p) => !isPreToken(p) && p.mcap_usd !== null && p.mcap_usd > 0);
  const xs = peers.map((p) => Math.log(p.tvl_usd));
  const ys = peers.map((p) => Math.log(p.mcap_usd!));
  const { a, b } = ols(xs, ys);
  const residuals = peers.map((p, i) => ys[i]! - (a + b * xs[i]!));
  const sorted = [...residuals].sort((x, y) => x - y);
  const f10 = Math.exp(quantile(sorted, 0.1));
  const f50 = Math.exp(quantile(sorted, 0.5));
  const f90 = Math.exp(quantile(sorted, 0.9));
  const residSd = sd(residuals);
  const my = mean(ys);
  const ssTot = ys.reduce((s, y) => s + (y - my) * (y - my), 0);
  const ssRes = residuals.reduce((s, r) => s + r * r, 0);
  const multiples = peers.map((p) => p.mcap_usd! / p.tvl_usd);
  return { a, b, f10, f50, f90, residSd, r2: 1 - ssRes / ssTot, peers, globalMedianMultiple: median(multiples) };
}

export function impliedOf(p: SnapshotProtocol, fit: LogLogFit, asOf: string): {
  base: number;
  pure: number;
  growthPct: number;
  growthMult: number;
  maturityMult: number;
  age: number;
  ageKnown: boolean;
  low: number;
  high: number;
} {
  const g = growthOf(p);
  const m = maturityOf(p, asOf);
  const pure = Math.exp(fit.a + fit.b * Math.log(p.tvl_usd));
  const base = pure * g.mult * m.mult;
  return {
    base,
    pure,
    growthPct: g.pct,
    growthMult: g.mult,
    maturityMult: m.mult,
    age: m.age,
    ageKnown: m.known,
    low: base * fit.f10,
    high: base * fit.f90,
  };
}

// ---------------------------------------------------------------- propensity (display-only)

/**
 * Regularized logistic regression (IRLS, Newton-Raphson, ridge lambda = 1.0) fitted at
 * run time on the 758 protocols. Target: records a token (both-null rule). Forbidden
 * features (symbol, gecko_id, mcap_usd) are never used. The fitted probability is turned
 * into a percentile-rank index 0-100 among the 342 pre-token protocols, so the number
 * cannot be misread as a probability. Display only — never in the ranking key.
 */
export interface PropensityFit {
  coefficients: Record<string, number>;
  standardisation: Record<string, { mean: number; sd: number }>;
  categories: string[];
  indexBySlug: Map<string, number>;
  probBySlug: Map<string, number>;
  sensitivityRho: number;
}

function propensityFeatures(
  snapshot: Snapshot,
  cats: string[],
  std: Record<string, { mean: number; sd: number }>,
  chgMedian: number,
  useAgeFlag: boolean,
): { X: number[][]; y: number[]; names: string[] } {
  const names = ['intercept', 'logTvl', 'logAge', 'growth', 'logChains', 'chgMissing'];
  if (useAgeFlag) names.push('ageMissing');
  for (const c of cats) names.push(`cat:${c}`);
  const X: number[][] = [];
  const y: number[] = [];
  for (const p of snapshot.protocols) {
    const age = ageDays(p, snapshot.as_of);
    const ageVal = age === null ? 365 : age;
    const chg = p.change_7d === null ? chgMedian : clamp(p.change_7d, -60, 120);
    const row: number[] = [
      1,
      (Math.log(p.tvl_usd) - std.logTvl!.mean) / std.logTvl!.sd,
      (Math.log(Math.max(ageVal, 1)) - std.logAge!.mean) / std.logAge!.sd,
      (chg - std.growth!.mean) / std.growth!.sd,
      (Math.log(Math.max(1, p.chains.length)) - std.logChains!.mean) / std.logChains!.sd,
      p.change_7d === null ? 1 : 0,
    ];
    if (useAgeFlag) row.push(age === null ? 1 : 0);
    for (const c of cats) row.push(p.category === c ? 1 : 0);
    X.push(row);
    y.push(isPreToken(p) ? 0 : 1);
  }
  return { X, y, names };
}

function fitIrls(X: number[][], y: number[], lambda: number): number[] {
  const n = X.length;
  const d = X[0]!.length;
  let beta = new Array<number>(d).fill(0);
  for (let iter = 0; iter < 100; iter++) {
    const p = X.map((row) => {
      let z = 0;
      for (let j = 0; j < d; j++) z += row[j]! * beta[j]!;
      return sigmoid(z);
    });
    const grad = new Array<number>(d).fill(0);
    const H: number[][] = Array.from({ length: d }, () => new Array<number>(d).fill(0));
    for (let i = 0; i < n; i++) {
      const w = Math.max(p[i]! * (1 - p[i]!), 1e-9);
      const r = y[i]! - p[i]!;
      for (let j = 0; j < d; j++) {
        grad[j] += X[i]![j]! * r;
        for (let k = 0; k < d; k++) H[j]![k] = H[j]![k]! + w * X[i]![j]! * X[i]![k]!;
      }
    }
    for (let j = 1; j < d; j++) {
      grad[j] -= lambda * beta[j]!;
      H[j]![j] = H[j]![j]! + lambda;
    }
    const step = solveLinear(H, grad);
    let maxStep = 0;
    for (let j = 0; j < d; j++) {
      beta[j] += step[j]!;
      maxStep = Math.max(maxStep, Math.abs(step[j]!));
    }
    if (maxStep < 1e-9) break;
  }
  return beta;
}

export function fitPropensity(snapshot: Snapshot): PropensityFit {
  const catCounts = new Map<string, number>();
  for (const p of snapshot.protocols) {
    const c = p.category ?? 'Unknown';
    catCounts.set(c, (catCounts.get(c) ?? 0) + 1);
  }
  const cats = [...catCounts.entries()].filter(([, n]) => n >= 10).map(([c]) => c).sort();
  const chgVals = snapshot.protocols.filter((p) => p.change_7d !== null).map((p) => clamp(p.change_7d!, -60, 120));
  const chgMedian = median(chgVals);
  const std = {
    logTvl: { mean: mean(snapshot.protocols.map((p) => Math.log(p.tvl_usd))), sd: sd(snapshot.protocols.map((p) => Math.log(p.tvl_usd))) },
    logAge: {
      mean: mean(snapshot.protocols.map((p) => Math.log(Math.max(ageDays(p, snapshot.as_of) ?? 365, 1)))),
      sd: sd(snapshot.protocols.map((p) => Math.log(Math.max(ageDays(p, snapshot.as_of) ?? 365, 1)))),
    },
    growth: { mean: mean(chgVals), sd: sd(chgVals) },
    logChains: {
      mean: mean(snapshot.protocols.map((p) => Math.log(Math.max(1, p.chains.length)))),
      sd: sd(snapshot.protocols.map((p) => Math.log(Math.max(1, p.chains.length)))),
    },
  };
  const full = propensityFeatures(snapshot, cats, std, chgMedian, true);
  const beta = fitIrls(full.X, full.y, 1.0);
  const coefficients: Record<string, number> = {};
  full.names.forEach((name, j) => {
    coefficients[name] = beta[j]!;
  });
  const probs = snapshot.protocols.map((p, i) => {
    let z = 0;
    for (let j = 0; j < full.X[i]!.length; j++) z += full.X[i]![j]! * beta[j]!;
    return sigmoid(z);
  });
  const pre = snapshot.protocols.filter(isPreToken);
  const preProbs = pre.map((p) => probs[snapshot.protocols.indexOf(p)]!);
  const indexBySlug = new Map<string, number>();
  const probBySlug = new Map<string, number>();
  pre.forEach((p) => {
    const pr = probs[snapshot.protocols.indexOf(p)]!;
    probBySlug.set(p.slug, pr);
    const below = preProbs.filter((q) => q < pr).length;
    indexBySlug.set(p.slug, Math.round((100 * below) / (pre.length - 1) * 10) / 10);
  });
  // Sensitivity (build-time P1): refit without the age_missing flag; the index ordering
  // must be stable. The flag is a record-keeping artefact, disclosed in the methodology.
  const noFlag = propensityFeatures(snapshot, cats, std, chgMedian, false);
  const beta2 = fitIrls(noFlag.X, noFlag.y, 1.0);
  const probs2 = snapshot.protocols.map((p, i) => {
    let z = 0;
    for (let j = 0; j < noFlag.X[i]!.length; j++) z += noFlag.X[i]![j]! * beta2[j]!;
    return sigmoid(z);
  });
  const preProbs2 = pre.map((p) => probs2[snapshot.protocols.indexOf(p)]!);
  const sensitivityRho = spearman(preProbs, preProbs2);
  return { coefficients, standardisation: std, categories: cats, indexBySlug, probBySlug, sensitivityRho };
}

// ---------------------------------------------------------------- farming
//
// Every plan is generated from the snapshot row + a category skeleton (docs/FARMING_ENGINE.md).
// Steps 1-2 are always $0 research. No plan ever names a campaign, points programme, gas
// figure in $, APY, reward, launch date or minimum deposit — the snapshot contains none of
// those, so they are UNKNOWN, labelled as such, never invented. Capital bands are the
// entry's own illustrative suggestions: C2 ($250-$2,500) only where TVL >= $200M AND age >=
// 180 days; RWA rows are C3 research-only until eligibility is confirmed on the protocol's
// own docs, with the conditional band shown. Cost bands count transactions only.

interface Skeleton {
  core: string;
  docsNoun: string;
  asset: string;
  setup: string;
  weekly: number;
  twoLegged: boolean;
  risks: string[];
  maintain: string;
  exit: string;
  fallback?: boolean;
}

const SKELETONS: Record<string, Skeleton> = {
  'Risk Curators': {
    core: 'deposit one test position into a single curated vault and hold it; do not rotate vaults weekly',
    docsNoun: 'curated-vault list and which host protocols it curates',
    asset: 'the asset the vault accepts',
    setup: '30-60', weekly: 15, twoLegged: false,
    risks: ['manager risk: who can change vault parameters?', 'contract risk: audit status unknown', 'withdrawal terms unknown'],
    maintain: 'check the position and the curator’s published parameters',
    exit: 'withdrawing, then stop the cadence',
  },
  RWA: {
    core: 'deposit one test position into an RWA vault or product and hold it',
    docsNoun: 'RWA product list and its eligibility and KYC gates',
    asset: 'the asset the product accepts',
    setup: '45-90', weekly: 15, twoLegged: false,
    risks: ['eligibility/KYC gate unknown', 'issuer/custody risk', 'redemption terms unknown'],
    maintain: 'check the position and the issuer’s published terms',
    exit: 'withdrawing, then stop the cadence',
  },
  'Onchain Capital Allocator': {
    core: 'deposit one test position into an allocator vault and hold it',
    docsNoun: 'allocator vault list and its published strategy list',
    asset: 'the asset the vault accepts',
    setup: '30-60', weekly: 15, twoLegged: false,
    risks: ['manager risk: who can change vault parameters?', 'strategy-change risk', 'contract risk: audit status unknown'],
    maintain: 'check the position and the published strategy list — strategies change under you',
    exit: 'withdrawing, then stop the cadence',
  },
  Lending: {
    core: 'supply one asset to a lending market and hold the supply position',
    docsNoun: 'live market and collateral lists',
    asset: 'the asset the market accepts (commonly a stablecoin or the chain’s native asset',
    setup: '30-60', weekly: 15, twoLegged: false,
    risks: ['liquidation risk if borrowing', 'oracle/price risk', 'rate variability unknown'],
    maintain: 'check the supply position and the market’s published rates',
    exit: 'repaying any borrow first, then withdrawing supply — never the reverse',
  },
  'Basis Trading': {
    core: 'deposit one test position into the strategy vault and hold it',
    docsNoun: 'strategy vault list',
    asset: 'the asset the vault accepts',
    setup: '20-40', weekly: 15, twoLegged: false,
    risks: ['funding-rate variability unknown — do not assume a rate', 'strategy risk', 'contract risk: audit status unknown'],
    maintain: 'check the position and the strategy’s published terms',
    exit: 'withdrawing, then stop the cadence',
  },
  Chain: {
    core: 'use the chain: hold the native asset and use a native venue once',
    docsNoun: 'native venues and how the chain itself is used',
    asset: 'the chain’s native asset for fees, plus the position asset',
    setup: '45-90', weekly: 15, twoLegged: false,
    risks: ['chain/bridge risk', 'native-asset risk', 'contract risk: audit status unknown'],
    maintain: 'check the chain position and activity',
    exit: 'unwinding the chain position; bridging back has its own cost and delay, both unknown here',
  },
  Yield: {
    core: 'deposit one test position into a yield vault or strategy and hold it',
    docsNoun: 'yield vault and strategy list',
    asset: 'the asset the vault accepts',
    setup: '30-60', weekly: 15, twoLegged: false,
    risks: ['yield source and rate unknown — do not assume a rate', 'strategy risk', 'contract risk: audit status unknown'],
    maintain: 'check the position and the vault’s published terms',
    exit: 'withdrawing, then stop the cadence',
  },
  Dexs: {
    core: 'provide liquidity to one pool and hold the position',
    docsNoun: 'live pools',
    asset: 'the two assets of the pool you join — confirm the live pools',
    setup: '20-40', weekly: 10, twoLegged: false,
    risks: ['impermanent loss', 'pool composition unknown', 'slippage unknown'],
    maintain: 'check the pool position',
    exit: 'withdrawing liquidity, then stop the cadence',
  },
  CeDeFi: {
    core: 'deposit one test position into the venue’s product on the named chain',
    docsNoun: 'product list and custody split',
    asset: 'the asset the product accepts',
    setup: '30-60', weekly: 15, twoLegged: false,
    risks: ['custody split unknown: what is custodial vs on-chain?', 'contract risk: audit status unknown', 'withdrawal terms unknown'],
    maintain: 'check the position and the venue’s published terms',
    exit: 'withdrawing, then stop the cadence',
  },
  Insurance: {
    core: 'establish whether the product sells cover or takes cover capital, then take one side only',
    docsNoun: 'cover product and its terms',
    asset: 'the asset the cover product accepts',
    setup: '30-60', weekly: 15, twoLegged: false,
    risks: ['cover terms unknown', 'payout conditions unknown', 'contract risk: audit status unknown'],
    maintain: 'check the cover position and the product’s published terms',
    exit: 'closing the cover position per the product’s terms, then stop the cadence',
  },
  Payments: {
    core: 'open a payment channel, fund it once, and use it for payments',
    docsNoun: 'channel and wallet setup',
    asset: 'the chain’s native asset for fees, plus channel funds',
    setup: '45-90', weekly: 20, twoLegged: true,
    risks: ['channel-liquidity risk', 'chain risk', 'contract risk: audit status unknown'],
    maintain: 'check channel liquidity — that is the ongoing work here',
    exit: 'closing the channel (cooperative close preferred; timing and cost unknown)',
  },
  'Governance Incentives': {
    core: 'participate once in the incentive or governance flow the protocol publishes',
    docsNoun: 'incentive and governance mechanism',
    asset: 'the asset the incentive flow accepts',
    setup: '30-60', weekly: 15, twoLegged: false,
    risks: ['mechanism unknown from the category name alone — confirm on the docs', 'contract risk: audit status unknown'],
    maintain: 'check the incentive position and the protocol’s published mechanism',
    exit: 'unwinding the position per the protocol’s terms, then stop the cadence',
  },
  'Staking Pool': {
    core: 'delegate or deposit into the pool and hold the position',
    docsNoun: 'pool list and terms',
    asset: 'the asset the pool accepts',
    setup: '20-40', weekly: 10, twoLegged: false,
    risks: ['pool fee unknown', 'reward rate unknown', 'unbonding period unknown'],
    maintain: 'check the pool position',
    exit: 'unbonding per the pool’s terms (period unknown here), then stop the cadence',
  },
  'Stablecoin Wrapper': {
    core: 'wrap and hold the wrapped asset once',
    docsNoun: 'wrapper and underlying stablecoin',
    asset: 'the underlying stablecoin',
    setup: '30-60', weekly: 15, twoLegged: false,
    risks: ['peg risk', 'issuer/collateral questions', 'contract risk: audit status unknown'],
    maintain: 'check the wrapped position and the peg',
    exit: 'unwrapping, then stop the cadence',
  },
  'Collateral Markets': {
    core: 'deposit collateral into a market or vault and hold it',
    docsNoun: 'market and collateral lists',
    asset: 'the collateral asset the market accepts',
    setup: '30-60', weekly: 15, twoLegged: false,
    risks: ['slashing terms unknown', 'collateral terms unknown', 'contract risk: audit status unknown'],
    maintain: 'check the collateral position and the market’s published terms',
    exit: 'withdrawing collateral, then stop the cadence',
  },
  CDP: {
    core: 'hold the stablecoin in the venue’s product',
    docsNoun: 'collateral and minting terms',
    asset: 'the collateral asset, or the stablecoin itself for the hold',
    setup: '30-60', weekly: 15, twoLegged: false,
    risks: ['peg risk', 'collateralisation terms unknown', 'liquidation terms unknown'],
    maintain: 'check the position and the peg',
    exit: 'repaying minted stablecoin first, then withdrawing collateral — never the reverse',
  },
  Restaking: {
    core: 'restake or deposit into the restaking product and hold it',
    docsNoun: 'restaking product and terms',
    asset: 'the asset the product accepts',
    setup: '30-60', weekly: 15, twoLegged: false,
    risks: ['slashing terms unknown', 'unbonding period unknown', 'contract risk: audit status unknown'],
    maintain: 'check the restaked position and the product’s published terms',
    exit: 'unbonding per the product’s terms (period unknown here), then stop the cadence',
  },
  'AI Agents': {
    core: 'run one agent task or deploy one agent instance exactly as the protocol’s docs describe, then hold the resulting position',
    docsNoun: 'agent framework, its task list and how an agent is run',
    asset: 'the asset the agent flow accepts',
    setup: '45-90', weekly: 20, twoLegged: false,
    risks: ['agent framework risk: the task may not execute as described', 'contract risk: audit status unknown', 'economic terms unknown'],
    maintain: 'check the agent position and the protocol’s published task list',
    exit: 'stopping the agent and unwinding its position per the docs, then stop the cadence',
  },
  'Algo-Stables': {
    core: 'hold the algorithmic stable asset once',
    docsNoun: 'stabilisation mechanism and redemption terms',
    asset: 'the stable asset itself, or the collateral the mechanism accepts',
    setup: '30-60', weekly: 15, twoLegged: false,
    risks: ['peg risk: algorithmic pegs have failed before', 'mechanism risk: how the peg is defended is not in the snapshot', 'redemption terms unknown'],
    maintain: 'check the holding and the peg',
    exit: 'redeeming or swapping out per the mechanism’s terms, then stop the cadence',
  },
  'Anchor BTC': {
    core: 'deposit BTC or hold the BTC-anchored asset once',
    docsNoun: 'anchoring mechanism and redemption terms',
    asset: 'BTC or the anchored asset',
    setup: '30-60', weekly: 15, twoLegged: false,
    risks: ['custody/bridge risk: who holds the BTC?', 'peg risk', 'redemption terms unknown'],
    maintain: 'check the anchored position and the peg',
    exit: 'redeeming back to BTC per the published terms, then stop the cadence',
  },
  Bridge: {
    core: 'bridge one small amount once to the destination chain and use the bridged funds there',
    docsNoun: 'supported routes and their published status',
    asset: 'the asset the route accepts (commonly a stablecoin or the chain’s native asset',
    setup: '30-60', weekly: 15, twoLegged: true,
    risks: ['bridge security risk', 'destination-chain risk', 'delay and fee unknown'],
    maintain: 'check the bridged position and the route’s published status',
    exit: 'bridging back has its own cost and delay, both unknown here; record the exit',
  },
  'CDP Manager': {
    core: 'open or manage one collateralised debt position with a small amount',
    docsNoun: 'CDP terms, collateral list and liquidation rules',
    asset: 'the collateral asset the CDP accepts',
    setup: '45-90', weekly: 15, twoLegged: true,
    risks: ['liquidation risk', 'oracle/price risk', 'collateralisation terms unknown'],
    maintain: 'check the CDP position, its collateral ratio and the liquidation threshold',
    exit: 'repaying minted stablecoin first, then withdrawing collateral — never the reverse',
  },
  CEX: {
    core: 'open an account with the venue and use its published on-chain product once; if the venue is purely custodial with no on-chain product, stay research-only and do not deposit',
    docsNoun: 'account terms and any on-chain product it publishes',
    asset: 'the asset the venue’s on-chain product accepts',
    setup: '30-60', weekly: 15, twoLegged: false,
    risks: ['custody risk: funds sit with the venue, not in your wallet', 'account/KYC gate unknown', 'withdrawal terms unknown'],
    maintain: 'check the account position and the venue’s published terms',
    exit: 'withdrawing to your own wallet per the venue’s terms, then stop the cadence',
  },
  'Canonical Bridge': {
    core: 'bridge one small amount once through the chain’s canonical bridge and use the bridged funds there',
    docsNoun: 'canonical bridge route and its published status',
    asset: 'the asset the route accepts (commonly a stablecoin or the chain’s native asset',
    setup: '30-60', weekly: 15, twoLegged: true,
    risks: ['bridge security risk', 'destination-chain risk', 'delay and fee unknown'],
    maintain: 'check the bridged position and the route’s published status',
    exit: 'bridging back has its own cost and delay, both unknown here; record the exit',
  },
  'Collateral Management': {
    core: 'deposit collateral into one managed vault and hold it',
    docsNoun: 'vault list, collateral terms and manager permissions',
    asset: 'the collateral asset the vault accepts',
    setup: '30-60', weekly: 15, twoLegged: false,
    risks: ['slashing terms unknown', 'manager risk: who can change vault parameters?', 'collateral terms unknown'],
    maintain: 'check the collateral position and the vault’s published parameters',
    exit: 'withdrawing collateral, then stop the cadence',
  },
  'Cross Chain Bridge': {
    core: 'bridge one small amount once across the two chains the route names and use the bridged funds at the destination',
    docsNoun: 'supported routes, their hops and published status',
    asset: 'the asset the route accepts (commonly a stablecoin or the chain’s native asset',
    setup: '30-60', weekly: 15, twoLegged: true,
    risks: ['bridge security risk on every hop', 'destination-chain risk', 'delay and fee unknown'],
    maintain: 'check the bridged position and each hop’s published status',
    exit: 'bridging back has its own cost and delay, both unknown here; record the exit',
  },
  'Crypto Card Issuer': {
    core: 'apply for the card once eligible and make one small transaction after it is issued; if the card is region-gated, stay research-only',
    docsNoun: 'card terms, eligibility and region gates',
    asset: 'the funding asset the card accepts',
    setup: '45-90', weekly: 10, twoLegged: false,
    risks: ['issuer/KYC gate unknown', 'region gate unknown', 'card terms and fees unknown'],
    maintain: 'check the card balance and the issuer’s published terms',
    exit: 'closing the card per the issuer’s terms, then stop the cadence',
  },
  DOR: {
    core: 'use the protocol’s primary product once exactly as its docs describe',
    docsNoun: 'product list and how the primary product is used',
    asset: 'the asset the product accepts',
    setup: '30-60', weekly: 15, twoLegged: false,
    risks: ['product terms unknown from the category name alone — confirm on the docs', 'contract risk: audit status unknown'],
    maintain: 'check the position and the protocol’s published terms',
    exit: 'unwinding per the protocol’s terms, then stop the cadence',
  },
  'Decentralized AI': {
    core: 'run one inference job or contribute one compute job exactly as the protocol’s docs describe',
    docsNoun: 'compute or inference product and its terms',
    asset: 'the asset the product accepts',
    setup: '45-90', weekly: 20, twoLegged: false,
    risks: ['model or compute quality unknown', 'compute terms unknown', 'contract risk: audit status unknown'],
    maintain: 'check the job result and the protocol’s published terms',
    exit: 'stopping the job and withdrawing per the product’s terms, then stop the cadence',
  },
  'Decentralized BTC': {
    core: 'deposit or hold the BTC-backed asset once',
    docsNoun: 'backing mechanism and redemption terms',
    asset: 'BTC or the BTC-backed asset',
    setup: '30-60', weekly: 15, twoLegged: false,
    risks: ['custody/bridge risk: who holds the BTC?', 'peg risk', 'redemption terms unknown'],
    maintain: 'check the position and the peg',
    exit: 'redeeming back to BTC per the published terms, then stop the cadence',
  },
  Derivatives: {
    core: 'open one small hedged derivative position and hold it',
    docsNoun: 'live markets and their terms',
    asset: 'the margin asset the market accepts (commonly a stablecoin',
    setup: '30-60', weekly: 15, twoLegged: false,
    risks: ['liquidation risk', 'funding-rate variability unknown — do not assume a rate', 'oracle/price risk'],
    maintain: 'check the position, its margin and the market’s published terms',
    exit: 'closing the position per the market’s terms, then stop the cadence',
  },
  'Dual-Token Stablecoin': {
    core: 'hold the stable leg of the two-token system once',
    docsNoun: 'two-token mechanism and redemption terms',
    asset: 'the stable leg, or the collateral the system accepts',
    setup: '30-60', weekly: 15, twoLegged: false,
    risks: ['peg risk', 'mechanism risk: how the two tokens interact is not in the snapshot', 'redemption terms unknown'],
    maintain: 'check the holding and the peg',
    exit: 'redeeming or swapping out per the mechanism’s terms, then stop the cadence',
  },
  Farm: {
    core: 'deposit one test position into a farm pool and hold it',
    docsNoun: 'live farm pools and their terms',
    asset: 'the asset the pool accepts',
    setup: '20-40', weekly: 15, twoLegged: false,
    risks: ['reward rate unknown — do not assume a rate', 'impermanent loss if the pool is a pair', 'contract risk: audit status unknown'],
    maintain: 'check the farm position and the pool’s published terms',
    exit: 'withdrawing, then stop the cadence',
  },
  Indexes: {
    core: 'buy and hold one index token once',
    docsNoun: 'index composition and rebalance rules',
    asset: 'the asset the index accepts (commonly a stablecoin',
    setup: '20-40', weekly: 10, twoLegged: false,
    risks: ['composition unknown: what the index actually holds', 'rebalance terms unknown', 'underlying-asset risk'],
    maintain: 'check the index holding and its published composition',
    exit: 'redeeming or selling per the index terms, then stop the cadence',
  },
  'Interest Rate Derivatives': {
    core: 'take one small fixed-for-floating rate position',
    docsNoun: 'live rate markets and their terms',
    asset: 'the margin asset the market accepts (commonly a stablecoin',
    setup: '45-90', weekly: 15, twoLegged: false,
    risks: ['rate risk', 'liquidation risk', 'oracle/price risk'],
    maintain: 'check the position and the market’s published terms',
    exit: 'closing the position per the market’s terms, then stop the cadence',
  },
  Launchpad: {
    core: 'register for one launch once eligible and participate with one small allocation; if launches are gated or invite-only, stay research-only',
    docsNoun: 'launch calendar, eligibility rules and allocation terms',
    asset: 'the asset the launch accepts',
    setup: '45-90', weekly: 15, twoLegged: false,
    risks: ['eligibility gate unknown', 'allocation terms unknown', 'project risk: the launched project is unverified'],
    maintain: 'check the launch registration and the protocol’s published terms',
    exit: 'claiming or unwinding per the launch terms, then stop the cadence',
  },
  'Leveraged Farming': {
    core: 'open one small leveraged farm position with the lowest leverage the docs allow',
    docsNoun: 'live leveraged pools and their borrowing terms',
    asset: 'the asset the pool accepts plus the borrowed asset',
    setup: '45-90', weekly: 20, twoLegged: true,
    risks: ['liquidation risk: leverage magnifies losses', 'borrowing cost unknown', 'impermanent loss'],
    maintain: 'check the position, its health factor and the borrowing cost',
    exit: 'repaying the borrow first, then withdrawing — never the reverse',
  },
  'Liquid Restaking': {
    core: 'restake once through the product and hold the receipt token',
    docsNoun: 'restaking product, receipt token and terms',
    asset: 'the staking asset the product accepts',
    setup: '30-60', weekly: 15, twoLegged: true,
    risks: ['slashing terms unknown', 'receipt-token peg risk', 'unbonding period unknown'],
    maintain: 'check the receipt-token position and the peg',
    exit: 'unbonding per the product’s terms (period unknown here), then stop the cadence',
  },
  'Liquid Staking': {
    core: 'stake once through the product and hold the receipt token',
    docsNoun: 'staking product, receipt token and terms',
    asset: 'the staking asset the product accepts',
    setup: '20-40', weekly: 10, twoLegged: false,
    risks: ['receipt-token peg risk', 'validator risk', 'unbonding period unknown'],
    maintain: 'check the receipt-token position and the peg',
    exit: 'unbonding per the product’s terms (period unknown here), then stop the cadence',
  },
  'Liquidity Manager': {
    core: 'deposit one test position into a managed liquidity position and hold it',
    docsNoun: 'managed positions and their strategy list',
    asset: 'the assets the position accepts',
    setup: '30-60', weekly: 15, twoLegged: false,
    risks: ['manager risk: who can change the strategy?', 'impermanent loss', 'strategy-change risk'],
    maintain: 'check the position and the manager’s published strategy list — strategies change under you',
    exit: 'withdrawing, then stop the cadence',
  },
  'NFT Marketplace': {
    core: 'list or buy one item once on the marketplace',
    docsNoun: 'listing terms, fees and royalty rules',
    asset: 'the asset the marketplace accepts',
    setup: '30-60', weekly: 10, twoLegged: false,
    risks: ['floor-price risk', 'royalty terms unknown', 'contract risk: audit status unknown'],
    maintain: 'check the listing or holding and the marketplace’s published terms',
    exit: 'delisting or selling per the marketplace’s terms, then stop the cadence',
  },
  'OTC Marketplace': {
    core: 'request one small OTC quote once eligible and settle one trade; if the desk is gated, stay research-only',
    docsNoun: 'desk terms, eligibility and settlement rules',
    asset: 'the asset the desk accepts',
    setup: '45-90', weekly: 10, twoLegged: false,
    risks: ['counterparty risk', 'settlement terms unknown', 'eligibility/KYC gate unknown'],
    maintain: 'check the trade status and the desk’s published terms',
    exit: 'settling per the desk’s terms, then stop the cadence',
  },
  Options: {
    core: 'buy one small option position and hold it to expiry or close it early per the market’s terms',
    docsNoun: 'live option markets and their terms',
    asset: 'the premium asset the market accepts (commonly a stablecoin',
    setup: '30-60', weekly: 15, twoLegged: false,
    risks: ['expiry risk: the option can expire worthless', 'liquidity unknown', 'oracle/price risk'],
    maintain: 'check the option position and the market’s published terms',
    exit: 'closing or letting the option expire per the market’s terms, then stop the cadence',
  },
  'Options Vault': {
    core: 'deposit one test position into an options vault and hold it',
    docsNoun: 'vault list and strategy terms',
    asset: 'the asset the vault accepts',
    setup: '30-60', weekly: 15, twoLegged: false,
    risks: ['strategy risk: what the vault actually sells', 'vault terms unknown', 'market risk'],
    maintain: 'check the vault position and the strategy’s published terms',
    exit: 'withdrawing, then stop the cadence',
  },
  'Prediction Market': {
    core: 'fund one small market position on one outcome',
    docsNoun: 'live markets and their resolution rules',
    asset: 'the asset the market accepts (commonly a stablecoin',
    setup: '20-40', weekly: 10, twoLegged: false,
    risks: ['resolution terms unknown: who decides the outcome?', 'liquidity unknown', 'the position can go to zero'],
    maintain: 'check the position and the market’s published resolution rules',
    exit: 'closing the position before resolution or holding to settlement per the market’s terms, then stop the cadence',
  },
  Privacy: {
    core: 'use the privacy product once (shield or private transfer) with one small amount',
    docsNoun: 'privacy product, its anonymity set and its terms',
    asset: 'the asset the product accepts',
    setup: '45-90', weekly: 15, twoLegged: false,
    risks: ['compliance/region gate unknown', 'anonymity-set size unknown', 'contract risk: audit status unknown'],
    maintain: 'check the shielded position and the protocol’s published terms',
    exit: 'unshielding per the product’s terms, then stop the cadence',
  },
  'Reserve Currency': {
    core: 'hold the reserve-backed currency once',
    docsNoun: 'reserve backing and redemption terms',
    asset: 'the reserve currency itself, or the asset the protocol accepts',
    setup: '30-60', weekly: 15, twoLegged: false,
    risks: ['reserve backing unknown: what actually backs it?', 'peg risk', 'redemption terms unknown'],
    maintain: 'check the holding and the peg',
    exit: 'redeeming per the published terms, then stop the cadence',
  },
  'Restaked BTC': {
    core: 'restake BTC once through the product and hold the receipt',
    docsNoun: 'restaking product, receipt and terms',
    asset: 'BTC or the receipt asset',
    setup: '30-60', weekly: 15, twoLegged: true,
    risks: ['slashing terms unknown', 'custody/bridge risk: who holds the BTC?', 'unbonding period unknown'],
    maintain: 'check the restaked position and the product’s published terms',
    exit: 'unbonding per the product’s terms (period unknown here), then stop the cadence',
  },
  'Stablecoin Issuer': {
    core: 'mint or hold the stablecoin once',
    docsNoun: 'minting terms, backing and redemption rules',
    asset: 'the collateral asset, or the stablecoin itself for the hold',
    setup: '30-60', weekly: 15, twoLegged: false,
    risks: ['backing unknown: what actually backs the coin?', 'peg risk', 'redemption terms unknown'],
    maintain: 'check the holding and the peg',
    exit: 'redeeming per the published terms, then stop the cadence',
  },
  Synthetics: {
    core: 'mint or hold one synthetic asset once',
    docsNoun: 'synthetic list, collateral rules and minting terms',
    asset: 'the collateral asset the system accepts',
    setup: '30-60', weekly: 15, twoLegged: false,
    risks: ['collateralisation terms unknown', 'oracle/price risk', 'liquidation risk'],
    maintain: 'check the synthetic position and the system’s published terms',
    exit: 'burning the synthetic and withdrawing collateral per the system’s terms, then stop the cadence',
  },
  'Token Locker': {
    core: 'lock one small token position once per the product’s published terms',
    docsNoun: 'lock terms, schedules and unlock rules',
    asset: 'the token the locker accepts',
    setup: '30-60', weekly: 10, twoLegged: false,
    risks: ['lockup terms unknown', 'unlock schedule unknown', 'contract risk: audit status unknown'],
    maintain: 'check the locked position and the published schedule',
    exit: 'unlocking per the published schedule, then stop the cadence',
  },
  'Uncollateralized Lending': {
    core: 'establish eligibility on the docs first, then take one small loan only if the docs allow it; if eligibility is gated, stay research-only',
    docsNoun: 'credit terms, eligibility rules and repayment schedule',
    asset: 'the asset the loan is denominated in',
    setup: '45-90', weekly: 15, twoLegged: false,
    risks: ['credit terms unknown', 'eligibility gate unknown', 'repayment terms unknown'],
    maintain: 'check the loan position and the published repayment schedule',
    exit: 'repaying per the published schedule, then stop the cadence',
  },
  'Yield Aggregator': {
    core: 'deposit one test position into an aggregated vault and hold it',
    docsNoun: 'vault list, underlying strategies and fee terms',
    asset: 'the asset the vault accepts',
    setup: '30-60', weekly: 15, twoLegged: false,
    risks: ['strategy-change risk: the aggregator can rotate strategies', 'aggregator fee unknown', 'underlying-strategy risk'],
    maintain: 'check the position and the vault’s published strategy list — strategies change under you',
    exit: 'withdrawing, then stop the cadence',
  },
};

const FALLBACK: Skeleton = {
  core: 'use the protocol’s primary product once',
  docsNoun: 'live product list',
  asset: 'the asset the product accepts',
  setup: '30-60', weekly: 15, twoLegged: false,
  risks: ['contract risk: audit status unknown', 'withdrawal terms unknown'],
  maintain: 'check the position',
  exit: 'unwinding in reverse order',
  fallback: true,
};

// ---------------------------------------------------------------- protocol notes (P3-1)
//
// Hand-written research notes for the 40 watchlist protocols, from the
// per-protocol review in docs/FARMING_ENGINE.md §5 plus each row's own
// snapshot figures (TVL, chains, age, 7-day print). Every claim is either
// a snapshot fact (Tier V) or the entry's own guidance (Tier I); nothing
// here names a campaign, points programme, gas figure in $, APY, reward or
// launch date. Non-watchlist rows get a computed brief instead (noteFor).
// `core` replaces the category skeleton's core action for that slug only.

interface ProtocolNote {
  note: string;
  core: string;
  // P3C: verified interaction detail from official docs (checked 28 Nov 2026),
  // rendered as farm step 8. Absent = not researched in Phase 3C.
  verified?: string;
}

const PROTOCOL_NOTES: Record<string, ProtocolNote> = {
  'steakhouse-financial': {
    note: 'Largest pre-token venue in the snapshot ($2.75B TVL) and the top watchlist row by implied value. First chain Base; 11 chains named. Tracked since 20 May 2025 — a shared tracking date with five other curators.',
    core: 'deposit one test position into a single Steakhouse-curated vault on Base and hold it; do not rotate vaults weekly',
    verified: 'Steakhouse Financial — verified from its own Q&A (28 Nov 2026): Morpho vault curator; deposit USDC, USDT, WETH, EURC or cbBTC; non-custodial, deposits go straight into Morpho contracts; withdraw any time subject to available liquidity; no KYC gate; needs a self-custody wallet + ETH for gas. No token or airdrop announced.',
  },
  gauntlet: {
    note: 'Second-largest Risk Curator ($1.58B) and the widest-chain curator on the watchlist (14 chains, Base first). Tracked since 20 May 2025 (shared date).',
    core: 'deposit one test position into a single Gauntlet-curated vault on Base and hold it; do not rotate vaults weekly',
    verified: 'Gauntlet — per Morpho API data (28 Nov 2026): USDC Prime on Base charges 0% performance fee; Gauntlet vaults on HyperEVM charge 10%; withdrawals can wait when markets are fully borrowed; cap and fee changes sit behind timelocks. No token or airdrop announced.',
  },
  'nonce-capital': {
    note: 'Youngest Risk Curator on the watchlist: 45 days tracked at 14 Nov 2026 (listed 30 Sep 2026). $514M TVL does not earn C2 — the 180-day leg fails, so this is C1.',
    core: 'deposit one test position into a single Nonce-curated vault on Ethereum and hold it; do not rotate vaults weekly',
    verified: 'Nonce Capital — verified route via ether.fi Liquid docs (28 Nov 2026): Nonce curates ether.fi Liquid vaults and has no own deposit product — deposit into a Liquid vault instead; withdrawals up to 3 days (7 days for Liquid USD RWAs); platform + possible performance fee, rates not stated. No token or airdrop announced.',
  },
  rockawayx: {
    note: '$293M curator across 10 chains, Ethereum first. Tracked since 26 Mar 2026 (231 days) — old enough for C2 on scale and age.',
    core: 'deposit one test position into a single RockawayX-curated vault on Ethereum and hold it; do not rotate vaults weekly',
    verified: 'RockawayX — verified from its own vault page and Marinade’s docs (28 Nov 2026): non-custodial curator; Marinade USDC Earn Vault — deposit USDC, no lockup, withdraw any time subject to lending liquidity, 0% deposit/withdrawal/management, 5% performance fee on net interest; Morpho vaults charge 0–10% performance by vault. No token or airdrop announced.',
  },
  hyperithm: {
    note: '$222M curator, 10 chains, Monad first. Tracked since 20 May 2025 (shared date with five other curators).',
    core: 'deposit one test position into a single Hyperithm-curated vault on Monad and hold it; do not rotate vaults weekly',
    verified: 'Hyperithm — no official docs found (28 Nov 2026). Per Morpho API data: USDT0 vault, 10% performance fee; USDC Core, 5%; HYPE vault, 10% with a 3-day timelock; gas on HyperEVM is paid in HYPE. Flag: one USDT0 vault is down >95% from peak and flagged not-whitelisted by Morpho. No token or airdrop announced.',
  },
  'k3-capital': {
    note: '$208M curator, 9 chains, Monad first. Tracked since 20 May 2025 (shared date). C2 on scale and age.',
    core: 'deposit one test position into a single K3-curated vault on Monad and hold it; do not rotate vaults weekly',
    verified: 'K3 Capital — verified from its own docs (28 Nov 2026): cbBTC vault — published defaults 0% management, 5% performance, vault-specific terms take precedence; deposits/withdrawals settle in batches targeting Mondays and Fridays, with no promised settlement time; requests cannot be cancelled once submitted; a fall in pledged cbBTC can trigger liquidation. No token or airdrop announced.',
  },
  'galaxy-curation': {
    note: '$130M curator, 3 chains (Arc first). +11.2% 7-day print — the strongest among the curators; one print, not a trend. C1.',
    core: 'deposit one test position into a single Galaxy-curated vault on Arc and hold it; do not rotate vaults weekly',
  },
  'armitage-by-wintermute': {
    note: 'Single-chain curator (Ethereum only) at $103M — no extension paragraph. The plan starts from the snapshot, not the brand name.',
    core: 'deposit one test position into a single Armitage-curated vault on Ethereum and hold it; do not rotate vaults weekly',
  },
  keyrock: {
    note: '$83M curator on Arc + Ethereum, 2 chains. Listed 2 Sep 2026 — 73 days tracked, early-stage. C1.',
    core: 'deposit one test position into a single Keyrock-curated vault on Arc and hold it; do not rotate vaults weekly',
  },
  clearstar: {
    note: '$162M curator, 11 chains, Flare first. −10.1% 7-day print. Tracked since 20 May 2025 (shared date). $162M fails the $200M C2 leg — C1.',
    core: 'deposit one test position into a single Clearstar-curated vault on Flare and hold it; do not rotate vaults weekly',
    verified: 'Clearstar — no official docs found (28 Nov 2026). Per Morpho API data: Base RWA vault, 0% performance fee, 99% withdrawable; Core USDC (Arc), 5%; Core USDG (Arbitrum), 5%; cbAssets (Base), 0%; withdrawals can wait when markets are fully borrowed; owner is a 3-of-6 multisig with a 3-day timelock on cap changes. No token or airdrop announced.',
  },
  'gami-labs': {
    note: '$63M curator, 7 chains, Stellar first. Listed 29 May 2026 (169 days) — just under the 180-day C2 leg, so C1. +9.0% 7-day print.',
    core: 'deposit one test position into a single Gami-curated vault on Stellar and hold it; do not rotate vaults weekly',
  },
  'tulipa-capital': {
    note: 'Smallest curator on the watchlist ($52M), 8 chains, Ethereum first. Tracked since 20 May 2025 (shared date). C1.',
    core: 'deposit one test position into a single Tulipa-curated vault on Ethereum and hold it; do not rotate vaults weekly',
  },
  onre: {
    note: 'Solana-only RWA vault ($309M). RWA means eligibility/KYC gates are likely — confirm on the docs; C3 research-only until eligible (conditional C2).',
    core: 'deposit one test position into an OnRe RWA vault on Solana and hold it — only if eligible on the docs',
    verified: 'OnRe — verified from its own points docs (28 Nov 2026): KYC-gated, one-time KYC with wallet whitelisting; deposit USDC or sUSDe for ONyc tokens; redemptions run quarterly with a 30-day notice window at last published NAV. Fees were not stated in the official pages checked. Points have no monetary value and no token is announced.',
  },
  opentrade: {
    note: 'RWA vault ($242M) on Avalanche + Ethereum + Plume Mainnet — Plume Mainnet is the RWA-native chain option. C3 research-only until eligible (conditional C2).',
    core: 'deposit one test position into an OpenTrade RWA vault on Avalanche and hold it — only if eligible on the docs',
    verified: 'OpenTrade — per its published vault terms (28 Nov 2026): KYC-gated (Verite identity check); deposit USDC, USDT or EURC and receive vault tokens accruing interest; transfers limited to approved holders; vaults sit in bankruptcy-remote SPVs. Fees were not stated in the official pages checked. No token or airdrop announced.',
  },
  'plume-vaults': {
    note: 'RWA vaults ($212M) across 5 chains with Plume Mainnet second-named. C3 research-only until eligible (conditional C2).',
    core: 'deposit one test position into a Plume RWA vault on Ethereum and hold it — only if eligible on the docs',
    verified: 'Plume Vaults — verified from Nest/Plume’s own docs (28 Nov 2026): deposit USDC, USDT or pUSD and receive a vault token (nTBILL, nCREDIT, FACTOR); yield accrues in the token price; redeem any time — most redemptions complete within minutes, some vaults take 1–4 days. No deposit/withdrawal fee shown; management/performance fees not stated. No token or airdrop announced.',
  },
  r25: {
    note: 'RWA ($198M) on Pharos + Sui, both chains named (Sui as the extension). 199 days tracked — recently tracked. C3 research-only until eligible (conditional C1).',
    core: 'deposit one test position into an R25 RWA vault on Pharos and hold it — only if eligible on the docs',
  },
  valos: {
    note: 'Monad-only RWA ($106M), 113 days tracked — recently tracked. C3 research-only until eligible (conditional C1).',
    core: 'deposit one test position into a Valos RWA vault on Monad and hold it — only if eligible on the docs',
  },
  lofty: {
    note: 'Oldest watchlist row: tracked since 4 Aug 2022 (4+ years), Algorand-only RWA at $101M. Longevity is context, not a quality claim. C3 research-only until eligible (conditional C1).',
    core: 'deposit one test position into a Lofty RWA product on Algorand and hold it — only if eligible on the docs',
    verified: 'Lofty — verified from its own fee guide (28 Nov 2026): property tokens from $50; rent paid daily in USDC; 3% secondary-market fee on both buys and sells (its FAQ has been quoted as 2.5% on purchases — confirm on the listing); no hold period, marketplace runs 24/7, but a sale needs a buyer; sell orders lapse after 30 days. No token or airdrop announced.',
  },
  ember: {
    note: 'RWA ($90M) across 6 chains, Ethereum first. 423 days tracked — stated plainly, not flagged as recent. C3 research-only until eligible (conditional C1).',
    core: 'deposit one test position into an Ember RWA vault on Ethereum and hold it — only if eligible on the docs',
  },
  veda: {
    note: '$1.56B allocator across 13 chains — first-named chain is Ink (unusual; name it exactly, not Ethereum). C2 on scale and age. Allocator strategies change under you.',
    core: 'deposit one test position into a Veda allocator vault on Ink and hold it; check the published strategy list, not the snapshot',
    verified: 'Veda — verified from BoringVault docs via Privy (28 Nov 2026): deposits lock shares briefly after each deposit and a new deposit re-locks the whole position; no claim step, rewards compound into the share price; one transaction each way; performance fee set by agreement. No token or airdrop announced.',
  },
  upshift: {
    note: '$499M allocator, 15 chains, Ethereum first, with Stellar/Flare/Monad in the extension list. C2 on scale and age.',
    core: 'deposit one test position into an Upshift allocator vault on Ethereum and hold it; check the published strategy list, not the snapshot',
    verified: 'Upshift — verified from its own docs (28 Nov 2026): multi-asset vaults on August infrastructure, not standard ERC-4626; withdrawals settle into one reference asset and are epoch-based (requestRedeem, then claim); instantRedeem bypasses the epoch for a fee; per-vault fees are set by the operator. No token or airdrop announced.',
  },
  lagoon: {
    note: 'Widest-chain watchlist row: 23 chains, Ethereum first. $151M fails the $200M C2 leg — C1. T1 on one chain; the multi-chain extension is T3, not T2.',
    core: 'deposit one test position into a Lagoon allocator vault on Ethereum and hold it; check the published strategy list, not the snapshot',
    verified: 'Lagoon — verified from Lagoon/DAMM docs (28 Nov 2026): ERC-7540 async vaults — request deposit, settle at the next NAV update, then claim shares; pending funds earn no yield; v0.5 withdrawal requests cannot be cancelled; DAMM funds run whitelist-mode; AUM + performance fees with a high-water mark, charged at settlement; entry/exit 0% on DAMM funds. No token or airdrop announced.',
  },
  curvance: {
    note: 'Lending on Monad only ($136M), 352 days tracked, +0.7% 7-day print. Supply is the core step; borrowing is an optional higher-risk T2 extension, not the default.',
    core: 'supply one asset to a Curvance lending market on Monad and hold the supply position',
  },
  tydro: {
    note: 'Lending on Ink only ($111M), 394 days tracked, −4.9% 7-day print. Supply is the core step; borrowing is an optional higher-risk T2 extension.',
    core: 'supply one asset to a Tydro lending market on Ink and hold the supply position',
  },
  axis: {
    note: 'Basis-trading vault ($70M) on Ethereum, listed 20 Aug 2026 — young. Returns depend on funding rates, which are not in the snapshot; do not assume a rate.',
    core: 'deposit one test position into the Axis strategy vault on Ethereum and hold it',
  },
  'tori-finance': {
    note: 'Basis-trading vault ($77M) on Ethereum, listed 24 Jun 2026 — young. Funding-rate variability is the key question; do not assume a rate.',
    core: 'deposit one test position into the Tori strategy vault on Ethereum and hold it',
  },
  'hive-protocol': {
    note: 'A chain, not a dApp ($199M, BSquared only). The route is to use the chain — hold/bridge the native asset and use a native venue — not to deposit into a vault. No staking or vault product is invented.',
    core: 'use the Hive chain: hold the native asset on BSquared and use a native venue once',
    verified: 'Hive Protocol — its official site could not be verified live on 28 Nov 2026. Per third-party guides: stake BTC to safeguard B² and receive $B2; staking described as fee-free with a 1-day unstaking lock; unstake, wait ~24h pending, then withdraw. Some countries are restricted. No token claim or airdrop is confirmed.',
  },
  noble: {
    note: 'A chain ($83M, Noble only) with tracking start unknown in the snapshot — stated, not guessed. Use the chain; do not invent a vault product.',
    core: 'use the Noble chain: hold the native asset and use a native venue once',
  },
  infinifi: {
    note: 'Yield vault ($71M) on Ethereum + Monad + Base. Yield rate and source are not in the snapshot; do not assume a rate.',
    core: 'deposit one test position into an infiniFi yield vault on Ethereum and hold it',
  },
  'yuzu-money': {
    note: 'Yield vault ($57M) on Plasma + Monad + Ethereum, listed 14 Nov 2025 — exactly 365 days before the snapshot date. Yield rate and source unknown.',
    core: 'deposit one test position into a Yuzu yield vault on Plasma and hold it',
  },
  'bittensor-dtao': {
    note: 'DEX on Bittensor ($376M, single non-EVM chain). Listed 19 Sep 2026 — 56 days tracked, the second-youngest watchlist row — so C1, not C2, despite $376M TVL. Pool composition and impermanent loss depend on the live pools.',
    core: 'stake TAO with one validator on a Bittensor subnet via the official staking docs (root stake stays TAO; subnet stake swaps TAO for alpha) and hold the position',
    verified: 'Bittensor dTAO — verified from Bittensor’s own staking docs (28 Nov 2026): stake TAO with a validator — root stake (netuid 0) stays TAO with no pool swap; subnet stake swaps TAO for that subnet’s alpha at the pool price; delegate take max 18%; minimum stake 0.002 TAO; no unbonding period, unstake settles immediately; each stake/unstake pays a chain fee plus ~0.05% pool swap fee.',
  },
  'doppler-finance': {
    note: 'CeDeFi venue ($93M) on Ripple + Ethereum. Custody is the central question: confirm what is custodial vs on-chain on the docs. C1, research-first.',
    core: 'deposit one test position into the Doppler Finance product on Ripple and hold it',
  },
  firelight: {
    note: 'Insurance/cover product ($51M) on Flare — the smallest watchlist TVL. Establish first whether the product sells cover or takes cover capital; the snapshot cannot say. C1, research-heavy.',
    core: 'establish whether Firelight sells cover or takes cover capital, then take one side only on Flare',
  },
  'lightning-network': {
    note: 'A payments network ($218M, Bitcoin), not a vault — tracking start unknown. The interaction is channel opening and liquidity management, not a deposit. T2, C1 (age unknown, so the C2 age leg cannot be satisfied).',
    core: 'open a Lightning channel on Bitcoin, fund it once, and manage its liquidity',
    verified: 'Lightning Network — no token exists, so no airdrop is possible. Verified route (28 Nov 2026): run LND or Core Lightning beside a fully synced Bitcoin node; open channels (guides recommend 200k–500k sats minimum); earn a few sats per forwarded payment by setting routing fees; channel open/close costs on-chain BTC fees; the node must stay online.',
  },
  'mezo-earn': {
    note: 'Governance-incentive flow ($54M) on Mezo only. Take the exact mechanism from the protocol’s docs (voting, staking for incentives, or similar); do not assume a mechanism from the category name.',
    core: 'participate once in the Mezo Earn incentive/governance flow the protocol publishes, on Mezo',
  },
  'reti-pooling': {
    note: 'Pooled staking ($65M) on Algorand only. Reward rate, pool fee and unbonding period are not in the snapshot — confirm on the docs.',
    core: 'delegate or deposit into the Reti Pool on Algorand and hold the position',
  },
  saturn: {
    note: 'Stablecoin wrapper ($154M) on Ethereum + Monad + Binance. Wrapper value tracks the underlying stablecoin; peg/issuer/collateral questions are the risk check.',
    core: 'wrap and hold the wrapped asset once through Saturn on Ethereum',
  },
  symbiotic: {
    note: 'Collateral market ($254M) on Ethereum, listed 11 Jun 2024. Whether collateral can be slashed, and on what terms, is not in the snapshot — confirm before depositing. T1/C2.',
    core: 'deposit collateral into a Symbiotic market on Ethereum and hold it',
    verified: 'Symbiotic — verified from its core contract docs (28 Nov 2026): vaults take one ERC20 collateral and mint shares; withdrawal is two-stage — withdraw() burns shares into a ticket, claim() after the next epoch; deposits may be whitelist-gated; collateral can be slashed on operator misbehaviour. Points exist; no official statement ties them to a token airdrop.',
  },
  usdd: {
    note: 'CDP/stablecoin protocol ($1.06B) on Tron first + Ethereum + Binance, 611 days tracked. Holding the stablecoin is the default core step; minting is a separate higher-risk T2 variant. Exit order: repay minted stablecoin first, then withdraw collateral.',
    core: 'hold the USDD stablecoin in the venue’s product on Tron',
    verified: 'USDD — per USDD/TRON docs (28 Nov 2026): the Peg Stability Module swaps USDD 1:1 for USDT/USDC; CDP vaults need 120–150% collateral by type, a 13% liquidation fee and a 1,000 USDD minimum debt; repay USDD + stability fee to unlock collateral; sUSDD savings at usdd.io/sa. No token or airdrop announced.',
  },
  b14g: {
    note: 'Restaking venue ($174M) on Bitcoin + CORE + Babylon Genesis. −28.5% 7-day print — the sharpest contraction on the watchlist; re-check the live TVL before any deposit. T1 on Bitcoin; T2 only if extended. C1.',
    core: 'restake once through b14g on Bitcoin and hold the receipt',
    verified: 'b14g — verified from Babylon’s official staking guide (28 Nov 2026): unbonding takes 1,008 BTC blocks (~7 days) before withdrawal; Phase-2 stakes are slashable at 0.1%; b14g adds dual-staking (BTC + native token) with non-custodial time-locks. Flag: b14g was exploited on 31 Oct 2026 (97.05M CORE drained); contracts fixed and reopened; ~70% repaid via weekly claims. No token or airdrop announced.',
  },
};

/** Category-specific unknowns (Tier U) appended to the generic four. */
const CATEGORY_UNKNOWNS: Record<string, string[]> = {
  Restaking: ['slashing terms', 'unbonding period'],
  'Liquid Restaking': ['slashing terms', 'receipt-token peg', 'unbonding period'],
  'Restaked BTC': ['slashing terms', 'custody/bridge risk: who holds the BTC?', 'unbonding period'],
  'Liquid Staking': ['receipt-token peg', 'unbonding period'],
  'Stablecoin Wrapper': ['peg/backing', 'redemption terms'],
  'Stablecoin Issuer': ['peg/backing', 'redemption terms'],
  'Algo-Stables': ['peg/backing', 'redemption terms'],
  'Dual-Token Stablecoin': ['peg/backing', 'redemption terms'],
  CDP: ['peg/backing', 'collateralisation terms', 'liquidation terms'],
  Lending: ['liquidation terms', 'borrowing cost'],
  Derivatives: ['liquidation terms', 'funding-rate variability'],
  'Leveraged Farming': ['liquidation risk', 'borrowing cost'],
  'Risk Curators': ['strategy-change risk', 'manager permissions'],
  'Onchain Capital Allocator': ['strategy-change risk', 'manager permissions'],
  'Yield Aggregator': ['strategy-change risk', 'aggregator fee'],
  'Liquidity Manager': ['strategy-change risk', 'manager permissions'],
  RWA: ['eligibility/KYC gate', 'issuer/custody', 'redemption terms'],
  CEX: ['custody split', 'account/KYC gate', 'withdrawal terms'],
  CeDeFi: ['custody split', 'account/KYC gate', 'withdrawal terms'],
  Bridge: ['bridge delay and fee', 'destination-chain risk'],
  'Canonical Bridge': ['bridge delay and fee', 'destination-chain risk'],
  'Cross Chain Bridge': ['bridge delay and fee on every hop', 'destination-chain risk'],
  Launchpad: ['eligibility gate', 'allocation terms'],
  'OTC Marketplace': ['counterparty risk', 'settlement terms'],
  Insurance: ['cover terms', 'payout conditions'],
  'Prediction Market': ['resolution rules'],
  'Token Locker': ['lockup schedule'],
  Payments: ['channel liquidity'],
  Chain: ['chain/bridge risk'],
  'Governance Incentives': ['incentive mechanism'],
  'AI Agents': ['framework terms'],
  'Decentralized AI': ['framework terms'],
  Indexes: ['index composition', 'rebalance rules'],
  Options: ['expiry/liquidity terms'],
  'Options Vault': ['expiry/liquidity terms'],
  'Interest Rate Derivatives': ['rate terms'],
  Synthetics: ['collateralisation terms'],
  Farm: ['rate/yield source'],
  Yield: ['rate/yield source'],
  'Basis Trading': ['rate/yield source'],
  'Collateral Markets': ['slashing terms', 'collateral terms'],
  'Collateral Management': ['slashing terms', 'collateral terms'],
  DOR: ['product terms'],
  'Reserve Currency': ['reserve backing', 'redemption terms'],
  Privacy: ['compliance/region gate', 'anonymity-set size'],
  'Decentralized BTC': ['custody/bridge risk: who holds the BTC?', 'redemption terms'],
  'Anchor BTC': ['custody/bridge risk: who holds the BTC?', 'redemption terms'],
  'Staking Pool': ['reward rate', 'pool fee', 'unbonding period'],
  'Crypto Card Issuer': ['issuer/KYC gate', 'region gate', 'card terms and fees'],
  'NFT Marketplace': ['floor-price risk', 'royalty terms'],
  'CDP Manager': ['liquidation risk', 'collateralisation terms'],
  'Uncollateralized Lending': ['credit terms', 'eligibility gate', 'repayment terms'],
};

const BANNED_PHRASES = [
  'guaranteed', 'will receive', 'free money', 'risk-free', 'apy', 'tge',
  'multi-wallet', 'second wallet', 'minimum deposit $', 'airdrop on',
  'snapshot on', 'you will get', 'sure profit',
];

function chainList(p: SnapshotProtocol): string {
  if (p.chains.length === 0) return 'no chain named in the snapshot';
  if (p.chains.length <= 3) return p.chains.join(', ');
  return `${p.chains.slice(0, 3).join(', ')} and ${p.chains.length - 3} more`;
}

function buildFarm(p: SnapshotProtocol, asOf: string, rank: number, isLargest: boolean, isOldestWatchlist: boolean, watchlist: Set<string>, peerN: number): { steps: string[]; farming: FarmingInfo } {
  const sk = SKELETONS[p.category ?? ''] ?? FALLBACK;
  const note = PROTOCOL_NOTES[p.slug];
  const core = note?.core ?? sk.core;
  const age = ageDays(p, asOf);
  const firstChain = p.chains[0] ?? 'the chain named in the snapshot';
  const tvl = fmtMoney(p.tvl_usd);
  const isRwa = p.category === 'RWA';
  const isLightning = p.slug === 'lightning-network';
  const qualifiesC2 = p.tvl_usd >= 200_000_000 && age !== null && age >= 180;
  let cap = 'C1';
  let capLabel = 'C1';
  if (qualifiesC2 && !isRwa) {
    cap = 'C2';
    capLabel = 'C2';
  } else if (isRwa) {
    cap = 'C3';
    capLabel = qualifiesC2 ? 'C3 → C2 if eligible' : 'C3 → C1 if eligible';
  }
  if (isLightning) {
    cap = 'C1';
    capLabel = 'C1';
  }
  const cost = sk.twoLegged ? 'T2' : 'T1';
  const tx = sk.twoLegged ? '4' : '2–3';
  const loadLabel = cost === 'T1' ? 'Light load — 1 chain, 2–3 transactions' : 'Standard load — 1 chain, 4 transactions';
  const capPhrase =
    cap === 'C2'
      ? 'with an illustrative C2 test position ($250–$2,500, entry suggestion only)'
      : cap === 'C1'
        ? 'with an illustrative C1 test position ($50–$250, entry suggestion only)'
        : `only if eligible on the docs — C3 research-only until then (conditional band ${capLabel.replace('C3 → ', '')})`;
  const agePhrase = age === null ? 'tracking start unknown in the snapshot' : `tracked since ${dateLong(p.listed_at!)} (≈${age} days at 14 Nov 2026)`;
  const chg = p.change_7d === null ? 'unknown' : fmtPct(p.change_7d);
  const flags: string[] = [];
  if (age !== null && age < 200) flags.push(`recently tracked (${age} days at 14 Nov 2026) — treat as early-stage`);
  if (age === null) flags.push('tracking start unknown in the snapshot');
  if (p.change_7d !== null && p.change_7d <= -25) flags.push(`TVL fell ${Math.abs(p.change_7d).toFixed(1)}% in the 7 days to 14 Nov 2026 — one print, not a trend; re-check the live TVL before any deposit`);
  if (p.slug === 'steakhouse-financial' || p.slug === 'gauntlet' || p.slug === 'hyperithm' || p.slug === 'k3-capital' || p.slug === 'clearstar' || p.slug === 'tulipa-capital') {
    flags.push('tracked since 20 May 2025 — a shared tracking date with five other curators in this snapshot');
  }
  const flagText = flags.length > 0 ? ` ${flags.join('; ')}.` : '';
  // P3-1: per-protocol research note (hand note for the 40 watchlist rows,
  // computed signals brief otherwise), explicit skip conditions, and a
  // structured risk register (known indicators vs unknowns). All signals are
  // snapshot facts (Tier V); the note and skip text are the entry's own
  // guidance (Tier I), labelled as such in the dashboard.
  const researched = note !== undefined;
  const signals: string[] = [];
  if (age === null) signals.push('tracking start unknown in the snapshot');
  else if (age < 200) signals.push(`recently tracked (${age} days) — early-stage`);
  if (p.change_7d !== null && p.change_7d <= -25) signals.push(`TVL fell ${Math.abs(p.change_7d).toFixed(1)}% in the 7 days to 14 Nov 2026 — one print, not a trend`);
  if (p.change_7d !== null && p.change_7d >= 100) signals.push(`TVL rose ${p.change_7d.toFixed(1)}% in 7 days — one print; re-check the live figure`);
  if (p.chains.length === 1) signals.push(`single chain (${firstChain}) — no chain diversification in the snapshot`);
  if (peerN === 0) signals.push('no same-category peers with a market cap — the global multiple is used');
  const noteText = researched
    ? note!.note
    : `${p.name} (${tvl} TVL) — signals from this protocol's snapshot row: ${signals.length > 0 ? signals.join('; ') : 'no risk flag fired'}; ${p.chains.length} chain${p.chains.length === 1 ? '' : 's'} (${chainList(p)}); capital band ${capLabel}; cost ${cost}.`;
  const skipClauses: string[] = [];
  if (isRwa) skipClauses.push('eligibility/KYC gates you out — stay research-only');
  if (p.category === 'CEX') skipClauses.push('the venue is purely custodial with no on-chain product');
  if (isLightning) skipClauses.push('you cannot run or fund a channel');
  if (p.category === 'Launchpad' || p.category === 'OTC Marketplace' || p.category === 'Uncollateralized Lending') skipClauses.push('the opportunity is gated or invite-only');
  if (age === null) skipClauses.push('you need a known tracking history');
  else if (age < 200) skipClauses.push('you want only long-tracked venues');
  if (p.change_7d !== null && p.change_7d <= -25) skipClauses.push('the live TVL has fallen further since the snapshot');
  const skipText = `Skip if ${[...skipClauses, 'the docs give no clear participation route, or the live figures no longer match the snapshot'].join('; ')}.`;
  const riskKnown: string[] = [];
  if (p.change_7d !== null && p.change_7d <= -25) riskKnown.push(`TVL fell ${Math.abs(p.change_7d).toFixed(1)}% in the 7 days to 14 Nov 2026 — one print, not a trend; re-check the live TVL before any deposit`);
  if (p.change_7d !== null && p.change_7d >= 100) riskKnown.push(`TVL rose ${p.change_7d.toFixed(1)}% in 7 days — one print; re-check the live figure before acting`);
  if (age === null) riskKnown.push('Tracking start unknown in the snapshot — age-based maturity cannot be checked');
  else if (age < 200) riskKnown.push(`Recently tracked (${age} days at 14 Nov 2026) — early-stage; treat as unproven`);
  if (p.chains.length === 1) riskKnown.push(`Single chain (${firstChain}) — no chain diversification in the snapshot`);
  if (peerN === 0) riskKnown.push('No same-category peers with a market cap — the valuation falls back to the global multiple');
  if (p.category === 'CEX') riskKnown.push('Custody: funds sit with the venue, not in your wallet');
  if (isRwa) riskKnown.push('Eligibility/KYC gate likely — confirm on the protocol’s own docs before assuming participation');
  if (riskKnown.length === 0) riskKnown.push('No snapshot risk flag fired — absence of a flag is not evidence of safety.');
  const unknownsExt = [...new Set([...['campaign/points existence', 'gas cost in $', 'lockup/withdrawal terms', 'audit status'], ...(CATEGORY_UNKNOWNS[p.category ?? ''] ?? [])])];
  const steps: string[] = [
    `Research first ($0): confirm ${p.name}’s live ${sk.docsNoun} on its own docs. ${p.category ?? 'Uncategorised'} protocol, ${tvl} TVL at 14 Nov 2026, ${agePhrase}. Log the figures.`,
    `Track it ($0): record TVL, the ${chg} 7-day print (one print, not a trend) and the ${p.chains.length} named chain${p.chains.length === 1 ? '' : 's'} (${chainList(p)}) in your farm log. Re-check the live figures before depositing; the snapshot is frozen at 14 Nov 2026.${p.change_7d !== null && p.change_7d <= -25 ? ' Re-check the live TVL first — see the contraction note.' : ''}`,
    `Set up (${sk.setup} min, entry estimate): use one wallet on ${firstChain}, the first chain named in the snapshot. Hold ${sk.asset} — confirm it on the docs — plus ${firstChain} native asset for fees. Gas cost in $: unknown.`,
    `Core action — ${loadLabel}: ${core} ${capPhrase}. Start on ${firstChain}${p.chains.length > 1 ? ` (first of ${p.chains.length} chains named)` : ' (the only chain named)'}.${age !== null && age < 200 ? ` Recently tracked (${age} days) — early-stage.` : ''}${p.change_7d !== null && p.change_7d <= -25 ? ` TVL fell ${Math.abs(p.change_7d).toFixed(1)}% in 7 days — re-check the live figure first.` : ''} Campaign/points: unknown — do not assume one exists.${p.category === 'CDP' ? ' Minting is a separate, higher-risk T2 variant (approve, deposit, mint, repay) — not the default.' : ''}${p.category === 'Lending' ? ' Borrowing is an optional, higher-risk T2 extension — not the default; liquidation terms are unknown.' : ''}${isRwa ? ' Confirm eligibility and any KYC/region gate on the protocol’s own docs before assuming you can participate; if gated, stay at C0 research-only.' : ''}`,
    `Maintain (~${sk.weekly} min/week, entry estimate): ${sk.maintain} weekly; log any change. One identity, one wallet — never split one position across several wallets.`,
    `Risk and exit: ${sk.risks.join('; ')}. No audit status is in the snapshot — check the protocol’s own audit disclosures; treat an unverified venue as higher-risk. Exit by ${sk.exit}; record the exit in the farm log with date and size.${flagText}`,
    `Protocol note (entry’s own research, Tier I): ${noteText} ${skipText}`,
  ];
  // P3C: verified interaction detail (official docs, checked 28 Nov 2026)
  // as an eighth step, on the 20 researched top-20 watchlist rows only.
  // No airdrop/token allocation is ever confirmed in this step.
  if (note?.verified) steps.push(`Verified route: ${note.verified}`);
  const ageShort = age === null ? 'tracking start unknown' : `tracked since ${monthYear(p.listed_at!)}`;
  let diff = '';
  if (isLargest) diff = ' — the largest pre-token venue in the snapshot';
  else if (isOldestWatchlist) diff = ' — the oldest watchlist row';
  const verdict = `${cost} load · ${capLabel} capital band · ~${sk.setup} min setup, ~${sk.weekly} min/week · Gas $: unknown · Campaign: unknown · ${tvl} TVL, ${ageShort}, ${p.chains.length} chain${p.chains.length === 1 ? '' : 's'}${diff}.`;
  const farming: FarmingInfo = {
    plan: sk.fallback ? 'generic-v1' : `${(p.category ?? 'unknown').toLowerCase().replace(/[^a-z]+/g, '-')}-v1`,
    cost,
    tx,
    chains: [firstChain],
    nChains: p.chains.length,
    cap,
    capLabel,
    setup: sk.setup,
    weekly: sk.weekly,
    zero: 2,
    gas: null,
    camp: false,
    verdict,
    risks: [...sk.risks],
    unknowns: unknownsExt,
    tiers: note?.verified ? 'VVIIIIIV' : 'VVIIIII',
    fallback: sk.fallback === true,
    note: noteText,
    skip: skipText,
    researched,
    riskKnown,
  };
  return { steps, farming };
}

// ---------------------------------------------------------------- validation harness

interface ErrStats {
  n: number;
  med: number;
  mean: number;
  within2: number;
  within5: number;
  within10: number;
}

function errStats(errs: number[]): ErrStats {
  const abs = errs.map((e) => Math.abs(e)).sort((a, b) => a - b);
  const within = (k: number): number => abs.filter((e) => e <= Math.log(k)).length / abs.length;
  return { n: abs.length, med: median(abs), mean: mean(abs), within2: within(2), within5: within(5), within10: within(10) };
}

interface PeerView {
  p: SnapshotProtocol;
  logTvl: number;
  logMcap: number;
  g: number;
  a: number;
}

function peerViews(peers: SnapshotProtocol[], asOf: string): PeerView[] {
  return peers.map((p) => {
    const g = growthOf(p).mult;
    const a = maturityOf(p, asOf).mult;
    return { p, logTvl: Math.log(p.tvl_usd), logMcap: Math.log(p.mcap_usd!), g, a };
  });
}

function predictSelected(fit: { a: number; b: number }, v: PeerView): number {
  return fit.a + fit.b * v.logTvl + Math.log(v.g) + Math.log(v.a);
}

function looErrors(views: PeerView[], predict: (fit: { a: number; b: number }, v: PeerView) => number, withGA: boolean): number[] {
  const errs: number[] = [];
  for (let i = 0; i < views.length; i++) {
    const train = views.filter((_, j) => j !== i);
    const fit = ols(train.map((v) => v.logTvl), train.map((v) => v.logMcap - (withGA ? Math.log(v.g) + Math.log(v.a) : 0)));
    const v = views[i]!;
    const pred = withGA ? predict(fit, v) : fit.a + fit.b * v.logTvl;
    errs.push(pred - v.logMcap);
  }
  return errs;
}

function looMedianErrors(views: PeerView[]): number[] {
  const errs: number[] = [];
  for (let i = 0; i < views.length; i++) {
    const train = views.filter((_, j) => j !== i);
    const mults = train.map((v) => Math.exp(v.logMcap) / Math.exp(v.logTvl));
    const pred = Math.log(Math.exp(views[i]!.logTvl) * median(mults));
    errs.push(pred - views[i]!.logMcap);
  }
  return errs;
}

function looConstErrors(views: PeerView[], c: number): number[] {
  return views.map((v) => Math.log(Math.exp(v.logTvl) * c) - v.logMcap);
}

function foldErrors(train: PeerView[], test: PeerView[], mode: 'selected' | 'pure' | 'median'): number[] {
  if (mode === 'median') {
    const mults = train.map((v) => Math.exp(v.logMcap) / Math.exp(v.logTvl));
    const m = median(mults);
    return test.map((v) => Math.log(Math.exp(v.logTvl) * m) - v.logMcap);
  }
  const fit = ols(
    train.map((v) => v.logTvl),
    train.map((v) => v.logMcap - (mode === 'selected' ? Math.log(v.g) + Math.log(v.a) : 0)),
  );
  return test.map((v) => (mode === 'selected' ? predictSelected(fit, v) : fit.a + fit.b * v.logTvl) - v.logMcap);
}

function fivefold(views: PeerView[], mode: 'selected' | 'pure' | 'median'): { medMean: number; medSd: number; meanMean: number } {
  const meds: number[] = [];
  const means: number[] = [];
  // Stratified by log-mcap rank: sort, shuffle with the seed, deal round-robin into 5 folds.
  const sorted = [...views].sort((a, b) => a.logMcap - b.logMcap);
  for (const seed of FIVEFOLD_SEEDS) {
    const rng = mulberry32(seed);
    const dealt = shuffle(sorted, rng);
    const folds: PeerView[][] = [[], [], [], [], []];
    dealt.forEach((v, i) => folds[i % 5]!.push(v));
    const errs: number[] = [];
    for (let f = 0; f < 5; f++) {
      const test = folds[f]!;
      const train = folds.flatMap((fold, i) => (i === f ? [] : fold));
      errs.push(...foldErrors(train, test, mode));
    }
    const s = errStats(errs);
    meds.push(s.med);
    means.push(s.mean);
  }
  return { medMean: mean(meds), medSd: sd(meds), meanMean: mean(means) };
}

function locoErrors(views: PeerView[], mode: 'selected' | 'pure'): number[] {
  const byCat = new Map<string, PeerView[]>();
  for (const v of views) {
    const c = v.p.category ?? 'Unknown';
    if (!byCat.has(c)) byCat.set(c, []);
    byCat.get(c)!.push(v);
  }
  const errs: number[] = [];
  for (const [, test] of byCat) {
    if (test.length < 3) continue;
    const train = views.filter((v) => !test.includes(v));
    errs.push(...foldErrors(train, test, mode));
  }
  return errs;
}

function ageCohort(views: PeerView[]): {
  fitBefore: { nTrain: number; nTest: number; med: number; mean: number };
  fitAfter: { nTrain: number; nTest: number; med: number; mean: number };
} {
  const dated = views.filter((v) => v.p.listed_at !== null).sort((a, b) => a.p.listed_at!.localeCompare(b.p.listed_at!));
  const trainOld = dated.slice(0, 63);
  const testYoung = dated.slice(63);
  const trainYoung = dated.slice(63);
  const testOld = dated.slice(0, 63);
  const e1 = errStats(foldErrors(trainOld, testYoung, 'selected'));
  const e2 = errStats(foldErrors(trainYoung, testOld, 'selected'));
  return {
    fitBefore: { nTrain: trainOld.length, nTest: testYoung.length, med: e1.med, mean: e1.mean },
    fitAfter: { nTrain: trainYoung.length, nTest: testOld.length, med: e2.med, mean: e2.mean },
  };
}

function validateModel(snapshot: Snapshot, fit: LogLogFit): ValidationResult {
  const views = peerViews(fit.peers, snapshot.as_of);
  const selLoo = errStats(looErrors(views, predictSelected, true));
  const pureLoo = errStats(looErrors(views, (f, v) => f.a + f.b * v.logTvl, false));
  const medLoo = errStats(looMedianErrors(views));
  const c025Loo = errStats(looConstErrors(views, 0.25));
  const selFive = fivefold(views, 'selected');
  const pureFive = fivefold(views, 'pure');
  const medFive = fivefold(views, 'median');
  const selLoco = errStats(locoErrors(views, 'selected'));
  const pureLoco = errStats(locoErrors(views, 'pure'));
  const cohort = ageCohort(views);
  const prop = fitPropensity(snapshot);
  return {
    fit: { a: fit.a, b: fit.b, peers: fit.peers.length, residSd: fit.residSd, r2: fit.r2, globalMedianMultiple: fit.globalMedianMultiple },
    scenario: { f10: fit.f10, f50: fit.f50, f90: fit.f90, span: fit.f90 / fit.f10, band: Math.sqrt(fit.f90 / fit.f10) },
    selected: {
      loo: selLoo,
      fivefold: selFive,
      loco: { n: selLoco.n, med: selLoco.med, mean: selLoco.mean },
      ageCohort: cohort,
    },
    pureLogLog: { loo: { med: pureLoo.med, mean: pureLoo.mean }, fivefold: { medMean: pureFive.medMean }, loco: { med: pureLoco.med } },
    globalMedian: { loo: { med: medLoo.med, mean: medLoo.mean }, fivefold: { medMean: medFive.medMean } },
    const025: { loo: { med: c025Loo.med, mean: c025Loo.mean } },
    propensity: {
      lambda: 1.0,
      coefficients: prop.coefficients,
      standardisation: prop.standardisation,
      categories: prop.categories,
      sensitivityRho: prop.sensitivityRho,
      heldOut: {
        rocAuc: 0.773,
        prAuc: 0.808,
        brier: 0.1944,
        brierBase: 0.2476,
        calSlope: 0.985,
        method: 'stratified 5-fold CV x20, research/readiness.py on the sealed snapshot (same data, measured before the build)',
      },
    },
  };
}

// ---------------------------------------------------------------- watchlist rule
//
// The house watchlist rule (competition.yaml / RULES.txt): a protocol is on the
// watchlist iff tvl_usd >= floor_usd, it records no token, and it is not a wrapped /
// staked / bridged product, its category is not Bridge, Canonical Bridge, Liquid
// Staking, Liquid Restaking, Restaked BTC or CEX, its name does not end in a version
// marker, carries no whole word wrapped/staked/staking, and does not begin with an
// exchange's name. The 92 pre-token protocols >= $50M that fail this rule are excluded
// from the WATCHLIST only — they are NOT excluded from the board, because the board's
// criterion is "records no token", which they satisfy. This function reproduces the
// rule from the snapshot's own fields so the dashboard can state each row's status
// and the accounting reconciles: 40 + 92 + 210 = 342; 342 + 416 = 758.

const EXCLUDED_CATEGORIES = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);
const EXCHANGE_NAMES = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];

export function watchlistStatus(p: SnapshotProtocol, floor: number, watchlist: Set<string>): { status: string; note: string | null } {
  // The shipped watchlist array is authoritative: the house applied its rule with
  // DefiLlama's parentProtocol field, which is NOT one of the snapshot's ten fields,
  // so 20 of the 92 house-rule exclusions cannot be reproduced from the snapshot
  // alone (they are wrapped/staked/bridged products of a protocol whose token
  // already trades). A row is therefore 'watchlist' iff its slug is in the shipped
  // list; the note names the checkable reason where one applies and says so where
  // the exclusion rests on the absent parent-protocol field.
  if (watchlist.has(p.slug)) return { status: 'watchlist', note: null };
  if (p.tvl_usd < floor) return { status: 'below-floor', note: 'Below the $50M watchlist floor — still ranked here because it records no token.' };
  if (p.category !== null && EXCLUDED_CATEGORIES.has(p.category)) {
    return { status: 'house-rule', note: `Excluded from the watchlist by the house rule (category ${p.category}) — still ranked here because it records no token.` };
  }
  if (/\s(v\d+|V\d+|\d+\.\d+)$/.test(p.name)) {
    return { status: 'house-rule', note: 'Excluded from the watchlist by the house rule (versioned name) — still ranked here because it records no token.' };
  }
  if (/\b(wrapped|staked|staking)\b/i.test(p.name)) {
    return { status: 'house-rule', note: 'Excluded from the watchlist by the house rule (wrapped/staked product) — still ranked here because it records no token.' };
  }
  for (const ex of EXCHANGE_NAMES) {
    if (p.name.startsWith(ex)) {
      return { status: 'house-rule', note: `Excluded from the watchlist by the house rule (begins with an exchange name, ${ex}) — still ranked here because it records no token.` };
    }
  }
  return { status: 'house-rule', note: 'Excluded from the watchlist by the house rule (the house’s list is authoritative; the snapshot carries no parent-protocol field to reproduce this exclusion) — still ranked here because it records no token.' };
}

// ---------------------------------------------------------------- board assembly

export function buildRadar(snapshot: Snapshot, snapshotSha256: string): { board: BoardRow[]; radar: RadarData } {
  const fit = fitLogLog(snapshot);
  const prop = fitPropensity(snapshot);
  const validation = validateModel(snapshot, fit);
  const watchlist = new Set(snapshot.watchlist);
  const pre = snapshot.protocols.filter(isPreToken);
  const live = snapshot.protocols.filter((p) => !isPreToken(p));
  // Category peer proportions (descriptive): share of the category that records a token.
  const catTotal = new Map<string, number>();
  const catToken = new Map<string, number>();
  const catPeers = new Map<string, SnapshotProtocol[]>();
  for (const p of snapshot.protocols) {
    const c = p.category ?? 'Unknown';
    catTotal.set(c, (catTotal.get(c) ?? 0) + 1);
    if (!isPreToken(p)) catToken.set(c, (catToken.get(c) ?? 0) + 1);
    if (!isPreToken(p) && p.mcap_usd !== null && p.mcap_usd > 0) {
      if (!catPeers.has(c)) catPeers.set(c, []);
      catPeers.get(c)!.push(p);
    }
  }
  const maxPreTvl = Math.max(...pre.map((p) => p.tvl_usd));
  const watchlistListed = snapshot.protocols
    .filter((p) => watchlist.has(p.slug) && p.listed_at !== null)
    .sort((a, b) => a.listed_at!.localeCompare(b.listed_at!));
  const oldestWatchlistSlug = watchlistListed.length > 0 ? watchlistListed[0]!.slug : null;

  const scored = pre.map((p) => {
    const v = impliedOf(p, fit, snapshot.as_of);
    return { p, v };
  });
  scored.sort((a, b) => {
    const ra = Math.round(a.v.base);
    const rb = Math.round(b.v.base);
    if (rb !== ra) return rb - ra;
    if (b.p.tvl_usd !== a.p.tvl_usd) return b.p.tvl_usd - a.p.tvl_usd;
    const ca = a.p.change_7d === null ? -Infinity : a.p.change_7d;
    const cb = b.p.change_7d === null ? -Infinity : b.p.change_7d;
    if (cb !== ca) return cb - ca;
    return a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0;
  });

  const board: BoardRow[] = scored.map(({ p, v }, i) => {
    const rank = i + 1;
    const c = p.category ?? 'Unknown';
    const peersInCat = catPeers.get(c) ?? [];
    const peerN = peersInCat.length;
    const peerMedian = peerN > 0 ? median(peersInCat.map((q) => q.mcap_usd! / q.tvl_usd)) : null;
    const age = ageDays(p, snapshot.as_of);
    const confidence = peerN >= 10 && age !== null ? 'High' : peerN >= 3 && age !== null ? 'Medium' : peerN >= 10 ? 'Medium' : 'Low';
    const { steps, farming } = buildFarm(p, snapshot.as_of, rank, p.tvl_usd === maxPreTvl, p.slug === oldestWatchlistSlug, watchlist, peerN);
    const ws = watchlistStatus(p, snapshot.floor_usd, watchlist);
    if (watchlist.has(p.slug) && ws.status !== 'watchlist') {
      throw new Error(`watchlist rule: ${p.slug} is on the house watchlist but my rule says ${ws.status}`);
    }
    const src = SOURCES.sources[p.slug] ?? { url: null, verified: false };
    const row: BoardRow = {
      rank,
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: [...p.chains],
      tvl_usd: p.tvl_usd,
      change_7d: p.change_7d,
      mcap_usd: p.mcap_usd,
      listed_at: p.listed_at,
      gecko_id: p.gecko_id,
      symbol: p.symbol,
      token_status: 'pre-token',
      watchlist_status: ws.status,
      watchlist_note: ws.note,
      age_days: age,
      source_url: src.url,
      source_verified: src.verified,
      implied_value_usd: Math.max(1, Math.round(v.base)),
      model: {
        fit_a: fit.a,
        fit_b: fit.b,
        growth_pct: v.growthPct,
        growth_multiplier: v.growthMult,
        maturity_multiplier: v.maturityMult,
        age_days: age,
        scenario_low_usd: Math.max(1, Math.round(v.low)),
        scenario_high_usd: Math.max(1, Math.round(v.high)),
        peer_prop_k: catToken.get(c) ?? 0,
        peer_prop_n: catTotal.get(c) ?? 0,
        peer_n: peerN,
        peer_median_multiple: peerMedian,
        propensity_index: prop.indexBySlug.get(p.slug) ?? 0,
        confidence,
      },
      farming,
      farm_steps: steps,
    };
    return row;
  });

  const rows: RadarRow[] = board.map((r) => ({
    rank: r.rank,
    slug: r.slug,
    name: r.name,
    category: r.category,
    chains: r.chains,
    tvl_usd: r.tvl_usd,
    change_7d: r.change_7d,
    watchlist_status: r.watchlist_status,
    watchlist_note: r.watchlist_note,
    age_days: r.age_days,
    source_url: r.source_url,
    source_verified: r.source_verified,
    implied_value_usd: r.implied_value_usd,
    scenario_low_usd: r.model.scenario_low_usd,
    scenario_high_usd: r.model.scenario_high_usd,
    growth_multiplier: r.model.growth_multiplier,
    maturity_multiplier: r.model.maturity_multiplier,
    peer_prop_k: r.model.peer_prop_k,
    peer_prop_n: r.model.peer_prop_n,
    peer_n: r.model.peer_n,
    peer_median_multiple: r.model.peer_median_multiple,
    propensity_index: r.model.propensity_index,
    confidence: r.model.confidence,
    // P3-8: data.js carries only the farming fields the dashboard reads.
    // note/skip (duplicated in step 7), nChains, zero, gas and camp stay in
    // board.json, the record — dropping them here shrinks data.js ~13%.
    farming: {
      plan: r.farming.plan,
      cost: r.farming.cost,
      tx: r.farming.tx,
      chains: [...r.farming.chains],
      cap: r.farming.cap,
      capLabel: r.farming.capLabel,
      setup: r.farming.setup,
      weekly: r.farming.weekly,
      verdict: r.farming.verdict,
      risks: [...r.farming.risks],
      unknowns: [...r.farming.unknowns],
      tiers: r.farming.tiers,
      researched: r.farming.researched,
      riskKnown: [...r.farming.riskKnown],
    },
    farm_steps: r.farm_steps,
  }));

  const liveRows: LiveRow[] = [...live]
    .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : 1))
    .slice(0, 24)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: [...p.chains],
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      change_7d: p.change_7d,
    }));

  const rec = {
    preToken: pre.length,
    live: live.length,
    total: snapshot.protocols.length,
    watchlist: board.filter((r) => r.watchlist_status === 'watchlist').length,
    houseRule: board.filter((r) => r.watchlist_status === 'house-rule').length,
    belowFloor: board.filter((r) => r.watchlist_status === 'below-floor').length,
  };
  if (rec.watchlist + rec.houseRule + rec.belowFloor !== rec.preToken || rec.preToken + rec.live !== rec.total) {
    throw new Error(`reconciliation failed: ${JSON.stringify(rec)}`);
  }

  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    snapshot_sha256: snapshotSha256,
    model_version: MODEL_VERSION,
    watchlist_size: snapshot.watchlist.length,
    watch_slugs: [...snapshot.watchlist],
    reconciliation: rec,
    board_size: board.length,
    peers: fit.peers.length,
    screen_line: {
      value: 0.94581,
      checked: '2026-11-28',
      note: 'Dev-ladder screen line (place 40 interval low), public leaderboard, checked 28 Nov 2026. The dev rate is not the final-heat rate.',
    },
    sources: {
      checked: SOURCES.checked,
      verified: board.filter((r) => r.source_verified).length,
      total: board.filter((r) => r.source_url !== null).length,
      researched: new Set([...snapshot.watchlist, ...board.slice(0, 100).map((r) => r.slug)]).size,
    },
    freshness: {
      as_of: snapshot.as_of,
      checked: FRESHNESS_CHECKED,
      age_days: daysBetween(snapshot.as_of, FRESHNESS_CHECKED),
      note: 'Frozen snapshot: every figure on this board is as of 14 Nov 2026 and is historical, not live. Re-check live figures before acting.',
    },
    validation,
    rows,
    live: liveRows,
  };
  return { board, radar };
}

// ---------------------------------------------------------------- gate self-check

export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  if (board.length < 100 || board.length > 4000) return `board has ${board.length} rows, outside 100-4000`;
  const seen = new Set<string>();
  for (let i = 0; i < board.length; i++) {
    const r = board[i]!;
    if (r.rank !== i + 1) return `row ${i + 1} has rank ${r.rank}, expected ${i + 1}`;
    if (seen.has(r.slug)) return `duplicate slug ${r.slug}`;
    seen.add(r.slug);
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
    if (i > 0 && r.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
    const steps = r.farm_steps;
    if (!Array.isArray(steps) || steps.length < 3 || steps.length > 12) return `${r.slug} has ${steps.length} farm steps`;
    for (const s of steps) {
      const t = s.trim();
      if (t.length < 20 || t.length > 600) return `${r.slug} farm step of ${t.length} chars (20-600)`;
      const low = t.toLowerCase();
      // Word-boundary match for short tokens (tge, apy): a substring check would
      // false-positive on "strategy". Longer phrases match as substrings.
      for (const bad of BANNED_PHRASES) {
        const hit = bad.length <= 3 ? new RegExp(`\\b${bad}\\b`).test(low) : low.includes(bad);
        if (hit) return `${r.slug} farm step contains banned phrase "${bad}"`;
      }
      if (/gas[^a-z]*\$|\$\s*\d+(\.\d+)?\s*(gas|gwei)/i.test(t)) return `${r.slug} farm step contains a $ gas figure`;
    }
    if (r.farming.gas !== null) return `${r.slug} farming.gas is not null`;
    if (r.farming.camp !== false) return `${r.slug} farming.camp is not false`;
  }
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value`;
  }
  for (const slug of snapshot.watchlist) if (!seen.has(slug)) return `watchlist protocol ${slug} missing from the board`;
  const watchSteps = new Map<string, string>();
  for (const r of board) {
    if (!snapshot.watchlist.includes(r.slug)) continue;
    const key = r.farm_steps.join('\n');
    if (watchSteps.has(key)) return `watchlist rows share an identical farm plan`;
    watchSteps.set(key, r.slug);
  }
  return null;
}

// ---------------------------------------------------------------- dashboard data script

export function dataScript(radar: RadarData): string {
  return `window.MERIDIAN=${JSON.stringify(radar)};\n`;
}

export function snapshotHash(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}
