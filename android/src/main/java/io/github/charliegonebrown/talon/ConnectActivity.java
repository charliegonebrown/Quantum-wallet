package io.github.charliegonebrown.talon;

import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.util.Base64;
import android.widget.Toast;
import com.solana.mobilewalletadapter.common.crypto.ECDSAKeys;
import com.solana.mobilewalletadapter.walletlib.association.LocalAssociationUri;
import com.solana.mobilewalletadapter.walletlib.scenario.AuthorizeRequest;
import com.solana.mobilewalletadapter.walletlib.scenario.AuthorizedAccount;
import com.solana.mobilewalletadapter.walletlib.scenario.DeauthorizedEvent;
import com.solana.mobilewalletadapter.walletlib.scenario.LocalScenario;
import com.solana.mobilewalletadapter.walletlib.scenario.ReauthorizeRequest;
import com.solana.mobilewalletadapter.walletlib.scenario.SignAndSendTransactionsRequest;
import com.solana.mobilewalletadapter.walletlib.scenario.SignMessagesRequest;
import com.solana.mobilewalletadapter.walletlib.scenario.SignTransactionsRequest;
import java.nio.charset.StandardCharsets;
import java.util.ArrayDeque;
import java.util.Set;
import java.util.function.Consumer;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Opens when a site in the phone's browser, or another app, asks for a Solana wallet in the way
 * that Solana set for phones (Mobile Wallet Adapter). It carries the question to Talon's own page,
 * and the answer back. The page shows who asks, holds the key, and is where everything is
 * approved: nothing is decided here, and there is no key here.
 */
public final class ConnectActivity extends Activity implements TalonPage.Listener {
    /** Browsers, which name the site themselves. What any other app says about itself doesn't count. */
    private static final Set<String> BROWSERS = Set.of("com.android.chrome", "com.chrome.beta", "com.chrome.dev", "com.chrome.canary",
            "org.chromium.chrome", "com.brave.browser", "com.microsoft.emmx", "com.sec.android.app.sbrowser", "com.opera.browser",
            "com.vivaldi.browser", "org.mozilla.firefox");
    /**
     * In milliseconds: how long a site can be silent before Talon's page says what may be the matter, and before
     * this gives up; how long an answer can take, and how long whoever answers can be in another app.
     */
    private static final long SILENT = 2_500, QUIET = 30_000, LONGEST = 600_000, AWAY = 45_000;

    private record Question(JSONObject words, Consumer<JSONObject> then) {}

    private final Handler main = new Handler(Looper.getMainLooper());
    private final Runnable tooLong = this::leave;
    private final ArrayDeque<Question> questions = new ArrayDeque<>();
    /** The one that Talon's page has in front of it. */
    private Question said;
    private SiteLine line;
    private TalonPage page;
    private String app = "";
    private int round, asked;
    private boolean served, left;

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        // Android closed the app in between, and the line to the site with it.
        if (saved != null) finishAndRemoveTask();
        else begin();
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        if (intent.getData() == null) {
            close();
            return;
        }
        // The site asks anew, so what it asked before is over.
        over();
        begin();
    }

    private void begin() {
        LocalAssociationUri from;
        try {
            from = new LocalAssociationUri(getIntent().getData());
            ECDSAKeys.decodeP256PublicKey(from.associationPublicKey);
        } catch (RuntimeException e) {
            finishAndRemoveTask();
            return;
        }
        left = served = false;
        app = opener();
        line = new SiteLine(getApplicationContext(), from, new Asking(++round));
        line.startAsync();
        page = new TalonPage(this, this);
        page.prepare();
        main.postDelayed(page::show, SILENT);
        main.postDelayed(tooLong, QUIET);
    }

    /** The app that opened this one, as Android recorded it, and not as that app's own words have it. */
    private String opener() {
        if (getCallingPackage() != null) return getCallingPackage();
        getIntent().removeExtra(Intent.EXTRA_REFERRER);
        getIntent().removeExtra(Intent.EXTRA_REFERRER_NAME);
        Uri from = getReferrer();
        return from == null || from.getHost() == null ? "unknown" : from.getHost();
    }

    /** Who asks: the site, as the browser names it, or else the app. */
    private String who() {
        String site = line.origin();
        return BROWSERS.contains(app) && site.startsWith("http") ? site : "android-app://" + app;
    }

    // To Talon's page, one question at a time. It opens for the first one: a site that only shows its permission needs no page.

    private void ask(String type, String chain, JSONObject words, Consumer<JSONObject> then) {
        String who = who();
        try {
            words.put("talon", "request").put("id", String.valueOf(++asked)).put("type", type).put("origin", who).put("chain", chain);
            if (who.startsWith("android-app:")) words.put("name", String.valueOf(getPackageManager().getApplicationLabel(getPackageManager().getApplicationInfo(app, 0))));
        } catch (JSONException | PackageManager.NameNotFoundException e) {
            // Then the page shows the app by the name that Android has for it.
        }
        questions.add(new Question(words, then));
        page.show();
        next();
    }

    private void next() {
        Question question = questions.peek();
        if (question == null || question == said || !page.ready()) return;
        said = question;
        page.say(question.words);
    }

    @Override
    public void onReady() {
        onAway(false);
        said = null;
        try {
            if (!served) page.say(new JSONObject().put("talon", "silent"));
        } catch (JSONException e) {
            throw new IllegalStateException(e);
        }
        next();
    }

    @Override
    public void onAnswer(JSONObject answer) {
        Question question = questions.peek();
        if (question == null || !question.words.optString("id").equals(answer.optString("id"))) return;
        questions.remove();
        question.then.accept(answer);
        next();
    }

    /** The bytes that Talon's page gave under this name, or null: no such bytes means no. */
    private static byte[] bytes(JSONObject answer, String name, int length) {
        try {
            byte[] bytes = Base64.decode(answer.optString(name), Base64.DEFAULT);
            return bytes.length == length ? bytes : null;
        } catch (IllegalArgumentException e) {
            return null;
        }
    }

    // What a site can ask.

    private void connect(AuthorizeRequest request) {
        // With a message to sign, for a key that Talon's wallets don't have.
        String type = request.getSignInPayload() == null ? "connect" : "message";
        ask(type, request.getChain(), new JSONObject(), (answer) -> {
            byte[] key = bytes(answer, "key", 32);
            if (key == null) {
                request.completeWithDecline();
                return;
            }
            String address = answer.optString("address");
            AuthorizedAccount account = new AuthorizedAccount(key, address, "base58", "Talon", null,
                    new String[] {"solana:devnet"}, new String[] {"solana:signAndSendTransaction"});
            // Kept by the library, and given back with everything that this site asks later.
            byte[] scope = (who() + "\n" + address).getBytes(StandardCharsets.UTF_8);
            request.completeWithAuthorize(new AuthorizedAccount[] {account}, null, scope, null);
        });
    }

    /** The wallet's address, if this permission was given to whoever is asking now. */
    private String allowed(byte[] scope) {
        String[] given = new String(scope, StandardCharsets.UTF_8).split("\n");
        return given.length == 2 && given[0].equals(who()) ? given[1] : null;
    }

    private void again(ReauthorizeRequest request) {
        if (allowed(request.getAuthorizationScope()) == null) request.completeWithDecline();
        else request.completeWithReauthorize();
    }

    private void send(SignAndSendTransactionsRequest request) {
        String address = allowed(request.getAuthorizationScope());
        int count = request.getPayloads().length;
        if (address == null) request.completeWithAuthorizationNotValid();
        else if (count > SiteLine.MOST_TRANSACTIONS) request.completeWithTooManyPayloads();
        else send(request, address, new byte[count][], 0);
    }

    /** Each transaction gets a yes of its own. The first no ends it. */
    private void send(SignAndSendTransactionsRequest request, String address, byte[][] signatures, int i) {
        if (i == signatures.length) {
            request.completeWithSignatures(signatures);
            return;
        }
        JSONObject words = new JSONObject();
        try {
            words.put("address", address).put("transaction", Base64.encodeToString(request.getPayloads()[i], Base64.NO_WRAP));
            if (signatures.length > 1) words.put("part", (i + 1) + " of " + signatures.length);
        } catch (JSONException e) {
            throw new IllegalStateException(e);
        }
        ask("send", request.getChain(), words, (answer) -> {
            signatures[i] = bytes(answer, "bytes", 64);
            if (signatures[i] != null) send(request, address, signatures, i + 1);
            else if (i > 0) request.completeWithNotSubmitted(signatures);
            else if (answer.optString("error").equals("not-connected")) request.completeWithAuthorizationNotValid();
            else request.completeWithDecline();
        });
    }

    private final class Asking implements LocalScenario.Callbacks {
        private final int mine;

        Asking(int round) {
            mine = round;
        }

        /** On the app's main thread. Or else, when that is over, or the site has asked anew since. */
        private void then(Runnable act, Runnable late) {
            main.post(() -> (!left && mine == round ? act : late).run());
        }

        private void then(Runnable act) {
            then(act, () -> {});
        }

        @Override
        public void onAuthorizeRequest(AuthorizeRequest request) {
            then(() -> connect(request), request::completeWithDecline);
        }

        @Override
        public void onReauthorizeRequest(ReauthorizeRequest request) {
            then(() -> again(request), request::completeWithDecline);
        }

        @Override
        public void onSignAndSendTransactionsRequest(SignAndSendTransactionsRequest request) {
            then(() -> send(request), request::completeWithDecline);
        }

        @Override
        public void onSignMessagesRequest(SignMessagesRequest request) {
            then(() -> ask("message", request.getChain(), new JSONObject(), (answer) -> request.completeWithDecline()), request::completeWithDecline);
        }

        /** Never offered: a transaction that Talon signs is one that Talon sends. */
        @Override
        public void onSignTransactionsRequest(SignTransactionsRequest request) {
            request.completeWithDecline();
        }

        @Override
        public void onDeauthorizedEvent(DeauthorizedEvent event) {
            event.complete();
        }

        @Override
        public void onScenarioServingClients() {
            then(() -> {
                served = true;
                main.removeCallbacks(tooLong);
                main.postDelayed(tooLong, LONGEST);
            });
        }

        @Override
        public void onScenarioServingComplete() {
            then(ConnectActivity.this::leave);
        }

        @Override
        public void onScenarioError() {
            then(ConnectActivity.this::leave);
        }

        @Override
        public void onScenarioReady() {}

        @Override
        public void onScenarioComplete() {}

        @Override
        public void onScenarioTeardownComplete() {}

        @Override
        public void onLowPowerAndNoConnection() {}
    }

    // And back to the site.

    @Override
    public void onLeave() {
        leave();
    }

    /** Someone who doesn't come back to the question means no, and the site needn't wait for them. */
    @Override
    public void onAway(boolean away) {
        if (away) Reminder.in(this, AWAY, this::leave);
        else Reminder.none(this);
    }

    @Override
    public void onFailed() {
        Toast.makeText(this, R.string.no_browser, Toast.LENGTH_LONG).show();
        leave();
    }

    @Override
    protected void onResume() {
        super.onResume();
        // Talon's page was in front, and its owner closed it.
        if (page != null && page.shown()) close();
    }

    @Override
    protected void onStop() {
        super.onStop();
        if (page != null) page.seen();
    }

    /** What is still open gets a no. */
    private void over() {
        if (left || line == null) return;
        left = true;
        Reminder.none(this);
        main.removeCallbacksAndMessages(null);
        for (Question open; (open = questions.poll()) != null; ) open.then.accept(new JSONObject());
        said = null;
        // Chrome may still be asking whether the site can speak to this app at all. When it then does, a no sets it free to ask anew.
        line.closeIn(served ? 1_000 : 10_000);
        page.close();
    }

    private void close() {
        over();
        finishAndRemoveTask();
    }

    /** Closes, with Talon's page, which is on top of this. */
    private void leave() {
        if (left) return;
        over();
        int mine = round;
        page.whenSeen(() -> {
            if (mine == round && !isFinishing() && !isDestroyed()) shut();
        });
    }

    private void shut() {
        if (isTaskRoot() || !page.shown()) finishAndRemoveTask();
        // In a window that belongs to the app that asks, nothing goes with this one. It comes to the front, and what is on top closes.
        else startActivity(new Intent(this, ConnectActivity.class).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP));
    }

    @Override
    protected void onDestroy() {
        over();
        super.onDestroy();
    }
}
