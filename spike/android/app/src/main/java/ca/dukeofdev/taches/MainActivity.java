package ca.dukeofdev.taches;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.media.AudioAttributes;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(GoogleAuthPlugin.class);
        registerPlugin(DiagnosticPlugin.class);
        super.onCreate(savedInstanceState);
        createReminderChannel();
    }

    // Canal des rappels : longue sonnerie de l'appli, sur le volume des alarmes. Android ne laisse plus
    // modifier le son d'un canal après sa création : changer d'identifiant au besoin.
    private void createReminderChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationChannel channel = new NotificationChannel("alarme", "Rappels de tâches", NotificationManager.IMPORTANCE_HIGH);
        channel.setSound(Uri.parse("android.resource://" + getPackageName() + "/raw/alarme"), new AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_ALARM)
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
            .build());
        channel.enableVibration(true);
        NotificationManager manager = getSystemService(NotificationManager.class);
        manager.deleteNotificationChannel("rappels"); // ancien canal au son trop discret
        manager.createNotificationChannel(channel);
    }
}
