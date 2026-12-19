import type { Env } from "./env.js";

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/**
 * Lokale Entwicklung: ENVIRONMENT=development UND die Anfrage geht an localhost.
 * Doppelte Absicherung, falls ENVIRONMENT versehentlich auf einem echten Worker landet
 * (z. B. als Secret beim Einrichten): Abkürzungen wie der Dev-Login greifen dann trotzdem nicht.
 */
export function isLocalDev(env: Env, url: string): boolean {
  if (env.ENVIRONMENT !== "development") return false;
  try {
    const host = new URL(url).hostname;
    return LOCAL_HOSTS.has(host) || host.endsWith(".localhost");
  } catch {
    return false;
  }
}
