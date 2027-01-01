// おうちストック帳：読み取り画面
{
const CATS = ['サプリ', '調味料', '洗面・バス', '掃除・洗濯', 'キッチン', '紙もの', 'その他'];
const CFG_KEY = 'ouchi-stock-config';
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const store = {
  get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} },
};

let cfg = store.get(CFG_KEY);
let S = { items: [], buy: [], remPending: [] };
let cat = 'すべて';
let busy = false;

// ---- 通信 ----
async function api(action, extra = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 20000);
  try {
    const res = await fetch(cfg.url, {
      method: 'POST',
      signal: ctrl.signal,
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ key: cfg.key, who: cfg.who, action, ...extra }),
    });
    const data = await res.json();
    if (data && data.ok) {
      S = { items: data.items || [], buy: data.buy || [], remPending: data.remPending || [] };
      render();
    }
    return data;
  } catch (e) {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function setBusy(b) {
  busy = b;
  document.querySelectorAll('#result button, #go').forEach(x => { x.disabled = b; });
}

// ---- 表示 ----
function render() {
  $('buyN').textContent = S.buy.length;
  $('cats').innerHTML = ['すべて', ...CATS].map(c => `<button aria-pressed="${c === cat}" data-c="${esc(c)}">${esc(c)}</button>`).join('');
  const its = S.items.filter(x => cat === 'すべて' || x.cat === cat).sort((a, b) => (a.stock - a.line) - (b.stock - b.line));
  $('list').innerHTML = its.map(x => `<div class="item${x.stock <= x.line ? ' low' : ''}" data-jan="${esc(x.jan)}" role="button" tabindex="0"><div><b>${esc(x.name)}</b><div class="meta">${esc(x.cat)}・${esc(x.place || '置き場所未設定')}・${x.line ? `残り${x.line}個で通知` : '最後の1個で通知'}</div></div><div class="num">${x.stock}<small> 個</small></div></div>`).join('')
    || '<p class="empty">まだ品目がありません。読み取りから登録してください。</p>';
  $('buy').innerHTML = S.buy.length
    ? S.buy.map(x => `<div class="note"><b>${esc(x.name)}</b><div class="meta">${x.stock === 0 ? 'ストックなし' : `ストック残り${x.stock}個`}・${esc(x.place || '')}</div></div>`).join('')
    : '<p class="empty">買い足すものはありません。</p>';
  const pend = OS.isIOS(navigator.userAgent, navigator.maxTouchPoints || 0) ? S.remPending : [];
  $('rem').hidden = !pend.length;
  if (pend.length) $('remText').textContent = `買い物に追加：${pend.map(x => x.name).join('、')}`;
  renderHits();
}

// 名前で探す：部分一致で候補を出し、無ければバーコードなしで登録できるようにする
function renderHits() {
  const q = $('q').value.trim();
  if (!q) { $('hits').innerHTML = ''; return; }
  const low = q.toLowerCase();
  const hits = S.items.filter(x => x.name.toLowerCase().includes(low)).slice(0, 8);
  const exact = S.items.some(x => x.name === q);
  $('hits').innerHTML = hits.map(x => `<button data-jan="${esc(x.jan)}">${esc(x.name)}　<span class="meta">ストック${x.stock}個</span></button>`).join('')
    + (exact ? '' : `<button class="new" id="newByName">「${esc(q)}」をバーコードなしで新しく登録</button>`);
}
const isNoBarcode = jan => /^N/.test(String(jan));

let toastTimer;
function toast(text, canUndo) {
  $('toastText').textContent = text;
  $('undoBtn').hidden = !canUndo;
  $('toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('toast').hidden = true; }, canUndo ? 5000 : 3500);
}

function showMsg(text, err) {
  $('result').innerHTML = `<p class="msg${err ? ' err' : ''}">${esc(text)}</p>`;
}

// 入力中の画面は残したまま、上にエラーを出す（やり直しやすくするため）
function flagError(text) {
  const old = $('result').querySelector('.msg.err');
  if (old) old.remove();
  $('result').insertAdjacentHTML('afterbegin', `<p class="msg err">${esc(text)}</p>`);
}

// ---- 読み取り後の画面 ----
async function lookup(raw) {
  const jan = OS.cleanJan(raw);
  $('jan').value = jan;
  if (busy) return;
  setBusy(true);
  showMsg('確認しています…');
  const r = await api('lookup', { jan });
  setBusy(false);
  if (!r || !r.ok) { showMsg(r && r.error ? r.error : '通信できませんでした。電波を確かめてください', true); return; }
  r.item ? showItem(r.item) : showRegister(jan);
}

function showItem(x) {
  $('result').innerHTML = `<div class="panel"><p class="hint">登録済み${isNoBarcode(x.jan) ? '（バーコードなし）' : ''}・${esc(x.cat)}・${esc(x.place || '')}</p><h2>${esc(x.name)}</h2>
  <p style="margin:0">ストック <span class="big">${x.stock}</span> 個</p>
  <button class="hot" id="open">開けた（ストック −1）</button>
  <div class="row"><input id="addN" type="number" min="1" max="99" value="1" style="flex:0 0 90px"><button class="btn" id="add" style="flex:1">補充した</button></div></div>`;
  $('open').onclick = () => act('open', { jan: x.jan }, r => r.notified ? `「${r.item.name}」を開けました。買い物リストに追加しました` : `「${r.item.name}」を開けました。ストック残り${r.item.stock}個`);
  $('add').onclick = () => {
    const n = parseInt($('addN').value, 10);
    act('restock', { jan: x.jan, n }, r => `「${r.item.name}」を${n}個補充しました。ストック${r.item.stock}個`);
  };
}

function showRegister(jan, presetName) {
  const head = jan ? `初めての商品です。一度だけ登録してください（JAN ${esc(jan)}）` : 'バーコードなしの品目として登録します。次からは名前で探して記録できます';
  $('result').innerHTML = `<div class="panel"><p class="hint">${head}</p><h2>新しい品目を登録</h2>
  <div class="grid2"><label>品名<input id="fName" placeholder="例：みりん 500ml" value="${esc(presetName || '')}"></label>
  <label>分類<select id="fCat">${CATS.map(c => `<option>${c}</option>`).join('')}</select></label>
  <label>開けた後に残るストック（未開封）<input id="fStock" type="number" min="0" value="1"></label>
  <label>通知のタイミング<select id="fLine"><option value="0">最後の1個を開けた時</option><option value="1">残り1個になった時</option><option value="2">残り2個になった時</option></select></label>
  <label>置き場所<input id="fPlace" placeholder="例：シンク下"></label></div>
  <button class="btn" id="reg">登録する</button></div>`;
  $('reg').onclick = () => {
    const name = $('fName').value.trim();
    if (!name) { $('fName').focus(); return; }
    act('register', { item: { ...(jan ? { jan } : { noBarcode: true }), name, cat: $('fCat').value, stock: Number($('fStock').value) || 0, line: Number($('fLine').value), place: $('fPlace').value.trim() } },
      r => r.notified ? `「${name}」を登録しました。ストックがないので買い物リストに追加しました` : `「${name}」を登録しました`);
  };
}

async function act(action, extra, okText) {
  if (busy) return;
  setBusy(true);
  const r = await api(action, extra);
  setBusy(false);
  if (!r || !r.ok) {
    flagError(OS.failText(r));
    if (!r) api('list'); // 届いていたかもしれないので、在庫を取り直す
    return;
  }
  showItem(r.item);
  let text = okText(r);
  toast(text, action === 'open' || action === 'restock');
}

// ---- カメラ ----
const Z = window.ZXing;
let reader = null;
function hints() {
  const h = new Map();
  h.set(Z.DecodeHintType.POSSIBLE_FORMATS, [Z.BarcodeFormat.EAN_13, Z.BarcodeFormat.EAN_8, Z.BarcodeFormat.UPC_A, Z.BarcodeFormat.UPC_E]);
  h.set(Z.DecodeHintType.TRY_HARDER, true);
  return h;
}
function stopCam() {
  if (reader) { reader.reset(); reader = null; }
  $('video').hidden = true;
  $('camBtn').textContent = 'カメラで読み取る';
}
$('camBtn').addEventListener('click', async () => {
  if (reader) { stopCam(); return; }
  if (!Z || !navigator.mediaDevices) { $('scanMsg').textContent = 'この端末ではカメラが使えません。写真か数字で読み取ってください。'; return; }
  reader = new Z.BrowserMultiFormatReader(hints());
  $('video').hidden = false;
  $('camBtn').textContent = '読み取りをやめる';
  $('scanMsg').textContent = 'バーコードを枠の中に大きく映してください。';
  try {
    await reader.decodeFromConstraints({ video: { facingMode: { ideal: 'environment' } } }, $('video'), res => {
      if (!res) return;
      const code = res.getText();
      stopCam();
      if (navigator.vibrate) navigator.vibrate(80);
      $('scanMsg').textContent = '読み取りました：' + code;
      lookup(code);
    });
  } catch (e) {
    stopCam();
    $('scanMsg').textContent = 'カメラを起動できませんでした。設定でカメラを許可するか、写真か数字で読み取ってください。';
  }
});

// 写真から：縮小・切り抜き・回転を変えて何通りも試す
async function decodeImage(img) {
  if ('BarcodeDetector' in window) {
    try { const r = await new BarcodeDetector({ formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e'] }).detect(img); if (r[0]) return r[0].rawValue; } catch (e) {}
  }
  if (!Z) return null;
  const rd = new Z.MultiFormatReader(); rd.setHints(hints());
  const W = img.naturalWidth, H = img.naturalHeight;
  const crops = [[0, 0, 1, 1], [0, .25, 1, .5], [.1, .35, .8, .3], [.15, .15, .7, .7]];
  for (const rot of [0, 90]) for (const s of [1000, 1400, 700, 1800]) for (const [cx, cy, cw, ch] of crops) {
    const sw = W * cw, sh = H * ch, k = Math.min(1, s / Math.max(sw, sh));
    const w = Math.round(sw * k), h = Math.round(sh * k);
    const cv = document.createElement('canvas'), g = cv.getContext('2d', { willReadFrequently: true });
    if (rot) { cv.width = h; cv.height = w; g.translate(h, 0); g.rotate(Math.PI / 2); } else { cv.width = w; cv.height = h; }
    g.drawImage(img, W * cx, H * cy, sw, sh, 0, 0, w, h);
    for (const B of [Z.HybridBinarizer, Z.GlobalHistogramBinarizer]) {
      try { const r = rd.decode(new Z.BinaryBitmap(new B(new Z.HTMLCanvasElementLuminanceSource(cv)))); if (r) return r.getText(); } catch (e) {}
    }
    await new Promise(r => setTimeout(r, 0));
  }
  return null;
}
$('photo').addEventListener('change', async e => {
  const f = e.target.files[0]; if (!f) return;
  $('scanMsg').textContent = '読み取り中…';
  const url = URL.createObjectURL(f);
  try {
    const img = await new Promise((ok, ng) => { const i = new Image(); i.onload = () => ok(i); i.onerror = ng; i.src = url; });
    const code = await decodeImage(img);
    if (!code) throw 0;
    $('scanMsg').textContent = '読み取りました：' + code;
    lookup(code);
  } catch (err) {
    $('scanMsg').textContent = '読み取れませんでした。バーコードを横いっぱいに、明るい場所で撮り直すか、数字を入力してください。';
  } finally { URL.revokeObjectURL(url); e.target.value = ''; }
});
$('go').addEventListener('click', () => lookup($('jan').value));
$('jan').addEventListener('keydown', e => { if (e.key === 'Enter') lookup($('jan').value); });

// ---- 取り消し ----
$('undoBtn').addEventListener('click', async () => {
  $('toast').hidden = true;
  const r = await api('undo');
  if (!r || !r.ok) { flagError(OS.failText(r)); return; }
  showItem(r.item);
  toast(`「${r.item.name}」の「${r.undone}」を取り消しました`, false);
});

// ---- リマインダー連携（iPhone のショートカット） ----
// 先に「追加済み」を記録してからショートカットへ移る。
// ホーム画面から開いた時、戻り先がSafariになって記録が届かないことを防ぐため。
$('remBtn').addEventListener('click', async () => {
  const pend = S.remPending;
  if (!pend.length || busy) return;
  $('remBtn').disabled = true;
  const r = await api('remAck', { jans: pend.map(x => x.jan) });
  $('remBtn').disabled = false;
  if (!r || !r.ok) { toast('追加の準備に失敗しました。もう一度押してください', false); return; }
  location.href = OS.shortcutUrl(pend.map(x => x.name), location.href);
});
function clearReturnHash() {
  if (location.hash !== '#added') return;
  history.replaceState(null, '', location.pathname + location.search);
  toast('リマインダー「買い物」に追加しました', false);
}
window.addEventListener('hashchange', clearReturnHash);

// ---- タブ・分類 ----
const tabs = ['scan', 'stock', 'buy'];
function showTab(t) {
  tabs.forEach(u => { $('t-' + u).setAttribute('aria-selected', u === t); $('p-' + u).hidden = u !== t; });
  if (t !== 'scan') stopCam();
}
tabs.forEach(t => $('t-' + t).addEventListener('click', () => showTab(t)));

// 名前検索の候補・新規登録
$('q').addEventListener('input', renderHits);
$('hits').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.id === 'newByName') { showRegister(null, $('q').value.trim()); return; }
  const x = S.items.find(i => i.jan === b.dataset.jan);
  if (x) { $('q').value = ''; renderHits(); showItem(x); }
});
// 在庫タブの品目を押すと、その品目の記録画面を開く
const openFromList = e => {
  const row = e.target.closest('.item'); if (!row) return;
  const x = S.items.find(i => i.jan === row.dataset.jan);
  if (x) { showTab('scan'); showItem(x); $('result').scrollIntoView({ block: 'start' }); }
};
$('list').addEventListener('click', openFromList);
$('list').addEventListener('keydown', e => { if (e.key === 'Enter') openFromList(e); });
$('cats').addEventListener('click', e => { const b = e.target.closest('button'); if (b) { cat = b.dataset.c; render(); } });

// ---- はじめの設定 ----
function showSetup() {
  stopCam();
  $('app').hidden = true; $('setup').hidden = false;
  if (cfg) { $('sUrl').value = cfg.url; $('sKey').value = cfg.key; $('sWho').value = cfg.who; }
}
$('openSettings').addEventListener('click', showSetup);
$('saveSetup').addEventListener('click', async () => {
  const next = { url: $('sUrl').value.trim(), key: $('sKey').value.trim(), who: $('sWho').value.trim() };
  if (!/^https:\/\/script\.google\.com\//.test(next.url) || !next.key || !next.who) {
    $('setupErr').hidden = false; $('setupErr').textContent = '3つとも入力してください（URLは https://script.google.com/ で始まります）'; return;
  }
  const prev = cfg; cfg = next;
  const r = await api('list');
  if (!r || !r.ok) { cfg = prev; $('setupErr').hidden = false; $('setupErr').textContent = r ? 'つながりませんでした：' + (r.error || '理由不明') : 'つながりませんでした。URLと電波を確かめてください'; return; }
  store.set(CFG_KEY, cfg);
  $('setupErr').hidden = true; $('setup').hidden = true; $('app').hidden = false;
});

// ---- 起動 ----
if (!cfg) showSetup();
else {
  $('app').hidden = false;
  clearReturnHash();
  api('list').then(r => { if (!r || !r.ok) showMsg(r && r.error ? r.error : '在庫を読み込めませんでした。電波を確かめてください', true); });
}
}
