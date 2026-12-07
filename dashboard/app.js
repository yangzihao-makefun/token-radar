// Token Radar dashboard: renders window.RADAR (written by main.ts into
// ../data.js).  No network, no framework.  State lives in the controls;
// the URL hash can preset a view for screenshots and sharing, e.g.
//   #detail=steakhouse-financial
//   #q=yield&category=Yield&watchlist=1&sort=score
(function () {
  'use strict';
  var data = window.RADAR;
  var rows = data.rows;
  var maxImplied = rows.length ? rows[0].implied_value_usd : 1;
  var selectedSlug = null;

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function money(v) {
    if (v >= 1e9) return '$' + (v / 1e9).toFixed(2) + 'B';
    if (v >= 1e6) return '$' + (v / 1e6).toFixed(1) + 'M';
    if (v >= 1e3) return '$' + (v / 1e3).toFixed(1) + 'K';
    return '$' + Math.round(v);
  }
  function pct(v) {
    if (v == null) return '<span class="proto-sub">n/a</span>';
    var cls = v >= 0 ? 'pos' : 'neg';
    return '<span class="' + cls + '">' + (v >= 0 ? '+' : '') + v.toFixed(1) + '%</span>';
  }
  function ageText(days) {
    if (days == null) return 'unknown';
    if (days >= 365) return (days / 365).toFixed(1) + 'y';
    return days + 'd';
  }

  // --- header, stats, model, live strip (static per snapshot) ---
  $('snapshot-meta').innerHTML =
    'Sealed snapshot <strong>' + esc(data.as_of) + '</strong><br>' +
    esc(data.source) + '<br>Model <strong>' + esc(data.model_version) + '</strong>';
  var watchlistTvl = rows.filter(function (r) { return r.watchlist; })
    .reduce(function (s, r) { return s + r.tvl_usd; }, 0);
  var top = rows[0];
  $('stats').innerHTML = [
    [String(data.board_size), 'pre-token protocols ranked (of ' + data.protocol_count + ' in snapshot)'],
    [String(data.watchlist_size) + ' / ' + data.watchlist_size, 'watchlist covered, ' + money(watchlistTvl) + ' combined TVL'],
    [String(data.early_size), 'early finds below the ' + money(data.floor_usd) + ' watchlist floor'],
    [top ? money(top.implied_value_usd) : '-', top ? 'top implied value: ' + top.name : ''],
  ].map(function (s) {
    return '<div class="stat"><div class="value">' + esc(s[0]) + '</div>' +
      '<div class="label">' + esc(s[1]) + '</div></div>';
  }).join('');

  $('model-grid').innerHTML = [
    ['Peer multiple', 'Median market-cap/TVL of live-token protocols in the same category, ' +
      'shrunk toward the global median (' + data.global_peer_multiple + 'x) when peers are few, clamped to 0.03-0.80x.'],
    ['Growth', '1 + 0.5 x the 7-day TVL change, clamped to -40%..+80% so one hot week cannot dominate.'],
    ['Maturity', '0.65 + 0.35 x age in years (capped at 3): a protocol that has run for years ' +
      'with no token is likelier to launch a real one than a week-old fork.'],
    ['Implied value', 'TVL x peer multiple x growth x maturity. It answers "what would this ' +
      'token be worth if it traded like its live peers today", not whether or when it launches.'],
    ['Radar score', '0-100 triage: size 40, 7-day momentum 25, maturity 15, chain breadth 10, ' +
      'watchlist membership 10. Sort by it to find farmable momentum; rank stays by implied value.'],
    ['Screen', 'No token recorded, and not a CEX, bridge, liquid-staking or wrapped product: ' +
      'those are wrappers of tokens that already exist, not future launches.'],
  ].map(function (c) {
    return '<div class="model-card"><div class="k">' + esc(c[0]) + '</div><p>' + esc(c[1]) + '</p></div>';
  }).join('');
  $('model-note').textContent =
    'Every figure comes from the sealed snapshot alone; no protocol is hand-ranked. ' +
    'Implied value is a comparison yardstick, not a price prediction or financial advice.';

  $('live-strip').innerHTML = data.live.map(function (p) {
    return '<div class="live-card"><div class="name">' + esc(p.name) + '</div>' +
      '<div class="meta">' + esc(p.category || 'Other') + '</div>' +
      '<div class="meta">mcap ' + money(p.mcap_usd) + ' · TVL ' + money(p.tvl_usd) + '</div>' +
      '<div class="meta">mcap/TVL <strong>' + p.mcap_tvl + 'x</strong> · 7d ' +
      (p.change_7d == null ? 'n/a' : p.change_7d.toFixed(1) + '%') + '</div></div>';
  }).join('');

  $('footer').textContent =
    'Built from the sealed DefiLlama snapshot of ' + data.as_of + '. A protocol listed here ' +
    'records no token in that snapshot; that is not proof it will ever launch one. ' +
    'Farm plans state capital, gas and time so the cost of qualifying is visible before you start.';

  // --- filter options ---
  function fillSelect(id, values, allLabel) {
    var sel = $(id);
    sel.innerHTML = '<option value="">' + esc(allLabel) + '</option>' + values.map(function (v) {
      return '<option value="' + esc(v) + '">' + esc(v) + '</option>';
    }).join('');
  }
  function uniq(list) {
    var seen = {}, out = [];
    list.forEach(function (v) { if (v && !seen[v]) { seen[v] = 1; out.push(v); } });
    return out.sort();
  }
  fillSelect('category', uniq(rows.map(function (r) { return r.category; })), 'All categories');
  fillSelect('chain', uniq([].concat.apply([], rows.map(function (r) { return r.chains; }))), 'All chains');

  // --- board rendering ---
  function currentFilters() {
    return {
      q: $('q').value.trim().toLowerCase(),
      category: $('category').value,
      chain: $('chain').value,
      minTvl: Number($('min-tvl').value),
      sort: $('sort').value,
      watchlistOnly: $('watchlist-only').checked,
    };
  }
  function matches(r, f) {
    if (f.watchlistOnly && !r.watchlist) return false;
    if (f.category && r.category !== f.category) return false;
    if (f.chain && r.chains.indexOf(f.chain) === -1) return false;
    if (r.tvl_usd < f.minTvl) return false;
    if (f.q) {
      var hay = (r.name + ' ' + r.slug + ' ' + (r.category || '') + ' ' + r.chains.join(' ')).toLowerCase();
      if (hay.indexOf(f.q) === -1) return false;
    }
    return true;
  }
  var sorters = {
    implied: function (a, b) { return b.implied_value_usd - a.implied_value_usd; },
    score: function (a, b) { return b.radar_score - a.radar_score || b.implied_value_usd - a.implied_value_usd; },
    tvl: function (a, b) { return b.tvl_usd - a.tvl_usd; },
    growth: function (a, b) { return (b.change_7d == null ? -999 : b.change_7d) - (a.change_7d == null ? -999 : a.change_7d); },
    age: function (a, b) { return (b.age_days == null ? -1 : b.age_days) - (a.age_days == null ? -1 : a.age_days); },
  };
  function renderBoard() {
    var f = currentFilters();
    var visible = rows.filter(function (r) { return matches(r, f); })
      .sort(sorters[f.sort] || sorters.implied);
    $('result-line').innerHTML =
      'Showing <strong>' + visible.length + '</strong> of ' + rows.length + ' protocols' +
      (f.watchlistOnly ? ' · watchlist only' : '') +
      (f.category ? ' · ' + esc(f.category) : '') +
      (f.chain ? ' · on ' + esc(f.chain) : '') +
      ' · sorted by ' + esc($('sort').selectedOptions[0].textContent.toLowerCase());
    $('empty').hidden = visible.length > 0;
    $('board-body').innerHTML = visible.map(function (r) {
      var badge = r.watchlist
        ? '<span class="badge">watchlist</span>'
        : '<span class="badge early">early</span>';
      return '<tr data-slug="' + esc(r.slug) + '"' +
        (r.rank <= 3 ? ' class="top3' + (r.slug === selectedSlug ? ' selected' : '') + '"'
                     : (r.slug === selectedSlug ? ' class="selected"' : '')) + '>' +
        '<td class="num rank">' + r.rank + '</td>' +
        '<td><span class="proto-name">' + esc(r.name) + '</span>' + badge +
          '<div class="proto-sub">' + esc(r.category || 'Other') + ' · ' +
          esc(r.chains.slice(0, 3).join(', ')) + (r.chains.length > 3 ? ' +' + (r.chains.length - 3) : '') +
          '</div></td>' +
        '<td class="num"><span class="implied">' + money(r.implied_value_usd) + '</span>' +
          '<div class="bar"><span style="width:' +
          Math.max(2, Math.round(100 * r.implied_value_usd / maxImplied)) + '%"></span></div></td>' +
        '<td class="num">' + money(r.tvl_usd) + '</td>' +
        '<td class="num">' + pct(r.change_7d) + '</td>' +
        '<td class="num">' + ageText(r.age_days) + '</td>' +
        '<td class="num"><span class="score' + (r.radar_score >= 70 ? ' hot' : '') + '">' +
          r.radar_score + '</span></td></tr>';
    }).join('');
    Array.prototype.forEach.call($('board-body').querySelectorAll('tr'), function (tr) {
      tr.addEventListener('click', function () { select(tr.getAttribute('data-slug'), true); });
    });
  }

  // --- detail panel ---
  function select(slug, updateHash) {
    var r = null;
    rows.forEach(function (x) { if (x.slug === slug) r = x; });
    if (!r) return;
    selectedSlug = slug;
    if (updateHash) {
      try { history.replaceState(null, '', '#detail=' + encodeURIComponent(slug)); } catch (e) { /* file:// */ }
    }
    var m = r.model;
    $('detail').innerHTML =
      '<h2>' + esc(r.name) + (r.watchlist ? '<span class="badge">watchlist</span>' : '<span class="badge early">early</span>') + '</h2>' +
      '<p class="sub">Rank #' + r.rank + ' · ' + esc(r.category || 'Other') + ' · ' +
        esc(r.chains.join(', ')) + '</p>' +
      '<dl class="kv">' +
        '<dt>Implied value</dt><dd>' + money(r.implied_value_usd) + '</dd>' +
        '<dt>TVL</dt><dd>' + money(r.tvl_usd) + '</dd>' +
        '<dt>7-day TVL change</dt><dd>' + (r.change_7d == null ? 'n/a' : r.change_7d.toFixed(2) + '%') + '</dd>' +
        '<dt>Listed</dt><dd>' + esc(r.listed_at || 'unknown') + ' (' + ageText(r.age_days) + ')</dd>' +
        '<dt>Radar score</dt><dd>' + r.radar_score + ' / 100</dd>' +
        '<dt>Token recorded</dt><dd>none in snapshot</dd>' +
      '</dl>' +
      '<div class="formula"><span class="eq">' + money(r.implied_value_usd) + '</span> = ' +
        money(r.tvl_usd) + ' TVL x ' + m.peer_multiple + 'x peer multiple (' +
        (m.peer_count ? m.peer_count + ' live ' + esc(r.category || 'category') + ' peers, shrunk to global'
                      : 'global median, no live peers in category') + ') x ' +
        m.growth_multiplier + ' growth x ' + m.maturity_multiplier + ' maturity</div>' +
      '<h3>How to farm it</h3><ol class="farm">' +
        r.farm_steps.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('') +
      '</ol>';
    renderBoardSelection();
  }
  function renderBoardSelection() {
    Array.prototype.forEach.call($('board-body').querySelectorAll('tr'), function (tr) {
      tr.classList.toggle('selected', tr.getAttribute('data-slug') === selectedSlug);
    });
  }

  // --- wiring + hash presets (detail / filtered screenshots) ---
  ['q', 'category', 'chain', 'min-tvl', 'sort', 'watchlist-only'].forEach(function (id) {
    $(id).addEventListener('input', renderBoard);
    $(id).addEventListener('change', renderBoard);
  });
  $('reset').addEventListener('click', function () {
    $('q').value = ''; $('category').value = ''; $('chain').value = '';
    $('min-tvl').value = '0'; $('sort').value = 'implied';
    $('watchlist-only').checked = false;
    renderBoard();
  });

  function applyHash() {
    var hash = window.location.hash.replace(/^#/, '');
    if (!hash) return;
    var params = {};
    hash.split('&').forEach(function (pair) {
      var at = pair.indexOf('=');
      if (at > 0) params[pair.slice(0, at)] = decodeURIComponent(pair.slice(at + 1));
    });
    if (params.q) $('q').value = params.q;
    if (params.category) $('category').value = params.category;
    if (params.chain) $('chain').value = params.chain;
    if (params.sort) $('sort').value = params.sort;
    if (params.watchlist === '1') $('watchlist-only').checked = true;
    renderBoard();
    if (params.detail) select(params.detail, false);
  }

  renderBoard();
  if (rows.length) select(rows[0].slug, false);
  applyHash();
})();
