package io.github.glenmcintosh.monopoly;

import org.eclipse.jetty.websocket.api.Session;
import org.eclipse.jetty.websocket.api.annotations.*;
import java.io.IOException;

@WebSocket
public class LobbyWebSocket implements LobbyService.Connection {
    private final LobbyService lobby;
    private Session session;

    public LobbyWebSocket(LobbyService lobby) { this.lobby = lobby; }

    @OnWebSocketConnect public void onConnect(Session session) {
        this.session = session;
        lobby.connect(this);
    }
    @OnWebSocketMessage public void onMessage(String message) { lobby.handle(this, message); }
    @OnWebSocketClose public void onClose(int statusCode, String reason) { lobby.disconnect(this); }
    @OnWebSocketError public void onError(Throwable failure) { lobby.disconnect(this); }
    @Override public void send(String message) throws IOException {
        if (session == null || !session.isOpen()) throw new IOException("Connection closed");
        session.getRemote().sendString(message);
    }
}
