/**
 * Anmeldung für /api/* über Cloudflare Access.
 *
 * Access übernimmt den Login (One-Time-PIN, Google, GitHub, …) und schickt jedem Request ein
 * signiertes JWT mit. Wir prüfen es selbst – so ist die API auch dann geschützt, wenn sie
 * über workers.dev (ohne Access davor) erreichbar ist.
 *
 * Danach muss die E-Mail in der Tabelle users stehen. Ausnahme: BOOTSTRAP_ADMIN_EMAIL wird beim
 * ersten Login automatisch als Admin angelegt.
 *
 * Lokal (ENVIRONMENT=development, Aufruf über localhost) ersetzt DEV_ADMIN_EMAIL das JWT; mit dem Header
 * X-SendSeal-Dev-User lässt sich ein anderer vorhandener Benutzer simulieren.
 */
import { createMiddleware } from "hono/factory";
import { randomId } from "@sendseal/shared";
import type { Env } from "../env.js";
import { isLocalDev } from "../dev.js";
import { AccessError, verifyAccessJwt } from "./access-jwt.js";
import { apiError } from "./http.js";

export type Role = "admin" | "user";

export interface AdminUser {
  id: string;
  email: string;
  role: Role;
}

/** keyScope ist nur bei der REST-API (/v1, API-Schlüssel) gesetzt. */
export type AdminEnv = { Bindings: Env; Variables: { user: AdminUser; keyScope?: "read" | "write" } };

export const ROLE_ADMIN = 0;

export const requireAccess = createMiddleware<AdminEnv>(async (c, next) => {
  const env = c.env;
  let email: string;

  if (env.DEV_ADMIN_EMAIL && isLocalDev(env, c.req.url)) {
    email = (c.req.header("x-sendseal-dev-user") ?? env.DEV_ADMIN_EMAIL).trim().toLowerCase();
  } else {
    if (!env.ACCESS_TEAM_DOMAIN || !env.ACCESS_AUD) {
      return apiError(c, 503, "admin_not_configured", "Cloudflare Access ist nicht eingerichtet (ACCESS_TEAM_DOMAIN, ACCESS_AUD).");
    }
    const token = c.req.header("cf-access-jwt-assertion");
    if (!token) return apiError(c, 401, "unauthenticated", "Kein Cloudflare-Access-Token.");
    try {
      ({ email } = await verifyAccessJwt(token, { teamDomain: env.ACCESS_TEAM_DOMAIN, audience: env.ACCESS_AUD }));
    } catch (err) {
      const reason = err instanceof AccessError ? err.message : "invalid";
      console.info("access_denied", reason);
      if (reason === "certs_unreachable") return apiError(c, 503, "access_unavailable");
      return apiError(c, 401, "unauthenticated", "Token ungültig oder abgelaufen.");
    }
  }

  const user = await findOrBootstrapUser(env, email);
  if (!user) return apiError(c, 403, "unknown_user", `${email} ist kein Benutzer dieser Installation.`);
  c.set("user", user);
  await next();
});

async function findOrBootstrapUser(env: Env, email: string): Promise<AdminUser | null> {
  const row = await env.DB.prepare("SELECT id, email, role_id FROM users WHERE lower(email) = ?1")
    .bind(email)
    .first<{ id: string; email: string; role_id: number }>();
  if (row) return { id: row.id, email: row.email, role: row.role_id === ROLE_ADMIN ? "admin" : "user" };

  const bootstrap = env.BOOTSTRAP_ADMIN_EMAIL?.trim().toLowerCase();
  if (!bootstrap || bootstrap !== email) return null;
  const id = randomId(16, "u_");
  await env.DB.prepare("INSERT INTO users (id, email, role_id) VALUES (?1, ?2, ?3)").bind(id, email, ROLE_ADMIN).run();
  console.info("admin_bootstrapped", id);
  return { id, email, role: "admin" };
}

/**
 * Schutz gegen Cross-Site-Requests bei ändernden Methoden:
 * Access-Cookies würden sonst von fremden Seiten mitgeschickt.
 */
export const sameOriginOnly = createMiddleware<AdminEnv>(async (c, next) => {
  const method = c.req.method;
  if (method !== "GET" && method !== "HEAD" && method !== "OPTIONS") {
    const origin = c.req.header("origin");
    const own = new URL(c.req.url).origin;
    if (origin && origin !== own) return apiError(c, 403, "cross_origin");
    const type = c.req.header("content-type") ?? "";
    // JSON erzwingt bei fremden Seiten einen CORS-Preflight, den wir nie erlauben
    if (method !== "DELETE" && !type.toLowerCase().startsWith("application/json")) {
      return apiError(c, 415, "json_required");
    }
  }
  await next();
});
