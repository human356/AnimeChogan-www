/* انیمه چوگان — بازی آنلاین ۲/۳/۴ نفره
   بیوابسته به چوگان.js: فقط از C.el، C.icon، C.t و C.store استفاده میکند.
   آدرس سرویس از meta[name="chogan-online-api"] یا window.CHOGAN_ONLINE_API خوانده میشود. */
(function (global) {
  'use strict';

  var C = null;
  var hooks = {};
  var games = [];
  var overlay = null;
  var body = null;
  var autoTimer = null;
  var matchTimer = null;
  var inviteTimer = null;
  var currentMatch = null;
  var selectedGroup = '';
  var autoState = { gameId: '', count: 2, queueId: '', token: '' };
  var autoStatusNode = null;
  var inviteState = { gameId: '', count: 2, target: 5, id: '', token: '', accepted: [], youAccepted: false };

  function metaApi() {
    try {
      var m = document.querySelector('meta[name="chogan-online-api"]');
      return m && m.getAttribute('content');
    } catch (e) { return ''; }
  }
  function apiBase() {
    var saved = '';
    try { saved = global.localStorage.getItem('chogan.online.api') || ''; } catch (e) { saved = ''; }
    return global.CHOGAN_ONLINE_API || saved || metaApi() || '';
  }
  function tgWebApp() {
    return global.Telegram && global.Telegram.WebApp ? global.Telegram.WebApp : null;
  }
  function initData() {
    var w = tgWebApp();
    if (w && w.initData) return w.initData;
    // تلگرام initData امضاشده را در hash (#tgWebAppData=...) می‌گذارد، نه در query
    try {
      var src = (global.location && (location.hash.replace(/^#/, '') + '&' + location.search.replace(/^\?/, ''))) || '';
      return new URLSearchParams(src).get('tgWebAppData') || '';
    } catch (e) { return ''; }
  }
  function startParam() {
    var w = tgWebApp();
    try {
      if (w && w.initDataUnsafe && w.initDataUnsafe.start_param) return w.initDataUnsafe.start_param;
      var src = (global.location && (location.hash.replace(/^#/, '') + '&' + location.search.replace(/^\?/, ''))) || '';
      var p = new URLSearchParams(src);
      return p.get('tgWebAppStartParam') || p.get('startapp') || '';
    } catch (e) { return ''; }
  }
  function tgUser() {
    var raw = '';
    try {
      var p = new URLSearchParams(initData());
      raw = p.get('user') || '';
    } catch (e) { raw = ''; }
    if (!raw) return null;
    try { return JSON.parse(raw) || null; } catch (e2) { return null; }
  }
  function clientId() {
    var id = C && C.state && C.state.profile ? C.state.profile.uid : '';
    if (!id) {
      try { id = global.localStorage.getItem('chogan.online.client') || ''; } catch (e) { id = ''; }
      if (!id) {
        id = 'web-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 9);
        try { global.localStorage.setItem('chogan.online.client', id); } catch (e2) { /* private mode */ }
      }
    }
    return id;
  }
  function headers(extra) {
    var h = { 'Content-Type': 'application/json' };
    var init = initData();
    if (init) h['X-Telegram-Init-Data'] = init;
    h['X-Client-Id'] = clientId();
    if (extra) for (var k in extra) h[k] = extra[k];
    return h;
  }
  function request(path, options) {
    var base = apiBase();
    if (!base) return Promise.reject(new Error('no-api'));
    options = options || {};
    return fetch(base.replace(/\/$/, '') + path, {
      method: options.method || 'GET',
      headers: headers(options.headers),
      body: options.body ? JSON.stringify(options.body) : undefined,
      cache: 'no-store'
    }).then(function (r) {
      return r.text().then(function (text) {
        var data = null;
        try { data = text ? JSON.parse(text) : null; } catch (e) { data = null; }
        if (!r.ok) throw new Error((data && data.error) || ('http-' + r.status));
        return data;
      });
    });
  }
  function t(key, vars) { return C ? C.t(key, vars) : key; }
  /* علت واقعی را کنار پیام عمومی نشان می‌دهد تا بشود فهمید مشکل از کجاست:
     network = سرور پایین است / آدرس غلط است / CORS یا HTTPS؛ بقیه کدِ خطای خودِ سرور است. */
  function errCode(e) {
    var m = e && e.message ? String(e.message) : '';
    if (!m || m === 'Failed to fetch' || m === 'Load failed' || m === 'NetworkError when attempting to fetch resource.' || e instanceof TypeError) return 'network';
    return m;
  }
  function showError(e) {
    var code = errCode(e);
    try { console.warn('[online]', e); } catch (x) {}
    if (C && C.ui && C.ui.toast) C.ui.toast({ icon: 'close', title: t('onlineError') + ' (' + code + ')' });
  }
  function tap() { if (C && C.feedback) C.feedback('tap'); }

  function gameName(g) {
    if (!g) return '';
    var lang = (C && C.state && C.state.settings) ? C.state.settings.lang : 'en';
    if (g.name && typeof g.name === 'object') return g.name[lang] || g.name.en || g.id;
    return g.name || g.id;
  }
  function gameMax(id) {
    for (var i = 0; i < games.length; i++) if (games[i].id === id) return Math.min(4, games[i].people || 2);
    return 4;
  }
  function gameOptions(value, onChange) {
    var sel = C.el('select', { class: 'ch-field', 'aria-label': t('onlineGame') });
    var list = games.length ? games : [{ id: 'chess', name: { en: 'Chess' } }];
    list.forEach(function (g) {
      sel.appendChild(C.el('option', { value: g.id, text: gameName(g) }));
    });
    sel.value = value || list[0].id;
    sel.addEventListener('change', function () { onChange(sel.value); });
    return sel;
  }
  function countOptions(value, onChange, max) {
    var wrap = C.el('div', { class: 'ch-seg ch-online__counts' });
    [2, 3, 4].filter(function (n) { return n <= (max || 4); }).forEach(function (n) {
      var b = C.el('button', {
        class: 'ch-btn ch-btn--sm ' + (n === value ? 'ch-btn--primary' : 'ch-btn--soft'),
        type: 'button', text: String(n), onclick: function () { tap(); onChange(n); }
      });
      wrap.appendChild(b);
    });
    return wrap;
  }
  function targetOptions(value, onChange) {
    var sel = C.el('select', { class: 'ch-field', 'aria-label': t('onlineTarget') });
    [3, 5, 10, 15].forEach(function (n) {
      sel.appendChild(C.el('option', { value: String(n), text: String(n) }));
    });
    sel.value = String(value || 5);
    sel.addEventListener('change', function () { onChange(parseInt(sel.value, 10) || 5); });
    return sel;
  }
  function charId() { return (C && C.state && C.state.settings) ? C.state.settings.mascot : ''; }
  function myName() {
    var u = tgUser();
    return (C && C.state && C.state.profile && C.state.profile.name) ||
      (u && (u.first_name || u.username)) || t('you') || '';
  }

  /* ------------------------------------------------------------ overlay */
  function ensureOverlay() {
    if (overlay && body) return;
    overlay = C.el('div', { class: 'ch-online', role: 'dialog', 'aria-modal': 'true', tabindex: '-1' });
    var head = C.el('div', { class: 'ch-online__head' }, [
      C.el('h2', { text: t('online') }),
      C.el('button', {
        class: 'ch-iconbtn ch-iconbtn--plain', type: 'button', 'aria-label': t('close'),
        onclick: close
      }, [C.icon('close', 20)])
    ]);
    body = C.el('div', { class: 'ch-online__body' });
    overlay.appendChild(head);
    overlay.appendChild(body);
    document.body.appendChild(overlay);
    overlay.focus();
  }
  function open() {
    if (!C) return;
    stopBackground();
    ensureOverlay();
    renderMain();
  }
  function stopInvite() {
    if (inviteTimer) clearTimeout(inviteTimer);
    inviteTimer = null;
    inviteState.id = '';
    inviteState.token = '';
    inviteState.accepted = [];
    inviteState.youAccepted = false;
  }
  function stopBackground() {
    if (autoState.queueId) {
      request('/api/auto/leave', { method: 'POST', body: {} }).catch(function () {});
      autoState.queueId = '';
    }
    closeSocket();
    if (autoTimer) clearTimeout(autoTimer);
    if (matchTimer) clearInterval(matchTimer);
    stopInvite();
    autoTimer = matchTimer = null;
    autoStatusNode = null;
    currentMatch = null;
  }
  function close() {
    stopBackground();
    if (overlay && overlay.parentNode) overlay.parentNode.removeChild(overlay);
    overlay = body = null;
  }
  function setBody(node) {
    if (!body) return;
    body.innerHTML = '';
    body.appendChild(node);
    body.scrollTop = 0;
  }
  function card(kids) { return C.el('div', { class: 'ch-card ch-online__card' }, kids); }
  function title(text, sub) {
    return C.el('div', { class: 'ch-online__title' }, [
      C.el('div', { class: 'ch-bold', text: text }),
      sub ? C.el('div', { class: 'ch-xs ch-faint', text: sub }) : null
    ]);
  }

  function renderMain() {
    stopBackground();
    var wrap = C.el('div', { class: 'ch-online__main' }, [
      C.el('p', { class: 'ch-sm ch-dim', text: t('onlineSub') }),
      C.el('button', {
        class: 'ch-card ch-tap ch-online__mode', type: 'button',
        onclick: function () { tap(); renderAuto(); }
      }, [
        title(t('onlineAuto'), t('onlineAutoSub')),
        C.icon(C.isRtl() ? 'back' : 'forward', 22)
      ]),
      C.el('button', {
        class: 'ch-card ch-tap ch-online__mode', type: 'button',
        onclick: function () { tap(); renderGroups(); }
      }, [
        title(t('onlineGroup'), t('onlineGroupSub')),
        C.icon(C.isRtl() ? 'back' : 'forward', 22)
      ]),
      C.el('p', { class: 'ch-xs ch-faint ch-center', text: t('onlinePoints') })
    ]);
    setBody(wrap);
  }

  /* ------------------------------------------------------------ auto */
  function renderAuto() {
    if (!autoState.gameId) autoState.gameId = (games[0] && games[0].id) || 'chess';
    var status = C.el('div', { class: 'ch-xs ch-faint' });
    autoStatusNode = status;
    var countLabel = C.el('div', { class: 'ch-xs ch-faint', text: t('onlinePlayers') + ': ' + autoState.count });
    if (autoState.count > gameMax(autoState.gameId)) autoState.count = gameMax(autoState.gameId);
    var counts = countOptions(autoState.count, function (n) {
      autoState.count = n;
      countLabel.textContent = t('onlinePlayers') + ': ' + n;
      Array.prototype.forEach.call(counts.children, function (b) {
        b.className = 'ch-btn ch-btn--sm ' + (parseInt(b.textContent, 10) === n ? 'ch-btn--primary' : 'ch-btn--soft');
      });
    }, gameMax(autoState.gameId));
    var go = C.el('button', {
      class: 'ch-btn ch-btn--primary', type: 'button', text: t('onlineFind'),
      onclick: function () {
        tap();
        go.disabled = true;
        status.textContent = t('onlineWaiting');
        request('/api/auto/join', {
          method: 'POST',
          body: { gameId: autoState.gameId, count: autoState.count, name: myName(), character: charId() }
        }).then(function (d) {
          go.disabled = false;
          if (d.status === 'matched') { openMatch(d.matchId, d.token); return; }
          autoState.queueId = d.queueId || '';
          autoState.token = d.token || '';
          status.textContent = t('onlineWaiting') + ' (' + (d.queueSize || 1) + '/' + autoState.count + ')';
          pollAuto();
        }).catch(function (e) { go.disabled = false; showError(e); });
      }
    });
    var wrap = card([
      title(t('onlineAuto')),
      C.el('div', { class: 'ch-col' }, [
        C.el('div', { class: 'ch-xs ch-faint', text: t('onlineGame') }),
        gameOptions(autoState.gameId, function (v) { autoState.gameId = v; renderAuto(); }),
        countLabel,
        counts,
        go,
        status,
        C.el('button', { class: 'ch-btn ch-btn--ghost', type: 'button', text: t('onlineBack'), onclick: renderMain })
      ])
    ]);
    setBody(wrap);
  }
  function pollAuto() {
    if (autoTimer) clearTimeout(autoTimer);
    if (!autoState.queueId) return;
    autoTimer = setTimeout(function () {
      request('/api/auto/status?queueId=' + encodeURIComponent(autoState.queueId)).then(function (d) {
        if (d.status === 'matched') {
          autoState.queueId = '';
          openMatch(d.matchId, d.token || autoState.token);
          return;
        }
        if (autoStatusNode) autoStatusNode.textContent = t('onlineWaiting') + ' (' + (d.queueSize || 1) + '/' + autoState.count + ')';
        pollAuto();
      }).catch(function () {
        pollAuto();
      });
    }, 2000);
  }

  /* ------------------------------------------------------------ groups */
  function renderGroups() {
    if (!tgUser()) {
      setBody(card([
        title(t('onlineGroup')),
        C.el('p', { class: 'ch-sm ch-dim', text: t('onlineNeedTelegram') }),
        C.el('p', { class: 'ch-xs ch-faint', text: t('onlineAddGroupHint') }),
        C.el('button', { class: 'ch-btn ch-btn--soft', type: 'button', text: t('onlineBack'), onclick: renderMain })
      ]));
      return;
    }
    var list = C.el('div', { class: 'ch-online__groups' }, [C.el('div', { class: 'ch-xs ch-faint', text: '…' })]);
    setBody(card([
      title(t('onlineGroups'), t('onlineAddGroupHint')),
      list,
      C.el('button', { class: 'ch-btn ch-btn--ghost', type: 'button', text: t('onlineBack'), onclick: renderMain })
    ]));
    request('/api/groups').then(function (d) {
      list.innerHTML = '';
      var groups = d.groups || [];
      if (!groups.length) {
        list.appendChild(C.el('p', { class: 'ch-xs ch-faint', text: t('onlineNoGroups') }));
        return;
      }
      groups.forEach(function (g) {
        var row = C.el('div', { class: 'ch-online__group' + (selectedGroup === g.id ? ' is-on' : '') }, [
          C.el('div', { class: 'ch-grow' }, [
            C.el('div', { class: 'ch-bold', text: g.title || g.id }),
            C.el('div', { class: 'ch-xs ch-faint', text: g.id })
          ]),
          C.el('button', {
            class: 'ch-btn ch-btn--soft ch-btn--sm', type: 'button', text: t('onlineUse'),
            onclick: function () { selectedGroup = g.id; renderInvite(g); }
          }),
          C.el('button', {
            class: 'ch-btn ch-btn--ghost ch-btn--sm', type: 'button', text: t('onlineRemove'),
            onclick: function () {
              request('/api/groups/remove', { method: 'POST', body: { groupId: g.id } })
                .then(renderGroups).catch(showError);
            }
          })
        ]);
        list.appendChild(row);
      });
    }).catch(function (e) { list.innerHTML = ''; showError(e); });
  }
  function renderInvite(group) {
    stopInvite();
    if (!inviteState.gameId) inviteState.gameId = (games[0] && games[0].id) || 'chess';
    var status = C.el('div', { class: 'ch-xs ch-faint' });
    var accepted = C.el('div', { class: 'ch-online__accepted ch-xs ch-faint' });
    var response = C.el('button', { class: 'ch-btn ch-btn--soft ch-btn--sm', type: 'button', style: { display: 'none' } });
    var countLabel = C.el('div', { class: 'ch-xs ch-faint', text: t('onlinePlayers') + ': ' + inviteState.count });
    if (inviteState.count > gameMax(inviteState.gameId)) inviteState.count = gameMax(inviteState.gameId);
    var counts = countOptions(inviteState.count, function (n) {
      inviteState.count = n;
      countLabel.textContent = t('onlinePlayers') + ': ' + n;
      Array.prototype.forEach.call(counts.children, function (b) {
        b.className = 'ch-btn ch-btn--sm ' + (parseInt(b.textContent, 10) === n ? 'ch-btn--primary' : 'ch-btn--soft');
      });
    }, gameMax(inviteState.gameId));
    var send = C.el('button', {
      class: 'ch-btn ch-btn--primary', type: 'button', text: t('onlineSend'),
      onclick: function () {
        tap();
        send.disabled = true;
        request('/api/invite', {
          method: 'POST',
          body: {
            groupId: group.id, gameId: inviteState.gameId, count: inviteState.count,
            settings: { target: inviteState.target }, name: myName(), character: charId()
          }
        }).then(function (d) {
          send.disabled = false;
          inviteState.id = d.inviteId || '';
          inviteState.token = d.token || '';
          inviteState.accepted = d.invite ? d.invite.accepted || [] : [];
          inviteState.youAccepted = true;
          status.textContent = t('onlineInviteSent');
          if (C.ui && C.ui.toast) C.ui.toast({ icon: 'check', title: t('onlineInviteSent') });
          paintInvite(status, accepted, response);
          pollInvite(status, accepted, response);
        }).catch(function (e) { send.disabled = false; showError(e); });
      }
    });
    setBody(card([
      title(t('onlineChooseGroup'), group.title || group.id),
      C.el('div', { class: 'ch-col' }, [
        C.el('div', { class: 'ch-xs ch-faint', text: t('onlineGame') }),
        gameOptions(inviteState.gameId, function (v) { inviteState.gameId = v; renderInvite(group); }),
        countLabel,
        counts,
        C.el('div', { class: 'ch-xs ch-faint', text: t('onlineTarget') }),
        targetOptions(inviteState.target, function (n) { inviteState.target = n; }),
        C.el('p', { class: 'ch-xs ch-faint', text: t('onlineJoinNote') }),
        send,
        accepted,
        response,
        status,
        C.el('button', {
          class: 'ch-btn ch-btn--ghost', type: 'button', text: t('onlineBack'),
          onclick: function () { stopInvite(); renderGroups(); }
        })
      ])
    ]));
    paintInvite(status, accepted, response);
  }
  function paintInvite(status, accepted, response) {
    var names = (inviteState.accepted || []).map(function (p) { return p.name || p.id; });
    accepted.textContent = names.length ? t('onlinePlayers') + ': ' + names.join('، ') : '';
    if (!inviteState.id || !response) return;
    response.style.display = '';
    response.textContent = inviteState.youAccepted ? t('onlineCancel') : t('onlineAccept');
    response.onclick = function () {
      respondInvite(!inviteState.youAccepted, status, accepted, response);
    };
  }
  function respondInvite(accept, status, accepted, response) {
    if (!inviteState.id) return;
    tap();
    response.disabled = true;
    request('/api/invite/' + encodeURIComponent(inviteState.id) + '/respond', {
      method: 'POST', body: { token: inviteState.token, accept: !!accept }
    }).then(function (d) {
      response.disabled = false;
      inviteState.youAccepted = !!d.youAccepted;
      inviteState.accepted = (d.invite && d.invite.accepted) || [];
      paintInvite(status, accepted, response);
      if (d.status === 'filled' && d.matchId) openMatch(d.matchId, inviteState.token);
    }).catch(function (e) { response.disabled = false; showError(e); });
  }
  function pollInvite(status, accepted, response) {
    if (!inviteState.id) return;
    if (inviteTimer) clearTimeout(inviteTimer);
    inviteTimer = setTimeout(function () {
      request('/api/invite/' + encodeURIComponent(inviteState.id) + '?token=' + encodeURIComponent(inviteState.token || ''))
        .then(function (d) {
          inviteState.accepted = (d.invite && d.invite.accepted) || [];
          inviteState.youAccepted = !!d.youAccepted;
          paintInvite(status, accepted, response);
          if (d.invite && d.invite.status === 'filled') {
            stopInvite();
            openMatch(d.invite.matchId, d.token || '');
            return;
          }
          if (d.invite && (d.invite.status === 'expired' || d.invite.status === 'cancelled')) {
            status.textContent = d.invite.status === 'expired' ? t('onlineExpired') : t('onlineCancel');
            return;
          }
          pollInvite(status, accepted, response);
        }).catch(function () { pollInvite(status, accepted, response); });
    }, 2000);
  }

  /* ------------------------------------------------------------ live socket */
  var sock = null, sockOpen = false, relayHandlers = [];
  var saveTimer = null, lastSavedName = '';
  function wsUrl(matchId, token) {
    var base = apiBase();
    if (!base) return '';
    var u;
    try { u = new URL(base.replace(/\/$/, '') + '/ws', global.location.href); } catch (e) { return ''; }
    u.protocol = u.protocol === 'https:' ? 'wss:' : 'ws:';
    u.searchParams.set('match', matchId);
    var init = initData();
    if (init) u.searchParams.set('init', init); else u.searchParams.set('cid', clientId());
    if (token) u.searchParams.set('token', token);
    return u.toString();
  }
  function closeSocket() {
    sockOpen = false;
    if (sock) { try { sock.onclose = null; sock.close(); } catch (e) {} }
    sock = null;
  }
  function openSocket() {
    closeSocket();
    if (!currentMatch || !global.WebSocket) return;
    var url = wsUrl(currentMatch.id, currentMatch.token);
    if (!url) return;
    var mine = currentMatch.id;
    try { sock = new WebSocket(url); } catch (e) { sock = null; return; }
    var ws = sock;
    ws.onopen = function () { sockOpen = true; };
    ws.onmessage = function (ev) {
      var m; try { m = JSON.parse(ev.data); } catch (e) { return; }
      if (!currentMatch || currentMatch.id !== mine) return;
      if (m.t === 'state') {
        currentMatch.data = m;
        if (m.you && m.you.token) currentMatch.token = m.you.token;
        renderMatch(m);
        awardIfWinner(m);
      } else if (m.t === 'relay' || m.t === 'history') {
        relayHandlers.forEach(function (fn) { try { fn(m); } catch (e) {} });
      }
    };
    ws.onclose = function () {
      sockOpen = false;
      // اتصال قطع شد: پولینگ ادامه می‌دهد و بعد از چند ثانیه دوباره وصل می‌شویم
      if (currentMatch && currentMatch.id === mine && sock === ws) setTimeout(function () { if (currentMatch && currentMatch.id === mine && !sockOpen) openSocket(); }, 3000);
    };
    ws.onerror = function () {};
  }
  function sendLive(msg) {
    if (sock && sockOpen) { sock.send(JSON.stringify(msg)); return true; }
    return false;
  }

  /* ------------------------------------------------------------ match */
  function openMatch(id, token) {
    if (!id || !C) return;
    if (autoTimer) clearTimeout(autoTimer);
    ensureOverlay();
    currentMatch = { id: id, token: token || '' };
    refreshMatch();
    openSocket();
    if (matchTimer) clearInterval(matchTimer);
    // وقتی سوکت زنده است نیازی به پولینگ نیست؛ هر ۱۰ ثانیه فقط برای اطمینان
    var tick = 0;
    matchTimer = setInterval(function () { tick++; if (!sockOpen || tick % 5 === 0) refreshMatch(); }, 2000);
  }
  function refreshMatch() {
    if (!currentMatch) return;
    request('/api/match/' + encodeURIComponent(currentMatch.id) + '?token=' + encodeURIComponent(currentMatch.token || ''))
      .then(function (d) {
        currentMatch.data = d;
        currentMatch.token = d.you && d.you.token ? d.you.token : currentMatch.token;
        renderMatch(d);
        awardIfWinner(d);
      }).catch(function () { /* keep the last view; poll again */ });
  }
  function awardIfWinner(d) {
    var m = d.match || {};
    var you = d.you || {};
    if (m.status !== 'finished' || !m.winner || m.winner !== you.id) return;
    var key = 'chogan.online.awarded.' + m.id;
    try {
      if (global.localStorage.getItem(key)) return;
      global.localStorage.setItem(key, '1');
    } catch (e) { /* private mode: still award once per page view */ }
    if (C.coins && C.coins.add) C.coins.add(25, true);
    if (C.ui && C.ui.toast) C.ui.toast({ icon: 'coin', title: t('onlineWinner') + ' +25' });
  }
  function renderMatch(d) {
    var m = d.match || {};
    var you = d.you || {};
    var players = m.players || [];
    var live = C.el('div', { class: 'ch-row ch-wrap ch-online__meta' }, [
      C.el('span', { class: 'ch-badge', text: t('onlineGame') + ': ' + (m.gameId || '') }),
      C.el('span', { class: 'ch-badge', text: t('onlinePlayers') + ': ' + players.length + '/' + (m.count || '') }),
      C.el('span', { class: 'ch-badge ch-badge--warn', text: t('onlineTarget') + ': ' + (m.settings && m.settings.target ? m.settings.target : 5) })
    ]);
    var list = C.el('div', { class: 'ch-online__players' });
    players.forEach(function (p) {
      var isYou = p.id === you.id;
      var isWinner = m.winner && m.winner === p.id;
      list.appendChild(C.el('div', {
        class: 'ch-online__player' + (isYou ? ' is-you' : '') + (isWinner ? ' is-winner' : '')
      }, [
        C.el('div', { class: 'ch-grow' }, [
          C.el('div', { class: 'ch-bold', text: p.name || p.id }),
          isWinner ? C.el('div', { class: 'ch-xs', text: t('onlineWinner') }) : (isYou ? C.el('div', { class: 'ch-xs ch-faint', text: t('onlineYouPlay') }) : null)
        ]),
        C.el('div', { class: 'ch-online__score', text: String(p.score || 0) })
      ]));
    });
    if (m.status === 'finished') {
      list.appendChild(C.el('p', { class: 'ch-sm ch-bold ch-center', text: t('onlineFinished') }));
    } else if (d.role === 'spectator') {
      list.appendChild(C.el('p', { class: 'ch-xs ch-faint ch-center', text: t('onlineYouWatch') + ' · ' + t('onlineLive') }));
    }

    var actions = C.el('div', { class: 'ch-col' });
    if (d.role === 'player' && m.status === 'active') {
      actions.appendChild(C.el('button', {
        class: 'ch-btn ch-btn--soft', type: 'button', text: t('onlinePoint'),
        onclick: function () {
          if (sendLive({ t: 'score' })) return;
          request('/api/match/' + encodeURIComponent(m.id) + '/score', {
            method: 'POST', body: { token: currentMatch.token, delta: 1 }
          }).then(refreshMatch).catch(showError);
        }
      }));
      if (you.id === m.winner || (m.settings && m.settings.target && (you.score || 0) >= m.settings.target)) {
        actions.appendChild(C.el('button', {
          class: 'ch-btn ch-btn--primary', type: 'button', text: t('onlineWin'),
          onclick: function () {
            request('/api/match/' + encodeURIComponent(m.id) + '/win', {
              method: 'POST', body: { token: currentMatch.token, winnerId: you.id }
            }).then(function (r) { currentMatch.data = r; renderMatch(r); awardIfWinner(r); }).catch(showError);
          }
        }));
      }
    } else if (d.role === 'spectator') {
      actions.appendChild(C.el('button', {
        class: 'ch-btn ch-btn--soft', type: 'button', text: t('onlineSpectate'),
        onclick: function () { C.ui && C.ui.toast && C.ui.toast({ title: t('onlineYouWatch') }); }
      }));
    }
    actions.appendChild(C.el('button', {
      class: 'ch-btn ch-btn--ghost', type: 'button', text: t('onlineBack'), onclick: renderMain
    }));

    setBody(card([title(t('onlineMatch'), m.id ? m.id.slice(0, 12) : ''), live, list, actions]));
  }

  /* ------------------------------------------------------------ public */
  function loadCharacters() {
    if (!C || !C.characters || !C.characters.load) return Promise.resolve([]);
    return C.characters.load().then(function (list) {
      if (hooks.onCharacters) hooks.onCharacters();
      return list;
    }, function () { return []; });
  }
  function bootstrapProfile() {
    var w = tgWebApp();
    if (w) {
      try { if (w.ready) w.ready(); } catch (e) {}
      try { if (w.expand) w.expand(); } catch (e2) {}
    }
    var u = tgUser();
    if (!u) return;
    var changed = false;
    var name = [u.first_name, u.last_name].filter(Boolean).join(' ').trim().slice(0, 24);
    if (name && (!C.state.profile.name || C.state.profile.name === t('you'))) {
      C.state.profile.name = name;
      changed = true;
    }
    if (u.photo_url && !C.state.profile.photo) {
      C.state.profile.photo = u.photo_url;
      changed = true;
    }
    if (changed) C.store.set('profile', C.state.profile);
  }
  function handleStartParam() {
    var raw = startParam();
    var m = /^match[_-]([A-Za-z0-9_-]{6,})$/.exec(raw || '');
    if (!m) return;
    openMatch('match_' + m[1], '');
  }

  global.ChoganOnline = {
    init: function (core, options) {
      C = core;
      hooks = options || {};
      if (tgWebApp()) bootstrapProfile();
    },
    bootstrapProfile: bootstrapProfile,
    loadCharacters: loadCharacters,
    setGames: function (list) {
        // فقط بازی‌هایی که حداقل دو بازیکن دارند (people در games.json)
        games = (Array.isArray(list) ? list : []).filter(function (g) { return g && g.people >= 2; });
      },
    open: open,
    close: close,
    handleStartParam: handleStartParam,
    api: request,
    // برای وصل‌کردن خودِ بازی‌ها: حرکت‌ها را بفرست/بگیر (بازیکن می‌فرستد، همه از جمله تماشاگر می‌گیرند)
    sendMove: function (data) { return sendLive({ t: 'relay', data: data }); },
    onMove: function (fn) { if (typeof fn === 'function') relayHandlers.push(fn); },
    // اسم دستی را (با تأخیر کوتاه) به سرور می‌فرستد؛ سرور دیگر آن را با نام تلگرام بازنویسی نمی‌کند
    saveName: function (name) {
      name = String(name || '').trim().slice(0, 24);
      if (!name || name === lastSavedName) return Promise.resolve();
      if (saveTimer) clearTimeout(saveTimer);
      saveTimer = setTimeout(function () {
        lastSavedName = name;
        request('/api/profile', { method: 'POST', body: { name: name } }).catch(function () { lastSavedName = ''; });
      }, 800);
      return Promise.resolve();
    }
  };
})(window);
