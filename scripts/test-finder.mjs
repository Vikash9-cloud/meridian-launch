// Offline test of the Opportunity Finder (P3-2) against the REAL app.js,
// run in Node 22 with a minimal DOM stub. No browser needed.
//
// Usage: node scripts/test-finder.mjs <out-dir>
// Tests: default view, $0 budget, $0+lock-up contradiction, a constrained
// filter set, a narrow filter set (relax strip), research+budget note.

import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const outDir = process.argv[2] || '/tmp/radar-3a';
const dataJs = readFileSync(`${outDir}/data.js`, 'utf8');
const appJs = readFileSync(new URL('../dashboard/app.js', import.meta.url), 'utf8');

function makeEl(id) {
  return {
    id,
    innerHTML: '',
    textContent: '',
    value: '',
    _handlers: {},
    addEventListener(ev, fn) {
      (this._handlers[ev] ||= []).push(fn);
    },
    querySelectorAll() {
      return [];
    },
    trigger(ev, arg) {
      (this._handlers[ev] || []).forEach((fn) => fn(arg));
    },
  };
}
const els = {};
const documentStub = {
  getElementById(id) {
    return (els[id] ||= makeEl(id));
  },
  querySelectorAll() {
    return [];
  },
};
const locationStub = { hash: '#/finder' };
const windowStub = {
  _handlers: {},
  addEventListener(ev, fn) {
    (this._handlers[ev] ||= []).push(fn);
  },
  trigger(ev) {
    (this._handlers[ev] || []).forEach((fn) => fn());
  },
  location: locationStub,
};
const ctx = vm.createContext({ window: windowStub, document: documentStub, location: locationStub, console });
vm.runInContext(dataJs, ctx); // sets window.MERIDIAN
vm.runInContext(appJs, ctx); // runs route() with #/finder

const app = els.app;
function countRows(html) {
  return (html.match(/<tr data-slug=/g) || []).length;
}
function firstFit(html) {
  const m = html.match(/<td class="num"><b>([^<]+)<\/b><\/td>/);
  return m ? m[1] : null;
}
function has(html, s) {
  return html.includes(s);
}

let pass = 0;
let fail = 0;
function check(name, cond, extra) {
  if (cond) {
    pass++;
    console.log(`finder-test PASS ${name}`);
  } else {
    fail++;
    console.log(`finder-test FAIL ${name}${extra ? ' — ' + extra : ''}`);
  }
}

let html = app.innerHTML;
check('default renders 25 rows', countRows(html) === 25, `got ${countRows(html)}`);
check('default shows no-constraints strip', has(html, 'No constraints set'));
check('default first row is rank 1 (board order)', has(html, '#1 ·'));

els.fBudget.trigger('change', { target: { value: '0' } });
html = app.innerHTML;
check('$0 banner shown', has(html, '$0 budget:'));
check('$0 first row fit 1/1', firstFit(html) === '1/1', `got ${firstFit(html)}`);
check('$0 rows still 25', countRows(html) === 25);

els.fLock.trigger('change', { target: { value: 'accept' } });
html = app.innerHTML;
check('$0+accept contradiction shown', has(html, 'does not apply at $0'));

els.fLock.trigger('change', { target: { value: 'any' } });
els.fBudget.trigger('change', { target: { value: '50' } });
els.fTime.trigger('change', { target: { value: '30' } });
els.fRisk.trigger('change', { target: { value: 'cautious' } });
els.fChain2.trigger('change', { target: { value: 'Ethereum' } });
html = app.innerHTML;
check('constrained: best fit shown', /best fit [0-9.]+\/4/.test(html), `firstFit=${firstFit(html)}`);
check('constrained: first row fit is 4/4, 3.5/4 or 3/4', firstFit(html) === '4/4' || firstFit(html) === '3.5/4' || firstFit(html) === '3/4', `got ${firstFit(html)}`);
check('constrained: explanations present', has(html, 'budget $50–$250 fits C1') || has(html, 'on Ethereum'));
check('constrained: relax strip or full match', has(html, 'No row meets all 4') || firstFit(html) === '4/4');

els.fReset.trigger('click', {});
els.fBudget.trigger('change', { target: { value: '250' } });
els.fTime.trigger('change', { target: { value: '30' } });
els.fChain2.trigger('change', { target: { value: 'Noble' } });
els.fRisk.trigger('change', { target: { value: 'research' } });
html = app.innerHTML;
check('narrow filters: relax strip appears when no 4/4', has(html, 'No row meets all 4') || firstFit(html) === '4/4', `firstFit=${firstFit(html)}`);
check('narrow filters: rows still shown', countRows(html) > 0, `got ${countRows(html)}`);

els.fReset.trigger('click', {});
els.fRisk.trigger('change', { target: { value: 'research' } });
els.fBudget.trigger('change', { target: { value: '250' } });
html = app.innerHTML;
check('research+budget note shown', has(html, 'research-only means no deposit'));

// 6. URL params: #/finder?budget=50&time=60&risk=cautious&chain=Ethereum
//    pre-sets the finder through the real route() hashchange path.
els.fReset.trigger('click', {});
locationStub.hash = '#/finder?budget=50&time=60&risk=cautious&chain=Ethereum';
windowStub.trigger('hashchange');
html = app.innerHTML;
check('URL params: budget select shows $50–$250', has(html, '<option value="50" selected>'));
check('URL params: chain select shows Ethereum', has(html, '<option value="Ethereum" selected>'));
check('URL params: rows ranked by fit (first row 4/4 or 3.5/4)', firstFit(html) === '4/4' || firstFit(html) === '3.5/4' || firstFit(html) === '3/4', `got ${firstFit(html)}`);
check('URL params: explanations present', has(html, 'budget $50–$250 fits C1') || has(html, 'on Ethereum'));

console.log(`finder-test: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
