// The doorbell to the marking computer at home (plan section 21, W6). One Durable Object, named "home", holds the
// computer's WebSocket. The socket is hibernatable: while nothing happens the object sleeps and costs nothing, and
// the computer's pings are answered by the runtime itself without waking it. A new photo job rings the bell: every
// connected socket gets the message "job", and the computer then claims jobs over HTTPS until none are left.
// The Worker has already checked the computer's key before a socket request reaches here; the ring comes only from
// the Worker itself (a Durable Object has no public address).

interface HubSocket {
  send(message: string): void;
  close(code?: number, reason?: string): void;
}

interface HubState {
  acceptWebSocket(socket: HubSocket): void;
  getWebSockets(): HubSocket[];
  setWebSocketAutoResponse?(pair: unknown): void;
}

interface Runtime {
  WebSocketPair?: new () => Record<0 | 1, HubSocket>;
  WebSocketRequestResponsePair?: new (request: string, response: string) => unknown;
}

export class MarkerHub {
  private readonly state: HubState;

  constructor(state: HubState) {
    this.state = state;
    const runtime = globalThis as unknown as Runtime;
    // "ping" is answered "pong" without waking the object.
    if (runtime.WebSocketRequestResponsePair && state.setWebSocketAutoResponse) state.setWebSocketAutoResponse(new runtime.WebSocketRequestResponsePair('ping', 'pong'));
  }

  async fetch(request: Request): Promise<Response> {
    const path = new URL(request.url).pathname;
    if (path === '/ring' && request.method === 'POST') {
      let rung = 0;
      for (const socket of this.state.getWebSockets()) {
        try {
          socket.send('job');
          rung += 1;
        } catch {
          // A socket that is closing: the computer claims waiting jobs when it connects again.
        }
      }
      return new Response(JSON.stringify({ rung }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if ((request.headers.get('Upgrade') ?? '').toLowerCase() !== 'websocket') return new Response('websocket only', { status: 426 });
    const Pair = (globalThis as unknown as Runtime).WebSocketPair;
    if (!Pair) return new Response('no websockets here', { status: 500 });
    const pair = new Pair();
    // One computer at home: a new connection replaces any older one left half open.
    for (const old of this.state.getWebSockets()) {
      try {
        old.close(1000, 'replaced');
      } catch {
        // Already closed.
      }
    }
    this.state.acceptWebSocket(pair[1]);
    return new Response(null, { status: 101, webSocket: pair[0] } as ResponseInit);
  }

  // Pings come here only where the runtime cannot answer them itself.
  async webSocketMessage(socket: HubSocket, message: string | ArrayBuffer): Promise<void> {
    if (message === 'ping') socket.send('pong');
  }

  async webSocketClose(socket: HubSocket, code: number): Promise<void> {
    try {
      socket.close(code === 1005 || code === 1006 ? 1000 : code, 'closed');
    } catch {
      // Already closed.
    }
  }
}
