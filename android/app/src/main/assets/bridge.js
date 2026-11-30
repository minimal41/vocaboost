// アプリ（WebView）内では <a download> によるBlobのダウンロードが動かないため、
// ネイティブ側の保存処理（VocaboostApp.saveFile）に橋渡しする。
(function () {
  if (window.__vocaboostHooked || !window.VocaboostApp) return;
  window.__vocaboostHooked = true;

  var blobs = {};
  var origCreate = URL.createObjectURL;
  var origRevoke = URL.revokeObjectURL;
  URL.createObjectURL = function (obj) {
    var url = origCreate.apply(URL, arguments);
    if (obj instanceof Blob) blobs[url] = obj;
    return url;
  };
  // ページ側がクリック直後にURLを破棄しても保存できるよう、手元の参照は少し残しておく
  URL.revokeObjectURL = function (url) {
    setTimeout(function () { delete blobs[url]; }, 60000);
    return origRevoke.apply(URL, arguments);
  };

  function isSavable(a) {
    return a && a.hasAttribute("download") && /^(blob|data):/.test(a.href);
  }

  function save(a) {
    var href = a.href;
    var name = a.getAttribute("download") || "download";
    var known = blobs[href];
    var p = known ? Promise.resolve(known) : fetch(href).then(function (r) { return r.blob(); });
    p.then(function (blob) {
      var reader = new FileReader();
      reader.onload = function () {
        var s = String(reader.result);
        VocaboostApp.saveFile(name, blob.type || "application/octet-stream", s.slice(s.indexOf(",") + 1));
      };
      reader.readAsDataURL(blob);
    }).catch(function () {
      alert("ファイルの保存に失敗しました");
    });
  }

  var origClick = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () {
    if (isSavable(this)) { save(this); return; }
    return origClick.apply(this, arguments);
  };

  document.addEventListener("click", function (e) {
    var a = e.target && e.target.closest ? e.target.closest("a[download]") : null;
    if (isSavable(a)) { e.preventDefault(); save(a); }
  }, true);
})();
