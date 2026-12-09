package live.mihrab.app.playback;

import android.content.Intent;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Lets a Quran recitation in the web view go on with the screen off (lib/background-playback.ts).
 *
 * start({ title, text }) when playback starts (from a tap, so the app is in the foreground),
 * update({ title, text, playing }) as the ayah or pause state changes, stop() when it ends.
 * Event "action" ({ action: "toggle" | "stop" }) comes from the notification's buttons.
 */
@CapacitorPlugin(name = "MihrabPlayback")
public class PlaybackPlugin extends Plugin {

    @Override
    public void load() {
        PlaybackService.listener = (action) -> {
            JSObject e = new JSObject();
            e.put("action", action);
            notifyListeners("action", e);
        };
    }

    @Override
    protected void handleOnDestroy() {
        PlaybackService.listener = null;
        stopService();
    }

    @PluginMethod
    public void start(PluginCall call) {
        Intent i = new Intent(getContext(), PlaybackService.class)
            .setAction(PlaybackService.ACTION_SHOW)
            .putExtra(PlaybackService.EXTRA_TITLE, call.getString("title"))
            .putExtra(PlaybackService.EXTRA_TEXT, call.getString("text"))
            .putExtra(PlaybackService.EXTRA_PLAYING, call.getBoolean("playing", true));
        try {
            ContextCompat.startForegroundService(getContext(), i);
            call.resolve();
        } catch (RuntimeException e) {
            // In the background, Android 12+ refuses; the next start from a tap tries again.
            call.reject("Could not start background playback", e);
        }
    }

    @PluginMethod
    public void update(PluginCall call) {
        PlaybackService.update(getContext(), call.getString("title"), call.getString("text"), call.getBoolean("playing", true));
        if (PlaybackService.running) {
            // The locks follow pause and play; restarting the command is allowed while the service runs.
            Intent i = new Intent(getContext(), PlaybackService.class)
                .setAction(PlaybackService.ACTION_SHOW)
                .putExtra(PlaybackService.EXTRA_TITLE, call.getString("title"))
                .putExtra(PlaybackService.EXTRA_TEXT, call.getString("text"))
                .putExtra(PlaybackService.EXTRA_PLAYING, call.getBoolean("playing", true));
            try {
                getContext().startService(i);
            } catch (RuntimeException ignored) {
                // The notification above already shows the change.
            }
        }
        call.resolve();
    }

    @PluginMethod
    public void stop(PluginCall call) {
        stopService();
        call.resolve();
    }

    private void stopService() {
        getContext().stopService(new Intent(getContext(), PlaybackService.class));
    }
}
