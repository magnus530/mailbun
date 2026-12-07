import type { OAuthProvider } from "@mailclient/shared";

// In-memory store of pending OAuth flows. Each /authorize call creates an
// entry keyed by state; /callback consumes it. Entries auto-expire after 10
// minutes to avoid leaks if the user abandons the flow.

interface PendingFlow {
  provider: OAuthProvider;
  verifier: string;
  createdAt: number;
  // The OAuth client the flow was started with — the code can only be
  // redeemed by that same client.
  clientId: string;
  clientSecret: string | null;
}

const store = new Map<string, PendingFlow>();
const TTL_MS = 10 * 60_000;

export const stateStore = {
  put(state: string, flow: PendingFlow) {
    store.set(state, flow);
  },
  take(state: string): PendingFlow | null {
    const v = store.get(state);
    if (!v) return null;
    store.delete(state);
    if (Date.now() - v.createdAt > TTL_MS) return null;
    return v;
  },
  sweep() {
    const now = Date.now();
    for (const [k, v] of store) {
      if (now - v.createdAt > TTL_MS) store.delete(k);
    }
  },
};

setInterval(() => stateStore.sweep(), 60_000).unref();
