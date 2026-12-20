/**
 * /api/failures – endgültig fehlgeschlagene Zustellungen (ab v0.42).
 *
 *   GET    /api/failures[?formId=]     Liste (neueste zuerst, höchstens 200); Benutzer sehen nur ihre Formulare
 *   POST   /api/failures/:id/resend    aufbewahrte Einsendung erneut an den Kanal schicken (direkt, ohne Queue)
 *   DELETE /api/failures/:id           Eintrag samt aufbewahrter Einsendung löschen
 *
 * Inhalte der Einsendungen gibt die API nie heraus – nur Metadaten und ob erneutes Senden möglich ist.
 */
import { Hono } from "hono";
import { applyTemplate, readTemplate, type ChannelRef, type ChannelType } from "@sendseal/shared";
import { loadFormConfig } from "../config/forms.js";
import { buildChannelDeps } from "../dispatch/deps.js";
import { deliverChannel, secretsKey } from "../dispatch/dispatch.js";
import { channelOk, failurePayload } from "../failures.js";
import type { AdminEnv } from "./auth.js";
import { ApiError } from "./http.js";
import { isAdmin, NOW_SQL, type AdminContext } from "./scope.js";

interface FailureRow {
  id: string;
  form_id: string;
  form_name: string;
  user_id: string;
  route_id: string | null;
  channel_id: string | null;
  channel_type: ChannelType;
  channel_label: string;
  submission_id: string;
  error: string;
  attempts: number;
  payload: string | null;
  expires_at: string | null;
  failed_at: string;
  resent_at: string | null;
}

const COLUMNS = `d.id, d.form_id, f.name AS form_name, f.user_id, d.route_id, d.channel_id, d.channel_type, d.channel_label,
  d.submission_id, d.error, d.attempts, d.payload, d.expires_at, d.failed_at, d.resent_at`;

export const failuresApi = new Hono<AdminEnv>();

failuresApi.get("/", async (c) => {
  const user = c.get("user");
  const where: string[] = [];
  const args: unknown[] = [];
  if (!isAdmin(user)) {
    args.push(user.id);
    where.push(`f.user_id = ?${args.length}`);
  }
  const formId = c.req.query("formId");
  if (formId) {
    args.push(formId);
    where.push(`d.form_id = ?${args.length}`);
  }
  const { results } = await c.env.DB.prepare(
    `SELECT ${COLUMNS} FROM delivery_failures d JOIN forms f ON f.id = d.form_id
     ${where.length ? `WHERE ${where.join(" AND ")}` : ""} ORDER BY d.failed_at DESC LIMIT 200`,
  )
    .bind(...args)
    .all<FailureRow>();
  return c.json({ ok: true, failures: results.map(dto) });
});

failuresApi.post("/:id/resend", async (c) => {
  const row = await ownedFailure(c, c.req.param("id"));
  if (row.resent_at) throw new ApiError(409, "already_resent", "Wurde bereits erneut zugestellt.");
  const raw = await failurePayload(c.env, row.id, row.payload, row.expires_at).catch(() => null);
  if (!raw) throw new ApiError(410, "payload_gone", "Die Nachricht ist nicht (mehr) aufbewahrt – erneutes Senden ist nicht möglich.");

  // Kanal wie bei der Zustellung: über die Route (mit Vorlage), sonst direkt, falls die Route entfernt wurde
  const form = await loadFormConfig(c.env, row.form_id);
  const route = form?.routes.find((r) => r.id === row.route_id && r.channel.id === row.channel_id);
  let channel: ChannelRef | null = route?.channel ?? null;
  if (!channel && row.channel_id) {
    const ch = await c.env.DB.prepare("SELECT id, type, label, config_encrypted, verified_at FROM channels WHERE id = ?1")
      .bind(row.channel_id)
      .first<{ id: string; type: ChannelType; label: string; config_encrypted: string; verified_at: string | null }>();
    if (ch) channel = { id: ch.id, type: ch.type, label: ch.label, configEncrypted: ch.config_encrypted, verified: ch.verified_at !== null };
  }
  if (!channel) throw new ApiError(409, "channel_gone", "Der Kanal existiert nicht mehr.");
  if (!channel.verified) throw new ApiError(409, "channel_unverified", "Der Kanal ist nicht bestätigt.");

  const submission = route ? applyTemplate(readTemplate(route.template), raw) : raw;
  const result = await deliverChannel(channel, submission, await secretsKey(c.env), buildChannelDeps(c.env), true);
  if (result.ok) {
    // Zugestellt: aufbewahrte Nachricht sofort löschen
    await c.env.DB.prepare(`UPDATE delivery_failures SET resent_at = ${NOW_SQL}, payload = NULL, expires_at = NULL WHERE id = ?1`).bind(row.id).run();
    await channelOk(c.env, channel.id);
  } else {
    await c.env.DB.prepare("UPDATE delivery_failures SET attempts = attempts + 1, error = ?2 WHERE id = ?1").bind(row.id, result.error ?? "unknown").run();
  }
  console.info("failure_resend", JSON.stringify({ failure: row.id, channel: channel.id, ok: result.ok, error: result.error }));
  const updated = await ownedFailure(c, row.id);
  return c.json({ ok: true, result: { delivered: result.ok, error: result.error ?? null }, failure: dto(updated) });
});

failuresApi.delete("/:id", async (c) => {
  const row = await ownedFailure(c, c.req.param("id"));
  await c.env.DB.prepare("DELETE FROM delivery_failures WHERE id = ?1").bind(row.id).run();
  return c.json({ ok: true });
});

async function ownedFailure(c: AdminContext, id: string): Promise<FailureRow> {
  const row = await c.env.DB.prepare(`SELECT ${COLUMNS} FROM delivery_failures d JOIN forms f ON f.id = d.form_id WHERE d.id = ?1`)
    .bind(id)
    .first<FailureRow>();
  const user = c.get("user");
  if (!row || (!isAdmin(user) && row.user_id !== user.id)) throw new ApiError(404, "not_found");
  return row;
}

function dto(r: FailureRow) {
  const kept = r.payload !== null && (!r.expires_at || Date.parse(r.expires_at) > Date.now());
  return {
    id: r.id,
    formId: r.form_id,
    formName: r.form_name,
    channel: { id: r.channel_id, type: r.channel_type, label: r.channel_label },
    submissionId: r.submission_id,
    error: r.error,
    attempts: r.attempts,
    failedAt: r.failed_at,
    resentAt: r.resent_at,
    /** aufbewahrt und noch nicht abgelaufen → erneut sendbar */
    resendable: kept && r.resent_at === null && r.channel_id !== null,
    expiresAt: kept ? r.expires_at : null,
  };
}
