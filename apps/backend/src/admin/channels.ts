/**
 * /api/channels – Zustellziele (E-Mail, Telegram, Slack, Teams, Discord, Webhook).
 *
 * Konfigurationen sind write-only: Sie werden geprüft, mit SECRETS_KEY verschlüsselt gespeichert und
 * nie wieder im Klartext ausgeliefert. Das Dashboard bekommt nur einen gekürzten Hinweis (hint).
 */
import { Hono } from "hono";
import { ConfigError, getAdapter } from "@sendseal/channels";
import { CHANNEL_TYPES, decryptJson, encryptJson, randomId, type ChannelType, type Submission } from "@sendseal/shared";
import { buildChannelDeps } from "../dispatch/deps.js";
import { deliverChannel, secretsKey } from "../dispatch/dispatch.js";
import type { AdminEnv } from "./auth.js";
import { ApiError, readJson } from "./http.js";
import { invalidateFormsUsingChannel, isAdmin, NOW_SQL, owned, targetUserId, type AdminContext } from "./scope.js";
import * as v from "./validate.js";
import { channelOk } from "../failures.js";

interface ChannelRow {
  id: string;
  user_id: string;
  type: ChannelType;
  label: string;
  config_encrypted: string;
  verified_at: string | null;
  created_at: string;
  owner_email?: string;
  route_count?: number;
}

const COLUMNS = `c.id, c.user_id, c.type, c.label, c.config_encrypted, c.verified_at, c.created_at, u.email AS owner_email,
  (SELECT COUNT(*) FROM form_routes r WHERE r.channel_id = c.id OR r.fallback_channel_id = c.id) AS route_count`;

export const channelsApi = new Hono<AdminEnv>();

channelsApi.get("/", async (c) => {
  const user = c.get("user");
  const filterUser = isAdmin(user) ? (c.req.query("user") ?? null) : user.id;
  const stmt = filterUser
    ? c.env.DB.prepare(`SELECT ${COLUMNS} FROM channels c JOIN users u ON u.id = c.user_id WHERE c.user_id = ?1 ORDER BY c.created_at`).bind(filterUser)
    : c.env.DB.prepare(`SELECT ${COLUMNS} FROM channels c JOIN users u ON u.id = c.user_id ORDER BY c.created_at`);
  const { results } = await stmt.all<ChannelRow>();
  const key = await secretsKey(c.env);
  const health = await healthMap(c.env.DB);
  return c.json({ ok: true, channels: await Promise.all(results.map((r) => channelDto(r, key, health.get(r.id)))) });
});

channelsApi.post("/", async (c) => {
  const body = await readJson(c);
  const userId = await targetUserId(c, v.optionalId(body, "userId"));
  const type = v.oneOf(body, "type", CHANNEL_TYPES);
  const config = parseConfig(type, body.config);
  const id = randomId(16, "ch_");
  const key = await secretsKey(c.env);
  const encrypted = await encryptJson(key, config, `channel:${id}`);
  // Ziele gehören dem Betreiber selbst; E-Mail-Adressen bestätigt Cloudflare Email Routing
  await c.env.DB.prepare(
    `INSERT INTO channels (id, user_id, type, label, config_encrypted, verified_at) VALUES (?1, ?2, ?3, ?4, ?5, ${NOW_SQL})`,
  )
    .bind(id, userId, type, v.text(body, "label", 100), encrypted)
    .run();
  return c.json({ ok: true, channel: await loadDto(c, id) }, 201);
});

channelsApi.get("/:id", async (c) => {
  await owned(c, "channels", c.req.param("id"), "id, user_id");
  return c.json({ ok: true, channel: await loadDto(c, c.req.param("id")) });
});

channelsApi.patch("/:id", async (c) => {
  const id = c.req.param("id");
  const row = await owned<ChannelRow>(c, "channels", id, "id, user_id, type");
  const body = await readJson(c);
  let changed = false;
  if (v.has(body, "label")) {
    await c.env.DB.prepare("UPDATE channels SET label = ?1 WHERE id = ?2").bind(v.text(body, "label", 100), id).run();
    changed = true;
  }
  if (v.has(body, "config")) {
    const config = parseConfig(row.type, body.config);
    const encrypted = await encryptJson(await secretsKey(c.env), config, `channel:${id}`);
    await c.env.DB.prepare("UPDATE channels SET config_encrypted = ?1 WHERE id = ?2").bind(encrypted, id).run();
    changed = true;
  }
  if (!changed) throw new ApiError(400, "invalid_input", "Nichts zu ändern.");
  await invalidateFormsUsingChannel(c.env, id);
  return c.json({ ok: true, channel: await loadDto(c, id) });
});

channelsApi.delete("/:id", async (c) => {
  const id = c.req.param("id");
  await owned(c, "channels", id, "id, user_id");
  // Cache vorher leeren: danach sind die Routen (ON DELETE CASCADE) weg
  await invalidateFormsUsingChannel(c.env, id);
  await c.env.DB.prepare("DELETE FROM channels WHERE id = ?1").bind(id).run();
  return c.json({ ok: true });
});

/** Schickt eine Testnachricht – direkt, ohne Queue, damit das Ergebnis sofort sichtbar ist. */
channelsApi.post("/:id/test", async (c) => {
  const id = c.req.param("id");
  const row = await owned<ChannelRow>(c, "channels", id, "id, user_id, type, label, config_encrypted, verified_at");
  const user = c.get("user");
  if (c.env.RL_FORM) {
    const { success } = await c.env.RL_FORM.limit({ key: `test:${user.id}` });
    if (!success) throw new ApiError(429, "rate_limited", "Zu viele Tests, bitte kurz warten.");
  }
  const submission: Submission = {
    id: randomId(16, "t_"),
    formId: "test",
    formName: "Test",
    fields: { nachricht: `Testnachricht für den Kanal „${row.label}“. Wenn du das liest, funktioniert die Zustellung.` },
    subject: "SendSeal – Testnachricht",
    replyTo: null,
    envelope: null,
    meta: { receivedAt: new Date().toISOString(), origin: null, country: null },
  };
  const result = await deliverChannel(
    { id: row.id, type: row.type, label: row.label, configEncrypted: row.config_encrypted, verified: row.verified_at !== null },
    submission,
    await secretsKey(c.env),
    buildChannelDeps(c.env),
    false,
  );
  console.info("channel_test", JSON.stringify({ channel: id, type: row.type, ok: result.ok, error: result.error }));
  // Test geklappt: Ausfall gilt als behoben
  if (result.ok) await channelOk(c.env, row.id);
  return c.json({ ok: true, result: { delivered: result.ok, error: result.error ?? null, retryable: result.retryable ?? false } });
});

function parseConfig(type: ChannelType, raw: unknown): unknown {
  const adapter = getAdapter(type);
  if (!adapter) throw new ApiError(400, "invalid_input", `type: unbekannter Kanal-Typ ${type}`);
  try {
    return adapter.parseConfig(raw);
  } catch (err) {
    if (err instanceof ConfigError) throw new ApiError(400, "invalid_config", err.message);
    throw err;
  }
}

async function loadDto(c: AdminContext, id: string) {
  const row = await c.env.DB.prepare(`SELECT ${COLUMNS} FROM channels c JOIN users u ON u.id = c.user_id WHERE c.id = ?1`)
    .bind(id)
    .first<ChannelRow>();
  if (!row) throw new ApiError(404, "not_found");
  return channelDto(row, await secretsKey(c.env), (await healthMap(c.env.DB, id)).get(id));
}

interface HealthRow {
  channel_id: string;
  fail_count: number;
  last_error: string | null;
  last_failed_at: string | null;
  last_ok_at: string | null;
  alerted_at: string | null;
}

/** Zustand der Kanäle (ab v0.42); leer, solange die Migration fehlt */
async function healthMap(db: D1Database, id?: string): Promise<Map<string, HealthRow>> {
  try {
    const stmt = id ? db.prepare("SELECT * FROM channel_health WHERE channel_id = ?1").bind(id) : db.prepare("SELECT * FROM channel_health");
    const { results } = await stmt.all<HealthRow>();
    return new Map(results.map((h) => [h.channel_id, h]));
  } catch {
    return new Map();
  }
}

async function channelDto(r: ChannelRow, key: CryptoKey, h?: HealthRow) {
  let hint: string | null = null;
  let configOk = true;
  try {
    hint = configHint(r.type, await decryptJson(key, r.config_encrypted, `channel:${r.id}`));
  } catch {
    configOk = false; // z. B. SECRETS_KEY gewechselt → Kanal neu konfigurieren
  }
  return {
    id: r.id,
    userId: r.user_id,
    ownerEmail: r.owner_email ?? null,
    type: r.type,
    label: r.label,
    hint,
    configOk,
    verified: r.verified_at !== null,
    routeCount: r.route_count ?? 0,
    createdAt: r.created_at,
    health: h
      ? { failCount: h.fail_count, lastError: h.last_error, lastFailedAt: h.last_failed_at, lastOkAt: h.last_ok_at, alertedAt: h.alerted_at }
      : null,
  };
}

/** Gekürzte, ungefährliche Beschreibung des Ziels – Webhook-URLs enthalten oft geheime Token. */
export function configHint(type: ChannelType, raw: unknown): string | null {
  if (!raw || typeof raw !== "object") return null;
  const cfg = raw as Record<string, unknown>;
  const str = (k: string) => (typeof cfg[k] === "string" ? (cfg[k] as string) : "");
  switch (type) {
    case "email":
      return recipientsHint(cfg);
    case "telegram": {
      const chat = String(cfg.chatId ?? "");
      return `Chat …${chat.slice(-4)}${cfg.threadId !== undefined ? " (Thema)" : ""}`;
    }
    case "slack":
    case "teams":
    case "discord":
      return hostOf(str("webhookUrl"));
    case "webhook":
      return hostOf(str("url"));
    case "smtp":
      return `${recipientsHint(cfg)} über ${str("host")}`;
    case "signal": {
      const n = Array.isArray(cfg.recipients) ? cfg.recipients.length : 0;
      return `${n} Empfänger über ${hostOf(str("apiUrl")) ?? "Brücke"}`;
    }
    case "ntfy": {
      const topic = str("topic");
      return `${topic.slice(0, 3)}… auf ${hostOf(str("server") || "https://ntfy.sh") ?? "ntfy"}`;
    }
    default:
      return null;
  }
}

/** „du…@example.de“ bzw. „du…@example.de +2, Cc 1“ – Adressen nur angedeutet. */
function recipientsHint(cfg: Record<string, unknown>): string {
  const list = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : typeof v === "string" && v ? [v] : []);
  const to = list(cfg.to);
  const cc = list(cfg.cc);
  const [local = "", domain = ""] = (to[0] ?? "").split("@");
  return `${local.slice(0, 2)}…@${domain}${to.length > 1 ? ` +${to.length - 1}` : ""}${cc.length ? `, Cc ${cc.length}` : ""}`;
}

function hostOf(url: string): string | null {
  try {
    return `${new URL(url).hostname}/…`;
  } catch {
    return null;
  }
}
