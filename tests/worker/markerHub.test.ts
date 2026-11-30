// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { MarkerHub } from '../../worker/markerHub';
import { durableMarkerBell } from '../../worker/store';

// The doorbell (plan section 21, W6): a Durable Object holding the marking computer's WebSocket. A ring sends "job"
// to it; nothing is sent on a timer.

interface FakeSocket {
  sent: string[];
  closed: number | null;
  send(message: string): void;
  close(code?: number): void;
}
const socket = (): FakeSocket => {
  const made: FakeSocket = {
    sent: [],
    closed: null,
    send(message) {
      made.sent.push(message);
    },
    close(code = 1000) {
      made.closed = code;
    },
  };
  return made;
};

function hub(sockets: FakeSocket[]) {
  return new MarkerHub({ acceptWebSocket: (each) => sockets.push(each as FakeSocket), getWebSockets: () => sockets });
}

describe('MarkerHub', () => {
  it('a ring sends "job" to the connected computer, and says how many it reached', async () => {
    const one = socket();
    const reply = await hub([one]).fetch(new Request('https://marker-hub/ring', { method: 'POST' }));
    expect(await reply.json()).toEqual({ rung: 1 });
    expect(one.sent).toEqual(['job']);
    expect(await (await hub([]).fetch(new Request('https://marker-hub/ring', { method: 'POST' }))).json()).toEqual({ rung: 0 });
  });

  it('answers a ping with pong, and refuses a plain request to connect', async () => {
    const one = socket();
    const object = hub([one]);
    await object.webSocketMessage(one, 'ping');
    expect(one.sent).toEqual(['pong']);
    expect((await object.fetch(new Request('https://marker-hub/socket'))).status).toBe(426);
  });

  it('the bell rings the one object named home', async () => {
    const asked: string[] = [];
    const bell = durableMarkerBell({
      idFromName: (name) => `id:${name}`,
      get: (id) => ({
        fetch: async (request) => {
          asked.push(`${String(id)} ${typeof request === 'string' ? request : request.url}`);
          return new Response('{}');
        },
      }),
    });
    await bell.ring();
    expect(asked).toEqual(['id:home https://marker-hub/ring']);
  });
});
