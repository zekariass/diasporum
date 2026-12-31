/**
 * Manual Jest mock for `centrifuge` — prevents real sockets in tests. Jest
 * uses it automatically for every suite (it sits next to node_modules);
 * suites that drive realtime events import `__state` to reach the clients
 * the service created, push publications and move connection states.
 */

type Listener = (ctx: unknown) => void;

export const State = {
  Disconnected: 'disconnected',
  Connecting: 'connecting',
  Connected: 'connected',
} as const;

type StateName = (typeof State)[keyof typeof State];

export class UnauthorizedError extends Error {
  constructor(message?: string) {
    super(message);
    this.name = 'UnauthorizedError';
  }
}

const state = { instances: [] as FakeCentrifuge[] };

class FakeCentrifuge {
  state: StateName = State.Disconnected;
  connectCalls = 0;
  disconnected = false;
  private listeners = new Map<string, Listener[]>();

  constructor(
    public endpoint: string,
    public options: { token?: string; getToken?: (ctx: object) => Promise<string> } = {},
  ) {
    state.instances.push(this);
  }

  on(event: string, listener: Listener) {
    this.listeners.set(event, [...(this.listeners.get(event) ?? []), listener]);
    return this;
  }

  off(event: string, listener: Listener) {
    this.listeners.set(event, (this.listeners.get(event) ?? []).filter(l => l !== listener));
    return this;
  }

  removeAllListeners(event?: string) {
    if (event) this.listeners.delete(event); else this.listeners.clear();
    return this;
  }

  listenerCount(event: string) {
    return this.listeners.get(event)?.length ?? 0;
  }

  emit(event: string, ctx: unknown) {
    (this.listeners.get(event) ?? []).forEach(l => l(ctx));
    return true;
  }

  /** Moves to a state and emits 'state' like the SDK does. */
  setState(newState: StateName) {
    const oldState = this.state;
    if (oldState === newState) return;
    this.state = newState;
    this.emit('state', { newState, oldState });
  }

  /** A publication on a server-side subscription channel. */
  publish(channel: string, data: unknown) {
    this.emit('publication', { channel, data });
  }

  connect() {
    this.connectCalls++;
    this.disconnected = false;
    this.setState(State.Connecting);
  }

  disconnect() {
    this.disconnected = true;
    this.setState(State.Disconnected);
  }
}

/** The live client (the last one created and not disconnected), if any. */
function live(): FakeCentrifuge | undefined {
  return [...state.instances].reverse().find(i => !i.disconnected);
}

/** A valid body of POST /api/v1/realtime/token, for the apiClient mock. */
export function realtimeToken(userId = 'u1') {
  return {
    token: `jwt-${userId}`,
    url: 'wss://rt.test/connection/websocket',
    expiresAt: '2030-01-01T00:00:00Z',
  };
}

export const __state = state;
export const __live = live;
export { FakeCentrifuge as Centrifuge };
export default { Centrifuge: FakeCentrifuge, State, UnauthorizedError };
