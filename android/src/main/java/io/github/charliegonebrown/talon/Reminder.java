package io.github.charliegonebrown.talon;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.SystemClock;

/**
 * Does something in a while, even with the app off the screen: Android stops its own clock there
 * after some seconds, but still delivers this.
 */
public final class Reminder extends BroadcastReceiver {
    private static Runnable then;

    static void in(Context context, long moment, Runnable what) {
        then = what;
        context.getSystemService(AlarmManager.class).set(AlarmManager.ELAPSED_REALTIME, SystemClock.elapsedRealtime() + moment, itself(context));
    }

    static void none(Context context) {
        then = null;
        context.getSystemService(AlarmManager.class).cancel(itself(context));
    }

    private static PendingIntent itself(Context context) {
        return PendingIntent.getBroadcast(context, 0, new Intent(context, Reminder.class), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        Runnable what = then;
        then = null;
        if (what != null) what.run();
    }
}
