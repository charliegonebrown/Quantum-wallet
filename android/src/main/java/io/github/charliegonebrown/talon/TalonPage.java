package io.github.charliegonebrown.talon;

import android.app.Activity;
import android.content.ComponentName;
import android.content.Context;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.widget.ImageView;
import androidx.browser.customtabs.CustomTabColorSchemeParams;
import androidx.browser.customtabs.CustomTabsCallback;
import androidx.browser.customtabs.CustomTabsClient;
import androidx.browser.customtabs.CustomTabsServiceConnection;
import androidx.browser.customtabs.CustomTabsSession;
import androidx.browser.trusted.ScreenOrientation;
import androidx.browser.trusted.TrustedWebActivityIntentBuilder;
import com.google.androidbrowserhelper.trusted.TwaProviderPicker;
import com.google.androidbrowserhelper.trusted.splashscreens.PwaWrapperSplashScreenStrategy;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Talon's page in this phone's browser, where the wallet and its key are. The browser makes a line
 * between the page and this app, once it has checked that Talon's site vouches for the app
 * (public/.well-known/assetlinks.json). No other page and no other app can speak on it.
 */
final class TalonPage extends CustomTabsCallback {
    interface Listener {
        /** The page is there and listens. Again if it was left and came back. */
        void onReady();

        void onAnswer(JSONObject answer);

        /** Its owner wants to go back to the site. */
        void onLeave();

        /** Its owner went to another app, or came back from there. */
        void onAway(boolean away);

        void onFailed();
    }

    private final Activity activity;
    private final Context context;
    private final Listener listener;
    private final Uri site;
    private final TrustedWebActivityIntentBuilder page;
    private final PwaWrapperSplashScreenStrategy falcon;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final Runnable knock = this::knock;
    private CustomTabsSession session;
    private Runnable leaving;
    private int refused;
    private boolean bound, prepared, wanted, shown, seen, heard, over;

    TalonPage(Activity activity, Listener listener) {
        this.activity = activity;
        this.listener = listener;
        context = activity.getApplicationContext();
        int ink = activity.getColor(R.color.ink);
        site = Uri.parse(activity.getString(R.string.site));
        page = new TrustedWebActivityIntentBuilder(Uri.parse(site + "/connect#app"))
                .setDefaultColorSchemeParams(new CustomTabColorSchemeParams.Builder().setToolbarColor(ink).setNavigationBarColor(ink).build())
                .setScreenOrientation(ScreenOrientation.PORTRAIT);
        falcon = new PwaWrapperSplashScreenStrategy(activity, R.drawable.falcon, ink, ImageView.ScaleType.CENTER, null, 150,
                activity.getPackageName() + ".files", true);
    }

    private final CustomTabsServiceConnection browser = new CustomTabsServiceConnection() {
        @Override
        public void onCustomTabsServiceConnected(ComponentName name, CustomTabsClient client) {
            if (over || session != null) return;
            client.warmup(0);
            session = client.newSession(TalonPage.this);
            if (session == null) {
                listener.onFailed();
                return;
            }
            falcon.configureTwaBuilder(page, session, () -> {
                prepared = true;
                launch();
            });
        }

        @Override
        public void onServiceDisconnected(ComponentName name) {}
    };

    /** Gets ready, in the browser that the rest of the app uses too: the wallet is in that one. */
    void prepare() {
        TwaProviderPicker.Action found = TwaProviderPicker.pickProvider(activity.getPackageManager());
        if (found.launchMode == TwaProviderPicker.LaunchMode.TRUSTED_WEB_ACTIVITY) {
            falcon.onTwaLaunchInitiated(found.provider, page);
            bound = CustomTabsClient.bindCustomTabsService(context, found.provider, browser);
        }
        if (!bound) main.post(listener::onFailed);
    }

    void show() {
        wanted = true;
        launch();
    }

    private void launch() {
        if (over || shown || !prepared || !wanted) return;
        shown = true;
        page.build(session).launchTrustedWebActivity(activity);
        main.postDelayed(this::seen, 5000);
    }

    boolean shown() {
        return shown;
    }

    boolean ready() {
        return heard && !over;
    }

    void say(JSONObject words) {
        if (ready()) session.postMessage(words.toString(), null);
    }

    /** Says nothing from here on, and hears nothing. The page itself closes with the window that it is in. */
    void close() {
        if (over) return;
        over = true;
        main.removeCallbacks(knock);
        falcon.destroy();
        // Without this the browser would show its address bar, and the window takes a moment to close.
        if (bound) main.postDelayed(() -> context.unbindService(browser), 5000);
    }

    /** At once, unless the page is on its way to the front. Closed while it opens, it takes Chrome down with it, or stays behind. */
    void whenSeen(Runnable then) {
        if (!shown || seen) then.run();
        else leaving = then;
    }

    /** The page is in front: nothing can be seen of this app any more, or that should have been so long ago. */
    void seen() {
        if (!shown) return;
        seen = true;
        Runnable then = leaving;
        leaving = null;
        if (then != null) then.run();
    }

    /** Asks the browser for the line, until the page says that it hears: it may still be starting. Some browsers have no such thing. */
    private void knock() {
        if (heard || over) return;
        refused = session.requestPostMessageChannel(site, site, new Bundle()) ? 0 : refused + 1;
        if (refused < 8) main.postDelayed(knock, 700);
        else listener.onFailed();
    }

    @Override
    public void onNavigationEvent(int event, Bundle extras) {
        if (over || (event != NAVIGATION_STARTED && event != NAVIGATION_FINISHED)) return;
        // With each page that loads, the line to the one before is gone.
        heard = false;
        main.removeCallbacks(knock);
        if (event == NAVIGATION_FINISHED) knock();
    }

    @Override
    public void onPostMessage(String message, Bundle extras) {
        if (over) return;
        JSONObject words;
        try {
            words = new JSONObject(message);
        } catch (JSONException e) {
            return;
        }
        switch (words.optString("talon")) {
            case "ready" -> {
                heard = true;
                listener.onReady();
            }
            case "answer" -> listener.onAnswer(words);
            case "away" -> listener.onAway(true);
            case "here" -> listener.onAway(false);
            case "leave" -> listener.onLeave();
            default -> {}
        }
    }
}
