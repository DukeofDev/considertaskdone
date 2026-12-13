package com.considertaskdone.app;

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
        registerPlugin(DictationPlugin.class);
        super.onCreate(savedInstanceState);
        createReminderChannel();
    }

    // Canal des rappels : le son « envolée » de l'appli, sur le volume des notifications. Android ne laisse plus
    // modifier le son d'un canal après sa création : changer d'identifiant au besoin.
    private void createReminderChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationChannel channel = new NotificationChannel("envolee", getString(R.string.reminder_channel), NotificationManager.IMPORTANCE_HIGH);
        channel.setSound(Uri.parse("android.resource://" + getPackageName() + "/raw/envolee"), new AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_NOTIFICATION)
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
            .build());
        channel.enableVibration(true);
        NotificationManager manager = getSystemService(NotificationManager.class);
        manager.deleteNotificationChannel("rappels"); // anciens essais : trop discret, puis trop brusque
        manager.deleteNotificationChannel("alarme");
        manager.createNotificationChannel(channel);
    }
}
