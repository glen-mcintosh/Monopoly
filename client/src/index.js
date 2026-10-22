import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { WebSocketProvider } from "./WebSocketProvider";
import { BrowserRouter } from "react-router-dom";

const WS_URL = process.env.REACT_APP_WS_URL || "ws://localhost:8080";

const root = ReactDOM.createRoot(document.getElementById("root"));
root.render(
  <React.StrictMode>
    <BrowserRouter>
      <WebSocketProvider url={WS_URL}>
        <App />
      </WebSocketProvider>
    </BrowserRouter>
  </React.StrictMode>
);


