package io.github.charliegonebrown.tester;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.util.Base64;
import android.util.Log;
import android.widget.TextView;
import com.solana.mobilewalletadapter.clientlib.protocol.MobileWalletAdapterClient;
import com.solana.mobilewalletadapter.clientlib.scenario.LocalAssociationIntentCreator;
import com.solana.mobilewalletadapter.clientlib.scenario.LocalAssociationScenario;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Asks a wallet with Solana's library for apps, which opens it in the app's own window. What it got
 * goes to the phone's log, where android/connect.mjs reads it.
 */
public final class Asker extends Activity {
    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        TextView text = new TextView(this);
        text.setText("An app on the phone");
        text.setPadding(80, 300, 80, 80);
        text.setTextSize(28);
        setContentView(text);
        if (saved == null) ask(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        ask(intent);
    }

    private void ask(Intent asked) {
        String token = asked.getStringExtra("token"), payment = asked.getStringExtra("payment");
        LocalAssociationScenario line = new LocalAssociationScenario(90_000);
        startActivityForResult(LocalAssociationIntentCreator.createAssociationIntent(null, line.getPort(), line.getSession()), 1);
        new Thread(() -> {
            JSONObject got = new JSONObject();
            try {
                try {
                    MobileWalletAdapterClient wallet = line.start().get();
                    // An app can say about itself whatever it likes.
                    var given = wallet.authorize(Uri.parse("https://jup.ag"), null, "Jupiter", "solana:devnet", token, null, null, null).get();
                    got.put("token", given.authToken).put("key", Base64.encodeToString(given.accounts[0].publicKey, Base64.NO_WRAP));
                    if (payment != null) got.put("signature", wallet.signAndSendTransactions(new byte[][] {Base64.decode(payment, 0)}, null, null, null, null, null).get().signatures[0].length);
                } catch (Exception e) {
                    got.put("error", String.valueOf(e.getCause() == null ? e : e.getCause()));
                }
                line.close();
            } catch (JSONException e) {
                throw new IllegalStateException(e);
            }
            Log.i("Tester", got.toString());
        }).start();
    }
}
