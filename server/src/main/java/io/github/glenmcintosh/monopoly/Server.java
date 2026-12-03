package io.github.glenmcintosh.monopoly;

import org.eclipse.jetty.server.NetworkConnector;
import org.eclipse.jetty.servlet.ServletContextHandler;
import org.eclipse.jetty.websocket.server.config.JettyWebSocketServletContainerInitializer;

public class Server {
    public static org.eclipse.jetty.server.Server create(int port, LobbyService lobby) {
        org.eclipse.jetty.server.Server server = new org.eclipse.jetty.server.Server(port);
        ServletContextHandler context = new ServletContextHandler(ServletContextHandler.SESSIONS);
        context.setContextPath("/");
        server.setHandler(context);
        JettyWebSocketServletContainerInitializer.configure(context, (servletContext, container) ->
            container.addMapping("/", (request, response) -> new LobbyWebSocket(lobby))
        );
        return server;
    }

    public static void main(String[] args) throws Exception {
        int port = Integer.parseInt(System.getenv().getOrDefault("LOBBY_PORT", "8080"));
        long grace = Long.parseLong(System.getenv().getOrDefault("LOBBY_RECONNECT_GRACE_MS", "15000"));
        boolean devTools = Boolean.parseBoolean(System.getenv().getOrDefault("LOBBY_DEV_TOOLS", "false"));
        try (LobbyService lobby = new LobbyService(grace, devTools)) {
            org.eclipse.jetty.server.Server server = create(port, lobby);
            server.setStopAtShutdown(true);
            try {
                server.start();
                System.out.println("Lobby listening on port " + ((NetworkConnector) server.getConnectors()[0]).getLocalPort());
                server.join();
            } finally { server.stop(); }
        }
    }
}
