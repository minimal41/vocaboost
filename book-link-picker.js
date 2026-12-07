/* 説明文に、他の単語帳へのリンクを入れる（create.html / edit.html）。
   説明文の入力欄の下に「単語帳のリンクを入れる」ボタンを置き、選んだ単語帳を
   カーソルの位置（文の途中でもよい）に [タイトル](view.html?id=単語帳ID) という形で入れる。
   view.html ではこの形の部分を、その単語帳へ移動するボタンとして表示する。
   一覧には「自分の単語帳」と「お気に入り」を出し、文字を入力すると公開中の単語帳も検索する
   （検索は list.html と同じ searchKeys を使う）。 */
(function () {
  const textarea = document.getElementById("description");
  if (!textarea || !window.firebase) return;

  const currentBookId = new URLSearchParams(location.search).get("id");

  const style = document.createElement("style");
  style.textContent = `
    .bookLinkInsertBtn {
      display: block;
      margin: 6px auto 0;
      padding: 6px 12px;
      font-size: 13px;
      border-radius: 999px;
      border: 1px solid var(--color-border);
      background: var(--color-surface);
      color: var(--color-text);
      cursor: pointer;
    }
    .bookLinkOverlay {
      position: fixed; inset: 0;
      background: rgba(0, 0, 0, 0.5);
      display: flex; align-items: center; justify-content: center;
      z-index: 1000; padding: 20px; box-sizing: border-box;
    }
    .bookLinkBox {
      background: var(--color-surface); color: var(--color-text);
      border-radius: 12px; padding: 20px;
      width: 100%; max-width: 460px; max-height: 80vh;
      display: flex; flex-direction: column; gap: 10px;
      text-align: left; box-sizing: border-box;
    }
    .bookLinkBox h3 { margin: 0; font-size: 17px; }
    .bookLinkBox p { margin: 0; font-size: 13px; color: var(--color-text-sub); }
    .bookLinkSearch {
      width: 100%; box-sizing: border-box; padding: 10px;
      border: 1px solid var(--color-border); border-radius: 8px;
      font-size: 14px; background: var(--color-bg); color: var(--color-text);
    }
    .bookLinkList { overflow-y: auto; min-height: 120px; }
    .bookLinkSection { font-size: 12px; color: var(--color-text-sub); margin: 10px 0 4px; }
    .bookLinkItem {
      display: block; width: 100%; text-align: left;
      padding: 10px; margin: 0 0 6px;
      border: 1px solid var(--color-border); border-radius: 8px;
      background: var(--color-bg); color: var(--color-text);
      font-size: 14px; cursor: pointer; box-sizing: border-box;
    }
    .bookLinkItem small { display: block; color: var(--color-text-sub); font-size: 12px; margin-top: 2px; }
    .bookLinkEmpty { font-size: 13px; color: var(--color-text-sub); padding: 10px 0; }
    .bookLinkActions { display: flex; justify-content: flex-end; }
    .bookLinkActions button {
      padding: 8px 16px; border-radius: 8px;
      border: 1px solid var(--color-border);
      background: var(--color-surface); color: var(--color-text); cursor: pointer;
    }
  `;
  document.head.appendChild(style);

  const openBtn = document.createElement("button");
  openBtn.type = "button";
  openBtn.className = "bookLinkInsertBtn";
  openBtn.textContent = "単語帳のリンクを入れる";
  textarea.after(openBtn);

  // ボタンを押すと入力欄からフォーカスが外れるため、カーソル位置を覚えておく
  let selStart = null;
  let selEnd = null;
  function rememberSelection() {
    selStart = textarea.selectionStart;
    selEnd = textarea.selectionEnd;
  }
  ["keyup", "mouseup", "input", "select", "blur"].forEach(ev => textarea.addEventListener(ev, rememberSelection));

  function escapeHtml(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#039;");
  }

  // [ ] や改行がタイトルに含まれると、リンクの形が崩れるため置き換える
  function linkText(bookId, title) {
    const safeTitle = String(title || "単語帳")
      .replace(/[\[\]]/g, m => (m === "[" ? "［" : "］"))
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 80) || "単語帳";
    return `[${safeTitle}](view.html?id=${bookId})`;
  }

  function insertLink(bookId, title) {
    const text = linkText(bookId, title);
    const value = textarea.value;
    const start = selStart == null ? value.length : selStart;
    const end = selEnd == null ? start : selEnd;
    // 前後の文字とくっつきすぎないよう、必要なときだけ空白を入れる
    const before = value.slice(0, start);
    const after = value.slice(end);
    const pre = before && !/\s$/.test(before) ? " " : "";
    const post = after && !/^\s/.test(after) ? " " : "";
    textarea.value = before + pre + text + post + after;
    const cursor = (before + pre + text + post).length;
    textarea.focus();
    textarea.setSelectionRange(cursor, cursor);
    rememberSelection();
    // edit.html の自動保存などが入力を検知できるようにする
    textarea.dispatchEvent(new Event("input", { bubbles: true }));
  }

  let overlay = null;
  let baseBooks = null; // { mine: [], favorites: [] }
  let searchTimer = null;
  let searchSeq = 0;

  function close() {
    if (overlay) overlay.remove();
    overlay = null;
    document.removeEventListener("keydown", onKeydown);
  }

  function onKeydown(e) {
    if (e.key === "Escape") close();
  }

  function renderSections(listEl, sections) {
    listEl.innerHTML = "";
    let any = false;
    sections.forEach(([label, books]) => {
      const shown = books.filter(b => b.id !== currentBookId);
      if (!shown.length) return;
      any = true;
      const h = document.createElement("div");
      h.className = "bookLinkSection";
      h.textContent = label;
      listEl.appendChild(h);
      shown.forEach(b => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "bookLinkItem";
        btn.innerHTML = `${escapeHtml(b.title || "(無題)")}<small>${escapeHtml(b.ownerName || "")}${b.isPublic === false ? "（非公開）" : ""}</small>`;
        btn.addEventListener("click", () => {
          insertLink(b.id, b.title);
          close();
        });
        listEl.appendChild(btn);
      });
    });
    if (!any) {
      listEl.innerHTML = `<div class="bookLinkEmpty">見つかりませんでした</div>`;
    }
  }

  function toBook(d) {
    const data = d.data() || {};
    const createdAt = data.createdAt && data.createdAt.toMillis ? data.createdAt.toMillis() : 0;
    return { id: d.id, title: data.title || "(無題)", ownerName: data.ownerName || "", isPublic: data.isPublic, createdAt };
  }

  async function loadBaseBooks(db, uid) {
    const [mineSnap, userSnap] = await Promise.all([
      db.collection("wordbooks").where("owner", "==", uid).get(),
      db.collection("users").doc(uid).get()
    ]);
    // 自分の単語帳は、トップページの一覧と同じく新しく作った順に並べる
    const mine = mineSnap.docs.map(toBook).sort((a, b) => b.createdAt - a.createdAt);
    const favIds = ((userSnap.exists && userSnap.data().favoriteBookIds) || []).slice(0, 50);
    const favSnaps = await Promise.all(favIds.map(id => db.collection("wordbooks").doc(id).get().catch(() => null)));
    const favorites = favSnaps.filter(s => s && s.exists).map(toBook);
    return { mine, favorites };
  }

  function normalize(str) {
    return window.VOCABOOST_NORMALIZE_SEARCH_TEXT
      ? window.VOCABOOST_NORMALIZE_SEARCH_TEXT(str)
      : String(str || "").toLowerCase();
  }

  async function search(db, listEl, term) {
    const seq = ++searchSeq;
    const n = normalize(term);
    const matches = b => normalize(b.title).includes(n);
    const mine = baseBooks ? baseBooks.mine.filter(matches) : [];
    const favorites = baseBooks ? baseBooks.favorites.filter(matches) : [];
    renderSections(listEl, [["自分の単語帳", mine], ["お気に入り", favorites]]);
    const loading = document.createElement("div");
    loading.className = "bookLinkEmpty";
    loading.textContent = "公開中の単語帳を検索しています...";
    if (listEl.querySelector(".bookLinkEmpty")) listEl.innerHTML = "";
    listEl.appendChild(loading);

    let publicBooks = [];
    try {
      const keys = window.VOCABOOST_SEARCH_KEYS ? window.VOCABOOST_SEARCH_KEYS(term) : [];
      const key = keys.find(k => k.length === 2) || keys[0];
      if (key) {
        const snap = await db.collection("wordbooks")
          .where("isPublic", "==", true)
          .where("searchKeys", "array-contains", key)
          .limit(50)
          .get();
        const known = new Set([...mine, ...favorites].map(b => b.id));
        publicBooks = snap.docs.map(toBook).filter(b => matches(b) && !known.has(b.id)).slice(0, 20);
      }
    } catch (e) {
      console.warn("公開中の単語帳の検索に失敗しました", e);
    }
    if (seq !== searchSeq || !overlay) return;
    renderSections(listEl, [["自分の単語帳", mine], ["お気に入り", favorites], ["公開中の単語帳", publicBooks]]);
  }

  async function open() {
    const user = firebase.auth().currentUser;
    if (!user) {
      alert("ログインしてください");
      return;
    }
    const db = firebase.firestore();

    overlay = document.createElement("div");
    overlay.className = "bookLinkOverlay";
    overlay.innerHTML = `
      <div class="bookLinkBox" role="dialog" aria-label="単語帳のリンクを入れる">
        <h3>単語帳のリンクを入れる</h3>
        <p>選んだ単語帳へのボタンが、説明文のカーソルの位置に入ります。</p>
        <input type="search" class="bookLinkSearch" placeholder="タイトルで検索（公開中の単語帳も探せます）">
        <div class="bookLinkList"><div class="bookLinkEmpty">読み込み中...</div></div>
        <div class="bookLinkActions"><button type="button" class="bookLinkCancel">キャンセル</button></div>
      </div>`;
    document.body.appendChild(overlay);
    overlay.addEventListener("click", e => { if (e.target === overlay) close(); });
    overlay.querySelector(".bookLinkCancel").addEventListener("click", close);
    document.addEventListener("keydown", onKeydown);

    const listEl = overlay.querySelector(".bookLinkList");
    const input = overlay.querySelector(".bookLinkSearch");
    input.addEventListener("input", () => {
      clearTimeout(searchTimer);
      const term = input.value.trim();
      searchTimer = setTimeout(() => {
        if (term) search(db, listEl, term);
        else if (baseBooks) renderSections(listEl, [["自分の単語帳", baseBooks.mine], ["お気に入り", baseBooks.favorites]]);
      }, 300);
    });
    input.focus();

    try {
      if (!baseBooks) baseBooks = await loadBaseBooks(db, user.uid);
      if (overlay && !input.value.trim()) {
        renderSections(listEl, [["自分の単語帳", baseBooks.mine], ["お気に入り", baseBooks.favorites]]);
      }
    } catch (e) {
      console.error(e);
      if (overlay) listEl.innerHTML = `<div class="bookLinkEmpty">読み込みに失敗しました。検索欄から探してください。</div>`;
    }
  }

  openBtn.addEventListener("click", open);
})();
