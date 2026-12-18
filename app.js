/* おうちストック帳：読み取り画面の動き（app.js） */
(function () {
  'use strict';

  var H = window.Helpers;
  var STORE = 'ouchi-stock-settings';
  var ZXING_SRC = [
    'https://cdn.jsdelivr.net/npm/@zxing/library@0.21.3/umd/index.min.js',
    'https://unpkg.com/@zxing/library@0.21.3/umd/index.min.js'
  ];
  var MSG_UNSURE = '記録できたか確認できませんでした。\n電波が戻ったら在庫タブで数を確かめてください。';
  var MSG_OFFLINE = 'つながりませんでした。電波を確かめてください。';

  var state = { settings: null, items: [], current: null, scanning: false, reader: null, stream: null, timer: 0 };

  function $(id) { return document.getElementById(id); }
  function show(el, on) { (typeof el === 'string' ? $(el) : el).hidden = !on; }
  var isIOS = H.isIOS(navigator.userAgent, navigator.maxTouchPoints);

  /* ───────── 設定 ───────── */

  function loadSettings() {
    try { return JSON.parse(localStorage.getItem(STORE) || 'null'); } catch (e) { return null; }
  }

  function fillSettingsForm() {
    var s = state.settings || {};
    $('set-url').value = s.url || '';
    $('set-key').value = s.key || '';
    $('set-name').value = s.name || '';
    $('set-error').textContent = '';
  }

  async function saveSettings() {
    var s = { url: $('set-url').value.trim(), key: $('set-key').value.trim(), name: $('set-name').value.trim() };
    var errors = H.validateSettings(s);
    if (errors.length) { $('set-error').textContent = errors.join('\n'); return; }
    var btn = $('set-save');
    btn.disabled = true; btn.textContent = '確かめています…';
    var prev = state.settings;
    state.settings = s;
    try {
      await api('ping');
      localStorage.setItem(STORE, JSON.stringify(s));
      startApp();
    } catch (e) {
      state.settings = prev;
      $('set-error').textContent = e.network ? MSG_OFFLINE : e.message;
    } finally {
      btn.disabled = false; btn.textContent = '保存して始める';
    }
  }

  /* ───────── 台帳とのやりとり ───────── */

  async function api(action, payload) {
    var s = state.settings;
    var body = Object.assign({}, payload || {}, { action: action, key: s.key, who: s.name });
    var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, 20000);
    var res;
    try {
      // 本文は文字として送る（ブラウザの事前確認を起こさないため）
      res = await fetch(s.url, { method: 'POST', body: JSON.stringify(body), signal: ctrl ? ctrl.signal : undefined });
    } catch (e) {
      throw fail(MSG_OFFLINE, true);
    } finally {
      clearTimeout(timer);
    }
    var data;
    try { data = await res.json(); } catch (e) {
      throw fail('台帳から返事が読めませんでした。\nデプロイの「アクセスできるユーザー」が「全員」か確かめてください。', false);
    }
    if (!data || !data.ok) throw fail((data && data.error) || 'うまくいきませんでした', false);
    return data;
  }

  function fail(message, network) {
    var e = new Error(message);
    e.network = network;
    return e;
  }

  /** 記録を残す操作。電波が切れて結果がわからない時は、同じ記録IDでもう一度送れるようにする */
  async function write(action, payload) {
    var req = Object.assign({ rid: H.newId() }, payload);
    try {
      var data = await api(action, req);
      if (data.item) applyItem(data.item);
      return data;
    } catch (e) {
      if (e.network) {
        toast(MSG_UNSURE, { warn: true, label: 'もう一度送る', onAction: function () { retry(action, req); } });
      } else {
        toast(e.message, { warn: true });
      }
      return null;
    }
  }

  async function retry(action, req) {
    var data = await write(action, req);
    if (data) {
      if (data.item && state.current && data.item.code === state.current.code) renderItem(data.item);
      toast('記録しました');
    }
  }

  function applyItem(item) {
    var i = state.items.findIndex(function (x) { return x.code === item.code; });
    if (i >= 0) state.items[i] = item; else state.items.push(item);
    if (state.current && state.current.code === item.code) state.current = item;
    renderLists();
  }

  async function refreshList(quiet) {
    try {
      var data = await api('list');
      state.items = data.items || [];
      renderLists();
    } catch (e) {
      if (!quiet) toast(e.network ? MSG_OFFLINE : e.message, { warn: true });
    }
  }

  /* ───────── 読み取り ───────── */

  async function nativeDetector() {
    if (!('BarcodeDetector' in window)) return null;
    try {
      var formats = await window.BarcodeDetector.getSupportedFormats();
      var want = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'itf'].filter(function (f) { return formats.indexOf(f) >= 0; });
      if (want.indexOf('ean_13') < 0) return null;
      return new window.BarcodeDetector({ formats: want });
    } catch (e) { return null; }
  }

  function loadZXing() {
    if (window.ZXing) return Promise.resolve(window.ZXing);
    var i = 0;
    return new Promise(function (resolve, reject) {
      (function next() {
        if (i >= ZXING_SRC.length) { reject(new Error('読み取りの部品を読み込めませんでした。電波を確かめてください。')); return; }
        var sc = document.createElement('script');
        sc.src = ZXING_SRC[i++];
        sc.onload = function () { window.ZXing ? resolve(window.ZXing) : next(); };
        sc.onerror = next;
        document.head.appendChild(sc);
      })();
    });
  }

  function zxingReader(Z) {
    var hints = new Map();
    hints.set(Z.DecodeHintType.POSSIBLE_FORMATS, [
      Z.BarcodeFormat.EAN_13, Z.BarcodeFormat.EAN_8, Z.BarcodeFormat.UPC_A, Z.BarcodeFormat.UPC_E,
      Z.BarcodeFormat.CODE_128, Z.BarcodeFormat.ITF
    ]);
    return new Z.BrowserMultiFormatReader(hints, 300);
  }

  async function startScan() {
    $('scan-error').textContent = '';
    hideCards();
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      $('scan-error').textContent = 'この画面ではカメラが使えません。下の「カメラが使えない時」から写真で読み取れます。';
      return;
    }
    show('video-wrap', true); show('scan-stop-row', true); show('scan-start', false);
    state.scanning = true;
    var video = $('video');
    try {
      var detector = await nativeDetector();
      if (detector) {
        state.stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
        video.srcObject = state.stream;
        await video.play();
        var tick = async function () {
          if (!state.scanning) return;
          try {
            var found = await detector.detect(video);
            if (found && found[0] && onScanned(found[0].rawValue)) return;
          } catch (e) { /* まだ映像が準備中 */ }
          state.timer = setTimeout(tick, 250);
        };
        tick();
      } else {
        var Z = await loadZXing();
        if (!state.scanning) return;
        state.reader = zxingReader(Z);
        // 読み取りは続けて動くので待たない。カメラが開けない時だけ知らせる
        state.reader.decodeFromConstraints({ video: { facingMode: 'environment' } }, video, function (result) {
          if (result && state.scanning) onScanned(result.getText());
        }).catch(function (e) { if (state.scanning) cameraError(e); });
      }
    } catch (e) {
      cameraError(e);
    }
  }

  function cameraError(e) {
    stopScan();
    $('scan-error').textContent = (e && e.name === 'NotAllowedError')
      ? 'カメラが許可されていません。ブラウザの設定でカメラを許可してください。'
      : 'カメラを開けませんでした。' + (e && e.message ? '\n' + e.message : '');
  }

  function stopScan() {
    state.scanning = false;
    clearTimeout(state.timer);
    if (state.reader) { try { state.reader.reset(); } catch (e) {} state.reader = null; }
    if (state.stream) { state.stream.getTracks().forEach(function (t) { t.stop(); }); state.stream = null; }
    $('video').srcObject = null;
    show('video-wrap', false); show('scan-stop-row', false); show('scan-start', true);
  }

  /** 読めた番号を受け取る。受け付けたら true */
  function onScanned(text) {
    if (!H.acceptScan(text)) return false;
    stopScan();
    if (navigator.vibrate) navigator.vibrate(60);
    lookup(H.canonicalCode(text));
    return true;
  }

  async function scanPhoto(file) {
    if (!file) return;
    $('scan-error').textContent = '';
    hideCards();
    var text = null;
    try {
      var detector = await nativeDetector();
      if (detector && window.createImageBitmap) {
        var found = await detector.detect(await createImageBitmap(file));
        if (found && found[0]) text = found[0].rawValue;
      } else {
        var Z = await loadZXing();
        var url = URL.createObjectURL(file);
        try { text = (await zxingReader(Z).decodeFromImageUrl(url)).getText(); } finally { URL.revokeObjectURL(url); }
      }
    } catch (e) { text = null; }
    $('photo').value = '';
    if (text && H.acceptScan(text)) lookup(H.canonicalCode(text));
    else $('scan-error').textContent = '読み取れませんでした。バーコードを大きく、明るく写してください。';
  }

  /* ───────── 商品 ───────── */

  async function lookup(code) {
    code = H.normalizeCode(code);
    if (!code) return;
    hideCards();
    try {
      var data = await api('lookup', { code: code });
      if (data.item) { applyItem(data.item); showItem(data.item); }
      else showRegister(code);
    } catch (e) {
      $('scan-error').textContent = e.network ? MSG_OFFLINE : e.message;
    }
  }

  function hideCards() {
    show('register', false); show('item', false);
    $('banner-slot').innerHTML = '';
  }

  function showRegister(code) {
    state.current = null;
    $('reg-code').textContent = code;
    $('reg-code').dataset.code = code;
    $('reg-name').value = '';
    $('reg-stock').value = '1';
    $('reg-min').value = '0';
    $('reg-error').textContent = '';
    show('register', true);
    $('reg-name').focus();
  }

  async function register() {
    var name = $('reg-name').value.trim();
    if (!name) { $('reg-error').textContent = '品名を入れてください'; return; }
    var btn = $('reg-save');
    btn.disabled = true;
    var data = await write('register', {
      code: $('reg-code').dataset.code, name: name,
      stock: $('reg-stock').value, min: $('reg-min').value
    });
    btn.disabled = false;
    if (!data) return;
    show('register', false);
    showItem(data.item);
    toast('「' + data.item.name + '」を登録しました');
  }

  function showItem(item) {
    state.current = item;
    renderItem(item);
    show('item', true);
  }

  function renderItem(item) {
    var e = H.escapeHtml;
    $('item').innerHTML =
      '<p class="item-name">' + e(item.name) + (item.shopping ? '<span class="tag">買い物</span>' : '') + '</p>' +
      '<div class="stock">' + item.stock + '<small>個（未開封）・' + item.min + '個以下で買い物へ</small></div>' +
      '<div class="row" style="margin-top:12px"><button class="open" id="do-open">開けた</button></div>' +
      (item.shopping ? '<div class="row" style="margin-top:10px"><button class="ghost small" id="do-remove">買い物から外す</button></div>' : '') +
      '<div class="qty"><span class="muted">補充</span><input id="restock-qty" type="number" inputmode="numeric" min="1" value="1"><span class="muted">個</span>' +
      '<button class="restock" id="do-restock" style="flex:1">補充した</button></div>';
    $('do-open').onclick = function () { doOpen(item.code); };
    $('do-restock').onclick = function () { doRestock(item.code, $('restock-qty').value); };
    if (item.shopping) $('do-remove').onclick = function () { doRemove(item.code); };
  }

  async function doOpen(code) {
    var data = await write('open', { code: code });
    if (!data) return;
    renderItem(data.item);
    var msg = '「' + data.item.name + '」を開けました（残り' + data.item.stock + '個）';
    if (data.needShopping) {
      msg += '\n買い物に入れました';
      if (data.lineSent === false) msg += '（LINEには送れませんでした）';
      renderBanner($('banner-slot'), [data.item.name]);
    }
    toast(msg, { label: '取り消し', onAction: function () { doUndo(data.recordId, code); } });
  }

  async function doRestock(code, qty) {
    var data = await write('restock', { code: code, qty: qty });
    if (!data) return;
    if (state.current && state.current.code === code) renderItem(data.item);
    $('banner-slot').innerHTML = '';
    toast('「' + data.item.name + '」を補充しました（' + data.item.stock + '個）', { label: '取り消し', onAction: function () { doUndo(data.recordId, code); } });
  }

  async function doRemove(code) {
    var data = await write('remove', { code: code });
    if (!data) return;
    if (state.current && state.current.code === code) renderItem(data.item);
    $('banner-slot').innerHTML = '';
    toast('「' + data.item.name + '」を買い物から外しました\n補充するまでは、開けても自動では入りません', { label: '取り消し', onAction: function () { doUndo(data.recordId, code); } });
  }

  async function doUndo(recordId, code) {
    var data = await write('undo', { recordId: recordId });
    if (!data) return;
    if (state.current && state.current.code === code) renderItem(data.item);
    $('banner-slot').innerHTML = '';
    toast('もとに戻しました（' + data.item.name + '：' + data.item.stock + '個）');
  }

  /* ───────── 一覧 ───────── */

  function renderLists() {
    var e = H.escapeHtml;
    var all = H.sortItems(state.items);
    $('stock-list').innerHTML = all.map(function (x) {
      return '<li data-code="' + e(x.code) + '"><span class="name">' + e(x.name) +
        (x.shopping ? '<span class="tag">買い物</span>' : '') + '</span><span class="num">' + x.stock + '個</span></li>';
    }).join('');
    show('stock-empty', all.length === 0);

    var shop = H.shoppingItems(state.items);
    $('shop-list').innerHTML = shop.map(function (x) {
      return '<li><span class="name">' + e(x.name) + '</span><button class="ghost small" data-remove="' + e(x.code) + '">外す</button>' +
        '<button class="restock small" data-restock="' + e(x.code) + '">補充した</button></li>';
    }).join('');
    show('shop-empty', shop.length === 0);
    $('shop-count').textContent = shop.length;
    show('shop-count', shop.length > 0);
    var slot = $('shop-banner-slot');
    slot.innerHTML = '';
    if (shop.length) renderBanner(slot, shop.map(function (x) { return x.name; }));
  }

  /** iPhoneだけ：ショートカット「買い物に追加」を開く朱色の帯 */
  function renderBanner(slot, names) {
    if (!isIOS || !names.length) return;
    slot.innerHTML = '<a class="banner" href="' + H.escapeHtml(H.shortcutUrl(names)) + '">リマインダー「買い物」に入れる' +
      '<span>' + H.escapeHtml(names.join('、')) + '</span></a>';
  }

  /* ───────── お知らせ ───────── */

  var toastTimer = 0;
  function toast(message, opts) {
    opts = opts || {};
    var el = $('toast');
    el.querySelector('.msg').textContent = message;
    el.classList.toggle('warn', !!opts.warn);
    var btn = $('toast-action');
    if (opts.label) {
      btn.textContent = opts.label;
      btn.onclick = function () { el.hidden = true; opts.onAction(); };
      btn.hidden = false;
    } else {
      btn.hidden = true;
      btn.onclick = null;
    }
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.hidden = true; }, opts.label ? 10000 : 5000);
  }

  /* ───────── 画面の切り替え ───────── */

  function showTab(name) {
    if (name !== 'scan' && state.scanning) stopScan();
    ['scan', 'stock', 'shop', 'settings'].forEach(function (t) { show('view-' + t, t === name); });
    Array.prototype.forEach.call(document.querySelectorAll('#tabs button'), function (b) {
      b.setAttribute('aria-selected', b.dataset.tab === name ? 'true' : 'false');
    });
    if (name === 'settings') fillSettingsForm();
    if (name === 'stock' || name === 'shop') refreshList();
  }

  function startApp() {
    $('who').textContent = state.settings.name + ' さん';
    show('tabs', true);
    showTab('scan');
    refreshList(true);
  }

  function init() {
    $('set-save').onclick = saveSettings;
    $('scan-start').onclick = startScan;
    $('scan-stop').onclick = stopScan;
    $('photo').onchange = function () { scanPhoto(this.files && this.files[0]); };
    $('manual-go').onclick = function () { lookup($('manual-code').value); };
    $('manual-code').onkeydown = function (ev) { if (ev.key === 'Enter') lookup(this.value); };
    $('reg-save').onclick = register;
    $('stock-reload').onclick = function () { refreshList(); };
    $('tabs').onclick = function (ev) {
      var b = ev.target.closest('button[data-tab]');
      if (b) showTab(b.dataset.tab);
    };
    $('stock-list').onclick = function (ev) {
      var li = ev.target.closest('li[data-code]');
      if (!li) return;
      var item = state.items.find(function (x) { return x.code === li.dataset.code; });
      if (!item) return;
      showTab('scan');
      hideCards();
      showItem(item);
    };
    $('shop-list').onclick = function (ev) {
      var r = ev.target.closest('button[data-remove]');
      if (r) { r.disabled = true; doRemove(r.dataset.remove).then(function () { r.disabled = false; }); return; }
      var b = ev.target.closest('button[data-restock]');
      if (b) { b.disabled = true; doRestock(b.dataset.restock, 1).then(function () { b.disabled = false; }); }
    };
    document.addEventListener('visibilitychange', function () { if (document.hidden && state.scanning) stopScan(); });

    state.settings = loadSettings();
    if (state.settings && H.validateSettings(state.settings).length === 0) startApp();
    else { fillSettingsForm(); show('view-settings', true); }
  }

  init();
})();
