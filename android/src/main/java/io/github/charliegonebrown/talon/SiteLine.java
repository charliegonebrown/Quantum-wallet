package io.github.charliegonebrown.talon;

import android.content.Context;
import android.util.Log;
import com.solana.mobilewalletadapter.common.WebSocketsTransportContract;
import com.solana.mobilewalletadapter.common.protocol.MessageReceiver;
import com.solana.mobilewalletadapter.common.protocol.MessageSender;
import com.solana.mobilewalletadapter.common.protocol.SessionProperties;
import com.solana.mobilewalletadapter.common.util.NotifyingCompletableFuture;
import com.solana.mobilewalletadapter.walletlib.association.LocalAssociationUri;
import com.solana.mobilewalletadapter.walletlib.authorization.AuthIssuerConfig;
import com.solana.mobilewalletadapter.walletlib.protocol.MobileWalletAdapterConfig;
import com.solana.mobilewalletadapter.walletlib.scenario.LocalScenario;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.nio.ByteBuffer;
import java.util.List;
import org.java_websocket.WebSocket;
import org.java_websocket.drafts.Draft_6455;
import org.java_websocket.handshake.ClientHandshake;
import org.java_websocket.protocols.Protocol;
import org.java_websocket.server.WebSocketServer;

/**
 * The line between a site in this phone's browser and this app, open while the site is asking. It
 * never leaves the phone. Solana's own library checks who may speak on it, encrypts it, and keeps
 * what each site was allowed. It passes over one thing the browser says, which site is at the
 * other end, so the listening is done here.
 */
final class SiteLine extends LocalScenario {
    /** At once, for one yes each. */
    static final int MOST_TRANSACTIONS = 10;
    private static final int MOST_BYTES = 1 << 18;

    private final List<SessionProperties.ProtocolVersion> versions;
    private final Server server;
    private volatile String origin;
    private boolean closed;

    SiteLine(Context context, LocalAssociationUri asked, Callbacks callbacks) {
        super(context,
                new MobileWalletAdapterConfig(MOST_TRANSACTIONS, 0,
                        new Object[] {MobileWalletAdapterConfig.LEGACY_TRANSACTION_VERSION, 0}, 0, new String[0]),
                new AuthIssuerConfig("talon"), callbacks, asked.associationPublicKey);
        versions = asked.associationProtocolVersions;
        server = new Server(asked.port);
        // The library throws on some words that no site should send. That ends the line, not the app.
        mIoHandler.post(() -> Thread.currentThread().setUncaughtExceptionHandler((thread, e) -> {
            Log.w("Talon", "The line to the site broke", e);
            mCallbacks.onScenarioError();
            stop();
        }));
    }

    /** The site at the other end, as the browser names it. Empty if whoever is there isn't in one. */
    String origin() {
        return origin == null ? "" : origin;
    }

    @Override
    public List<SessionProperties.ProtocolVersion> getAssociationProtocolVersions() {
        return versions;
    }

    @Override
    public NotifyingCompletableFuture<String> startAsync() {
        NotifyingCompletableFuture<String> established = super.startAsync();
        server.start();
        return established;
    }

    @Override
    public void close() {
        closeIn(0);
    }

    /** In that many milliseconds, so that the last answer still arrives. */
    synchronized void closeIn(long moment) {
        if (closed) return;
        closed = true;
        mIoHandler.postDelayed(() -> {
            mCallbacks.onScenarioComplete();
            stop();
            mCallbacks.onScenarioTeardownComplete();
        }, moment);
        mIoHandler.postDelayed(mIoLooper::quitSafely, moment + 5000);
    }

    private void stop() {
        try {
            server.stop(1000);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
    }

    /** Hears this phone only. */
    private final class Server extends WebSocketServer {
        Server(int port) {
            super(new InetSocketAddress(WebSocketsTransportContract.WEBSOCKETS_LOCAL_HOST, port), 1,
                    List.of(new Draft_6455(List.of(), List.of(new Protocol(WebSocketsTransportContract.WEBSOCKETS_PROTOCOL)), MOST_BYTES)));
            setReuseAddr(true);
            setConnectionLostTimeout(45);
        }

        @Override
        public void onStart() {
            mIoHandler.post(mCallbacks::onScenarioReady);
        }

        @Override
        public void onOpen(WebSocket socket, ClientHandshake hello) {
            // Browsers put the site here themselves, and no page can change it.
            socket.setAttachment(new End(socket, hello.getFieldValue("Origin")));
        }

        @Override
        public void onMessage(WebSocket socket, ByteBuffer message) {
            byte[] bytes = new byte[message.remaining()];
            message.get(bytes);
            socket.<End>getAttachment().heard(bytes);
        }

        @Override
        public void onMessage(WebSocket socket, String message) {
            socket.close();
        }

        @Override
        public void onClose(WebSocket socket, int code, String reason, boolean remote) {
            End end = socket.getAttachment();
            if (end != null) end.gone();
        }

        @Override
        public void onError(WebSocket socket, Exception e) {
            Log.w("Talon", "The line to the site", e);
            if (socket == null) mIoHandler.post(mCallbacks::onScenarioError);
        }
    }

    /** Someone at the other end. Nothing they say counts before they prove to hold the key that this app was opened with. */
    private final class End implements MessageSender {
        private final WebSocket socket;
        private final String from;
        private MessageReceiver session;

        End(WebSocket socket, String from) {
            this.socket = socket;
            this.from = from;
        }

        synchronized void heard(byte[] bytes) {
            if (bytes.length == 0) return;
            if (session == null) {
                session = createMessageReceiver();
                session.receiverConnected(this);
            }
            session.receiverMessageReceived(bytes);
        }

        /** The library's first word to them comes when it has seen that proof. All its answers follow this way. */
        @Override
        public synchronized void send(byte[] bytes) throws IOException {
            if (origin == null) origin = from;
            if (!origin.equals(from)) {
                socket.close();
                throw new IOException("Another site on the same line");
            }
            try {
                socket.send(bytes);
            } catch (RuntimeException e) {
                throw new IOException(e);
            }
        }

        synchronized void gone() {
            if (session != null) session.receiverDisconnected();
            session = null;
        }
    }
}
