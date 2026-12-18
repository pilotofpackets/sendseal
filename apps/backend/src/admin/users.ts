/**
 * /api/users – nur für Admins. Benutzer melden sich über Cloudflare Access an;
 * hier wird festgelegt, welche E-Mail-Adressen die Installation nutzen dürfen.
 */
import { Hono } from "hono";
import { randomId } from "@sendseal/shared";
import type { AdminEnv } from "./auth.js";
import { ApiError, readJson } from "./http.js";
import { invalidateFormsOfUser, requireAdmin } from "./scope.js";
import * as v from "./validate.js";

interface UserRow {
  id: string;
  email: string;
  role_id: number;
  created_at: string;
  form_count: number;
  channel_count: number;
}

const EMAIL = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]{2,}$/;
const ROLE_IDS = { admin: 0, user: 1 } as const;

export const usersApi = new Hono<AdminEnv>();

usersApi.use(async (c, next) => {
  requireAdmin(c);
  await next();
});

usersApi.get("/", async (c) => {
  const { results } = await c.env.DB.prepare(
    `SELECT u.id, u.email, u.role_id, u.created_at,
            (SELECT COUNT(*) FROM forms f WHERE f.user_id = u.id) AS form_count,
            (SELECT COUNT(*) FROM channels ch WHERE ch.user_id = u.id) AS channel_count
       FROM users u ORDER BY u.created_at`,
  ).all<UserRow>();
  return c.json({ ok: true, users: results.map(userDto) });
});

usersApi.post("/", async (c) => {
  const body = await readJson(c);
  const email = v.text(body, "email", 254).toLowerCase();
  if (!EMAIL.test(email)) throw new ApiError(400, "invalid_input", "email: ungültige Adresse");
  const role = v.has(body, "role") ? v.oneOf(body, "role", ["admin", "user"] as const) : "user";
  const exists = await c.env.DB.prepare("SELECT 1 FROM users WHERE lower(email) = ?1").bind(email).first();
  if (exists) throw new ApiError(409, "user_exists", "Diese Adresse ist schon eingetragen.");
  const id = randomId(16, "u_");
  await c.env.DB.prepare("INSERT INTO users (id, email, role_id) VALUES (?1, ?2, ?3)").bind(id, email, ROLE_IDS[role]).run();
  return c.json({ ok: true, user: { id, email, role } }, 201);
});

usersApi.patch("/:id", async (c) => {
  const id = c.req.param("id");
  const me = c.get("user");
  const body = await readJson(c);
  const role = v.oneOf(body, "role", ["admin", "user"] as const);
  if (id === me.id && role !== "admin") throw new ApiError(409, "self_demotion", "Du kannst dir nicht selbst die Admin-Rolle nehmen.");
  const res = await c.env.DB.prepare("UPDATE users SET role_id = ?1 WHERE id = ?2").bind(ROLE_IDS[role], id).run();
  if (!res.meta.changes) throw new ApiError(404, "not_found");
  return c.json({ ok: true });
});

usersApi.delete("/:id", async (c) => {
  const id = c.req.param("id");
  if (id === c.get("user").id) throw new ApiError(409, "self_delete", "Du kannst dich nicht selbst löschen.");
  const exists = await c.env.DB.prepare("SELECT 1 FROM users WHERE id = ?1").bind(id).first();
  if (!exists) throw new ApiError(404, "not_found");
  // Formulare, Kanäle und Schlüssel gehen per ON DELETE CASCADE mit
  await invalidateFormsOfUser(c.env, id);
  await c.env.DB.prepare("DELETE FROM users WHERE id = ?1").bind(id).run();
  return c.json({ ok: true });
});

function userDto(u: UserRow) {
  return {
    id: u.id,
    email: u.email,
    role: u.role_id === ROLE_IDS.admin ? "admin" : "user",
    formCount: u.form_count,
    channelCount: u.channel_count,
    createdAt: u.created_at,
  };
}
