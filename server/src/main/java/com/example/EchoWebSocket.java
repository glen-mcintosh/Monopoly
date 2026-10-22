package com.example;

import org.eclipse.jetty.websocket.api.Session;
import org.eclipse.jetty.websocket.api.annotations.*;

import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;

@WebSocket
public class EchoWebSocket {
    private static final Set<Session> sessions = ConcurrentHashMap.newKeySet();
    private static final Set<String> userIds = ConcurrentHashMap.newKeySet();

    @OnWebSocketConnect
    public void onConnect(Session user) {
        sessions.add(user);
        System.out.println("Connected: " + user);
        // A refreshed page needs the current roster before it can recognize its saved ID.
        broadcastLobby();
    }

    @OnWebSocketMessage
    public void onMessage(Session user, String message) {
        System.out.println("Received message: " + message);
        try {
            if (message.contains("joinLobby")) {
                String userId = extractUserId(message);
                if (userId != null) {
                    userIds.add(userId);
                    broadcastLobby();
                }

            } else if (message.contains("clearLobby")) {
                userIds.clear();
                broadcastLobby();
            }

        } catch (Exception e) {
            e.printStackTrace();
        }
    }

    @OnWebSocketClose
    public void onClose(Session user, int statusCode, String reason) {
        sessions.remove(user);
        System.out.println("Connection closed: " + user);
    }

    private void broadcastLobby() {
        String payload = "{\"type\": \"lobbyUpdate\", \"payload\": " + userIdsToJson() + "}";
        for (Session session : sessions) {
            if (session.isOpen()) {
                try {
                    session.getRemote().sendString(payload);
                } catch (Exception e) {
                    e.printStackTrace();
                }
            }
        }
    }

    private String extractUserId(String message) {
        int i = message.indexOf("\"userId\":\"");
        if (i != -1) {
            int start = i + 10;
            int end = message.indexOf("\"", start);
            if (end != -1)
                return message.substring(start, end);
        }
        return null;
    }

    private String userIdsToJson() {
        StringBuilder sb = new StringBuilder("[");
        boolean first = true;
        for (String id : userIds) {
            if (!first)
                sb.append(",");
            sb.append("\"").append(id).append("\"");
            first = false;
        }
        sb.append("]");
        return sb.toString();
    }
}
