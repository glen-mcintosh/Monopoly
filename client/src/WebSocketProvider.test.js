import React, { useEffect, useState } from 'react';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom';
import { WebSocketProvider, useWebSocket } from './WebSocketProvider';

let sockets;
const OriginalWebSocket = global.WebSocket;
beforeEach(() => {
  sockets = [];
  global.WebSocket = class {
    static OPEN = 1;
    constructor(url) { this.url = url; this.readyState = 0; this.close = jest.fn(); this.send = jest.fn(); sockets.push(this); }
  };
});
afterEach(() => { global.WebSocket = OriginalWebSocket; });
const Consumer = () => {
  const { connectionStatus, isConnected, sendMessage, subscribe } = useWebSocket();
  const [message, setMessage] = useState('');
  const [sent, setSent] = useState(null);
  useEffect(() => subscribe('lobbyUpdate', payload => setMessage(payload.join(','))), [subscribe]);
  return <><p>{connectionStatus}</p><p>{isConnected ? 'online' : 'offline'}</p><p>{message}</p>
    <button onClick={() => setSent(sendMessage('joinLobby', { userId: 'test-user' }))}>Send</button>
    {sent !== null && <p>{sent ? 'sent' : 'not sent'}</p>}</>;
};

test('reports connecting, connected, and disconnected states and only sends on an open socket', () => {
  render(<WebSocketProvider url="ws://test"><Consumer /></WebSocketProvider>);
  expect(screen.getByText('connecting')).toBeInTheDocument();
  userEvent.click(screen.getByRole('button', { name: 'Send' }));
  expect(screen.getByText('not sent')).toBeInTheDocument();
  act(() => { sockets[0].readyState = 1; sockets[0].onopen(); });
  expect(screen.getByText('online')).toBeInTheDocument();
  userEvent.click(screen.getByRole('button', { name: 'Send' }));
  expect(sockets[0].send).toHaveBeenCalledWith(JSON.stringify({ type: 'joinLobby', payload: { userId: 'test-user' } }));
  expect(screen.getByText('sent')).toBeInTheDocument();
  act(() => sockets[0].onclose());
  expect(screen.getByText('disconnected')).toBeInTheDocument();
});

test('handles errors and preserves message subscriptions across connection renders', () => {
  render(<WebSocketProvider url="ws://test"><Consumer /></WebSocketProvider>);
  act(() => sockets[0].onopen());
  act(() => sockets[0].onmessage({ data: JSON.stringify({ type: 'lobbyUpdate', payload: ['alice'] }) }));
  expect(screen.getByText('alice')).toBeInTheDocument();
  act(() => sockets[0].onerror());
  expect(screen.getByText('disconnected')).toBeInTheDocument();
});

test('cleans up the old socket when the URL changes without closing the replacement', () => {
  const view = render(<WebSocketProvider url="ws://first"><Consumer /></WebSocketProvider>);
  view.rerender(<WebSocketProvider url="ws://second"><Consumer /></WebSocketProvider>);
  expect(sockets).toHaveLength(2);
  expect(sockets[0].close).toHaveBeenCalledTimes(1);
  expect(sockets[0].onclose).toBeNull();
  expect(sockets[1].close).not.toHaveBeenCalled();
  act(() => sockets[1].onopen());
  expect(screen.getByText('connected')).toBeInTheDocument();
  view.unmount();
  expect(sockets[1].close).toHaveBeenCalledTimes(1);
});
