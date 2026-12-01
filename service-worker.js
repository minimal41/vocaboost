// Cache name
// キャッシュ内容を変更したら必ずバージョンを上げる（古いキャッシュが残り続けるのを防ぐため）
const CACHE_NAME = 'pwa-sample-caches-v28';
// オフライン時に「開いたことの無いページ」でキャッシュも無く表示できない場合に
// 代わりに出す案内ページ（再読み込み／オフラインモードへのボタン付き）
const OFFLINE_FALLBACK_URL = './offline-fallback.html';
// キャッシュした日時などの管理用メタデータだけを保存する専用キャッシュ
const META_CACHE_NAME = 'pwa-sample-cache-meta';
// 単語帳・ユーザーページ等(view.html?id=...のようにURLごとに異なる動的ページ)は
// 訪れるたびにキャッシュへ追加され続け、削除する仕組みが無かったため、
// 長期間使うほどストレージ容量を圧迫していた。取得した日時をキャッシュに記録しておき、
// 30日より古いものは自動的に削除する。
const MAX_CACHE_AGE_MS = 30 * 24 * 60 * 60 * 1000; // 30日
// 期限切れチェック自体も毎回のfetchで走らせるとオーバーヘッドになるため、
// 実行間隔を1日に1回程度に絞る
const CLEANUP_CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000; // 1日
const CACHED_AT_HEADER = 'x-vocaboost-cached-at';
const LAST_CLEANUP_REQUEST = new Request('./__sw_meta__/last_cleanup');

// offline/index.html・flash.html・test.htmlは、内容が?id=...のようなクエリ文字列に
// 依存しない（どの単語帳を開くかはページ内のJSがlocalStorageを見て判断する）。
// それにも関わらず通常のfetch処理ではリクエストの完全なURL(クエリ文字列込み)を
// キャッシュのキーにしていたため、「以前オンラインで開いたことがある?idの
// 組み合わせ」でしか caches.match() が一致せず、オフライン時に一度も同じ?idで
// 開いたことのないページだけ「開けない」という不具合になっていた
// （例: 単語帳Aのテストは以前開いたので表示できたが、単語帳Bの暗記は
// 開いたことが無かったため表示できない）。
// このページ群だけはクエリ文字列を無視し、常に同じ1つのキーで読み書きする。
function isOfflineAppPage(pathname) {
  return /\/offline\/(index|flash|test)\.html$/.test(pathname);
}

function cacheRequestFor(request, url) {
  return isOfflineAppPage(url.pathname) ? new Request(url.origin + url.pathname) : request;
}

// レスポンスに「キャッシュした時刻」ヘッダーを付けてから保存する
async function putWithTimestamp(cache, request, response) {
  try {
    const headers = new Headers(response.headers);
    headers.set(CACHED_AT_HEADER, String(Date.now()));
    const body = await response.clone().blob();
    const timestamped = new Response(body, {
      status: response.status,
      statusText: response.statusText,
      headers
    });
    await cache.put(request, timestamped);
  } catch (e) {
    // タイムスタンプの付与に失敗しても、キャッシュ自体は通常通り保存する
    console.warn('Service Worker: タイムスタンプ付与に失敗しました:', request.url, e);
    await cache.put(request, response);
  }
}

// タイムスタンプ付きで保存されているエントリのうち、30日より古いものを削除する。
// 事前キャッシュした静的ファイル(タイムスタンプが無いもの)は対象外
// （urlsToCacheの内容はinstallのたびに最新のものへ入れ替わるため、期限切れの心配が無い）。
async function cleanupOldEntries() {
  const cache = await caches.open(CACHE_NAME);
  const requests = await cache.keys();
  const now = Date.now();

  await Promise.all(requests.map(async (request) => {
    try {
      // オフラインモードのページ群は、電波の無い状態で確実に開けることを
      // 優先し、期限切れによる自動削除の対象からは除外する
      if (isOfflineAppPage(new URL(request.url).pathname)) return;

      const response = await cache.match(request);
      if (!response) return;
      const cachedAtHeader = response.headers.get(CACHED_AT_HEADER);
      if (!cachedAtHeader) return;
      const cachedAt = parseInt(cachedAtHeader, 10);
      if (!isNaN(cachedAt) && now - cachedAt > MAX_CACHE_AGE_MS) {
        await cache.delete(request);
      }
    } catch (e) {
      console.warn('Service Worker: 期限切れキャッシュの確認に失敗しました:', request.url, e);
    }
  }));
}

// ナビゲーション(ページ遷移)がオフラインで失敗し、キャッシュにも無かった場合の案内ページ。
// このファイル自体もurlsToCacheで事前キャッシュしているため、
// キャッシュから取得できないのは想定外の異常時のみ（その場合は最低限のHTMLを直接返す）。
async function buildOfflineFallbackResponse() {
  try {
    const cache = await caches.open(CACHE_NAME);
    const fallback = await cache.match(OFFLINE_FALLBACK_URL);
    if (fallback) return fallback;
  } catch (e) {
    console.warn('Service Worker: オフライン案内ページの取得に失敗しました', e);
  }
  // offline-fallback.html自体がキャッシュから取得できない想定外の場合の、
  // 最低限styleを外部CSSに依存させず自前で持つフォールバック
  return new Response(
    '<!DOCTYPE html><html lang="ja"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width, initial-scale=1"><title>オフライン - Vocaboost</title></head>' +
    '<body style="margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;' +
    'background:#eef2ff;font-family:-apple-system,BlinkMacSystemFont,\'Hiragino Sans\',\'Yu Gothic UI\',sans-serif;' +
    'padding:20px;box-sizing:border-box;">' +
    '<div style="background:#ffffff;color:#222222;padding:40px 30px;border-radius:16px;max-width:380px;' +
    'width:100%;text-align:center;box-shadow:0 4px 16px rgba(0,0,0,0.12);box-sizing:border-box;">' +
    '<div style="font-size:44px;margin-bottom:6px;">📡</div>' +
    '<h2 style="margin:8px 0;">オフラインです</h2>' +
    '<p style="color:#666666;font-size:14px;line-height:1.6;margin-bottom:26px;">' +
    'インターネットに接続されていないため、このページを表示できませんでした。' +
    '接続を確認して再読み込みするか、保存済みの単語帳で学習できるオフラインモードをご利用ください。</p>' +
    '<div style="display:flex;flex-direction:column;gap:10px;">' +
    '<button onclick="location.reload()" style="width:100%;box-sizing:border-box;background:#191970;color:#fff;' +
    'border:none;border-radius:10px;padding:10px 18px;font-size:16px;cursor:pointer;">再読み込み</button>' +
    '<button onclick="location.href=\'./offline/index.html\'" style="width:100%;box-sizing:border-box;' +
    'background:#ffffff;color:#191970;border:1px solid #191970;border-radius:10px;padding:10px 18px;' +
    'font-size:16px;cursor:pointer;">オフラインモードへ</button>' +
    '</div></div></body></html>',
    { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } }
  );
}

// 前回チェックから1日以上経っていれば true を返し、チェック時刻を更新する
async function shouldRunCleanup() {
  try {
    const metaCache = await caches.open(META_CACHE_NAME);
    const cached = await metaCache.match(LAST_CLEANUP_REQUEST);
    const lastRun = cached ? parseInt(await cached.text(), 10) : 0;
    if (!isNaN(lastRun) && Date.now() - lastRun < CLEANUP_CHECK_INTERVAL_MS) {
      return false;
    }
    await metaCache.put(LAST_CLEANUP_REQUEST, new Response(String(Date.now())));
    return true;
  } catch (e) {
    return false;
  }
}

// Cache targets
const urlsToCache = [
  './',
  './index.html',
  './create.html',
  './edit.html',
  './flash.html',
  './list.html',
  './login.html',
  './register.html',
  './forgot.html',
  './reset.html',
  './settings.html',
  './test.html',
  './update.html',
  './user.html',
  './view.html',
  './contact.html',
  './style.css',
  './login.css',
  './theme.js',
  './analytics-tracker.js',
  './offline-storage.js',
  './progress-sync.js',
  './profile-editor.js',
  './manifest.json',
  './images/icon.png',
  './images/rogo.png',
  './images/favicon.ico',
  // オフラインモード（電波が無い状態でも保存済みの単語帳の暗記・テストができるページ群）。
  // これらはネットワーク接続が無い前提のページのため、確実に事前キャッシュしておく必要がある。
  './offline/index.html',
  './offline/flash.html',
  './offline/test.html',
  './offline-fallback.html',
];

// デプロイ直後などGitHub Pages側の配信が一瞬追いついていないタイミングと
// インストールが重なると、その1件だけ404等で一時的に取得に失敗することがある。
// 1回失敗しただけで諦めず、少し待って数回リトライする。
async function cacheAddWithRetry(cache, url, attempts = 3) {
  for (let i = 0; i < attempts; i++) {
    try {
      await cache.add(url);
      return;
    } catch (err) {
      if (i === attempts - 1) {
        console.warn('Service Worker: キャッシュ追加に失敗しました:', url, err);
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, 500 * (i + 1)));
    }
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => {
        // addAllは1件でも失敗すると全体が失敗するため、
        // 1件ずつ追加してエラーをログに残しつつ続行できるようにする
        return Promise.all(
          urlsToCache.map((url) => cacheAddWithRetry(cache, url))
        );
      })
  );

  // 通常、更新されたService Workerは開いている全タブが閉じられるまで
  // 待機(waiting)状態のままで、古いバージョンが動き続けてしまう。
  // オフライン対応の不具合修正などをできるだけ早く既存の利用者にも
  // 反映させたいため、インストールが終わったら即座にこのバージョンへ
  // 切り替える（現在表示中のページの動作が不安定にならない程度の変更のみを想定）。
  self.skipWaiting();
});

// 古いバージョンのキャッシュを削除しつつ、現行キャッシュ内の期限切れエントリも掃除する
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== CACHE_NAME && key !== META_CACHE_NAME)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => cleanupOldEntries())
      // skipWaiting()と対になる処理。activate後、既に開いている全タブに対しても
      // すぐにこのService Workerが制御を持つようにする（次回のリロードを待たない）。
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);

  // 同一オリジンのリクエストのみキャッシュ戦略を適用する
  // （Firebase・Google Fonts等の外部リクエストはそのままネットワークに流す）
  if (url.origin !== location.origin) {
    return;
  }

  // 1日に1回程度、30日より古いキャッシュエントリを裏側で削除する。
  // このfetchイベント自体の応答は待たせない。
  event.waitUntil(
    shouldRunCleanup()
      .then((run) => { if (run) return cleanupOldEntries(); })
      .catch(() => {})
  );

  // HTMLファイル・CSSファイル・JSファイルは「ネットワーク優先」で取得する。
  // ネットワーク取得に成功したらキャッシュを最新版に更新し、
  // オフライン等で失敗した場合のみ古いキャッシュを返す。
  const isHtmlOrAsset = /\.(html|css|js)$/.test(url.pathname) || url.pathname === '/' || url.pathname.endsWith('/');

  if (isHtmlOrAsset) {
    const cacheRequest = cacheRequestFor(event.request, url);
    event.respondWith(
      // ブラウザのHTTPキャッシュに残った古いJS/CSSが使われ、更新が反映されない
      // (新しいHTMLと古いaccount-widgets.jsが混在する)ことがあったため、
      // 必ずサーバーに更新の有無を確認してから取得する（変更が無ければ304で軽量）。
      // ※ ページ遷移(mode: navigate)のリクエストにはRequestInitを渡せない(TypeErrorになる)ため、
      //   JS/CSS等の付随リソースのみに適用する。
      (event.request.mode === 'navigate'
        ? fetch(event.request)
        : fetch(new Request(event.request, { cache: 'no-cache' })))
        .then((response) => {
          // レスポンスが正常なときだけキャッシュを更新する
          if (response && response.status === 200) {
            const cloned = response.clone();
            caches.open(CACHE_NAME).then((cache) => putWithTimestamp(cache, cacheRequest, cloned));
          }
          return response;
        })
        .catch(async () => {
          const isNavigation = event.request.mode === 'navigate' || event.request.destination === 'document';

          if (isNavigation) {
            // offline/index.html・flash.html・test.htmlは、キャッシュされていない
            // ?idでも常に自分自身のキャッシュから返し、そのまま使わせる
            // （内容がクエリ文字列に依存せず、単体で完結して動作するため）。
            if (isOfflineAppPage(url.pathname)) {
              return (await caches.match(cacheRequest)) || buildOfflineFallbackResponse();
            }

            // それ以外の通常ページ(index.html・view.html等)は、たとえ
            // キャッシュされていて表示自体は可能でも、オフライン中は内容が
            // 古い・不完全なまま見えてしまう（Firestoreに依存するため）ことを
            // 避け、常にオフライン案内ページ（再読み込み／オフラインモードへ）
            // を優先して表示する。
            return buildOfflineFallbackResponse();
          }

          // ナビゲーション以外(CSS/JS等の付随リソース)は通常通りキャッシュへ
          // フォールバックする
          return (await caches.match(cacheRequest)) || Response.error();
        })
    );
    return;
  }

  // 画像など変更の少ないリソースは「キャッシュ優先」のままにする
  event.respondWith(
    caches
      .match(event.request)
      .then((response) => response || fetch(event.request))
  );
});
// ===== プッシュ通知（スマホ向け） =====
// 送信はCloudflare Worker(push-worker/)が、notificationsコレクションに通知が
// 追加された直後にページから依頼を受け、Firebase Cloud Messaging経由で行う。
// 通知の表示は自前で行うため、FCMからは表示用のnotificationを含まない
// dataメッセージ（title・body・link・notifId）として届く。
// ページ側(account-widgets.js)が「最後にプッシュ通知を受け取った時刻」を見て
// ヘッダーの通知ベルのキャッシュを読み直せるよう、受信時刻をメタデータ用キャッシュに記録する。
const LAST_PUSH_REQUEST = new Request('./__sw_meta__/last_push');

// 通知ベル・通知一覧ページと同じ安全性チェック（相対パスの.htmlのみ遷移先として許可する）
function isSafePushLink(link) {
  return typeof link === 'string' && /^[a-zA-Z0-9_-]+\.html(\?[a-zA-Z0-9_=&%.-]*)?$/.test(link);
}

self.addEventListener('push', (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch (e) {
    payload = { data: { body: event.data ? event.data.text() : '' } };
  }
  // FCMのdataメッセージは { data: {...}, from, ... } の形で届く
  const data = payload.data || payload;
  const fallback = payload.notification || {};
  const title = data.title || fallback.title || 'Vocaboost';
  const body = data.body || fallback.body || '';
  const link = isSafePushLink(data.link) ? data.link : 'notifications.html';

  event.waitUntil(Promise.all([
    // iOSでは、受け取ったプッシュごとに必ず通知を表示しないと購読が取り消されるため、
    // アプリを開いている最中でも常に表示する
    self.registration.showNotification(title, {
      body,
      icon: './images/icon.png',
      tag: data.notifId || undefined,
      data: { link }
    }),
    caches.open(META_CACHE_NAME)
      .then((cache) => cache.put(LAST_PUSH_REQUEST, new Response(String(Date.now()))))
      .catch(() => {}),
    // 開いているページのヘッダーの通知ベルを、すぐに最新の内容に更新させる
    self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      .then((clients) => clients.forEach((client) => client.postMessage({ type: 'vocaboost-push-received' })))
      .catch(() => {})
  ]));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const link = (event.notification.data && event.notification.data.link) || 'notifications.html';
  const targetUrl = new URL(link, self.registration.scope).href;

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      // 同じページが既に開いていればそれを前面に出し、無ければ新しく開く
      const existing = clients.find((client) => client.url === targetUrl);
      if (existing && 'focus' in existing) return existing.focus();
      return self.clients.openWindow(targetUrl);
    })
  );
});
