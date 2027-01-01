/* おうちストック帳：読み取り画面の小物（helpers.js）
 * 新しい app.js が呼ぶ OS.* を用意します（2026-12-31、Muse作成）。 */
(function (root) {
  'use strict';

  var SHORTCUT_NAME = '買い物に追加';

  /** バーコードの表記をそろえる（台帳側 Logic.gs の normalizeJan と同じきまり） */
  function cleanJan(value) {
    var s = String(value == null ? '' : value)
      .replace(/[０-９]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0xFEE0); })
      .replace(/^'/, '')
      .replace(/[\s\-ー－]/g, '');
    return /^\d{12}$/.test(s) ? '0' + s : s;
  }

  /** iPhone・iPadかどうか */
  function isIOS(ua, maxTouchPoints) {
    ua = String(ua || '');
    if (/iPhone|iPad|iPod/.test(ua)) return true;
    // iPadOS は Mac と名乗るので、タッチの有無で見分ける
    return /Macintosh/.test(ua) && (maxTouchPoints || 0) > 1;
  }

  /** 記録に失敗した時の文言。返事が無い時は、届いたかどうか分からない旨を伝える */
  function failText(r) {
    if (!r) return '記録できたか確認できませんでした。電波が戻ったら在庫タブで数を確かめてください';
    if (r.error) return String(r.error);
    return '記録に失敗しました。もう一度お試しください';
  }

  /**
   * iPhoneのショートカット「買い物に追加」を開くURL（品名は改行で区切る）。
   * 終わったら元の画面へ #added 付きで戻るよう、x-success に戻り先を入れる。
   */
  function shortcutUrl(names, returnUrl) {
    var text = (names || []).filter(Boolean).join('\n');
    var url = 'shortcuts://x-callback-url/run-shortcut?name=' + encodeURIComponent(SHORTCUT_NAME) +
      '&input=text&text=' + encodeURIComponent(text);
    if (returnUrl) {
      var back = String(returnUrl).split('#')[0] + '#added';
      url += '&x-success=' + encodeURIComponent(back);
    }
    return url;
  }

  var api = {
    SHORTCUT_NAME: SHORTCUT_NAME,
    cleanJan: cleanJan,
    isIOS: isIOS,
    failText: failText,
    shortcutUrl: shortcutUrl
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.OS = api;
})(typeof window !== 'undefined' ? window : this);
