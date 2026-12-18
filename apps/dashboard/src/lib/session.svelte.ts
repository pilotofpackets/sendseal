/** Angemeldeter Benutzer und Server-Infos (/api/me). */
import { api, ApiError, setUnauthenticatedHandler, type Me } from "./api.js";

type State =
  | { status: "loading" }
  | { status: "ready"; me: Me }
  | { status: "unauthenticated" }
  | { status: "unknown_user"; message: string }
  | { status: "error"; message: string };

export const session = $state<{ current: State }>({ current: { status: "loading" } });

setUnauthenticatedHandler(() => {
  session.current = { status: "unauthenticated" };
});

export async function loadSession(): Promise<void> {
  try {
    session.current = { status: "ready", me: await api.me() };
  } catch (err) {
    if (err instanceof ApiError && err.code === "unknown_user") {
      session.current = { status: "unknown_user", message: err.message };
    } else if (err instanceof ApiError && (err.status === 401 || err.code === "unexpected_response")) {
      session.current = { status: "unauthenticated" };
    } else {
      session.current = { status: "error", message: err instanceof Error ? err.message : String(err) };
    }
  }
}

export function me(): Me {
  if (session.current.status !== "ready") throw new Error("nicht angemeldet");
  return session.current.me;
}

export function isAdmin(): boolean {
  return session.current.status === "ready" && session.current.me.user.role === "admin";
}
