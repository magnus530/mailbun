import { useCallback, useEffect, useRef, useState } from "react";
import type { OAuthProvider, ServerEvent } from "@mailclient/shared";
import { socket } from "./socket";

// Browser-based OAuth sign-in. The provider's page opens in the system
// browser (Electron routes window.open there; in web mode it's a new tab),
// and the server reports the outcome over the socket — so the app can sit on
// a "finish in your browser" screen and react the moment it's done.

export type OAuthSignInState =
  | { phase: "idle" }
  | { phase: "waiting"; provider: OAuthProvider; url: string }
  | { phase: "done"; provider: OAuthProvider; email: string; accountId: number }
  | { phase: "failed"; provider: OAuthProvider; error: string; detail?: string };

export function oauthStartUrl(
  provider: OAuthProvider,
  opts: { loginHint?: string; accountId?: number } = {},
): string {
  const qs = new URLSearchParams();
  if (opts.loginHint?.includes("@")) qs.set("login_hint", opts.loginHint.trim());
  if (opts.accountId != null) qs.set("account", String(opts.accountId));
  const query = qs.toString();
  const path = `/api/oauth/${provider}/start${query ? `?${query}` : ""}`;
  return new URL(path, window.location.href).toString();
}

export function openExternal(url: string) {
  window.open(url, "_blank", "noopener,noreferrer");
}

export function useOAuthSignIn() {
  const [state, setState] = useState<OAuthSignInState>({ phase: "idle" });
  const stateRef = useRef(state);
  stateRef.current = state;

  useEffect(() => {
    socket.start();
    const off = socket.on((ev: ServerEvent) => {
      const cur = stateRef.current;
      if (cur.phase !== "waiting") return;
      if (ev.type === "oauth:done" && ev.provider === cur.provider) {
        setState({ phase: "done", provider: ev.provider, email: ev.email, accountId: ev.accountId });
      } else if (ev.type === "oauth:failed" && ev.provider === cur.provider) {
        setState({ phase: "failed", provider: ev.provider, error: ev.error, detail: ev.detail });
      }
    });
    return () => { off(); };
  }, []);

  const start = useCallback(
    (provider: OAuthProvider, opts: { loginHint?: string; accountId?: number } = {}) => {
      const url = oauthStartUrl(provider, opts);
      setState({ phase: "waiting", provider, url });
      openExternal(url);
    },
    [],
  );

  const reopen = useCallback(() => {
    const cur = stateRef.current;
    if (cur.phase === "waiting") openExternal(cur.url);
  }, []);

  const reset = useCallback(() => setState({ phase: "idle" }), []);

  return { state, start, reopen, reset };
}
