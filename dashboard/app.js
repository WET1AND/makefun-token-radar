// Token Launch Radar dashboard: renders window.RADAR (written by main.ts as
// ../data.js) with sorting, filtering, a detail panel and hash routing.
// Hash forms: #detail=<slug>, #category=Dexs, #q=<text>, combined with &.
(function () {
  'use strict';
  var R = window.RADAR;
  var rows = R.rows.slice();
  var state = { q: '', category: '', chain: '', mintvl: 0, watchonly: false, sort: 'rank', dir: 1, selected: null };
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };
  var money = function (usd) {
    if (usd >= 1e9) return '$' + (usd / 1e9).toFixed(2) + 'B';
    if (usd >= 1e6) return '$' + (usd / 1e6).toFixed(1) + 'M';
    if (usd >= 1e3) return '$' + Math.round(usd / 1e3) + 'K';
    return '$' + Math.round(usd);
  };
  var pct = function (x) {
    if (x === null || x === undefined) return '<span class="flat">n/a</span>';
    var cls = x > 0.05 ? 'up' : x < -0.05 ? 'down' : 'flat';
    var arrow = x > 0.05 ? '▲' : x < -0.05 ? '▼' : '■';
    return '<span class="' + cls + '">' + arrow + ' ' + (x > 0 ? '+' : '') + x.toFixed(1) + '%</span>';
  };

  // Header + calibration strip: protocols whose token already trades are the
  // measuring stick, never ranked rows.
  $('meta').innerHTML =
    '<b>' + R.meta.rows + ' pre-token protocols</b>' +
    R.meta.watchlist + ' watchlist + ' + (R.meta.rows - R.meta.watchlist) + ' early<br>' +
    'snapshot ' + esc(R.meta.as_of) + ' · floor ' + money(R.meta.floor_usd);
  var cal = R.calibration;
  var topCats = Object.keys(cal.byCategory)
    .sort(function (a, b) { return cal.byCategory[b].multiple - cal.byCategory[a].multiple; })
    .slice(0, 3)
    .map(function (c) { return c + ' ' + cal.byCategory[c].multiple.toFixed(2) + 'x'; })
    .join(' · ');
  $('strip').innerHTML =
    stat('Already trades (calibration set)', cal.sample + ' protocols',
      'Median TVL ' + money(cal.liveMedianTvl) + ', median mcap ' + money(cal.liveMedianMcap) + '. These set the multiples; they are not ranked.', '') +
    stat('Median mcap / TVL', cal.overall.toFixed(2) + 'x',
      'Overall base multiple before category, growth, age and chain adjustments.', 'amber') +
    stat('Richest categories', topCats.split(' · ')[0] || 'n/a',
      'Per-category medians where 5+ traded samples exist: ' + topCats + '.', 'teal') +
    stat('Board coverage', R.meta.watchlist + ' / ' + R.meta.watchlist + ' watchlist',
      'Every watchlist protocol is ranked, plus early protocols below the ' + money(R.meta.floor_usd) + ' floor.', '');
  function stat(k, v, d, cls) {
    return '<div class="stat"><div class="k">' + esc(k) + '</div><div class="v ' + cls + '">' +
      esc(v) + '</div><div class="d">' + esc(d) + '</div></div>';
  }
  $('calibration').textContent =
    'Across the ' + cal.sample + ' snapshot protocols whose token already trades, the median ' +
    'market cap is ' + cal.overall.toFixed(2) + 'x TVL. The model uses the per-category median ' +
    'where at least 5 traded samples exist (for example ' + topCats + '), the overall median ' +
    'otherwise, clamped to 0.20x-3.00x. So a $500M TVL protocol in a 0.34x category starts ' +
    'near $170M implied before growth, age and chain adjustments.';
  $('foot').textContent =
    'Data: sealed DefiLlama snapshot as of ' + R.meta.as_of + ' (' + R.meta.protocols +
    ' protocols). "Records no token" describes the snapshot record, not a guarantee. ' +
    'Implied values are this radar\u2019s model output, not financial advice.';

  // Filter options from the data itself.
  var cats = {}, chains = {};
  rows.forEach(function (r) {
    cats[r.category] = 1;
    r.chains.forEach(function (c) { chains[c] = 1; });
  });
  Object.keys(cats).sort().forEach(function (c) {
    $('category').insertAdjacentHTML('beforeend', '<option>' + esc(c) + '</option>');
  });
  Object.keys(chains).sort().forEach(function (c) {
    $('chain').insertAdjacentHTML('beforeend', '<option>' + esc(c) + '</option>');
  });

  var maxValue = rows.reduce(function (m, r) { return Math.max(m, r.implied_value_usd); }, 1);

  function visible() {
    var q = state.q.toLowerCase();
    var list = rows.filter(function (r) {
      if (state.watchonly && !r.watchlist) return false;
      if (state.category && r.category !== state.category) return false;
      if (state.chain && r.chains.indexOf(state.chain) < 0) return false;
      if (r.tvl_usd < state.mintvl) return false;
      if (q && (r.name + ' ' + r.slug + ' ' + r.category + ' ' + r.chains.join(' ')).toLowerCase().indexOf(q) < 0) return false;
      return true;
    });
    var key = state.sort;
    list.sort(function (a, b) {
      var av = a[key], bv = b[key];
      if (av === null || av === undefined) av = -Infinity;
      if (bv === null || bv === undefined) bv = -Infinity;
      var cmp = typeof av === 'string' ? av.localeCompare(bv) : av - bv;
      return cmp * state.dir || a.rank - b.rank;
    });
    return list;
  }

  function renderBoard() {
    var list = visible();
    $('count').textContent = list.length + ' of ' + rows.length + ' shown';
    document.querySelectorAll('th.sortable').forEach(function (th) {
      th.classList.toggle('sorted', th.dataset.sort === state.sort);
    });
    if (!list.length) {
      $('rows').innerHTML = '<tr><td colspan="9" class="empty">No protocol matches these filters. Loosen the search or lower the TVL floor.</td></tr>';
      return;
    }
    $('rows').innerHTML = list.map(function (r) {
      var badge = r.watchlist
        ? '<span class="badge watch">watchlist</span>'
        : '<span class="badge early">early</span>';
      return '<tr data-slug="' + esc(r.slug) + '"' + (r.slug === state.selected ? ' class="selected"' : '') + '>' +
        '<td class="num rank">#' + r.rank + '</td>' +
        '<td><span class="pname">' + esc(r.name) + '</span>' + badge +
          '<span class="pslug">' + esc(r.slug) + ' · ' + esc(r.chains.slice(0, 3).join(', ')) + '</span></td>' +
        '<td>' + esc(r.category) + '</td>' +
        '<td class="num value">' + money(r.implied_value_usd) + '</td>' +
        '<td class="barcell"><div class="bar"><i style="width:' +
          Math.max(1.5, Math.sqrt(r.implied_value_usd / maxValue) * 100).toFixed(1) + '%"></i></div></td>' +
        '<td class="num">' + money(r.tvl_usd) + '</td>' +
        '<td class="num">' + pct(r.change_7d) + '</td>' +
        '<td class="num">' + r.multiple.toFixed(2) + 'x</td>' +
        '<td><span class="conf ' + esc(r.confidence) + '">' + esc(r.confidence) + '</span></td></tr>';
    }).join('');
    document.querySelectorAll('#rows tr[data-slug]').forEach(function (tr) {
      tr.addEventListener('click', function () { select(tr.dataset.slug, true); });
    });
  }

  function compBar(label, value, max) {
    return '<div class="row"><span>' + label + '</span><div class="track"><i style="width:' +
      Math.min(100, value / max * 100).toFixed(1) + '%"></i></div><b>' + value.toFixed(2) + 'x</b></div>';
  }

  function renderDetail() {
    var r = rows.filter(function (x) { return x.slug === state.selected; })[0] || rows[0];
    var age = r.age_days === null ? 'not recorded' : r.age_days + ' days (' + r.listed_at + ')';
    $('detail').innerHTML =
      '<div class="kicker">Rank #' + r.rank + ' · ' + esc(r.category) + (r.watchlist ? ' · watchlist' : ' · early, below floor') + '</div>' +
      '<h2>' + esc(r.name) + '</h2>' +
      '<div class="pslug">' + esc(r.slug) + ' · records no token in the snapshot</div>' +
      '<div class="big">' + money(r.implied_value_usd) + '<small>implied token value at ' + r.multiple.toFixed(2) + 'x TVL</small></div>' +
      '<div class="chips">' + r.chains.map(function (c) { return '<span class="chip">' + esc(c) + '</span>'; }).join('') + '</div>' +
      '<dl class="kv">' +
        '<dt>TVL</dt><dd>' + money(r.tvl_usd) + '</dd>' +
        '<dt>7-day TVL change</dt><dd>' + pct(r.change_7d) + '</dd>' +
        '<dt>Tracked without token</dt><dd>' + esc(age) + '</dd>' +
        '<dt>Chains</dt><dd>' + r.chains.length + '</dd>' +
        '<dt>Confidence (TVL depth)</dt><dd>' + esc(r.confidence) + '</dd>' +
      '</dl>' +
      '<h3>Model breakdown</h3><div class="comp">' +
        compBar('Base multiple', r.components.base, 3) +
        compBar('Growth factor', r.components.growth, 1.3) +
        compBar('Age factor', r.components.age, 1.25) +
        compBar('Chain factor', r.components.chains, 1.1) +
      '</div>' +
      '<p class="pslug">' + money(r.tvl_usd) + ' TVL x ' + r.components.base.toFixed(2) + ' base x ' +
        r.components.growth.toFixed(2) + ' growth x ' + r.components.age.toFixed(2) + ' age x ' +
        r.components.chains.toFixed(2) + ' chains = ' + money(r.implied_value_usd) + '</p>' +
      '<h3>Farm plan</h3><ol class="steps">' +
        r.farm_steps.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('') +
      '</ol>';
  }

  function syncHash() {
    var parts = [];
    if (state.selected) parts.push('detail=' + encodeURIComponent(state.selected));
    if (state.category) parts.push('category=' + encodeURIComponent(state.category));
    if (state.chain) parts.push('chain=' + encodeURIComponent(state.chain));
    if (state.q) parts.push('q=' + encodeURIComponent(state.q));
    history.replaceState(null, '', parts.length ? '#' + parts.join('&') : location.pathname);
  }

  function select(slug, push) {
    state.selected = slug;
    renderBoard();
    renderDetail();
    if (push) syncHash();
  }

  function applyHash() {
    var hash = location.hash.replace(/^#/, '');
    hash.split('&').forEach(function (pair) {
      var eq = pair.indexOf('=');
      if (eq < 0) return;
      var k = pair.slice(0, eq), v = decodeURIComponent(pair.slice(eq + 1));
      if (k === 'detail') state.selected = v;
      if (k === 'category') { state.category = v; $('category').value = v; }
      if (k === 'chain') { state.chain = v; $('chain').value = v; }
      if (k === 'q') { state.q = v; $('q').value = v; }
    });
  }

  $('q').addEventListener('input', function () { state.q = this.value; renderBoard(); syncHash(); });
  $('category').addEventListener('change', function () { state.category = this.value; renderBoard(); syncHash(); });
  $('chain').addEventListener('change', function () { state.chain = this.value; renderBoard(); syncHash(); });
  $('mintvl').addEventListener('change', function () { state.mintvl = Number(this.value); renderBoard(); });
  $('watchonly').addEventListener('change', function () { state.watchonly = this.checked; renderBoard(); });
  document.querySelectorAll('th.sortable').forEach(function (th) {
    th.addEventListener('click', function () {
      var key = th.dataset.sort;
      if (state.sort === key) state.dir *= -1;
      else { state.sort = key; state.dir = key === 'name' || key === 'rank' ? 1 : -1; }
      renderBoard();
    });
  });

  applyHash();
  if (!state.selected || !rows.some(function (r) { return r.slug === state.selected; })) {
    state.selected = rows[0].slug;
  }
  renderBoard();
  renderDetail();
})();
