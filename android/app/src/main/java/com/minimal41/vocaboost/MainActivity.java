package com.minimal41.vocaboost;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.util.Base64;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.ProgressBar;
import android.widget.Toast;

import com.google.firebase.FirebaseApp;
import com.google.firebase.messaging.FirebaseMessaging;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Set;

/**
 * Vocaboost の Web サイトをアプリとして表示する画面。
 * サイト本体（GitHub Pages）をそのまま読み込むので、サイトを更新すればアプリ側も最新になる。
 */
public class MainActivity extends Activity {

    /** サイトの場所（通知をタップしたときに開くページもここが基準） */
    static final String SITE_BASE_URL = "https://minimal41.github.io/vocaboost/";

    /** アプリ起動時に開くページ */
    private static final String START_URL = SITE_BASE_URL + "index.html";

    /** アプリ内で開くホスト。これ以外のリンクはブラウザなど外部アプリで開く */
    private static final Set<String> IN_APP_HOSTS = new HashSet<>(Arrays.asList(
            "minimal41.github.io",
            "vocaboost-psi.vercel.app"
    ));

    private static final String OFFLINE_URL = "file:///android_asset/offline.html";

    private static final int REQ_FILE_CHOOSER = 1;
    private static final int REQ_SAVE_FILE = 2;
    private static final int REQ_NOTIFICATION_PERMISSION = 3;

    private static final String PREFS = "vocaboost";
    private static final String PREF_NOTIFICATION_ASKED = "notification_permission_asked";

    private WebView webView;
    private ProgressBar progressBar;
    private ValueCallback<Uri[]> filePathCallback;
    private byte[] pendingSaveBytes;
    private String lastFailedUrl;
    private String bridgeScript;
    private String pendingPermissionCallbackId;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(getColor(R.color.bg));

        webView = new WebView(this);
        root.addView(webView, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        progressBar = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        progressBar.setMax(100);
        progressBar.setVisibility(View.GONE);
        FrameLayout.LayoutParams barParams = new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, dp(3));
        root.addView(progressBar, barParams);

        // Android 15 以降は画面端まで描画されるので、ステータスバー等に重ならないよう余白を取る
        root.setOnApplyWindowInsetsListener((v, insets) -> {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                Insets bars = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.ime());
                v.setPadding(bars.left, bars.top, bars.right, bars.bottom);
            } else {
                v.setPadding(insets.getSystemWindowInsetLeft(), insets.getSystemWindowInsetTop(),
                        insets.getSystemWindowInsetRight(), insets.getSystemWindowInsetBottom());
            }
            return insets;
        });

        setContentView(root);

        bridgeScript = readAsset("bridge.js");

        WebSettings s = webView.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setLoadWithOverviewMode(true);
        s.setUseWideViewPort(true);
        s.setSupportZoom(false);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        s.setUserAgentString(s.getUserAgentString() + " VocaboostApp/" + BuildConfig.VERSION_NAME);

        CookieManager.getInstance().setAcceptCookie(true);
        CookieManager.getInstance().setAcceptThirdPartyCookies(webView, true);

        webView.addJavascriptInterface(new Bridge(), "VocaboostApp");
        webView.setWebViewClient(new AppWebViewClient());
        webView.setWebChromeClient(new AppChromeClient());
        webView.setDownloadListener((url, userAgent, contentDisposition, mimeType, contentLength) -> {
            if (url.startsWith("http")) openExternal(Uri.parse(url));
        });

        if (savedInstanceState != null) {
            webView.restoreState(savedInstanceState);
        } else {
            webView.loadUrl(urlFromIntent(getIntent()));
        }
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        if (intent.getData() != null) webView.loadUrl(urlFromIntent(intent));
    }

    private String urlFromIntent(Intent intent) {
        Uri data = intent != null ? intent.getData() : null;
        if (data != null && "https".equals(data.getScheme()) && IN_APP_HOSTS.contains(data.getHost())) {
            return data.toString();
        }
        return START_URL;
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        webView.saveState(outState);
    }

    @Override
    protected void onResume() {
        super.onResume();
        webView.onResume();
    }

    @Override
    protected void onPause() {
        webView.onPause();
        CookieManager.getInstance().flush();
        super.onPause();
    }

    @Override
    protected void onDestroy() {
        webView.destroy();
        super.onDestroy();
    }

    @SuppressWarnings("deprecation")
    @Override
    public void onBackPressed() {
        if (webView.canGoBack() && !OFFLINE_URL.equals(webView.getUrl())) {
            webView.goBack();
        } else {
            super.onBackPressed();
        }
    }

    private boolean isInApp(Uri uri) {
        String scheme = uri.getScheme();
        if ("file".equals(scheme)) return uri.toString().startsWith("file:///android_asset/");
        return ("https".equals(scheme) || "http".equals(scheme)) && IN_APP_HOSTS.contains(uri.getHost());
    }

    private void openExternal(Uri uri) {
        try {
            Intent intent;
            if ("intent".equals(uri.getScheme())) {
                intent = Intent.parseUri(uri.toString(), Intent.URI_INTENT_SCHEME);
                intent.addCategory(Intent.CATEGORY_BROWSABLE);
                intent.setComponent(null);
                intent.setSelector(null);
            } else {
                intent = new Intent(Intent.ACTION_VIEW, uri);
            }
            startActivity(intent);
        } catch (ActivityNotFoundException | java.net.URISyntaxException e) {
            Toast.makeText(this, "開けるアプリが見つかりません", Toast.LENGTH_SHORT).show();
        }
    }

    private class AppWebViewClient extends WebViewClient {
        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            Uri uri = request.getUrl();
            if (isInApp(uri)) return false;
            // ページ内の iframe など、ユーザー操作によらない画面遷移はそのまま通す
            if (!request.isForMainFrame()) return false;
            openExternal(uri);
            return true;
        }

        @Override
        public void onPageFinished(WebView view, String url) {
            if (bridgeScript != null && url != null && url.startsWith("https://")) {
                view.evaluateJavascript(bridgeScript, null);
            }
        }

        @Override
        public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
            if (request.isForMainFrame()) {
                lastFailedUrl = request.getUrl().toString();
                view.loadUrl(OFFLINE_URL);
            }
        }
    }

    private class AppChromeClient extends WebChromeClient {
        @Override
        public void onProgressChanged(WebView view, int newProgress) {
            progressBar.setProgress(newProgress);
            progressBar.setVisibility(newProgress < 100 ? View.VISIBLE : View.GONE);
        }

        @Override
        public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback,
                                         FileChooserParams params) {
            if (filePathCallback != null) filePathCallback.onReceiveValue(null);
            filePathCallback = callback;
            Intent intent = new Intent(Intent.ACTION_GET_CONTENT);
            intent.addCategory(Intent.CATEGORY_OPENABLE);
            // CSV は端末によって MIME タイプがまちまちなので、種類は絞らずに選ばせる
            intent.setType("*/*");
            if (params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE) {
                intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
            }
            try {
                startActivityForResult(Intent.createChooser(intent, "ファイルを選択"), REQ_FILE_CHOOSER);
            } catch (ActivityNotFoundException e) {
                filePathCallback = null;
                return false;
            }
            return true;
        }
    }

    @SuppressWarnings("deprecation")
    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == REQ_FILE_CHOOSER) {
            if (filePathCallback == null) return;
            Uri[] result = null;
            if (resultCode == RESULT_OK && data != null) {
                if (data.getClipData() != null) {
                    int n = data.getClipData().getItemCount();
                    result = new Uri[n];
                    for (int i = 0; i < n; i++) result[i] = data.getClipData().getItemAt(i).getUri();
                } else if (data.getData() != null) {
                    result = new Uri[]{data.getData()};
                }
            }
            filePathCallback.onReceiveValue(result);
            filePathCallback = null;
        } else if (requestCode == REQ_SAVE_FILE) {
            byte[] bytes = pendingSaveBytes;
            pendingSaveBytes = null;
            if (resultCode != RESULT_OK || data == null || data.getData() == null || bytes == null) return;
            try (OutputStream out = getContentResolver().openOutputStream(data.getData())) {
                if (out == null) throw new IOException("no stream");
                out.write(bytes);
                Toast.makeText(this, "保存しました", Toast.LENGTH_SHORT).show();
            } catch (IOException e) {
                Toast.makeText(this, "保存に失敗しました", Toast.LENGTH_SHORT).show();
            }
        }
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode != REQ_NOTIFICATION_PERMISSION || pendingPermissionCallbackId == null) return;
        String id = pendingPermissionCallbackId;
        pendingPermissionCallbackId = null;
        resolveJs(id, true, notificationPermissionState());
    }

    // ===== プッシュ通知 =====

    private boolean isPushAvailable() {
        return !FirebaseApp.getApps(this).isEmpty();
    }

    /** Web の Notification.permission と同じ "granted" / "denied" / "default" を返す */
    private String notificationPermissionState() {
        NotificationCheck nm = new NotificationCheck(this);
        if (nm.enabled()) return "granted";
        if (Build.VERSION.SDK_INT < 33) return "denied"; // 端末の設定でオフにされている
        boolean asked = getSharedPreferences(PREFS, MODE_PRIVATE).getBoolean(PREF_NOTIFICATION_ASKED, false);
        // 一度断られた後、さらに断られる（または「今後表示しない」）と、もうダイアログは出せない
        if (asked && !shouldShowRequestPermissionRationale(android.Manifest.permission.POST_NOTIFICATIONS)) {
            return "denied";
        }
        return "default";
    }

    /** ページ側（account-widgets.js）の __vocaboostNativeResolve に結果を返す */
    private void resolveJs(String id, boolean ok, String value) {
        String js = "window.__vocaboostNativeResolve && window.__vocaboostNativeResolve("
                + JSONObject.quote(id) + "," + ok + "," + JSONObject.quote(value == null ? "" : value) + ")";
        runOnUiThread(() -> webView.evaluateJavascript(js, null));
    }

    /** 通知が許可されているかどうか（Android 13 未満は端末の設定だけで決まる） */
    private static class NotificationCheck {
        private final Activity activity;

        NotificationCheck(Activity activity) {
            this.activity = activity;
        }

        boolean enabled() {
            android.app.NotificationManager nm = activity.getSystemService(android.app.NotificationManager.class);
            if (!nm.areNotificationsEnabled()) return false;
            if (Build.VERSION.SDK_INT >= 33 && activity.checkSelfPermission(
                    android.Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                return false;
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                android.app.NotificationChannel ch = nm.getNotificationChannel(PushService.CHANNEL_ID);
                if (ch != null && ch.getImportance() == android.app.NotificationManager.IMPORTANCE_NONE) return false;
            }
            return true;
        }
    }

    /** ページの JavaScript から呼び出せる処理 */
    private class Bridge {
        @JavascriptInterface
        public void saveFile(String fileName, String mimeType, String base64) {
            byte[] bytes;
            try {
                bytes = Base64.decode(base64, Base64.DEFAULT);
            } catch (IllegalArgumentException e) {
                return;
            }
            String mime = mimeType == null ? "" : mimeType.split(";")[0].trim();
            if (fileName.toLowerCase().endsWith(".csv")) mime = "text/csv";
            if (mime.isEmpty()) mime = "application/octet-stream";
            final String finalMime = mime;
            runOnUiThread(() -> {
                pendingSaveBytes = bytes;
                Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                intent.setType(finalMime);
                intent.putExtra(Intent.EXTRA_TITLE, fileName);
                try {
                    startActivityForResult(intent, REQ_SAVE_FILE);
                } catch (ActivityNotFoundException e) {
                    pendingSaveBytes = null;
                    Toast.makeText(MainActivity.this, "保存先を選べるアプリがありません", Toast.LENGTH_SHORT).show();
                }
            });
        }

        @JavascriptInterface
        public void retry() {
            runOnUiThread(() -> webView.loadUrl(lastFailedUrl != null ? lastFailedUrl : START_URL));
        }

        @JavascriptInterface
        public boolean isApp() {
            return true;
        }

        @JavascriptInterface
        public boolean pushAvailable() {
            return isPushAvailable();
        }

        @JavascriptInterface
        public String notificationPermission() {
            return notificationPermissionState();
        }

        @JavascriptInterface
        public void requestNotificationPermission(String id) {
            runOnUiThread(() -> {
                PushService.ensureChannel(MainActivity.this);
                String state = notificationPermissionState();
                if (Build.VERSION.SDK_INT < 33 || !"default".equals(state)) {
                    resolveJs(id, true, state);
                    return;
                }
                if (pendingPermissionCallbackId != null) resolveJs(pendingPermissionCallbackId, true, "default");
                pendingPermissionCallbackId = id;
                getSharedPreferences(PREFS, MODE_PRIVATE).edit().putBoolean(PREF_NOTIFICATION_ASKED, true).apply();
                requestPermissions(new String[]{android.Manifest.permission.POST_NOTIFICATIONS},
                        REQ_NOTIFICATION_PERMISSION);
            });
        }

        @JavascriptInterface
        public void getPushToken(String id) {
            if (!isPushAvailable()) {
                resolveJs(id, false, "プッシュ通知の設定がありません");
                return;
            }
            FirebaseMessaging.getInstance().getToken().addOnCompleteListener(task -> {
                if (task.isSuccessful() && task.getResult() != null) {
                    resolveJs(id, true, task.getResult());
                } else {
                    Exception e = task.getException();
                    resolveJs(id, false, "通知の登録に失敗しました" + (e != null ? ": " + e.getMessage() : ""));
                }
            });
        }

        @JavascriptInterface
        public void deletePushToken(String id) {
            if (!isPushAvailable()) {
                resolveJs(id, true, "");
                return;
            }
            FirebaseMessaging.getInstance().deleteToken().addOnCompleteListener(task ->
                    resolveJs(id, task.isSuccessful(), task.isSuccessful() ? "" : "通知の解除に失敗しました"));
        }

        @JavascriptInterface
        public void openNotificationSettings() {
            runOnUiThread(() -> {
                Intent intent;
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    intent = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                            .putExtra(Settings.EXTRA_APP_PACKAGE, getPackageName());
                } else {
                    intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                            Uri.parse("package:" + getPackageName()));
                }
                try {
                    startActivity(intent);
                } catch (ActivityNotFoundException e) {
                    Toast.makeText(MainActivity.this, "設定画面を開けませんでした", Toast.LENGTH_SHORT).show();
                }
            });
        }
    }

    private String readAsset(String name) {
        try (InputStream in = getAssets().open(name)) {
            ByteArrayOutputStream buf = new ByteArrayOutputStream();
            byte[] b = new byte[8192];
            int n;
            while ((n = in.read(b)) > 0) buf.write(b, 0, n);
            return buf.toString(StandardCharsets.UTF_8.name());
        } catch (IOException e) {
            return null;
        }
    }

    private int dp(int v) {
        return Math.round(v * getResources().getDisplayMetrics().density);
    }
}
