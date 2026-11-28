/* Meridian Launch dashboard — plain JS, no network, no fetch, no randomness.
   All data comes from ../data.js (window.MERIDIAN), written by main.ts from the
   sealed snapshot. Hash routing works from disk: #/protocol/<slug>, #/validation,
   #/methodology, #/live, #/discovery?cat=&cost=&watchlist=&zero= */
(function () {
  var D = window.MERIDIAN;
  var app = document.getElementById('app');
  var rows = D.rows;
  var bySlug = {};
  rows.forEach(function (r) { bySlug[r.slug] = r; });
  var cats = [];
  rows.forEach(function (r) { if (r.category && cats.indexOf(r.category) < 0) cats.push(r.category); });
  cats.sort();
  var chains = [];
  rows.forEach(function (r) { r.chains.forEach(function (c) { if (chains.indexOf(c) < 0) chains.push(c); }); });
  chains.sort();

  var state = { q: '', cat: '', chain: '', cost: '', watch: false, zero: false, sort: 'rank', dir: 1, page: 0 };
  var PAGE = 25;
  var cmp = [];

  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function money(n) {
    if (n >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (n >= 1e6) return '$' + (n / 1e6).toFixed(n >= 1e8 ? 0 : 1) + 'M';
    if (n >= 1e3) return '$' + (n / 1e3).toFixed(0) + 'K';
    return '$' + Math.round(n);
  }
  function moneyFull(n) { return '$' + Math.round(n).toLocaleString('en-US'); }
  function pct(x) {
    if (x === null || x === undefined) return '—';
    return (x > 0 ? '+' : '') + x.toFixed(1) + '%';
  }
  function ageTxt(r) {
    if (r.age_days === null) return 'tracking start unknown';
    if (r.age_days < 365) return r.age_days + ' days';
    return (r.age_days / 365).toFixed(1) + ' yrs';
  }
  function propTxt(r) { return r.peer_prop_k + '/' + r.peer_prop_n + ' = ' + (r.peer_prop_n ? (r.peer_prop_k / r.peer_prop_n).toFixed(2) : '—'); }
  function confPill(c) { return '<span class="pill ' + (c === 'High' ? 'hi' : c === 'Medium' ? 'med' : 'lo') + '">' + c + '</span>'; }
  function costPill(c) { return '<span class="pill ' + (c === 'T1' ? 't1' : 't2') + '">' + c + '</span>'; }
  function capPill(r) {
    var c = r.farming.cap;
    return '<span class="pill ' + (c === 'C2' ? 'c2' : c === 'C3' ? 'c3' : '') + '">' + esc(r.farming.capLabel) + '</span>';
  }

  function filtered() {
    var q = state.q.trim().toLowerCase();
    var out = rows.filter(function (r) {
      if (state.watch && !isWatch(r)) return false;
      if (state.cat && r.category !== state.cat) return false;
      if (state.chain && r.chains.indexOf(state.chain) < 0) return false;
      if (state.cost && r.farming.cost !== state.cost) return false;
      if (state.zero && r.farming.cost !== 'T1') return false;
      if (q) {
        var hay = (r.name + ' ' + r.slug + ' ' + (r.category || '') + ' ' + r.chains.join(' ')).toLowerCase();
        if (hay.indexOf(q) < 0) return false;
      }
      return true;
    });
    var k = state.sort;
    out.sort(function (a, b) {
      var va, vb;
      if (k === 'rank') { va = a.rank; vb = b.rank; }
      else if (k === 'tvl') { va = a.tvl_usd; vb = b.tvl_usd; }
      else if (k === 'chg') { va = a.change_7d === null ? -1e9 : a.change_7d; vb = b.change_7d === null ? -1e9 : b.change_7d; }
      else if (k === 'imp') { va = a.implied_value_usd; vb = b.implied_value_usd; }
      else if (k === 'prop') { va = a.propensity_index; vb = b.propensity_index; }
      else if (k === 'peer') { va = a.peer_prop_n ? a.peer_prop_k / a.peer_prop_n : -1; vb = b.peer_prop_n ? b.peer_prop_k / b.peer_prop_n : -1; }
      else { va = a.rank; vb = b.rank; }
      return (va < vb ? -1 : va > vb ? 1 : a.rank - b.rank) * state.dir;
    });
    return out;
  }
  // Watchlist membership lives in the board only via the snapshot list; the build
  // marks it by rank-independent flag below (injected by main.ts through D.watch).
  function isWatch(r) { return D.watch_slugs && D.watch_slugs.indexOf(r.slug) >= 0; }

  function sortHead(label, key, cls) {
    var arrow = state.sort === key ? (state.dir === 1 ? ' ▲' : ' ▼') : '';
    return '<th class="' + (cls || '') + '" data-sort="' + key + '" aria-sort="' + (state.sort === key ? (state.dir === 1 ? 'ascending' : 'descending') : 'none') + '">' + label + arrow + '</th>';
  }

  function renderBoard(preset) {
    var list = filtered();
    var pages = Math.max(1, Math.ceil(list.length / PAGE));
    if (state.page >= pages) state.page = pages - 1;
    var slice = list.slice(state.page * PAGE, state.page * PAGE + PAGE);
    var head = '';
    if (preset) head = '<p class="resline"><b>Showing ' + list.length + ' of ' + rows.length + '</b> — ' + esc(preset) + '. Sorted by implied value.</p>';
    else head = '<p class="resline"><b>' + list.length + ' of ' + rows.length + '</b> pre-token protocols match. Ranked by base implied value, highest first.</p>';
    var h = '<div class="strip"><b>How to read this board.</b> Implied value = exp(a + b·ln TVL) × growth × maturity, fitted on the 128 protocols with a market cap at 14 Nov 2026 (a = ' + D.validation.fit.a.toFixed(3) + ', b = ' + D.validation.fit.b.toFixed(3) + '). The range is a scenario range (p10–p90 of the model’s residuals), not a confidence interval. Peer proportion is descriptive — it is <b>not</b> a launch probability.<br><b>Data freshness:</b> every figure is from the frozen snapshot of 14 Nov 2026 — ' + D.freshness.age_days + ' days old when this board was built (' + esc(D.freshness.checked) + '). Nothing here is live; re-check live figures before acting.<br><b>Reconciliation:</b> ' + D.reconciliation.preToken + ' pre-token ranked = ' + D.reconciliation.watchlist + ' watchlist + ' + D.reconciliation.houseRule + ' excluded from the watchlist by the house rule + ' + D.reconciliation.belowFloor + ' below the $50M floor · ' + D.reconciliation.live + ' record a token · ' + D.reconciliation.total + ' total. The house-rule rows are excluded from the <i>watchlist</i>, not from this board — the board’s criterion is “records no token”.</div>';
    var topWatch = D.rows.filter(function (r) { return isWatch(r); })[0];
    h += '<div class="strip" style="border-left-color:#0F766E"><b>Read this first:</b> the top of this board by implied value is CEX and wrapped products — they rank first on size, not on farmability. The watchlist’s highest-ranked farming opportunity is <b>#' + topWatch.rank + ' ' + esc(topWatch.name) + '</b> (' + money(topWatch.implied_value_usd) + ' implied). <a href="#/discovery?watchlist=1">View the 40 watchlist rows</a> &middot; <a href="#/finder">find opportunities that fit your budget and time</a>.</div>';
    h += '<div class="controls">'
      + '<input type="search" id="q" placeholder="Search name, slug, category, chain…" value="' + esc(state.q) + '" aria-label="Search protocols">'
      + '<select id="fCat" aria-label="Category"><option value="">All categories</option>' + cats.map(function (c) { return '<option' + (state.cat === c ? ' selected' : '') + '>' + esc(c) + '</option>'; }).join('') + '</select>'
      + '<select id="fChain" aria-label="Chain"><option value="">Any chain</option>' + chains.map(function (c) { return '<option' + (state.chain === c ? ' selected' : '') + '>' + esc(c) + '</option>'; }).join('') + '</select>'
      + '<select id="fCost" aria-label="Cost band"><option value="">Any cost</option><option value="T1"' + (state.cost === 'T1' ? ' selected' : '') + '>T1 light load</option><option value="T2"' + (state.cost === 'T2' ? ' selected' : '') + '>T2 standard load</option></select>'
      + '<label class="tgl"><input type="checkbox" id="fWatch"' + (state.watch ? ' checked' : '') + '> Watchlist only</label>'
      + '<label class="tgl"><input type="checkbox" id="fZero"' + (state.zero ? ' checked' : '') + '> Low-cost only (T1)</label>'
      + '</div>';
    h += '<div class="chips">' + (state.cat ? '<button class="chip" data-clear="cat">' + esc(state.cat) + ' ×</button>' : '')
      + (state.chain ? '<button class="chip" data-clear="chain">' + esc(state.chain) + ' ×</button>' : '')
      + (state.cost ? '<button class="chip" data-clear="cost">' + esc(state.cost) + ' ×</button>' : '')
      + (state.watch ? '<button class="chip" data-clear="watch">Watchlist ×</button>' : '')
      + (state.zero ? '<button class="chip" data-clear="zero">Low-cost ×</button>' : '') + '</div>';
    h += head;
    h += '<div class="tbl"><table><thead><tr>' + sortHead('Rank', 'rank') + '<th>Protocol</th>' + sortHead('TVL', 'tvl', 'num') + sortHead('7-day', 'chg', 'num hide-s') + sortHead('Implied value', 'imp', 'num') + sortHead('Peer prop.', 'peer', 'num hide-m') + sortHead('Propensity', 'prop', 'num hide-m') + '<th>Cost</th><th class="hide-s">Confidence</th></tr></thead><tbody>';
    slice.forEach(function (r) {
      var chgCls = r.change_7d === null ? '' : r.change_7d >= 0 ? 'pos' : 'neg';
      h += '<tr data-slug="' + esc(r.slug) + '" tabindex="0" class="' + (r.rank <= 3 ? 'top3' : '') + '">'
        + '<td class="rk">' + r.rank + '</td>'
        + '<td><div class="pname">' + esc(r.name) + '</div><div class="psub">' + esc(r.category || '—') + ' · ' + r.chains.length + ' chain' + (r.chains.length === 1 ? '' : 's') + (isWatch(r) ? ' · <span class="tag v">WATCHLIST</span>' : '') + '</div></td>'
        + '<td class="num">' + money(r.tvl_usd) + '</td>'
        + '<td class="num hide-s ' + chgCls + '">' + pct(r.change_7d) + '</td>'
        + '<td class="num"><div class="pval">' + money(r.implied_value_usd) + '</div><div class="prange">' + money(r.scenario_low_usd) + '–' + money(r.scenario_high_usd) + '</div></td>'
        + '<td class="num hide-m">' + propTxt(r) + '</td>'
        + '<td class="num hide-m">' + r.propensity_index.toFixed(0) + '</td>'
        + '<td>' + costPill(r.farming.cost) + '</td>'
        + '<td class="hide-s">' + confPill(r.confidence) + '</td></tr>';
    });
    h += '</tbody></table></div>';
    h += '<div class="pager"><button id="prev"' + (state.page === 0 ? ' disabled' : '') + '>← Previous</button><span>Page ' + (state.page + 1) + ' of ' + pages + ' · ' + list.length + ' rows</span><button id="next"' + (state.page >= pages - 1 ? ' disabled' : '') + '>Next →</button></div>';
    h += '<p class="note">Peer proportion = share of protocols in the same category that already record a token (descriptive only). Propensity = Tokenization Propensity index, 0–100 (display only, never the ranking key). Cost = transaction-load band: T1 light (1 chain, 2–3 transactions), T2 standard (1 chain, 4 transactions). Gas cost in $ is unknown for every row — the band counts transactions only.</p>';
    app.innerHTML = h;
    bindBoard();
    renderCmpBar();
  }

  function bindBoard() {
    var q = document.getElementById('q');
    if (q) q.addEventListener('input', function () { state.q = q.value; state.page = 0; renderBoard(); });
    [['fCat', 'cat'], ['fChain', 'chain'], ['fCost', 'cost']].forEach(function (pair) {
      var el = document.getElementById(pair[0]);
      if (el) el.addEventListener('change', function () { state[pair[1]] = el.value; state.page = 0; renderBoard(); });
    });
    var w = document.getElementById('fWatch');
    if (w) w.addEventListener('change', function () { state.watch = w.checked; state.page = 0; renderBoard(); });
    var z = document.getElementById('fZero');
    if (z) z.addEventListener('change', function () { state.zero = z.checked; state.page = 0; renderBoard(); });
    document.querySelectorAll('[data-clear]').forEach(function (b) {
      b.addEventListener('click', function () {
        var k = b.getAttribute('data-clear');
        if (k === 'watch') state.watch = false; else if (k === 'zero') state.zero = false; else state[k] = '';
        state.page = 0; renderBoard();
      });
    });
    document.querySelectorAll('th[data-sort]').forEach(function (th) {
      th.addEventListener('click', function () {
        var k = th.getAttribute('data-sort');
        if (state.sort === k) state.dir = -state.dir; else { state.sort = k; state.dir = k === 'rank' ? 1 : -1; }
        renderBoard();
      });
    });
    document.querySelectorAll('tr[data-slug]').forEach(function (tr) {
      tr.addEventListener('click', function () { location.hash = '#/protocol/' + tr.getAttribute('data-slug'); });
      tr.addEventListener('keydown', function (e) { if (e.key === 'Enter') location.hash = '#/protocol/' + tr.getAttribute('data-slug'); });
    });
    var pv = document.getElementById('prev');
    if (pv) pv.addEventListener('click', function () { if (state.page > 0) { state.page--; renderBoard(); } });
    var nx = document.getElementById('next');
    if (nx) nx.addEventListener('click', function () { state.page++; renderBoard(); });
  }

  function estBar(r) {
    var lo = Math.log(r.scenario_low_usd), hi = Math.log(r.scenario_high_usd), b = Math.log(r.implied_value_usd);
    var w1 = Math.max(2, Math.round(100 * (b - lo) / (hi - lo)));
    var w2 = Math.max(2, 100 - w1 - 2);
    return '<div class="bar3" role="img" aria-label="Scenario range"><div class="lo" style="width:' + w1 + '%"></div><div class="base" style="width:2%"></div><div class="hi" style="width:' + w2 + '%"></div></div>'
      + '<div class="est3"><span>Conservative<br><b>' + money(r.scenario_low_usd) + '</b></span><span>Base<br><b>' + money(r.implied_value_usd) + '</b></span><span>Optimistic<br><b>' + money(r.scenario_high_usd) + '</b></span></div>';
  }

  // ---------------------------------------------------------------- finder (P3-2)
  // A personalised fit ranking over the same 342 rows. The official board order
  // is never changed here; this view re-sorts by how well each row fits the
  // user's constraints, and explains every recommendation. Only constraints the
  // user actually sets count towards the fit (nSet); unset constraints are not
  // scored, so an unconstrained view is just the board order.
  var finder = { budget: 'any', time: 'any', risk: 'standard', chain: '', lockup: 'any', watch: false };
  var FINDER_CHAINS = (function () {
    var s = {};
    D.rows.forEach(function (r) { (r.chains || []).forEach(function (c) { s[c] = 1; }); });
    return Object.keys(s).sort();
  })();

  function setupMax(r) {
    var parts = String((r.farming && r.farming.setup) || '30-60').split('-');
    return parseInt(parts[1] || parts[0] || '60', 10) || 60;
  }

  function fitRow(r, f) {
    var full = 0, partial = 0, depth = 0, notes = [], fails = [];
    var cap = r.farming.cap, cost = r.farming.cost;
    if (f.budget === '0') {
      // $0 is a real constraint, and every row has a research path (steps 1-2),
      // so all rows satisfy it — but the paths are NOT equal. depth ranks the
      // $0 paths: hand-researched rows and rows with a verified official site
      // first. depth is a tiebreak only; it never changes the fit score.
      full++;
      notes.push('$0 — research-and-track path, no deposit');
      if (r.farming.researched) { depth++; notes.push('hand-researched — the plan cites this protocol’s own figures'); }
      if (r.source_verified) { depth++; notes.push('official site verified live 2026-11-28 — read the docs first'); }
      else if (r.source_url) { notes.push('official site on record, unverified from here — check it yourself'); }
      if (cap === 'C3') { depth++; notes.push('research-only is this row’s intended path (C3)'); }
      if (!r.farming.researched && !r.source_verified && cap !== 'C3') notes.push('research steps only (steps 1–2 of the plan)');
    }
    else if (f.budget === '50') {
      if (cap === 'C1') { full++; notes.push('budget $50–$250 fits C1 ($50–$250)'); }
      else if (cap === 'C3') { partial++; notes.push('C3: research-only until eligible (no deposit at this budget)'); }
      else { fails.push('budget'); }
    } else if (f.budget === '250') {
      if (cap === 'C1') { full++; notes.push('C1 ($50–$250) fits under the $250–$2,500 budget'); }
      else if (cap === 'C2') { full++; notes.push('budget $250–$2,500 fits C2 ($250–$2,500)'); }
      else if (cap === 'C3') { partial++; notes.push('C3: research-only until eligible (no deposit at this budget)'); }
      else { fails.push('budget'); }
    }
    if (f.time !== 'any') {
      if (setupMax(r) <= parseInt(f.time, 10)) { full++; notes.push('setup up to ' + setupMax(r) + ' min fits your ' + f.time + ' min'); }
      else { fails.push('time'); }
    }
    if (f.risk === 'cautious') {
      if (cap === 'C1' && cost === 'T1' && r.age_days !== null) { full++; notes.push('cautious: C1, light load, age known (' + r.age_days + ' days)'); }
      else if (cap === 'C3') { partial++; notes.push('C3 research-only — no deposit risk'); }
      else { partial++; notes.push('not a cautious start (cap ' + cap + ', cost ' + cost + ')'); }
    } else if (f.risk === 'research') {
      if (cap === 'C3') { full++; notes.push('research-only is this row’s intended path (C3)'); }
      else { partial++; notes.push('research steps only (steps 1–2 of the plan)'); }
    }
    if (f.chain) {
      if ((r.chains || []).indexOf(f.chain) >= 0) { full++; notes.push('on ' + f.chain); }
      else { fails.push('chain'); }
    }
    if (f.lockup === 'avoid') {
      if (cap === 'C3') { full++; notes.push('research-only — no position, no lock-up'); }
      else if (cap === 'C1' && cost === 'T1') { full++; notes.push('light load (C1, T1) — avoids lock-up'); }
      else { partial++; notes.push('check lock-up terms first (cap ' + cap + ', cost ' + cost + ') — the snapshot carries no lock-up terms'); }
    }
    if (f.watch) {
      if (isWatch(r)) { full++; notes.push('on the watchlist (40 rows)'); }
      else { fails.push('watchlist'); }
    }
    return { score: full + 0.5 * partial, full: full, depth: depth, notes: notes, fails: fails };
  }

  function renderFinder() {
    var f = finder;
    var nSet = (f.budget !== 'any' ? 1 : 0) + (f.time !== 'any' ? 1 : 0) + (f.risk !== 'standard' ? 1 : 0) + (f.chain ? 1 : 0) + (f.lockup !== 'any' ? 1 : 0) + (f.watch ? 1 : 0);
    var scored = D.rows.map(function (r) { var fit = fitRow(r, f); return { r: r, fit: fit }; });
    scored.sort(function (a, b) { return b.fit.score - a.fit.score || b.fit.depth - a.fit.depth || b.r.implied_value_usd - a.r.implied_value_usd; });
    var best = scored.length ? scored[0].fit.score : 0;
    var shown = scored.slice(0, 25);
    var failCount = { budget: 0, time: 0, chain: 0, watchlist: 0 };
    scored.forEach(function (x) { x.fit.fails.forEach(function (c) { failCount[c] = (failCount[c] || 0) + 1; }); });
    function opt(v, label, cur) { return '<option value="' + v + '"' + (cur === v ? ' selected' : '') + '>' + label + '</option>'; }
    var h = '<div class="sect"><h2>Opportunity Finder</h2>'
      + '<p class="note">A personalised fit ranking — <b>not</b> the valuation board. The official board order never changes; this view re-sorts the same 342 rows by how well each fits your constraints, and explains every recommendation. Snapshot as of 14 Nov 2026; live figures will differ — re-check before acting.</p>'
      + '<div class="controls">'
      + '<select id="fBudget" aria-label="Capital budget">' + opt('any', 'Any budget', f.budget) + opt('0', '$0 — research only', f.budget) + opt('50', '$50–$250', f.budget) + opt('250', '$250–$2,500', f.budget) + '</select>'
      + '<select id="fTime" aria-label="Time available">' + opt('any', 'Any setup time', f.time) + opt('30', 'Setup ≤ 30 min', f.time) + opt('60', 'Setup ≤ 60 min', f.time) + opt('90', 'Setup ≤ 90 min', f.time) + '</select>'
      + '<select id="fRisk" aria-label="Risk tolerance">' + opt('standard', 'Standard risk', f.risk) + opt('cautious', 'Cautious', f.risk) + opt('research', 'Research-only', f.risk) + '</select>'
      + '<select id="fChain2" aria-label="Chain">' + opt('', 'Any chain', f.chain) + FINDER_CHAINS.map(function (c) { return opt(c, c, f.chain); }).join('') + '</select>'
      + '<select id="fLock" aria-label="Lock-up preference">' + opt('any', 'Any lock-up', f.lockup) + opt('avoid', 'Avoid lock-up', f.lockup) + opt('accept', 'Accept lock-up', f.lockup) + '</select>'
      + '<label class="tgl"><input type="checkbox" id="fWatch2"' + (f.watch ? ' checked' : '') + '> Watchlist only</label>'
      + '<button id="fReset">Reset</button>'
      + '</div>';
    if (f.budget === '0') h += '<div class="strip" style="border-left-color:#0F766E"><b>$0 budget:</b> no deposit is possible — these are research-and-track paths (steps 1–2 of each plan). The ranking below is by fit, not by value.</div>';
    if (f.budget === '0' && f.lockup === 'accept') h += '<div class="strip"><b>Contradiction:</b> lock-up preference does not apply at $0 — no position is opened.</div>';
    if (f.risk === 'research' && (f.budget === '50' || f.budget === '250')) h += '<div class="strip"><b>Note:</b> research-only means no deposit — the budget is unused and kept for later.</div>';
    if (nSet === 0) h += '<div class="strip"><b>No constraints set.</b> The rows below are in board order (by implied value). Set a budget, time, risk, chain or lock-up preference above to rank by fit.</div>';
    else if (best < nSet) {
      var relax = Object.keys(failCount).filter(function (k) { return failCount[k] > 0; }).sort(function (a, b) { return failCount[b] - failCount[a]; });
      h += '<div class="strip"><b>No row meets all ' + nSet + ' set constraints.</b> Best fit is ' + best + '/' + nSet + '. Relaxing the ' + relax.map(function (k) { return k + ' filter (' + failCount[k] + ' rows excluded)'; }).join(', ') + ' would admit more rows.</div>';
    }
    h += '<p class="resline">Showing <b>' + shown.length + '</b> of <b>' + scored.length + '</b> rows, ranked by fit' + (nSet > 0 ? ' (best fit ' + best + '/' + nSet + (f.budget === '0' ? ', then by research depth, then by implied value' : ', then by implied value') + ')' : ' (board order — no constraints set)') + '. Click a row for its full plan.</p>'
      + '<div class="tbl"><table><thead><tr><th>Fit</th><th>Protocol</th><th>Capital</th><th>Setup</th><th>Why it fits</th></tr></thead><tbody>';
    shown.forEach(function (x) {
      var r = x.r;
      h += '<tr data-slug="' + esc(r.slug) + '"><td class="num"><b>' + (nSet > 0 ? x.fit.score + '/' + nSet : '—') + '</b></td><td><span class="pname">' + esc(r.name) + '</span><div class="psub">#' + r.rank + ' · ' + esc(r.category || '—') + ' · ' + money(r.implied_value_usd) + ' implied' + (isWatch(r) ? ' · <span class="tag v">WATCHLIST</span>' : '') + '</div></td><td><span class="pill ' + (r.farming.cap === 'C2' ? 'c2' : r.farming.cap === 'C3' ? 'c3' : '') + '">' + r.farming.cap + '</span></td><td class="num">' + esc(r.farming.setup) + ' min</td><td style="font-size:13px">' + esc(x.fit.notes.join('; ') || '—') + '</td></tr>';
    });
    h += '</tbody></table></div></div>';
    app.innerHTML = h;
    document.getElementById('fBudget').addEventListener('change', function (e) { finder.budget = e.target.value; renderFinder(); });
    document.getElementById('fTime').addEventListener('change', function (e) { finder.time = e.target.value; renderFinder(); });
    document.getElementById('fRisk').addEventListener('change', function (e) { finder.risk = e.target.value; renderFinder(); });
    document.getElementById('fChain2').addEventListener('change', function (e) { finder.chain = e.target.value; renderFinder(); });
    document.getElementById('fLock').addEventListener('change', function (e) { finder.lockup = e.target.value; renderFinder(); });
    document.getElementById('fWatch2').addEventListener('change', function (e) { finder.watch = e.target.checked; renderFinder(); });
    document.getElementById('fReset').addEventListener('click', function () { finder = { budget: 'any', time: 'any', risk: 'standard', chain: '', lockup: 'any', watch: false }; renderFinder(); });
    app.querySelectorAll('tr[data-slug]').forEach(function (tr) { tr.addEventListener('click', function () { location.hash = '#/protocol/' + encodeURIComponent(tr.getAttribute('data-slug')); }); });
  }

  function renderDetail(slug) {
    var r = bySlug[slug];
    if (!r) { app.innerHTML = '<p class="resline">No pre-token protocol with slug <b>' + esc(slug) + '</b>.</p><p><a href="#/">← Back to the board</a></p>'; return; }
    var f = r.farming;
    var tierTag = { V: '<span class="tag v">VERIFIED</span>', I: '<span class="tag i">INFERRED</span>', U: '<span class="tag u">UNKNOWN</span>' };
    var steps = r.farm_steps.map(function (s, i) {
      var t = (f.tiers || 'VVIIII')[i] || 'I';
      return '<li>' + tierTag[t] + ' ' + esc(s) + '</li>';
    }).join('');
    var h = '<p class="back"><a href="#/">← Board</a></p>'
      + '<div class="d-head"><div class="d-meta">Rank ' + r.rank + ' · ' + (isWatch(r) ? 'Watchlist ✓ · ' : '') + esc(r.category || '—') + ' · ' + r.chains.length + ' chains · ' + money(r.tvl_usd) + ' TVL · snapshot 14 Nov 2026 (frozen, not live)</div>'
      + '<h2>' + esc(r.name) + '</h2><div class="d-meta">' + (r.age_days === null ? 'tracking start unknown' : 'tracked ' + ageTxt(r)) + ' · Records no token · ' + esc(r.slug) + '</div></div>'
      + (r.watchlist_note ? '<p class="strip"><b>Watchlist status:</b> ' + esc(r.watchlist_note) + '</p>' : '')
      + '<div class="d-grid"><div>'
      + '<div class="card"><h3>Valuation — how ' + money(r.implied_value_usd) + ' is got</h3>'
      + '<div class="eq">TVL ' + moneyFull(r.tvl_usd) + ' × peer-fit exp(' + D.validation.fit.a.toFixed(3) + ' + ' + D.validation.fit.b.toFixed(3) + '·ln TVL) × growth ' + r.growth_multiplier.toFixed(2) + ' × maturity ' + r.maturity_multiplier.toFixed(2) + ' = <b>' + moneyFull(r.implied_value_usd) + '</b> base</div>'
      + estBar(r)
      + '<p class="note">Scenario range from the log–log residuals (p10/p90 span ' + D.validation.scenario.span.toFixed(0) + '×; 80% band ×/÷ ' + D.validation.scenario.band.toFixed(1) + '). A scenario range, not a confidence interval. The model’s typical prediction is off by a factor of about ' + Math.exp(D.validation.selected.loo.med).toFixed(1) + '× (median absolute log error ' + D.validation.selected.loo.med.toFixed(2) + ', held out).</p>'
      + '<dl class="kv"><dt>7-day change</dt><dd>' + pct(r.change_7d) + ' (one print)</dd><dt>Age</dt><dd>' + ageTxt(r) + '</dd><dt>Peer multiple (category)</dt><dd>' + (r.peer_median_multiple === null ? 'no same-category peers — global multiple used' : r.peer_median_multiple.toFixed(3) + ' (n=' + r.peer_n + ')') + '</dd><dt>Global median multiple</dt><dd>' + D.validation.fit.globalMedianMultiple.toFixed(3) + ' (n=128)</dd><dt>Confidence</dt><dd>' + r.confidence + ' (peer count + age known)</dd></dl></div>'
      + '<div class="card"><h3>Tokenization Propensity — descriptive index, 0–100</h3>'
      + '<p class="prop"><b>' + r.propensity_index.toFixed(0) + '</b> / 100</p>'
      + '<p>How similar this protocol looks to protocols that already record a token, from snapshot fields only. Not a launch probability — the snapshot contains no launch outcomes.</p>'
      + '<dl class="kv"><dt>Category peer proportion</dt><dd>' + propTxt(r) + '</dd><dt>Index method</dt><dd>regularized logistic, λ=1.0, fitted on 758 protocols</dd></dl>'
      + '<p class="note">The index ranks pre-token protocols by similarity to tokenized peers; it cannot say whether or when a token will launch. It never enters the ranking key. A protocol can score 91 and never launch; one can score 5 and launch tomorrow.</p></div>'
      + '</div><div>'
      + '<div class="card"><h3>Farm plan — ' + esc(f.plan) + '</h3><ol class="steps">' + steps + '</ol>'
      + '<div class="verdict">Verdict: ' + esc(f.verdict) + '</div>'
      + '<p class="note">No campaign, points programme or airdrop is confirmed for this protocol in the data used here. Participation is positioning for a <i>possible</i> future token, not a claim on one. Cost band ' + esc(f.cost) + ' (' + esc(f.tx) + ' transactions on ' + esc(f.chains.join(', ')) + '); gas cost in $ unknown; setup ~' + esc(f.setup) + ' min and ~' + f.weekly + ' min/week are entry estimates.</p></div>'
      + '<div class="card"><h3>Sources — verify before acting</h3>'
      + (r.source_url
        ? '<p>Official site, as recorded by DefiLlama: <code class="src">' + esc(r.source_url) + '</code></p><p class="note">' + (r.source_verified ? 'Verified live on ' + esc(D.sources.checked) + ' (HTTP 200, same host). ' : 'Could NOT be verified from here on ' + esc(D.sources.checked) + ' (bot protection, redirect, timeout, or no check) — the address may still be right; check it yourself. ') + 'This page makes no network requests, so the address is text to copy, not a link. Start from the protocol’s own docs — never from a search result or a social post.</p>'
        : '<p class="note">No official site on record here — this row was not in the researched set (the 40 watchlist rows + the top 100 by implied value), so no address was checked. Find the protocol’s own site yourself and verify it before acting.</p>')
      + '</div>'
      + '<div class="card"><h3>Risks &amp; unknowns</h3><p><b>Known risk indicators (from this row’s snapshot figures):</b> ' + (f.riskKnown || []).map(esc).join('; ') + '.</p><p><b>Risks to check:</b> ' + f.risks.map(esc).join('; ') + '.</p><p><b>Unknown here (not guessed):</b> ' + f.unknowns.map(esc).join('; ') + '.</p>'
      + '<p><button id="cmpAdd">' + (cmp.indexOf(r.slug) >= 0 ? 'Remove from compare' : 'Compare +') + '</button> <a href="#/methodology">Methodology</a></p></div>'
      + '</div></div>';
    app.innerHTML = h;
    var b = document.getElementById('cmpAdd');
    if (b) b.addEventListener('click', function () {
      var i = cmp.indexOf(r.slug);
      if (i >= 0) cmp.splice(i, 1); else if (cmp.length < 3) cmp.push(r.slug);
      renderDetail(slug);
      renderCmpBar();
    });
    renderCmpBar();
  }

  function renderCmpBar() {
    var old = document.getElementById('cmpbar');
    if (old) old.remove();
    if (cmp.length === 0) return;
    var bar = document.createElement('div');
    bar.className = 'cmpbar';
    bar.id = 'cmpbar';
    bar.innerHTML = '<span>Compare: ' + cmp.map(esc).join(', ') + '</span><button id="cmpGo">Compare side by side</button><button class="clr" id="cmpClr">Clear</button>';
    document.body.appendChild(bar);
    document.getElementById('cmpGo').addEventListener('click', function () { location.hash = '#/compare/' + cmp.join(','); });
    document.getElementById('cmpClr').addEventListener('click', function () { cmp = []; renderCmpBar(); });
  }

  function renderCompare(slugs) {
    var list = slugs.map(function (s) { return bySlug[s]; }).filter(Boolean);
    if (list.length < 2) { app.innerHTML = '<p class="resline">Pick 2–3 protocols to compare (use “Compare +” on a detail view).</p><p><a href="#/">← Back to the board</a></p>'; return; }
    var fields = [
      ['Rank', function (r) { return String(r.rank); }],
      ['TVL', function (r) { return money(r.tvl_usd); }],
      ['7-day', function (r) { return pct(r.change_7d); }],
      ['Age', function (r) { return ageTxt(r); }],
      ['Implied value', function (r) { return money(r.implied_value_usd); }],
      ['Range', function (r) { return money(r.scenario_low_usd) + '–' + money(r.scenario_high_usd); }],
      ['Peer proportion', function (r) { return propTxt(r); }],
      ['Propensity', function (r) { return r.propensity_index.toFixed(0); }],
      ['Cost band', function (r) { return r.farming.cost; }],
      ['Capital band', function (r) { return r.farming.capLabel; }],
      ['Chains', function (r) { return String(r.chains.length); }],
      ['Confidence', function (r) { return r.confidence; }],
      ['Official site', function (r) { return r.source_url ? (r.source_verified ? r.source_url + ' (verified ' + D.sources.checked + ')' : r.source_url + ' (unverified)') : 'no verified address'; }, ''],
    ];
    var h = '<p class="back"><a href="#/">← Board</a></p><div class="sect"><h2>Side-by-side comparison</h2><p class="note">Differing cells are highlighted in amber. No “winner” badge — the valuation ranking already says which ranks higher.</p>';
    h += '<div class="tbl"><table class="vtable"><thead><tr><th></th>' + list.map(function (r) { return '<th>' + esc(r.name) + '</th>'; }).join('') + '</tr></thead><tbody>';
    fields.forEach(function (fd) {
      var vals = list.map(function (r) { return fd[1](r); });
      var allSame = vals.every(function (v) { return v === vals[0]; });
      h += '<tr><th>' + fd[0] + '</th>' + vals.map(function (v) { return '<td class="' + (fd[2] === '' ? '' : 'num') + '" style="' + (allSame ? '' : 'background:#FDF3D0;font-weight:700') + '">' + esc(v) + '</td>'; }).join('') + '</tr>';
    });
    h += '</tbody></table></div></div>';
    app.innerHTML = h;
  }

  function renderValidation() {
    var v = D.validation;
    function row(name, vals) { return '<tr><th>' + name + '</th>' + vals.map(function (x) { return '<td class="num">' + x + '</td>'; }).join('') + '</tr>'; }
    var h = '<div class="sect"><h2>Model &amp; Validation</h2>'
      + '<p>Every number below was computed by the entry’s own program from the sealed snapshot at build time — except the propensity held-out metrics, which were measured by the research harness (readiness.py) on the same snapshot and are labelled as such. Unmeasured cells read “not measured”.</p>'
      + '<h3>Held-out test design</h3><p>The model was never fitted on the protocols it was tested on. LOO refits on 127 of the 128 peers with a market cap and predicts the held-out one. 5-fold × 20 repeats use seeded stratified folds (seeds 20261114–20261133). LOCO holds out one whole category at a time (categories with ≥3 peers). The age-cohort split fits on older protocols and tests on younger ones, and the reverse. Genuine walk-forward validation is impossible on a single frozen snapshot — it is not claimed.</p>'
      + '<h3>Error table — median absolute log error (lower is better)</h3>'
      + '<div class="tbl"><table class="vtable"><thead><tr><th>Model</th><th class="num">LOO median</th><th class="num">LOO mean</th><th class="num">5-fold ×20 median</th><th class="num">LOCO median</th><th class="num">Within 2× / 5× / 10× (LOO)</th></tr></thead><tbody>'
      + row('<b>Selected: log–log + G/A priors ★</b>', [v.selected.loo.med.toFixed(3), v.selected.loo.mean.toFixed(3), v.selected.fivefold.medMean.toFixed(3) + ' ± ' + v.selected.fivefold.medSd.toFixed(3), v.selected.loco.med.toFixed(3), (v.selected.loo.within2 * 100).toFixed(0) + '% / ' + (v.selected.loo.within5 * 100).toFixed(0) + '% / ' + (v.selected.loo.within10 * 100).toFixed(0) + '%'])
      + row('Pure log–log (no G/A)', [v.pureLogLog.loo.med.toFixed(3), v.pureLogLog.loo.mean.toFixed(3), v.pureLogLog.fivefold.medMean.toFixed(3), v.pureLogLog.loco.med.toFixed(3), '—'])
      + row('Global median multiple (TVL-only)', [v.globalMedian.loo.med.toFixed(3), v.globalMedian.loo.mean.toFixed(3), v.globalMedian.fivefold.medMean.toFixed(3), 'not measured', '—'])
      + row('Constant 0.25 multiple (starter)', [v.const025.loo.med.toFixed(3), v.const025.loo.mean.toFixed(3), 'not measured', 'not measured', '—'])
      + '</tbody></table></div>'
      + '<p class="note">Reading the error: a median absolute log error of ' + v.selected.loo.med.toFixed(2) + ' means the typical prediction is off by a factor of about ' + Math.exp(v.selected.loo.med).toFixed(1) + '×. The G/A priors are a wash on held-out error (pure log–log ' + v.pureLogLog.loo.med.toFixed(3) + ' vs selected ' + v.selected.loo.med.toFixed(3) + '); they are kept because criterion 2 names growth and age as inputs. The pure log–log model is the documented fallback. No complex variant beats the global multiple beyond noise — simplicity earned, not assumed.</p>'
      + '<h3>Age-cohort split</h3><div class="tbl"><table class="vtable"><thead><tr><th>Split</th><th class="num">Train / test</th><th class="num">Median error</th><th class="num">Mean error</th></tr></thead><tbody>'
      + row('Fit on older, test on younger', [v.selected.ageCohort.fitBefore.nTrain + ' / ' + v.selected.ageCohort.fitBefore.nTest, v.selected.ageCohort.fitBefore.med.toFixed(3), v.selected.ageCohort.fitBefore.mean.toFixed(3)])
      + row('Fit on younger, test on older', [v.selected.ageCohort.fitAfter.nTrain + ' / ' + v.selected.ageCohort.fitAfter.nTest, v.selected.ageCohort.fitAfter.med.toFixed(3), v.selected.ageCohort.fitAfter.mean.toFixed(3)])
      + '</tbody></table></div>'
      + '<h3>Per-term table</h3><div class="tbl"><table class="vtable"><thead><tr><th>Term</th><th class="num">Fitted value</th><th>Role</th><th>Held-out contribution</th></tr></thead><tbody>'
      + row('Log–log intercept a', [v.fit.a.toFixed(3), 'level', '—'])
      + row('Log–log slope b (ln TVL)', [v.fit.b.toFixed(3), 'size elasticity', 'LOO slope range across folds: stable (see methodology)'])
      + row('Growth prior G', ['0.70–1.60', 'clamped half-weighted 7-day change', 'wash on held-out error; kept per criterion 2'])
      + row('Maturity prior A', ['0.60–1.00', '0.6 + age/1095 × 0.4, 365-day fallback', 'wash on held-out error; kept per criterion 2'])
      + row('Scenario factors (residual p10/p50/p90)', [v.scenario.f10.toFixed(3) + ' / ' + v.scenario.f50.toFixed(3) + ' / ' + v.scenario.f90.toFixed(3), 'scenario range, span ' + v.scenario.span.toFixed(0) + '×', 'from full-fit residuals (n=128)'])
      + '</tbody></table></div>'
      + '<h3>Calibration — where the model is weakest</h3><p>Thin-peer categories (5 watchlist categories have 0 same-category peers; 4 more have n=1–2) force the global multiple. Unknown-age rows (113/758) use the 365-day fallback. Extreme 7-day prints (up to +4,448.5%) are clamped to [−60, +120] before use. The model is cross-sectional market-cap prediction — <b>not</b> validated token-launch valuation forecasting.</p>'
      + '<h3>Tokenization Propensity — held-out (research harness)</h3><div class="tbl"><table class="vtable"><thead><tr><th>Metric</th><th class="num">Tuned logistic + category</th><th class="num">Base-rate baseline</th></tr></thead><tbody>'
      + row('ROC-AUC', [v.propensity.heldOut.rocAuc.toFixed(3), '0.492'])
      + row('PR-AUC', [v.propensity.heldOut.prAuc.toFixed(3), '0.552'])
      + row('Brier score', [v.propensity.heldOut.brier.toFixed(4), v.propensity.heldOut.brierBase.toFixed(4)])
      + row('Calibration slope', [v.propensity.heldOut.calSlope.toFixed(3), '—'])
      + '</tbody></table></div>'
      + '<p class="note">Method: ' + esc(v.propensity.heldOut.method) + '. The index is a percentile rank of the fitted probability among the 342 pre-token protocols — a descriptive similarity index, not a launch probability. Sensitivity: refitting without the age_missing flag (a record-keeping artefact) keeps the index ordering (Spearman ρ = ' + v.propensity.sensitivityRho.toFixed(3) + ').</p></div>';
    app.innerHTML = h;
  }

  function renderMethodology() {
    var v = D.validation;
    var h = '<div class="sect"><h2>Methodology &amp; Provenance</h2>'
      + '<h3>Snapshot identity</h3><p>Source: ' + esc(D.source) + ' · as_of ' + esc(D.as_of) + ' · 758 protocols, 10 fields each · watchlist floor $50M (40 protocols) · snapshot SHA-256 <code>' + esc(D.snapshot_sha256.slice(0, 16)) + '…</code> · frozen; the same bytes at grade time. The watchlist is the list the house’s rule produced; <code>parentProtocol</code> is not a snapshot field, so the list is authoritative, not re-derived.</p>'
      + '<p><b>Reconciliation (computed at build time):</b> ' + D.reconciliation.preToken + ' pre-token + ' + D.reconciliation.live + ' token-recorded = ' + D.reconciliation.total + ' protocols. Pre-token: ' + D.reconciliation.watchlist + ' watchlist + ' + D.reconciliation.houseRule + ' excluded from the watchlist by the house rule (CEX / bridge / wrapped / staked / versioned / exchange-named) + ' + D.reconciliation.belowFloor + ' below the $50M floor. The house-rule rows are on this board because they record no token; they are not watchlist rows.</p>'
      + '<h3>Valuation formula (in full)</h3><p>For each pre-token protocol: <b>implied = exp(a + b·ln TVL) × G × A</b>, with a = ' + v.fit.a.toFixed(4) + ' and b = ' + v.fit.b.toFixed(4) + ' refitted at run time from the 128 protocols with mcap_usd &gt; 0 (never hardcoded). G = 1 + (clamp(change_7d, −60, +120)/100) × 0.5 (range 0.70–1.60, no annualisation). A = 0.6 + min(age, 1095)/1095 × 0.4 (365-day fallback when listed_at is null). Scenario range = base × residual p10/p90 factors (' + v.scenario.f10.toFixed(3) + ' / ' + v.scenario.f90.toFixed(3) + '), a scenario range — never a confidence interval.</p>'
      + '<h3>Ranking</h3><p>All 342 pre-token protocols by base implied value, descending — the only ranking key. Tie-break: larger TVL, then larger change_7d, then slug ascending. No confidence or risk penalty, no composite score in the key. The four-axis view (economic scale, evidence confidence, farming accessibility, financial risk) is display only.</p>'
      + '<h3>Farming honesty model</h3><p>Every farm step carries a tier: VERIFIED (derivable from the snapshot), INFERRED (this radar’s own guidance — verify on the protocol’s own docs), UNKNOWN (not known here, not guessed). <code>gas_usd: null</code> always; <code>campaign_known: false</code> always. Cost bands count transactions only (T1: 1 chain, 2–3 transactions; T2: 1 chain, 4 transactions). Capital bands are illustrative entry suggestions: C1 $50–$250, C2 $250–$2,500 only where TVL ≥ $200M and age ≥ 180 days; RWA rows are C3 research-only until eligibility is confirmed. One genuine identity, one wallet per chain at most, no multi-wallet farming.</p>'
      + '<h3>What the snapshot does not contain</h3><p>No FDV (only circulating market cap), no revenue, fees, volume, campaign/points data, risk metrics, or any historical window beyond 7 days. Farm steps and risk prompts are the entry’s own constructed estimates, labelled as such. Launch odds are not supported — the snapshot contains no launch outcomes; the Tokenization Propensity index is a descriptive similarity index, not a launch probability.</p>'
      + '<h3>Data freshness — nothing here is live</h3><p>Snapshot as_of ' + esc(D.as_of) + ', frozen; this board was built with the figures ' + D.freshness.age_days + ' days old (checked ' + esc(D.freshness.checked) + '). The snapshot never updates — the same bytes at grade time. TVL, 7-day change and age are historical prints; the live figures will differ, and every farm step says so where it matters. The screen line (' + D.screen_line.value.toFixed(5) + ') was checked ' + esc(D.screen_line.checked) + ' on the public leaderboard and is a dev-ladder figure, not a final-heat rate.</p>'
      + '<h3>Evidence depth — official sources</h3><p>' + D.sources.verified + ' of ' + D.sources.total + ' recorded addresses verified live (checked ' + esc(D.sources.checked) + '); ' + (D.sources.researched - D.sources.total) + ' of the ' + D.sources.researched + ' researched rows have no address recorded at all, and ' + D.rows.filter(function (r) { return isWatch(r) && r.source_verified; }).length + ' of the 40 watchlist rows are verified. Method: the address as recorded by DefiLlama, fetched live; verified means HTTP 200 with the final host equal to the recorded host. Rows that could not be confirmed from here (bot protection, redirect, timeout) or have no address recorded are labelled unverified — not wrong. Rows outside the researched set (watchlist + top 100 by implied value) carry no address. The dashboard shows addresses as text, never as links: it makes no network requests. No campaign, reward, APY or eligibility claim is made anywhere — none is in the data.</p>'
      + '<h3>Determinism</h3><p>The build is a pure function of the snapshot: no clock, no randomness (seeded folds only), no network. Two runs produce byte-identical board.json, data.js and dossier.json. Model: ' + esc(D.model_version) + '. Dev-ladder screen line (place 40 interval low): ' + D.screen_line.value.toFixed(5) + ' — checked ' + esc(D.screen_line.checked) + '. The dev rate is not the final-heat rate.</p></div>';
    app.innerHTML = h;
  }

  function renderLive() {
    var h = '<div class="sect"><h2>Token-recorded comparables — snapshot figures, not live prices</h2><p class="note">The 24 largest protocols that already record a token, by TVL. Their figures are from the same frozen snapshot of 14 Nov 2026 — these are not live prices. Display only: the board ranks pre-token protocols, and the market’s own value is shown here instead of a model value.</p>'
      + '<div class="tbl"><table class="vtable"><thead><tr><th>Protocol</th><th>Category</th><th class="num">TVL</th><th class="num">Market cap</th><th class="num">7-day</th></tr></thead><tbody>';
    D.live.forEach(function (p) {
      h += '<tr><td><b>' + esc(p.name) + '</b><div class="psub">' + esc(p.slug) + ' · ' + p.chains.length + ' chains</div></td><td>' + esc(p.category || '—') + '</td><td class="num">' + money(p.tvl_usd) + '</td><td class="num">' + (p.mcap_usd === null ? '—' : money(p.mcap_usd)) + '</td><td class="num">' + pct(p.change_7d) + '</td></tr>';
    });
    h += '</tbody></table></div></div>';
    app.innerHTML = h;
  }

  function route() {
    var hash = location.hash || '#/';
    document.querySelectorAll('[data-nav]').forEach(function (a) { a.classList.toggle('on', ('#' + a.getAttribute('href').slice(1)) === hash.split('?')[0] || (hash === '#/' && a.getAttribute('data-nav') === 'board')); });
    if (hash.indexOf('#/protocol/') === 0) { renderDetail(decodeURIComponent(hash.slice(11))); return; }
    if (hash.indexOf('#/compare/') === 0) { renderCompare(decodeURIComponent(hash.slice(10)).split(',')); return; }
    if (hash.indexOf('#/validation') === 0) { renderValidation(); return; }
    if (hash.indexOf('#/methodology') === 0) { renderMethodology(); return; }
    if (hash.indexOf('#/live') === 0) { renderLive(); return; }
    if (hash.indexOf('#/finder') === 0) {
      var q = hash.split('?')[1] || '';
      var params = {};
      q.split('&').forEach(function (pair) { var kv = pair.split('='); if (kv[0]) params[kv[0]] = decodeURIComponent(kv[1] || ''); });
      if (params.budget) finder.budget = params.budget;
      if (params.time) finder.time = params.time;
      if (params.risk) finder.risk = params.risk;
      if (params.chain) finder.chain = params.chain;
      if (params.lockup) finder.lockup = params.lockup;
      if (params.watch) finder.watch = params.watch === '1';
      renderFinder(); return;
    }
    if (hash.indexOf('#/discovery') === 0) {
      var q = hash.split('?')[1] || '';
      var params = {};
      q.split('&').forEach(function (pair) { var kv = pair.split('='); if (kv[0]) params[kv[0]] = decodeURIComponent(kv[1] || ''); });
      state.cat = params.cat || ''; state.cost = params.cost || ''; state.watch = params.watchlist === '1'; state.zero = params.zero === '1'; state.chain = params.chain || ''; state.q = ''; state.page = 0;
      var words = [];
      if (state.cat) words.push(state.cat);
      if (state.cost) words.push(state.cost === 'T1' ? 'light load (T1) only' : 'standard load (T2) only');
      if (state.watch) words.push('watchlist only');
      if (state.zero) words.push('low-cost first');
      renderBoard(words.join(' · ') || 'filtered view');
      return;
    }
    state.cat = ''; state.chain = ''; state.cost = ''; state.watch = false; state.zero = false; state.q = ''; state.page = 0;
    renderBoard();
  }

  document.getElementById('mastCount').innerHTML = '<b>' + rows.length + ' pre-token ranked</b> · ' + D.watchlist_size + '/' + D.watchlist_size + ' watchlist covered · 758 protocols accounted for';
  document.getElementById('provLine').textContent = 'Snapshot: ' + D.source + ', as_of ' + D.as_of + ' · ' + rows.length + ' pre-token protocols ranked · ' + D.live.length + ' token-recorded comparables · frozen snapshot, not live data · Model: ' + D.model_version;
  window.addEventListener('hashchange', route);
  route();
})();
