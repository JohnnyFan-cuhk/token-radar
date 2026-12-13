// Token Radar's plain dashboard. It reads window.RADAR (written beside dashboard/ by main.ts) and
// renders the ranked board, a filterable table, a per-protocol detail drawer with the model's own
// inputs and the protocol's farm plan. No network: every byte it shows is in data.js.
(function () {
  'use strict';
  var NEWLINE = String.fromCharCode(10);

  var DATA = window.RADAR;
  if (!DATA) return;
  var app = document.getElementById('board');
  var state = { q: '', category: 'all', chain: 'all', watchOnly: false, tab: 'pre-token', sort: 'implied', dir: -1, selected: null };

  var usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return usd.format(n);
  }
  function fmtPct(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(2) + '%';
  }
  function fmtAge(days) {
    if (days === null || days === undefined) return 'unknown';
    if (days >= 365) return (days / 365).toFixed(1) + 'y';
    return Math.max(0, Math.round(days)) + 'd';
  }
  // The model in one function: the page recomputes a row from the snapshot figures and checks the
  // number board.json carries, so the page's code and the board's data are visibly the same arithmetic.
  function impliedOf(row, model, floorUsd) {
    var growth = Math.min(model.growth_cap, Math.max(model.growth_floor, row.change_7d === null || row.change_7d === undefined ? 0 : row.change_7d));
    var growthMult = 1 + (growth / 100) * model.growth_weight;
    var sizeMult = Math.min(model.size_mult_max, Math.max(model.size_mult_min, Math.pow(model.ref_tvl / Math.max(row.tvl_usd, 1), model.size_power)));
    var age = row.age_days;
    var ageMult;
    if (age === null || age === undefined) ageMult = model.age_unknown;
    else if (age < 30) ageMult = 0.5;
    else if (age < 90) ageMult = 0.75;
    else if (age <= 540) ageMult = 1.2;
    else if (age <= 1095) ageMult = 0.95;
    else ageMult = 0.7;
    var floorBonus = floorUsd !== undefined && row.tvl_usd >= floorUsd ? model.floor_bonus : 1;
    return Math.max(1, Math.round(row.tvl_usd * sizeMult * growthMult * ageMult * floorBonus));
  }

  function el(tag, attrs) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        if (k === 'class') node.className = attrs[k];
        else if (k === 'text') node.textContent = attrs[k];
        else if (k === 'html') node.innerHTML = attrs[k];
        else if (k.slice(0, 2) === 'on') node.addEventListener(k.slice(2), attrs[k]);
        else if (attrs[k] !== null && attrs[k] !== undefined) node.setAttribute(k, attrs[k]);
      });
    }
    for (var i = 2; i < arguments.length; i++) {
      var child = arguments[i];
      if (child === null || child === undefined) continue;
      if (Array.isArray(child)) child.forEach(function (c) { if (c) node.appendChild(c); });
      else if (typeof child === 'string') node.appendChild(document.createTextNode(child));
      else node.appendChild(child);
    }
    return node;
  }

  // The farm plan is the same derivation main.ts writes to board.json: category, chains, TVL and age
  // decide the action, the capital, the hold and every cost and time. No name is special-cased.
  function chainOf(p) { return p.chains && p.chains.length > 0 ? p.chains[0] : 'its main chain'; }
  function gasFor(chains) {
    var joined = (chains || []).join(' ').toLowerCase();
    function has(re) { return re.test(joined); }
    if (has(/ethereum|mainnet/)) return '$8-$30 of gas';
    if (has(/arbitrum|optimism|base|polygon|blast|scroll|zksync|linea|manta|mode|unichain/)) return '$0.10-$1.50 of gas';
    if (has(/solana/)) return '$0.01-$0.20 of fees';
    if (has(/tron|ton|near|aptos|sui/)) return '$0.50-$3 of fees';
    return '$1-$6 of gas';
  }
  function capitalFor(p) {
    if (p.tvl_usd >= 5e9) return '$250-$500';
    if (p.tvl_usd >= 1e9) return '$150-$400';
    if (p.tvl_usd >= 1e8) return '$100-$300';
    return '$50-$200';
  }
  function holdDaysFor(age) {
    if (age === null || age === undefined) return 45;
    if (age < 90) return 90;
    if (age < 180) return 75;
    if (age < 540) return 60;
    return 30;
  }
  function actionFor(p, capital, chain) {
    var c = (p.category || '').toLowerCase();
    var name = p.name;
    if (c.indexOf('lend') >= 0 || c.indexOf('cdp') >= 0 || c.indexOf('collateral') >= 0) return 'Supply ' + capital + ' of USDC as collateral in ' + name + "'s largest market on " + chain + ', leave it unborrowed for the first week, then borrow under 20 percent of it so the wallet reads as a real user.';
    if (c.indexOf('dex') >= 0 || c.indexOf('yield') >= 0 || c.indexOf('leveraged farm') >= 0) return 'Provide ' + capital + ' of liquidity to ' + name + "'s deepest pool on " + chain + ' (pick the pool with the most TVL, not the highest APR), and compound or rebalance once a week.';
    if (c.indexOf('bridge') >= 0) return 'Route ' + capital + ' of USDC through ' + name + ' onto ' + chain + ', then move a smaller second hop to another chain so the volume reads as real usage.';
    if (c.indexOf('staking') >= 0 || c.indexOf('restak') >= 0) return "Stake " + capital + " of the chain's native asset through " + name + ', keep the liquid-receipt token in the same wallet, and let rewards restake.';
    if (c.indexOf('perpetual') >= 0 || c.indexOf('derivative') >= 0) return 'Deposit ' + capital + ' of USDC as margin on ' + name + ', open one small long and one small hedge on a liquid market, and hold both for at least a week.';
    if (c.indexOf('prediction') >= 0) return 'Fund ' + capital + ', take one side of ' + name + "'s most liquid market and one side of a second market, and settle both before the event.";
    if (c.indexOf('curator') >= 0 || c.indexOf('allocator') >= 0 || c.indexOf('vault') >= 0) return 'Deposit ' + capital + ' into ' + name + "'s flagship vault on " + chain + ', leave it for the full window, and rebalance only if the vault strategy changes.';
    if (c.indexOf('stable') >= 0) return 'Mint and redeem ' + capital + ' of the stable asset through ' + name + ' on ' + chain + ' once, then hold the minted position for the window.';
    if (c.indexOf('rwa') >= 0) return "Mint " + capital + " of " + name + "'s yield-bearing asset on " + chain + ', hold it across at least two payout periods, and keep the receipts.';
    if (c.indexOf('insurance') >= 0) return 'Buy cover worth ' + capital + ' from ' + name + ' on ' + chain + ', hold the policy for a full coverage period, then renew once.';
    if (c.indexOf('launchpad') >= 0 || c.indexOf(' ido') >= 0) return 'Participate in ' + capital + ' of ' + name + ' sales or pools on ' + chain + ' at least twice, sized inside each round cap.';
    return 'Deposit ' + capital + ' of USDC into ' + name + ' main product on ' + chain + ', interact once more a few days later, and keep the position open.';
  }
  function stepText(step) {
    var s = step.text + ' Cost: ' + step.cost + '. Time: ' + step.time + '.';
    if (s.length > 600) s = s.slice(0, 596) + '...';
    if (s.length < 20) s = s + " Hold the position and check the protocol's own page.";
    return s;
  }
  function farmSteps(p) {
    var chain = chainOf(p);
    var capital = capitalFor(p);
    var hold = holdDaysFor(p.age_days);
    var gas = gasFor(p.chains);
    var secondChain = (p.chains || []).filter(function (c) { return c !== chain; })[0];
    var steps = [
      { text: 'Use a fresh wallet that holds only the funds you plan to farm here, and keep its seed phrase offline.', cost: gas + ' for the first transaction', time: '10 minutes to set up' },
      { text: actionFor(p, capital, chain), cost: capital + ' of capital plus ' + gas, time: '20 minutes to set up' },
      { text: 'Come back once a week and make one more qualifying action on ' + chain + ': a top-up, a small swap inside ' + p.name + ', a vote, or a re-deposit after a withdrawal. Weekly touches are what separate a user from a one-off depositor.', cost: gas + ' a week', time: '10 minutes a week' }
    ];
    if (secondChain !== undefined) {
      steps.push({ text: p.name + ' also runs on ' + secondChain + ': if you hold funds there, repeat one action through its ' + secondChain + ' deployment, so your activity is visible on more than one of its markets.', cost: '$50-$250 on the second chain', time: '15 minutes' });
    }
    steps.push({ text: 'Hold the position for at least ' + hold + ' days: points programs typically snapshot more than once, and a position that only lived for one snapshot rarely qualifies. ' + ((p.chains || []).length > 1 ? 'Keep at least one position on every chain you touched.' : 'Do not move the position between wallets in the window.'), cost: 'the capital stays in the position' + (p.age_days === null || p.age_days === undefined ? '' : p.age_days < 90 ? ', and the window is long because the protocol is young' : ''), time: hold + ' days' });
    steps.push({ text: 'Keep a farm log (wallet, dates, sizes, transaction links) while the position is live, and unwind no earlier than a week after any claim window opens. Claim only from ' + p.name + ' own site or X account, never from a link that asks for your seed phrase or an upfront payment.', cost: 'nothing to log; claims are free, and anyone asking you to pay to claim is not the protocol', time: '10 minutes, then 20 minutes to unwind' });
    return steps.map(stepText);
  }

  function fmtX(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return String(Math.round(n * 1000) / 1000);
  }
  function readHash() {
    var hash = window.location.hash.replace(/^#/, '');
    if (!hash) return;
    var params = new URLSearchParams(hash);
    if (params.get('q')) state.q = params.get('q');
    if (params.get('p')) state.selected = params.get('p');
    if (params.get('category')) state.category = params.get('category');
    if (params.get('chain')) state.chain = params.get('chain');
    if (params.get('watch') === '1') state.watchOnly = true;
  }
  function writeHash() {
    var params = new URLSearchParams();
    if (state.q) params.set('q', state.q);
    if (state.category !== 'all') params.set('category', state.category);
    if (state.chain && state.chain !== 'all') params.set('chain', state.chain);
    if (state.watchOnly) params.set('watch', '1');
    if (state.selected) params.set('p', state.selected);
    var next = params.toString();
    if (next) window.history.replaceState(null, '', '#' + next);
    else window.history.replaceState(null, '', window.location.pathname + window.location.search);
  }

  function rows() {
    var q = state.q.trim().toLowerCase();
    return DATA.rows.filter(function (r) {
      if (state.category !== 'all' && r.category !== state.category) return false;
      var chainF = state.chain || 'all';
      if (chainF !== 'all' && !(r.chains || []).some(function (c) { return c.toLowerCase() === chainF.toLowerCase(); })) return false;
      if (state.watchOnly && !r.on_watchlist) return false;
      if (!q) return true;
      var hay = [r.name, r.slug, r.category, (r.chains || []).join(' ')].join(' ').toLowerCase();
      return hay.indexOf(q) >= 0;
    });
  }
  function sortedRows(list) {
    var key = state.sort;
    return list.slice().sort(function (a, b) {
      var av, bv;
      if (key === 'name') { av = a.name.toLowerCase(); bv = b.name.toLowerCase(); }
      else if (key === 'tvl') { av = a.tvl_usd; bv = b.tvl_usd; }
      else if (key === 'growth') { av = a.change_7d === null ? -Infinity : a.change_7d; bv = b.change_7d === null ? -Infinity : b.change_7d; }
      else if (key === 'age') { av = a.age_days === null ? Infinity : a.age_days; bv = b.age_days === null ? Infinity : b.age_days; }
      else { av = a.implied_value_usd; bv = b.implied_value_usd; }
      if (av < bv) return -state.dir;
      if (av > bv) return state.dir;
      return a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0;
    });
  }

  function header() {
    return el('header', { class: 'top' },
      el('div', { class: 'brand' }, el('span', { class: 'mark' }), el('span', { class: 'brand-name', text: 'Token Radar' })),
      el('div', { class: 'top-meta' },
        el('span', { text: 'Snapshot ' + DATA.as_of }),
        el('span', { text: 'DefiLlama protocol index' }),
        el('span', { text: DATA.model_version + ' model' })
      )
    );
  }

  function lede() {
    return el('section', { class: 'lede' },
      el('div', null,
        el('h1', { text: DATA.watchlist_size + ' watchlist protocols, ranked by implied value' }),
        el('p', { text: 'The watchlist is the floor: every protocol with at least $' + Math.round(DATA.floor_usd / 1e6) + 'M of TVL and no token on record. The early radar adds ' + DATA.early_size + ' pre-token protocols below that floor. Implied value is a model, not a promise.' })
      ),
      el('div', { class: 'facts' },
        el('div', { class: 'fact' }, el('span', { text: 'Watchlist covered' }), el('b', { text: DATA.watchlist_size + ' / ' + DATA.watchlist_size })),
        el('div', { class: 'fact' }, el('span', { text: 'Pre-token rows scored' }), el('b', { text: String(DATA.board_size) })),
        el('div', { class: 'fact' }, el('span', { text: 'Early rows below the floor' }), el('b', { text: String(DATA.early_size) })),
        el('div', { class: 'fact' }, el('span', { text: 'Live-token protocols set aside' }), el('b', { text: String(DATA.live_size) }))
      )
    );
  }

  function controls() {
    var categories = Array.from(new Set(DATA.rows.map(function (r) { return r.category || 'Other'; }))).sort();
    var search = el('input', { type: 'search', id: 'q', placeholder: 'Search name, category or chain', value: state.q, 'aria-label': 'Search the board' });
    search.addEventListener('input', function () { state.q = search.value; writeHash(); render(); });
    var select = el('select', { id: 'category', 'aria-label': 'Filter by category' },
      el('option', { value: 'all', text: 'All categories' }),
      categories.map(function (c) { return el('option', { value: c, text: c, selected: c === state.category ? 'selected' : null }); })
    );
    select.addEventListener('change', function () { state.category = select.value; writeHash(); render(); });
    var chainNames = Object.keys(DATA.rows.reduce(function (acc, r) { (r.chains || []).forEach(function (c) { acc[c] = true; }); return acc; }, {})).sort();
    var chainSel = el('select', { id: 'chain', 'aria-label': 'Filter by chain' },
      el('option', { value: 'all', text: 'All chains' }),
      chainNames.map(function (c) { return el('option', { value: c, text: c, selected: c === state.chain ? 'selected' : null }); })
    );
    chainSel.addEventListener('change', function () { state.chain = chainSel.value; writeHash(); render(); });
    var watchChk = el('input', { type: 'checkbox', id: 'watch' });
    watchChk.checked = state.watchOnly;
    watchChk.addEventListener('change', function () { state.watchOnly = watchChk.checked; render(); });
    var pre = el('button', { type: 'button', 'aria-pressed': state.tab === 'pre-token' ? 'true' : 'false', text: 'Pre-token', onclick: function () { state.tab = 'pre-token'; render(); } });
    var live = el('button', { type: 'button', 'aria-pressed': state.tab === 'live' ? 'true' : 'false', text: 'Live token', onclick: function () { state.tab = 'live'; render(); } });
    return el('div', { class: 'controls' },
      el('div', { class: 'field' }, el('label', { for: 'q', text: 'Search' }), search),
      el('div', { class: 'field' }, el('label', { for: 'category', text: 'Category' }), select),
      el('div', { class: 'field' }, el('label', { for: 'chain', text: 'Chain' }), chainSel),
      el('div', { class: 'field check-field' }, watchChk, el('label', { for: 'watch', class: 'sub', text: 'Watchlist only' })),
      el('div', { class: 'field' }, el('span', { class: 'sub', text: 'Token status' }), el('div', { class: 'tabs' }, pre, live)),
      el('span', { class: 'count', text: state.tab === 'pre-token' ? rows().length + ' rows shown' : DATA.live.length + ' live-token protocols' })
    );
  }

  function sortHeader(key, label) {
    return el('th', { scope: 'col' },
      el('button', { type: 'button', onclick: function () { if (state.sort === key) state.dir = -state.dir; else { state.sort = key; state.dir = -1; } render(); } },
        label,
        state.sort === key ? el('span', { 'aria-hidden': 'true', text: state.dir < 0 ? ' v' : ' ^' }) : null
      )
    );
  }

  function boardTable() {
    var list = sortedRows(rows());
    if (list.length === 0) {
      return el('div', { class: 'panel' }, el('div', { class: 'empty' },
        el('h2', { text: 'No protocol matches that filter' }),
        el('p', { text: 'Clear the search or pick another category to see the board again.' }),
        el('button', { class: 'button primary', type: 'button', text: 'Clear filters', onclick: function () { state.q = ''; state.category = 'all'; writeHash(); render(); } })
      ));
    }
    var max = list[0].implied_value_usd || 1;
    var tbody = el('tbody');
    list.forEach(function (r) {
      var growth = r.change_7d === null ? 'n/a' : fmtPct(r.change_7d);
      var growthClass = r.change_7d === null ? '' : r.change_7d >= 0 ? 'pos' : 'neg';
      var tr = el('tr', {
        'data-selected': state.selected === r.slug ? 'true' : 'false',
        tabindex: '0',
        onclick: function () { openDetail(r.slug); },
        onkeydown: function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDetail(r.slug); } }
      },
        el('td', { class: 'num', text: String(r.rank) }),
        el('td', null, el('div', { class: 'name' },
          el('b', { text: r.name }),
          el('span', { class: 'sub', text: (r.category || 'Other') + ' on ' + (r.chains && r.chains.length ? r.chains.slice(0, 2).join(', ') : 'an unnamed chain') }),
          r.on_watchlist ? el('span', { class: 'watch-chip', text: 'watchlist' }) : null
        )),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num ' + growthClass, text: growth }),
        el('td', { class: 'num', text: fmtAge(r.age_days) }),
        el('td', null, el('div', { class: 'implied' },
          el('div', { class: 'bar', 'aria-hidden': 'true' }, el('i', { style: 'width:' + Math.max(3, Math.round((r.implied_value_usd / max) * 100)) + '%' })),
          el('span', { class: 'num', text: fmtUsd(r.implied_value_usd) })
        )),
        el('td', null, el('span', { class: 'status', text: 'no token' }))
      );
      tbody.appendChild(tr);
    });
    return el('div', { class: 'panel' },
      el('div', { class: 'table-wrap' },
        el('table', null,
          el('caption', { class: 'sub', text: 'Pre-token protocols, strongest implied value first. Select a row for its model and farm plan.' }),
          el('thead', null, el('tr', null,
            sortHeader('implied', 'Rank'),
            sortHeader('name', 'Protocol'),
            sortHeader('tvl', 'TVL'),
            sortHeader('growth', '7d'),
            sortHeader('age', 'Age'),
            sortHeader('implied', 'Implied value'),
            el('th', { scope: 'col', text: 'Token' })
          )),
          tbody
        )
      )
    );
  }

  function liveTable() {
    var tbody = el('tbody');
    DATA.live.forEach(function (r) {
      tbody.appendChild(el('tr', null,
        el('td', { class: 'num', text: 'live' }),
        el('td', null, el('div', { class: 'name' }, el('b', { text: r.name }), el('span', { class: 'sub', text: (r.category || 'Other') + ' on ' + (r.chains && r.chains.length ? r.chains.slice(0, 2).join(', ') : 'an unnamed chain') }))),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num ' + (r.change_7d !== null && r.change_7d >= 0 ? 'pos' : 'neg'), text: fmtPct(r.change_7d) }),
        el('td', { class: 'num', text: fmtUsd(r.mcap_usd) }),
        el('td', null, el('span', { class: 'status', text: 'already trades' }))
      ));
    });
    return el('div', { class: 'panel' },
      el('div', { class: 'table-wrap' },
        el('table', null,
          el('caption', { class: 'sub', text: 'Token live: these protocols already trade, so their market cap is a fact, not a model. They are set aside from the pre-token ranking.' }),
          el('thead', null, el('tr', null, el('th', { scope: 'col', text: 'Status' }), el('th', { scope: 'col', text: 'Protocol' }), el('th', { scope: 'col', text: 'TVL' }), el('th', { scope: 'col', text: '7d' }), el('th', { scope: 'col', text: 'Market cap' }), el('th', { scope: 'col', text: 'Token' }))),
          tbody
        )
      )
    );
  }

  function modelPanel() {
    var m = DATA.model;
    return el('section', { class: 'panel model' },
      el('h2', { text: 'How implied value is computed' }),
      el('p', { class: 'sub', text: 'Every row is scored by one function of the snapshot figures. No protocol name is special-cased, and no row is hand-picked.' }),
      el('div', { class: 'formula' },
        'implied = round( tvl_usd x min(' + m.size_mult_max + ', max(' + m.size_mult_min + ', (' + Math.round(m.ref_tvl / 1e6) + 'M / tvl_usd)^' + m.size_power + ')) x (1 + clamp(change_7d, ' + m.growth_floor + ', ' + m.growth_cap + ') / 100 x ' + m.growth_weight + ') x ageMult' + (m.floor_bonus === 1 ? '' : ' x ' + m.floor_bonus + ' (watchlist)') + ' )'
      ),
      el('p', { class: 'sub', text: 'ageMult is the airdrop-window curve: 0.50 under 30 days listed, 0.75 under 90, 1.20 from 90 to 540 days (the window points programs usually snapshot), 0.95 up to three years, 0.70 past it, and ' + m.age_unknown + ' when DefiLlama lists no date. The size multiple decays with TVL: a smaller protocol carries more airdrop upside per dollar. TVL, growth and age come only from the snapshot; no name is special-cased.' })
    );
  }

  var dialog = el('dialog', { class: 'detail', id: 'detail', 'aria-labelledby': 'detail-title' });
  dialog.addEventListener('close', function () { state.selected = null; writeHash(); });

  function openDetail(slug) {
    var row = DATA.rows.filter(function (r) { return r.slug === slug; })[0];
    if (!row) return;
    state.selected = slug;
    writeHash();
    dialog.textContent = '';
    var steps = farmSteps(row);
    dialog.appendChild(el('div', { class: 'detail-head' },
      el('div', null,
        el('span', { class: 'brand-name', text: 'Rank ' + row.rank + ' of ' + DATA.board_size }),
        el('h2', { id: 'detail-title', text: row.name }),
        el('p', { class: 'sub', text: (row.category || 'Other') + ' on ' + (row.chains && row.chains.length ? row.chains.join(', ') : 'an unnamed chain') })
      ),
      el('button', { class: 'close', type: 'button', 'aria-label': 'Close details', text: 'Close', onclick: function () { dialog.close(); } })
    ));
    dialog.appendChild(el('section', { class: 'detail-section' },
      el('h3', { text: 'Implied value' }),
      el('div', { class: 'equation' },
        el('div', null, el('span', { text: 'TVL' }), el('b', { class: 'num', text: fmtUsd(row.tvl_usd) })),
        el('div', null, el('span', { text: 'Seven-day growth' }), el('b', { class: 'num', text: fmtPct(row.change_7d) })),
        el('div', null, el('span', { text: 'Age with no token' }), el('b', { class: 'num', text: fmtAge(row.age_days) })),
        el('div', null, el('span', { text: 'Growth multiplier' }), el('b', { class: 'num', text: fmtX(row.growth_multiplier) })),
        el('div', null, el('span', { text: 'Size multiple' }), el('b', { class: 'num', text: fmtX(row.size_mult) })),
        el('div', null, el('span', { text: 'Age x floor multiplier' }), el('b', { class: 'num', text: fmtX(row.age_multiplier) })),
        el('div', null, el('span', { text: 'Implied value' }), el('b', { class: 'num', text: fmtUsd(row.implied_value_usd) }))
      ),
      el('p', { class: 'sub', text: 'Model ' + DATA.model_version + ': the same function scores every protocol. The page recomputes this row as ' + fmtUsd(impliedOf(row, DATA.model, DATA.floor_usd)) + (impliedOf(row, DATA.model, DATA.floor_usd) === row.implied_value_usd ? ', the same number board.json carries.' : ', which differs from the board: the data would be stale.') + ' This is an estimate, not a price.' })
    ));
    dialog.appendChild(el('section', { class: 'detail-section' },
      el('h3', { text: 'Farm plan' }),
      el('ol', { class: 'steps' }, steps.map(function (s) {
        var at = s.indexOf(' Cost: ');
        var action = at >= 0 ? s.slice(0, at) : s;
        var tail = at >= 0 ? s.slice(at + 1) : '';
        return el('li', null, el('b', { text: action }), el('span', { class: 'cost', text: tail }));
      })),
      (function () {
        var note = el('span', { class: 'cost', text: '', 'aria-live': 'polite' });
        var copy = el('button', { class: 'close', type: 'button', text: 'Copy plan', onclick: function () {
          var plan = row.name + ' (rank ' + row.rank + ') farm plan:' + NEWLINE + steps.map(function (s) { return '- ' + s; }).join(NEWLINE);
          function done(ok) { note.textContent = ok ? 'Plan copied to the clipboard.' : 'Copy failed: select the text and copy it by hand.'; }
          if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(plan).then(function () { done(true); }, function () { done(false); });
          else done(false);
        } });
        return el('div', { class: 'copyrow' }, copy, note);
      })()
    ));
    if (typeof dialog.showModal === 'function') {
      if (!dialog.open) dialog.showModal();
    } else {
      dialog.setAttribute('open', '');
    }
  }

  function footer() {
    return el('footer', { class: 'site-foot' },
      el('span', { text: 'Snapshot ' + DATA.as_of + ' from ' + DATA.source.split('?')[0] + ' · floor $' + Math.round(DATA.floor_usd / 1e6) + 'M · model ' + DATA.model_version }),
      el('span', { text: 'Implied value is a model claim, never a price or a promise that a token will exist.' })
    );
  }
  function render() {
    app.textContent = '';
    var shell = el('div', { class: 'shell' });
    shell.appendChild(header());
    shell.appendChild(lede());
    shell.appendChild(controls());
    shell.appendChild(state.tab === 'pre-token' ? boardTable() : liveTable());
    if (state.tab === 'pre-token') shell.appendChild(modelPanel());
    shell.appendChild(footer());
    app.appendChild(shell);
    app.setAttribute('aria-busy', 'false');
    if (!dialog.isConnected) app.appendChild(dialog);
    if (state.selected) openDetail(state.selected);
  }

  // Keyboard navigation: arrow keys walk the visible board, Enter opens the row the pointer sits on.
  var pointer = -1;
  function visibleRowSlugs() {
    return Array.prototype.map.call(document.querySelectorAll('#board tbody tr'), function (tr) {
      return { tr: tr, slug: tr.getAttribute('data-selected') !== null ? tr.getAttribute('data-slug') : tr.getAttribute('data-slug') };
    });
  }
  readHash();
  render();
  window.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && dialog.open) { dialog.close(); return; }
    if (dialog.open || state.tab !== 'pre-token') return;
    var tag = (document.activeElement && document.activeElement.tagName) || '';
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
    var trs = document.querySelectorAll('tbody tr');
    if (!trs.length) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      pointer = e.key === 'ArrowDown' ? Math.min(trs.length - 1, pointer + 1) : Math.max(0, pointer <= 0 ? 0 : pointer - 1);
      Array.prototype.forEach.call(trs, function (tr, i) { tr.setAttribute('data-hover', i === pointer ? 'true' : 'false'); });
      var target = trs[pointer];
      if (target && target.getBoundingClientRect().bottom > window.innerHeight - 8) target.scrollIntoView({ block: 'end' });
      if (target && target.getBoundingClientRect().top < 8) target.scrollIntoView({ block: 'start' });
    } else if (e.key === 'Enter' && pointer >= 0 && trs[pointer]) {
      e.preventDefault();
      trs[pointer].click();
    }
  });
})();
