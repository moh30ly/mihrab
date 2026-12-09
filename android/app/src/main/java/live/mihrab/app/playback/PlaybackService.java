package live.mihrab.app.playback;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;
import androidx.core.app.NotificationCompat;
import androidx.core.app.ServiceCompat;
import androidx.core.content.ContextCompat;
import live.mihrab.app.MainActivity;
import live.mihrab.app.R;

/**
 * Keeps a Quran recitation going with the screen off.
 *
 * The recitation itself plays in the web view (components/quran/use-recitation.ts). Without
 * this, Android treats the app as idle once the screen goes off: it lets the CPU sleep and
 * cuts the network, so the next ayah never loads and the recitation stops. While this
 * foreground service runs (of type mediaPlayback, with a notification saying what is
 * playing), the app keeps a partial wake lock and a Wi-Fi lock and is allowed to go on.
 *
 * Started from MihrabPlayback.start when someone presses play; stopped when the recitation
 * stops. The notification's buttons are passed back to the web view as plugin events.
 */
public class PlaybackService extends Service {

    static final String ACTION_SHOW = "live.mihrab.app.playback.SHOW";
    static final String ACTION_TOGGLE = "live.mihrab.app.playback.TOGGLE";
    static final String ACTION_STOP = "live.mihrab.app.playback.STOP";
    static final String EXTRA_TITLE = "title";
    static final String EXTRA_TEXT = "text";
    static final String EXTRA_PLAYING = "playing";

    private static final String CHANNEL = "recitation";
    private static final int NOTIFICATION_ID = 7861;
    /** A safety net: no recitation runs this long without a pause or stop renewing the locks. */
    private static final long LOCK_TIMEOUT_MS = 4 * 60 * 60 * 1000L;

    /** Receives the notification's buttons; set by the plugin. */
    interface Listener {
        void onAction(String action);
    }

    static volatile Listener listener;
    static volatile boolean running;

    private PowerManager.WakeLock wakeLock;
    private WifiManager.WifiLock wifiLock;

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String action = intent != null ? intent.getAction() : null;
        if (ACTION_TOGGLE.equals(action) || ACTION_STOP.equals(action)) {
            Listener l = listener;
            if (l != null) l.onAction(ACTION_TOGGLE.equals(action) ? "toggle" : "stop");
            if (ACTION_STOP.equals(action) || l == null) stopEverything();
            return START_NOT_STICKY;
        }
        if (intent == null) {
            // Restarted by the system with nothing to play.
            stopEverything();
            return START_NOT_STICKY;
        }
        String title = intent.getStringExtra(EXTRA_TITLE);
        String text = intent.getStringExtra(EXTRA_TEXT);
        boolean playing = intent.getBooleanExtra(EXTRA_PLAYING, true);
        Notification n = build(this, title, text, playing);
        int type = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q ? ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK : 0;
        try {
            ServiceCompat.startForeground(this, NOTIFICATION_ID, n, type);
        } catch (RuntimeException e) {
            // Not allowed to run in the foreground right now; the recitation plays as before.
            stopSelf();
            return START_NOT_STICKY;
        }
        running = true;
        holdLocks(playing);
        return START_NOT_STICKY;
    }

    @Override
    public void onDestroy() {
        running = false;
        releaseLocks();
        super.onDestroy();
    }

    @Override
    public void onTaskRemoved(Intent rootIntent) {
        // Swiping the app away ends the recitation with it.
        Listener l = listener;
        if (l != null) l.onAction("stop");
        stopEverything();
    }

    private void stopEverything() {
        running = false;
        releaseLocks();
        ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE);
        stopSelf();
    }

    private void holdLocks(boolean playing) {
        if (!playing) {
            // Paused: nothing needs the CPU awake.
            releaseLocks();
            return;
        }
        if (wakeLock == null) {
            PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
            wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "Mihrab:recitation");
            wakeLock.setReferenceCounted(false);
        }
        wakeLock.acquire(LOCK_TIMEOUT_MS);
        if (wifiLock == null) {
            WifiManager wm = (WifiManager) getApplicationContext().getSystemService(Context.WIFI_SERVICE);
            if (wm != null) {
                int mode = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q ? WifiManager.WIFI_MODE_FULL_LOW_LATENCY : WifiManager.WIFI_MODE_FULL_HIGH_PERF;
                wifiLock = wm.createWifiLock(mode, "Mihrab:recitation");
                wifiLock.setReferenceCounted(false);
            }
        }
        if (wifiLock != null && !wifiLock.isHeld()) wifiLock.acquire();
    }

    private void releaseLocks() {
        if (wakeLock != null && wakeLock.isHeld()) wakeLock.release();
        if (wifiLock != null && wifiLock.isHeld()) wifiLock.release();
    }

    // ---- Notification ----

    static void ensureChannel(Context ctx) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager nm = ctx.getSystemService(NotificationManager.class);
        if (nm.getNotificationChannel(CHANNEL) != null) return;
        NotificationChannel ch = new NotificationChannel(CHANNEL, ctx.getString(R.string.recitation_channel), NotificationManager.IMPORTANCE_LOW);
        ch.setDescription(ctx.getString(R.string.recitation_channel_description));
        ch.setShowBadge(false);
        ch.setSound(null, null);
        nm.createNotificationChannel(ch);
    }

    private static PendingIntent action(Context ctx, String action, int code) {
        Intent i = new Intent(ctx, PlaybackService.class).setAction(action);
        return PendingIntent.getService(ctx, code, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    static Notification build(Context ctx, String title, String text, boolean playing) {
        ensureChannel(ctx);
        Intent open = new Intent(ctx, MainActivity.class).setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent content = PendingIntent.getActivity(ctx, 0, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        NotificationCompat.Builder b = new NotificationCompat.Builder(ctx, CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_recitation)
            .setContentTitle(title != null ? title : ctx.getString(R.string.app_name))
            .setContentText(text)
            .setContentIntent(content)
            .setOngoing(playing)
            .setOnlyAlertOnce(true)
            .setShowWhen(false)
            .setSilent(true)
            .setCategory(NotificationCompat.CATEGORY_TRANSPORT)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setColor(ContextCompat.getColor(ctx, R.color.recitation_accent))
            .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
            .addAction(0, ctx.getString(playing ? R.string.recitation_pause : R.string.recitation_play), action(ctx, ACTION_TOGGLE, 1))
            .addAction(0, ctx.getString(R.string.recitation_stop), action(ctx, ACTION_STOP, 2));
        return b.build();
    }

    /** Shows what is playing now, without restarting the service (which the system may not allow with the screen off). */
    static void update(Context ctx, String title, String text, boolean playing) {
        if (!running) return;
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        try {
            nm.notify(NOTIFICATION_ID, build(ctx, title, text, playing));
        } catch (SecurityException ignored) {
            // Notifications turned off.
        }
    }
}
