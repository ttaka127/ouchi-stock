/* おうちストック帳：読み取り画面の小物（helpers.js）
 * 画面に関係しない計算だけを置いています。 */
(function (root) {
  'use strict';

  var SHORTCUT_NAME = '買い物に追加';

  /** バーコードの表記をそろえる（台帳側の Logic.gs と同じきまり） */
  function normalizeCode(value) {
    if (value === null || value === undefined) return '';
    var s = String(value).replace(/[０-９]/g, function (c) {
      return String.fromCharCode(c.charCodeAt(0) - 0xFEE0);
    });
    return s.replace(/[\s\-ー－]/g, '').slice(0, 64);
  }

  /** JAN/EAN/UPC（8・12・13桁）のチェック数字が合っているか */
  function isValidEan(code) {
    if (!/^(\d{8}|\d{12}|\d{13})$/.test(code)) return false;
    var digits = code.split('').map(Number);
    var check = digits.pop();
    var sum = 0;
    for (var i = digits.length - 1, w = 3; i >= 0; i--, w = w === 3 ? 1 : 3) sum += digits[i] * w;
    return (10 - (sum % 10)) % 10 === check;
  }

  /** 読み取った番号を台帳の書き方にそろえる（12桁のUPCは先頭に0を付けてJANの13桁に） */
  function canonicalCode(value) {
    var c = normalizeCode(value);
    if (/^\d{12}$/.test(c) && isValidEan(c)) return '0' + c;
    return c;
  }

  /** カメラが読んだ番号を受け付けてよいか（JANらしい桁なのにチェック数字が合わないものは読み直す） */
  function acceptScan(value) {
    var c = normalizeCode(value);
    if (!c) return false;
    if (/^\d+$/.test(c) && (c.length === 8 || c.length === 12 || c.length === 13)) return isValidEan(c);
    return c.length >= 4;
  }

  /** ウェブアプリのURLとして使えるか */
  function isWebAppUrl(url) {
    return /^https:\/\/script\.google\.com\/(a\/[^/]+\/)?macros\/s\/[\w-]+\/exec$/.test(String(url || '').trim());
  }

  /** 設定画面の入力を確かめる。問題がなければ空の配列 */
  function validateSettings(s) {
    var errors = [];
    if (!isWebAppUrl(s && s.url)) errors.push('ウェブアプリのURL（https://script.google.com/macros/s/…/exec）を入れてください');
    if (!String((s && s.key) || '').trim()) errors.push('合言葉を入れてください');
    if (!String((s && s.name) || '').trim()) errors.push('名前を入れてください');
    return errors;
  }

  /** iPhoneのショートカット「買い物に追加」を開くURL（品名は改行で区切る） */
  function shortcutUrl(names) {
    var text = (names || []).filter(Boolean).join('\n');
    return 'shortcuts://run-shortcut?name=' + encodeURIComponent(SHORTCUT_NAME) +
      '&input=text&text=' + encodeURIComponent(text);
  }

  /** iPhone・iPadかどうか */
  function isIOS(ua, maxTouchPoints) {
    ua = String(ua || '');
    if (/iPhone|iPad|iPod/.test(ua)) return true;
    // iPadOS は Mac と名乗るので、タッチの有無で見分ける
    return /Macintosh/.test(ua) && (maxTouchPoints || 0) > 1;
  }

  /** 記録ごとの番号（同じ操作が2回届いても1回分にするため） */
  function newId(random, now) {
    var r = random || Math.random;
    var t = (now || Date.now()).toString(36);
    var s = '';
    for (var i = 0; i < 8; i++) s += Math.floor(r() * 36).toString(36);
    return t + '-' + s;
  }

  /** 在庫の並び：買い物中を先に、あとは品名順 */
  function sortItems(items) {
    return (items || []).slice().sort(function (a, b) {
      if (a.shopping !== b.shopping) return a.shopping ? -1 : 1;
      return String(a.name).localeCompare(String(b.name), 'ja');
    });
  }

  function shoppingItems(items) {
    return sortItems(items).filter(function (x) { return x.shopping; });
  }

  function escapeHtml(s) {
    return String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  var api = {
    SHORTCUT_NAME: SHORTCUT_NAME,
    normalizeCode: normalizeCode, isValidEan: isValidEan, canonicalCode: canonicalCode, acceptScan: acceptScan,
    isWebAppUrl: isWebAppUrl,
    validateSettings: validateSettings, shortcutUrl: shortcutUrl, isIOS: isIOS, newId: newId,
    sortItems: sortItems, shoppingItems: shoppingItems, escapeHtml: escapeHtml
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Helpers = api;
})(typeof window !== 'undefined' ? window : this);
