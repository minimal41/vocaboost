package com.minimal41.vocaboost;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;

import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;

import java.util.Map;
import java.util.regex.Pattern;

/**
 * push-worker から届いた通知を表示する。
 * 届くのは Web 版と同じ data メッセージ（notifId・title・body・link）。
 */
public class PushService extends FirebaseMessagingService {

    static final String CHANNEL_ID = "notifications";

    /** service-worker.js の isSafePushLink と同じ条件（サイト内の .html ページだけを開く） */
    private static final Pattern SAFE_LINK = Pattern.compile("^[a-zA-Z0-9_-]+\\.html(\\?[a-zA-Z0-9_=&%.-]*)?$");

    @Override
    public void onMessageReceived(RemoteMessage message) {
        Map<String, String> data = message.getData();
        String title = nonEmpty(data.get("title"), "Vocaboost");
        String body = nonEmpty(data.get("body"), "");
        String link = data.get("link");
        if (link == null || !SAFE_LINK.matcher(link).matches()) link = "notifications.html";
        String notifId = data.get("notifId");

        ensureChannel(this);

        Intent intent = new Intent(this, MainActivity.class)
                .setAction(Intent.ACTION_VIEW)
                .setData(Uri.parse(MainActivity.SITE_BASE_URL + link))
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        int requestCode = notifId != null ? notifId.hashCode() : (int) System.currentTimeMillis();
        PendingIntent pending = PendingIntent.getActivity(this, requestCode, intent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);

        android.app.Notification.Builder builder = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                ? new android.app.Notification.Builder(this, CHANNEL_ID)
                : new android.app.Notification.Builder(this);
        builder.setSmallIcon(R.drawable.ic_notification)
                .setColor(getColor(R.color.icon_bg))
                .setContentTitle(title)
                .setContentText(body)
                .setStyle(new android.app.Notification.BigTextStyle().bigText(body))
                .setAutoCancel(true)
                .setContentIntent(pending);
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
            builder.setPriority(android.app.Notification.PRIORITY_HIGH)
                    .setDefaults(android.app.Notification.DEFAULT_ALL);
        }

        NotificationManager nm = getSystemService(NotificationManager.class);
        // 同じ通知が二度届いても1つにまとめる（Web版の tag と同じ）
        nm.notify(notifId, 1, builder.build());
    }

    @Override
    public void onNewToken(String token) {
        // 新しいトークンは、次にアプリを開いたときにページ側（account-widgets.js の
        // syncPushToken）が取得し直して pushTokens に保存する。
    }

    static void ensureChannel(Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager nm = context.getSystemService(NotificationManager.class);
        if (nm.getNotificationChannel(CHANNEL_ID) != null) return;
        NotificationChannel channel = new NotificationChannel(
                CHANNEL_ID, "お知らせ", NotificationManager.IMPORTANCE_HIGH);
        channel.setDescription("運営からのお知らせ・フォロー・お気に入り登録などの通知");
        nm.createNotificationChannel(channel);
    }

    private static String nonEmpty(String s, String fallback) {
        return s == null || s.isEmpty() ? fallback : s;
    }
}
