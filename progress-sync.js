/* 学習の記録（テストの「正解済み」・暗記の「覚えた」）を、ログイン中のアカウントに保存して
   別の端末でも同じ記録を使えるようにする（Firestore: users/{uid}/studyProgress/{単語帳ID}）。

   - 記録そのものは今まで通り localStorage（learnedWords / flashKnownWords）にも保存するため、
     電波が無いときやオフラインモード(offline/*.html)でも使える。
   - 各単語帳の記録ごとに「最後に変更した時刻」と「まだアカウントに送っていないか(dirty)」を
     vocaboost_progressMeta に保存し、端末側とアカウント側で新しい方を採用する。
   - オフラインモードで変更した記録は、次にオンラインのテスト・暗記ページを開いたときに送られる。
   このファイルはFirebaseを読み込まないオフラインページからも読み込まれるため、
   touch() はFirebaseなしで動くようにしている。 */
(function () {
  const META_KEY = "vocaboost_progressMeta";
  // 種類ごとの localStorage のキーと、Firestore上のフィールド名
  const KINDS = {
    learnedWords: { list: "learned", at: "learnedAt" },
    flashKnownWords: { list: "known", at: "knownAt" }
  };

  function readJson(key) {
    try {
      return JSON.parse(localStorage.getItem(key) || "null");
    } catch (e) {
      return null;
    }
  }

  function writeJson(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch (e) {
      console.warn("学習の記録を保存できませんでした（端末の保存容量不足の可能性）", e);
      return false;
    }
  }

  function readMeta() {
    const meta = readJson(META_KEY);
    return meta && typeof meta === "object" ? meta : {};
  }

  function getEntry(kind, bookId) {
    const meta = readMeta();
    return (meta[kind] && meta[kind][bookId]) || null;
  }

  function setEntry(kind, bookId, entry) {
    const meta = readMeta();
    if (!meta[kind]) meta[kind] = {};
    meta[kind][bookId] = entry;
    writeJson(META_KEY, meta);
  }

  function getLocalList(kind, bookId) {
    const all = readJson(kind) || {};
    return Array.isArray(all[bookId]) ? all[bookId] : null;
  }

  function setLocalList(kind, bookId, list) {
    const all = readJson(kind) || {};
    all[bookId] = list;
    writeJson(kind, all);
  }

  function sameList(a, b) {
    if (a.length !== b.length) return false;
    const set = new Set(a);
    return b.every(x => set.has(x));
  }

  // ---- ここからFirebaseを使う処理（オンラインのページのみ） ----
  let db = null;
  let uid = null;
  const pushTimers = {};

  function docRef(bookId) {
    return db.collection("users").doc(uid).collection("studyProgress").doc(bookId);
  }

  async function push(kind, bookId) {
    if (!db || !uid || !bookId) return;
    const entry = getEntry(kind, bookId);
    if (!entry || !entry.dirty) return;
    const list = getLocalList(kind, bookId) || [];
    const f = KINDS[kind];
    try {
      await docRef(bookId).set({
        [f.list]: list,
        [f.at]: entry.t,
        updatedAt: firebase.firestore.FieldValue.serverTimestamp()
      }, { merge: true });
      // 送信中にさらに変更されていなければ、送信済みにする
      const now = getEntry(kind, bookId);
      if (now && now.t === entry.t) setEntry(kind, bookId, { t: entry.t, dirty: false });
    } catch (e) {
      console.warn("学習の記録をアカウントに保存できませんでした（次回また送ります）", e);
    }
  }

  // 1問ごとに書き込むと回数が多くなるため、少しまとめてから送る
  function schedulePush(kind, bookId) {
    if (!db || !uid) return;
    const key = kind + "/" + bookId;
    clearTimeout(pushTimers[key]);
    pushTimers[key] = setTimeout(() => {
      delete pushTimers[key];
      push(kind, bookId);
    }, 1500);
  }

  function flushPending() {
    Object.keys(pushTimers).forEach(key => {
      clearTimeout(pushTimers[key]);
      delete pushTimers[key];
      const idx = key.indexOf("/");
      push(key.slice(0, idx), key.slice(idx + 1));
    });
  }

  // 他の単語帳（オフラインモードで変更したものなど）の未送信の記録もまとめて送る
  function pushAllDirty() {
    const meta = readMeta();
    Object.keys(KINDS).forEach(kind => {
      Object.keys(meta[kind] || {}).forEach(bookId => {
        if (meta[kind][bookId] && meta[kind][bookId].dirty) push(kind, bookId);
      });
    });
  }

  // アカウント側の記録と端末側の記録を比べ、新しい方に揃える。
  // 端末側が変わったときは onChange(kind, list) を呼ぶ。
  function reconcile(bookId, data, onChange) {
    Object.keys(KINDS).forEach(kind => {
      const f = KINDS[kind];
      const remoteList = data && Array.isArray(data[f.list]) ? data[f.list] : null;
      const remoteAt = data && typeof data[f.at] === "number" ? data[f.at] : 0;
      const localList = getLocalList(kind, bookId);
      const entry = getEntry(kind, bookId);

      if (!entry) {
        // 同期の仕組みを入れる前からこの端末にあった記録（変更時刻が無い）
        if (remoteList) {
          // アカウント側の記録とまとめる
          const merged = Array.from(new Set([...(localList || []), ...remoteList]));
          setLocalList(kind, bookId, merged);
          if (merged.length !== remoteList.length) {
            setEntry(kind, bookId, { t: Date.now(), dirty: true });
            push(kind, bookId);
          } else {
            setEntry(kind, bookId, { t: remoteAt, dirty: false });
          }
          if (!localList || !sameList(localList, merged)) onChange(kind, merged);
        } else if (localList && localList.length) {
          setEntry(kind, bookId, { t: Date.now(), dirty: true });
          push(kind, bookId);
        }
        return;
      }

      if (remoteList && remoteAt > entry.t) {
        // アカウント側（別の端末で変更した記録）の方が新しい
        setLocalList(kind, bookId, remoteList);
        setEntry(kind, bookId, { t: remoteAt, dirty: false });
        if (!localList || !sameList(localList, remoteList)) onChange(kind, remoteList.slice());
      } else if (entry.dirty && (!remoteList || entry.t > remoteAt)) {
        push(kind, bookId);
      }
    });
  }

  window.VOCABOOST_PROGRESS = {
    // localStorageの記録を変更したあとに呼ぶ（オフラインページからも呼ぶ）
    touch(kind, bookId) {
      if (!KINDS[kind] || !bookId) return;
      // 端末ごとに時計が少しずれていても、最後に取り込んだ記録より必ず新しい時刻にする
      const prev = getEntry(kind, bookId);
      setEntry(kind, bookId, { t: Math.max(Date.now(), prev ? prev.t + 1 : 0), dirty: true });
      schedulePush(kind, bookId);
    },

    // ログイン中なら、この単語帳の記録をアカウントと同期し続ける。
    // 別の端末で記録が変わると onChange(kind, list) が呼ばれる。
    start(firestore, auth, bookId, onChange) {
      if (!bookId || !firestore || !auth) return;
      let unsubscribe = null;
      auth.onAuthStateChanged(user => {
        const nextUid = user ? user.uid : null;
        if (nextUid === uid) return;
        if (unsubscribe) { unsubscribe(); unsubscribe = null; }
        uid = nextUid;
        if (!user) return;
        db = firestore;
        pushAllDirty();
        unsubscribe = docRef(bookId).onSnapshot(
          snap => reconcile(bookId, snap.exists ? snap.data() : null, onChange || function () {}),
          e => console.warn("学習の記録を読み込めませんでした", e)
        );
      });
      // ページを閉じる・別のアプリに切り替えるときは待たずに送る
      document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "hidden") flushPending();
      });
      window.addEventListener("pagehide", flushPending);
      window.addEventListener("online", pushAllDirty);
    }
  };
})();
