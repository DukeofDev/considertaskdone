package ca.dukeofdev.taches;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.Context;
import android.content.Intent;
import android.media.AudioManager;
import android.os.Build;
import android.provider.Settings;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

// Essai : ce que le téléphone applique vraiment au son des rappels.
@CapacitorPlugin(name = "Diagnostic")
public class DiagnosticPlugin extends Plugin {

    private static String volume(AudioManager audio, int stream) {
        return audio.getStreamVolume(stream) + "/" + audio.getStreamMaxVolume(stream);
    }

    @PluginMethod
    public void son(PluginCall call) {
        AudioManager audio = (AudioManager) getContext().getSystemService(Context.AUDIO_SERVICE);
        NotificationManager manager = getContext().getSystemService(NotificationManager.class);
        JSObject result = new JSObject();
        result.put("volumeAlarme", volume(audio, AudioManager.STREAM_ALARM));
        result.put("volumeNotifications", volume(audio, AudioManager.STREAM_NOTIFICATION));
        result.put("nePasDeranger", manager.getCurrentInterruptionFilter() != NotificationManager.INTERRUPTION_FILTER_ALL);
        result.put("notificationsPermises", manager.areNotificationsEnabled());
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = manager.getNotificationChannel("rappels");
            if (channel == null) {
                result.put("canal", "absent");
            } else {
                result.put("importance", channel.getImportance());
                result.put("son", String.valueOf(channel.getSound()));
                result.put("usage", channel.getAudioAttributes() == null ? -1 : channel.getAudioAttributes().getUsage());
            }
        }
        call.resolve(result);
    }

    @PluginMethod
    public void reglages(PluginCall call) {
        getActivity().startActivity(new Intent(Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS)
            .putExtra(Settings.EXTRA_APP_PACKAGE, getContext().getPackageName())
            .putExtra(Settings.EXTRA_CHANNEL_ID, "rappels"));
        call.resolve();
    }
}
