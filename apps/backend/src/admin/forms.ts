/**
 * /api/forms – Formulare inkl. Routen (Formular → Kanal) und öffentlicher E2E-Schlüssel.
 * Jede Änderung leert den Konfigurations-Cache des Formulars.
 */
import { Hono } from "hono";
import {
  ConditionError,
  DEFAULT_SPAM,
  FILTER_ACTION_TEXT,
  SPAM_REASON_TEXT,
  SpamSettingsError,
  FileSettingsError,
  TemplateError,
  UiSettingsError,
  describeCondition,
  hiddenFields,
  matchFilter,
  parseCondition,
  parseFilters,
  parseFileSettings,
  parseSpamSettings,
  parseTemplate,
  parseUiSettings,
  randomId,
  readCondition,
  readFileSettings,
  readFilters,
  readSpamSettings,
  readTemplate,
  readUiSettings,
  selectRoutes,
  spamScore,
  spamVerdict,
  type E2eMode,
  type FieldValue,
  type FormFilter,
  type RouteCondition,
  type Submission,
} from "@sendseal/shared";
import { invalidateFormConfig } from "../config/forms.js";
import type { AdminEnv } from "./auth.js";
import { ApiError, readJson } from "./http.js";
import { algForMode, HPKE_ALG, parseHpkePublicKey } from "./hpke-key.js";
import { parsePublicKey } from "./pgp-key.js";
import { isAdmin, NOW_SQL, owned, targetUserId, type AdminContext } from "./scope.js";
import * as v from "./validate.js";

interface FormRow {
  id: string;
  user_id: string;
  name: string;
  is_active: number;
  redirect_url: string | null;
  allowed_origins: string;
  turnstile_required: number;
  e2e_mode: E2eMode;
  e2e_plain_fields: string;
  file_settings: string | null;
  ui_settings: string | null;
  filters: string | null;
  spam_settings: string | null;
  created_at: string;
  updated_at: string;
  owner_email?: string;
  route_count?: number;
}

interface RouteRow {
  id: string;
  position: number;
  channel_id: string;
  channel_type: string;
  channel_label: string;
  channel_verified: number;
  fallback_channel_id: string | null;
  fallback_type: string | null;
  fallback_label: string | null;
  condition: string | null;
  template: string | null;
}

interface KeyRow {
  id: string;
  alg: string;
  public_key: string;
  fingerprint: string;
  label: string | null;
  active: number;
  created_at: string;
}

/** Spalten, die E2E-Prüfungen von Bedingungen brauchen */
const E2E_COLUMNS = "id, user_id, e2e_mode, e2e_plain_fields";

const FORM_COLUMNS = `f.id, f.user_id, f.name, f.is_active, f.redirect_url, f.allowed_origins, f.turnstile_required,
  f.e2e_mode, f.e2e_plain_fields, f.file_settings, f.ui_settings, f.filters, f.spam_settings, f.created_at, f.updated_at, u.email AS owner_email,
  (SELECT COUNT(*) FROM form_routes r WHERE r.form_id = f.id) AS route_count`;

export const formsApi = new Hono<AdminEnv>();

formsApi.get("/", async (c) => {
  const user = c.get("user");
  const filterUser = isAdmin(user) ? (c.req.query("user") ?? null) : user.id;
  const stmt = filterUser
    ? c.env.DB.prepare(`SELECT ${FORM_COLUMNS} FROM forms f JOIN users u ON u.id = f.user_id WHERE f.user_id = ?1 ORDER BY f.created_at`).bind(filterUser)
    : c.env.DB.prepare(`SELECT ${FORM_COLUMNS} FROM forms f JOIN users u ON u.id = f.user_id ORDER BY f.created_at`);
  const { results } = await stmt.all<FormRow>();
  return c.json({ ok: true, forms: results.map(formDto) });
});

formsApi.post("/", async (c) => {
  const body = await readJson(c);
  const userId = await targetUserId(c, v.optionalId(body, "userId"));
  const id = randomId(16);
  await c.env.DB.prepare(
    `INSERT INTO forms (id, user_id, name, allowed_origins, redirect_url, turnstile_required)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6)`,
  )
    .bind(
      id,
      userId,
      v.text(body, "name", 100),
      JSON.stringify(v.has(body, "allowedOrigins") ? v.origins(body, "allowedOrigins") : []),
      v.has(body, "redirectUrl") ? v.redirectUrl(body, "redirectUrl") : null,
      v.has(body, "turnstileRequired") && v.bool(body, "turnstileRequired") ? 1 : 0,
    )
    .run();
  return c.json({ ok: true, form: await formDetail(c, id) }, 201);
});

formsApi.get("/:id", async (c) => {
  await owned(c, "forms", c.req.param("id"), "id, user_id");
  return c.json({ ok: true, form: await formDetail(c, c.req.param("id")) });
});

formsApi.patch("/:id", async (c) => {
  const id = c.req.param("id");
  const current = await owned<FormRow>(c, "forms", id, E2E_COLUMNS);
  const body = await readJson(c);
  const sets: string[] = [];
  const args: unknown[] = [];
  const set = (column: string, value: unknown) => {
    args.push(value);
    sets.push(`${column} = ?${args.length}`);
  };

  if (v.has(body, "name")) set("name", v.text(body, "name", 100));
  if (v.has(body, "isActive")) set("is_active", v.bool(body, "isActive") ? 1 : 0);
  if (v.has(body, "redirectUrl")) set("redirect_url", v.redirectUrl(body, "redirectUrl"));
  if (v.has(body, "allowedOrigins")) set("allowed_origins", JSON.stringify(v.origins(body, "allowedOrigins")));
  if (v.has(body, "turnstileRequired")) set("turnstile_required", v.bool(body, "turnstileRequired") ? 1 : 0);
  if (v.has(body, "e2ePlainFields")) set("e2e_plain_fields", JSON.stringify(v.fieldNames(body, "e2ePlainFields")));
  if (v.has(body, "files")) {
    if (body.files !== null && !c.env.FILES) {
      throw new ApiError(409, "files_not_configured", "Datei-Uploads brauchen einen R2-Bucket (Binding FILES, siehe docs/setup.md).");
    }
    set("file_settings", fileSettingsJson(body.files));
  }
  if (v.has(body, "ui")) {
    try {
      set("ui_settings", body.ui === null ? null : JSON.stringify(parseUiSettings(body.ui)));
    } catch (err) {
      if (err instanceof UiSettingsError) throw new ApiError(400, "invalid_ui", err.message);
      throw err;
    }
  }
  if (v.has(body, "e2eMode")) {
    const mode = v.oneOf(body, "e2eMode", ["off", "pgp", "hpke"] as const);
    if (mode !== "off" && !(await hasActiveKey(c, id, algForMode(mode)))) {
      throw new ApiError(
        409,
        "e2e_needs_key",
        mode === "pgp" ? "Erst einen öffentlichen PGP-Schlüssel hinterlegen." : "Erst einen Web-Schlüssel erzeugen und hinterlegen.",
      );
    }
    set("e2e_mode", mode);
  }
  if (v.has(body, "filters")) {
    // gegen den E2E-Stand nach dieser Änderung prüfen
    const mode = (v.has(body, "e2eMode") ? body.e2eMode : current.e2e_mode) as E2eMode;
    const plain = v.has(body, "e2ePlainFields") ? v.fieldNames(body, "e2ePlainFields") : parseList(current.e2e_plain_fields);
    set("filters", filtersJson(body.filters, mode, plain));
  }
  if (v.has(body, "spam")) {
    try {
      const spam = parseSpamSettings(body.spam);
      set("spam_settings", spam.mode === "off" && spam.threshold === DEFAULT_SPAM.threshold ? null : JSON.stringify(spam));
    } catch (err) {
      if (err instanceof SpamSettingsError) throw new ApiError(400, "invalid_spam", err.message);
      throw err;
    }
  }
  if (sets.length === 0) throw new ApiError(400, "invalid_input", "Nichts zu ändern.");

  args.push(id);
  await c.env.DB.prepare(`UPDATE forms SET ${sets.join(", ")}, updated_at = ${NOW_SQL} WHERE id = ?${args.length}`)
    .bind(...args)
    .run();
  await invalidateFormConfig(c.env, id);
  return c.json({ ok: true, form: await formDetail(c, id) });
});

formsApi.delete("/:id", async (c) => {
  const id = c.req.param("id");
  await owned(c, "forms", id, "id, user_id");
  await c.env.DB.prepare("DELETE FROM forms WHERE id = ?1").bind(id).run();
  await invalidateFormConfig(c.env, id);
  return c.json({ ok: true });
});

// ---------- Routen ----------

formsApi.post("/:id/routes", async (c) => {
  const formId = c.req.param("id");
  const form = await owned<FormRow>(c, "forms", formId, E2E_COLUMNS);
  const body = await readJson(c);
  const channelId = v.id(body, "channelId");
  const fallbackId = v.optionalId(body, "fallbackChannelId");
  await checkRouteChannels(c, form.user_id, channelId, fallbackId);

  const dup = await c.env.DB.prepare("SELECT 1 FROM form_routes WHERE form_id = ?1 AND channel_id = ?2")
    .bind(formId, channelId)
    .first();
  if (dup) throw new ApiError(409, "route_exists", "Dieser Kanal ist schon verbunden.");

  const condition = v.has(body, "condition") ? conditionJson(body.condition, form) : null;
  const template = v.has(body, "template") ? templateJson(body.template) : null;
  const id = randomId(16, "r_");
  await c.env.DB.prepare(
    `INSERT INTO form_routes (id, form_id, channel_id, fallback_channel_id, condition, template, position)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, (SELECT COALESCE(MAX(position), -1) + 1 FROM form_routes WHERE form_id = ?2))`,
  )
    .bind(id, formId, channelId, fallbackId, condition, template)
    .run();
  await invalidateFormConfig(c.env, formId);
  return c.json({ ok: true, form: await formDetail(c, formId) }, 201);
});

formsApi.patch("/:id/routes/:routeId", async (c) => {
  const formId = c.req.param("id");
  const form = await owned<FormRow>(c, "forms", formId, E2E_COLUMNS);
  const route = await routeOf(c, formId, c.req.param("routeId"));
  const body = await readJson(c);
  if (v.has(body, "fallbackChannelId")) {
    const fallbackId = v.optionalId(body, "fallbackChannelId");
    await checkRouteChannels(c, form.user_id, route.channel_id, fallbackId);
    await c.env.DB.prepare("UPDATE form_routes SET fallback_channel_id = ?1 WHERE id = ?2").bind(fallbackId, route.id).run();
  }
  if (v.has(body, "condition")) {
    await c.env.DB.prepare("UPDATE form_routes SET condition = ?1 WHERE id = ?2").bind(conditionJson(body.condition, form), route.id).run();
  }
  if (v.has(body, "template")) {
    await c.env.DB.prepare("UPDATE form_routes SET template = ?1 WHERE id = ?2").bind(templateJson(body.template), route.id).run();
  }
  if (v.has(body, "position")) {
    await c.env.DB.prepare("UPDATE form_routes SET position = ?1 WHERE id = ?2")
      .bind(v.int(body, "position", 0, 1000), route.id)
      .run();
  }
  await invalidateFormConfig(c.env, formId);
  return c.json({ ok: true, form: await formDetail(c, formId) });
});

formsApi.delete("/:id/routes/:routeId", async (c) => {
  const formId = c.req.param("id");
  await owned(c, "forms", formId, "id, user_id");
  const route = await routeOf(c, formId, c.req.param("routeId"));
  await c.env.DB.prepare("DELETE FROM form_routes WHERE id = ?1").bind(route.id).run();
  await invalidateFormConfig(c.env, formId);
  return c.json({ ok: true, form: await formDetail(c, formId) });
});

// ---------- Regel-Tester ----------

/**
 * Probelauf ohne Zustellung: Welche Filter und Kanäle würden bei diesen Werten greifen?
 * Bei E2E sieht der Tester – wie der Server später – nur die unverschlüsselt erlaubten Felder.
 */
formsApi.post("/:id/rules/test", async (c) => {
  const id = c.req.param("id");
  await owned(c, "forms", id, "id, user_id");
  const body = await readJson(c);
  const detail = await formDetail(c, id);
  const fields = testFields(body.fields);
  const opt = (k: string, max: number) => (typeof body[k] === "string" && body[k] ? (body[k] as string).trim().slice(0, max) : null);
  const e2e = detail.e2eMode !== "off";
  const visible = new Set(detail.e2ePlainFields);
  const ignored = e2e ? Object.keys(fields).filter((f) => !visible.has(f)) : [];
  const sub: Submission = {
    id: "sub_test",
    formId: id,
    formName: detail.name,
    fields: e2e ? {} : fields,
    subject: null,
    replyTo: typeof fields.email === "string" && (!e2e || visible.has("email")) ? fields.email : null,
    envelope: e2e
      ? {
          v: 1,
          alg: detail.e2eMode === "pgp" ? "pgp" : "hpke-x25519-aes256gcm",
          kid: "test",
          ct: "",
          plain: Object.fromEntries(
            Object.entries(fields)
              .filter(([k]) => visible.has(k))
              .map(([k, val]) => [k, Array.isArray(val) ? val.join(", ") : val]),
          ),
        }
      : null,
    meta: { receivedAt: new Date().toISOString(), origin: opt("origin", 200), page: opt("page", 300), country: opt("country", 2)?.toUpperCase() ?? null },
  };
  const filters = detail.filters;
  const hit = matchFilter(filters, sub);
  if (hit?.action === "spam") sub.meta.spam = true;
  // Spam-Score wie bei echten Einsendungen erst nach den Filtern; berechnet wird er immer, damit man ihn sieht
  const score = spamScore(sub);
  const verdict = hit ? null : spamVerdict(detail.spam, score);
  if (verdict === "mark") sub.meta.spam = true;
  const dropped = hit?.action === "drop" || verdict === "drop";
  const routes = detail.routes.map((r) => ({ ...r, condition: r.condition ? JSON.stringify(r.condition) : null }));
  const selected = dropped ? new Set<string>() : new Set(selectRoutes(routes, sub).map((r) => r.id));
  return c.json({
    ok: true,
    filter: hit ? { index: hit.index, action: hit.action, label: filters[hit.index]!.label, actionText: FILTER_ACTION_TEXT[hit.action] } : null,
    spam: sub.meta.spam === true,
    spamScore: {
      score: score.score,
      threshold: detail.spam.threshold,
      mode: detail.spam.mode,
      verdict,
      reasons: score.reasons.map((r) => ({ ...r, text: SPAM_REASON_TEXT[r.code] })),
    },
    routes: detail.routes.map((r) => ({
      id: r.id,
      channel: r.channel,
      conditionText: r.conditionText,
      matched: selected.has(r.id),
      // unbestätigte Kanäle werden nie beliefert
      delivered: selected.has(r.id) && r.channel.verified,
    })),
    ignoredFields: ignored,
  });
});

// ---------- Öffentliche Schlüssel (E2E) ----------

formsApi.post("/:id/keys", async (c) => {
  const formId = c.req.param("id");
  await owned(c, "forms", formId, "id, user_id");
  const body = await readJson(c);
  const alg = v.has(body, "alg") ? v.oneOf(body, "alg", ["pgp", HPKE_ALG] as const) : "pgp";
  let key: { publicKey: string; fingerprint: string; label: string | null };
  if (alg === "pgp") {
    const pgp = await parsePublicKey(v.text(body, "publicKey", 32 * 1024));
    key = { publicKey: pgp.armored, fingerprint: pgp.fingerprint, label: pgp.userId };
  } else {
    key = { ...(await parseHpkePublicKey(v.text(body, "publicKey", 100))), label: null };
  }
  const label = v.optionalText(body, "label", 100) ?? key.label;
  const exists = await c.env.DB.prepare("SELECT id FROM form_keys WHERE form_id = ?1 AND fingerprint = ?2")
    .bind(formId, key.fingerprint)
    .first<{ id: string }>();
  if (exists) throw new ApiError(409, "key_exists", "Dieser Schlüssel ist schon hinterlegt.");

  const id = randomId(12, "k_");
  await c.env.DB.prepare(
    `INSERT INTO form_keys (id, form_id, alg, public_key, fingerprint, label, active) VALUES (?1, ?2, ?3, ?4, ?5, ?6, 1)`,
  )
    .bind(id, formId, alg, key.publicKey, key.fingerprint, label)
    .run();
  if (v.has(body, "enableE2e") && v.bool(body, "enableE2e")) {
    await c.env.DB.prepare(`UPDATE forms SET e2e_mode = ?1, updated_at = ${NOW_SQL} WHERE id = ?2`)
      .bind(alg === "pgp" ? "pgp" : "hpke", formId)
      .run();
  }
  await invalidateFormConfig(c.env, formId);
  return c.json({ ok: true, keyId: id, fingerprint: key.fingerprint, form: await formDetail(c, formId) }, 201);
});

formsApi.patch("/:id/keys/:keyId", async (c) => {
  const formId = c.req.param("id");
  await owned(c, "forms", formId, "id, user_id");
  const key = await keyOf(c, formId, c.req.param("keyId"));
  const body = await readJson(c);
  if (v.has(body, "label")) {
    await c.env.DB.prepare("UPDATE form_keys SET label = ?1 WHERE id = ?2").bind(v.optionalText(body, "label", 100), key.id).run();
  }
  if (v.has(body, "active")) {
    const active = v.bool(body, "active");
    if (!active) await ensureNotLastKey(c, formId, key.id);
    await c.env.DB.prepare("UPDATE form_keys SET active = ?1 WHERE id = ?2").bind(active ? 1 : 0, key.id).run();
  }
  await invalidateFormConfig(c.env, formId);
  return c.json({ ok: true, form: await formDetail(c, formId) });
});

formsApi.delete("/:id/keys/:keyId", async (c) => {
  const formId = c.req.param("id");
  await owned(c, "forms", formId, "id, user_id");
  const key = await keyOf(c, formId, c.req.param("keyId"));
  await ensureNotLastKey(c, formId, key.id);
  await c.env.DB.prepare("DELETE FROM form_keys WHERE id = ?1").bind(key.id).run();
  await invalidateFormConfig(c.env, formId);
  return c.json({ ok: true, form: await formDetail(c, formId) });
});

// ---------- Hilfsfunktionen ----------

async function formDetail(c: AdminContext, id: string) {
  const db = c.env.DB;
  const [formRes, routeRes, keyRes] = await db.batch([
    db.prepare(`SELECT ${FORM_COLUMNS} FROM forms f JOIN users u ON u.id = f.user_id WHERE f.id = ?1`).bind(id),
    db
      .prepare(
        `SELECT r.id, r.position, r.channel_id, c.type AS channel_type, c.label AS channel_label,
                (c.verified_at IS NOT NULL) AS channel_verified,
                r.fallback_channel_id, fb.type AS fallback_type, fb.label AS fallback_label, r.condition, r.template
           FROM form_routes r
           JOIN channels c ON c.id = r.channel_id
           LEFT JOIN channels fb ON fb.id = r.fallback_channel_id
          WHERE r.form_id = ?1 ORDER BY r.position, r.id`,
      )
      .bind(id),
    db
      .prepare("SELECT id, alg, public_key, fingerprint, label, active, created_at FROM form_keys WHERE form_id = ?1 ORDER BY created_at DESC")
      .bind(id),
  ]);
  const form = (formRes?.results as FormRow[] | undefined)?.[0];
  if (!form) throw new ApiError(404, "not_found");
  const routes = (routeRes?.results ?? []) as RouteRow[];
  const keys = (keyRes?.results ?? []) as KeyRow[];

  const dto = formDto(form);
  const plain = dto.e2eMode !== "off" ? dto.e2ePlainFields : null;
  return {
    ...dto,
    routes: routes.map((r) => ({
      id: r.id,
      position: r.position,
      channel: { id: r.channel_id, type: r.channel_type, label: r.channel_label, verified: r.channel_verified === 1 },
      fallback: r.fallback_channel_id ? { id: r.fallback_channel_id, type: r.fallback_type, label: r.fallback_label } : null,
      condition: readCondition(r.condition),
      conditionText: describeCondition(readCondition(r.condition)),
      /** bei E2E verschlüsselte Felder in der Bedingung – die Regel greift dort nicht */
      conditionHidden: plain ? hiddenFields(readCondition(r.condition), plain) : [],
      template: readTemplate(r.template),
    })),
    keys: keys.map((k) => ({
      id: k.id,
      alg: k.alg,
      fingerprint: k.fingerprint,
      label: k.label,
      active: k.active === 1,
      createdAt: k.created_at,
      publicKey: k.public_key,
    })),
    warnings: formWarnings(c, dto, routes),
  };
}

function formDto(f: FormRow) {
  return {
    id: f.id,
    userId: f.user_id,
    ownerEmail: f.owner_email ?? null,
    name: f.name,
    isActive: f.is_active === 1,
    redirectUrl: f.redirect_url,
    allowedOrigins: parseList(f.allowed_origins),
    turnstileRequired: f.turnstile_required === 1,
    e2eMode: f.e2e_mode,
    e2ePlainFields: parseList(f.e2e_plain_fields),
    files: readFileSettings(f.file_settings),
    ui: readUiSettings(f.ui_settings),
    filters: filterDtos(readFilters(f.filters), f.e2e_mode !== "off" ? parseList(f.e2e_plain_fields) : null),
    spam: readSpamSettings(f.spam_settings),
    routeCount: f.route_count ?? 0,
    createdAt: f.created_at,
    updatedAt: f.updated_at,
  };
}

/** Hinweise für das Dashboard: Was fehlt, damit das Formular zuverlässig zustellt? */
function formWarnings(c: AdminContext, f: ReturnType<typeof formDto>, routes: RouteRow[]): string[] {
  const w: string[] = [];
  if (routes.length === 0) w.push("no_routes");
  if ((f.turnstileRequired || f.e2eMode !== "off") && !c.env.TURNSTILE_SECRET) w.push("turnstile_secret_missing");
  const types = new Set(routes.flatMap((r) => [r.channel_type, r.fallback_type]));
  if (types.has("email") && (!c.env.MAILER || !c.env.MAIL_FROM)) w.push("mailer_missing");
  if (types.has("telegram") && !c.env.TELEGRAM_BOT_TOKEN) w.push("telegram_token_missing");
  if (f.allowedOrigins.length === 0) w.push("all_origins_allowed");
  if (f.files && !c.env.FILES) w.push("files_bucket_missing");
  if (f.ui.fields.includes("file") && !f.files) w.push("ui_file_without_uploads");
  if (f.ui.hostedPage && (f.turnstileRequired || f.e2eMode !== "off") && !c.env.TURNSTILE_SITE_KEY) w.push("turnstile_site_key_missing");
  const conds = routes.map((r) => readCondition(r.condition));
  if (conds.length > 0 && conds.every((cd) => cd !== null && !("otherwise" in cd))) w.push("routes_may_miss");
  if (f.e2eMode !== "off") {
    const hidden =
      conds.some((cd) => hiddenFields(cd, f.e2ePlainFields).length > 0) || f.filters.some((x) => x.hiddenFields.length > 0);
    if (hidden) w.push("condition_field_encrypted");
  }
  return w;
}

function filterDtos(filters: FormFilter[], plain: string[] | null) {
  return filters.map((x) => ({
    ...x,
    conditionText: describeCondition(x.condition),
    actionText: FILTER_ACTION_TEXT[x.action],
    hiddenFields: plain ? hiddenFields(x.condition, plain) : [],
  }));
}

/** Bei E2E darf eine Bedingung nur unverschlüsselt erlaubte Felder und Meta-Felder prüfen. */
function checkVisible(cond: RouteCondition | null, mode: E2eMode, plain: string[], prefix = ""): void {
  if (mode === "off") return;
  const hidden = hiddenFields(cond, plain);
  if (hidden.length === 0) return;
  throw new ApiError(
    400,
    "condition_field_encrypted",
    `${prefix}${hidden.map((h) => `„${h}“`).join(", ")} ${hidden.length === 1 ? "ist" : "sind"} bei E2E verschlüsselt und für Regeln unsichtbar. ` +
      "Das Feld unter „Ende-zu-Ende“ als Klartext freigeben oder eine andere Bedingung wählen.",
  );
}

/** Routing-Regel prüfen und als JSON speichern (null = immer). */
function conditionJson(input: unknown, form: Pick<FormRow, "e2e_mode" | "e2e_plain_fields">): string | null {
  let cond: RouteCondition | null;
  try {
    cond = parseCondition(input);
  } catch (err) {
    if (err instanceof ConditionError) throw new ApiError(400, "invalid_condition", err.message);
    throw err;
  }
  checkVisible(cond, form.e2e_mode, parseList(form.e2e_plain_fields));
  return cond ? JSON.stringify(cond) : null;
}

/** Filter prüfen und als JSON speichern (leer = null). */
function filtersJson(input: unknown, mode: E2eMode, plain: string[]): string | null {
  let filters: FormFilter[];
  try {
    filters = parseFilters(input);
  } catch (err) {
    if (err instanceof ConditionError) throw new ApiError(400, "invalid_filters", err.message);
    throw err;
  }
  filters.forEach((x, i) => checkVisible(x.condition, mode, plain, `Filter ${i + 1}: `));
  return filters.length ? JSON.stringify(filters) : null;
}

/** Testwerte: { feld: "wert" | ["a", "b"] }, begrenzt */
function testFields(input: unknown): Record<string, FieldValue> {
  if (input === undefined || input === null) return {};
  if (typeof input !== "object" || Array.isArray(input)) throw new ApiError(400, "invalid_input", "fields muss ein Objekt sein.");
  const out: Record<string, FieldValue> = {};
  for (const [k, val] of Object.entries(input as Record<string, unknown>).slice(0, 50)) {
    if (!/^[A-Za-z0-9_.\-[\]]{1,64}$/.test(k)) continue;
    const list = (Array.isArray(val) ? val : [val]).filter((x): x is string => typeof x === "string" && x.trim() !== "").map((x) => x.slice(0, 5000));
    if (list.length) out[k] = list.length === 1 ? list[0]! : list;
  }
  return out;
}

/** Datei-Einstellungen prüfen und als JSON speichern (null = keine Uploads). */
function fileSettingsJson(input: unknown): string | null {
  if (input === null) return null;
  try {
    return JSON.stringify(parseFileSettings(input));
  } catch (err) {
    if (err instanceof FileSettingsError) throw new ApiError(400, "invalid_files", err.message);
    throw err;
  }
}

/** Vorlage prüfen und als JSON speichern (null = Standard-Darstellung). */
function templateJson(input: unknown): string | null {
  try {
    const tpl = parseTemplate(input);
    return tpl ? JSON.stringify(tpl) : null;
  } catch (err) {
    if (err instanceof TemplateError) throw new ApiError(400, "invalid_template", err.message);
    throw err;
  }
}

async function checkRouteChannels(c: AdminContext, ownerId: string, channelId: string, fallbackId: string | null) {
  if (fallbackId && fallbackId === channelId) throw new ApiError(400, "invalid_input", "fallbackChannelId: muss ein anderer Kanal sein");
  for (const cid of fallbackId ? [channelId, fallbackId] : [channelId]) {
    const ch = await c.env.DB.prepare("SELECT user_id FROM channels WHERE id = ?1").bind(cid).first<{ user_id: string }>();
    // Kanäle müssen dem Besitzer des Formulars gehören – auch Admins mischen keine fremden Ziele
    if (!ch || ch.user_id !== ownerId) throw new ApiError(400, "invalid_input", `Kanal ${cid} nicht gefunden`);
  }
}

async function routeOf(c: AdminContext, formId: string, routeId: string) {
  const r = await c.env.DB.prepare("SELECT id, channel_id FROM form_routes WHERE id = ?1 AND form_id = ?2")
    .bind(routeId, formId)
    .first<{ id: string; channel_id: string }>();
  if (!r) throw new ApiError(404, "not_found");
  return r;
}

async function keyOf(c: AdminContext, formId: string, keyId: string) {
  const k = await c.env.DB.prepare("SELECT id FROM form_keys WHERE id = ?1 AND form_id = ?2").bind(keyId, formId).first<{ id: string }>();
  if (!k) throw new ApiError(404, "not_found");
  return k;
}

async function hasActiveKey(c: AdminContext, formId: string, alg: string, exceptId?: string): Promise<boolean> {
  const row = await c.env.DB.prepare("SELECT 1 FROM form_keys WHERE form_id = ?1 AND alg = ?2 AND active = 1 AND id != ?3")
    .bind(formId, alg, exceptId ?? "")
    .first();
  return row !== null;
}

/** Bei eingeschaltetem E2E darf der letzte aktive Schlüssel nicht verschwinden. */
async function ensureNotLastKey(c: AdminContext, formId: string, keyId: string) {
  const form = await c.env.DB.prepare("SELECT e2e_mode FROM forms WHERE id = ?1").bind(formId).first<{ e2e_mode: E2eMode }>();
  if (form && form.e2e_mode !== "off" && !(await hasActiveKey(c, formId, algForMode(form.e2e_mode), keyId))) {
    throw new ApiError(409, "e2e_needs_key", "Letzter aktiver Schlüssel – erst E2E ausschalten oder einen neuen Schlüssel hinterlegen.");
  }
}

function parseList(json: string): string[] {
  try {
    const v: unknown = JSON.parse(json);
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}
