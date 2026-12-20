/** Schlanker Client für die Admin-API (docs/api.md). Same-Origin, Cookies von Cloudflare Access gehen automatisch mit. */

import type { FilterAction, RouteCondition, RouteTemplate } from "@sendseal/shared";
export type Role = "admin" | "user";
export type ChannelType = "email" | "telegram" | "slack" | "teams" | "discord" | "webhook" | "smtp" | "signal" | "ntfy";
export type E2eMode = "off" | "pgp" | "hpke";

export interface Me {
  user: { id: string; email: string; role: Role };
  version: string;
  environment: string;
  publicBaseUrl: string;
  channelTypes: ChannelType[];
  features: { queue: boolean; email: boolean; mailFrom: string | null; telegram: boolean; turnstile: boolean; hpke: boolean; files: boolean; turnstileSiteKey: string | null };
  /** Stand der Datenbank-Migrationen (ab Server v0.34.0) */
  schema?: { state: "ok" | "behind" | "ahead" | "unknown"; current: string | null; expected: string };
  /** fehlende Pflichtangaben der Installation (ab Server v0.50.0) */
  setup?: { secretsKey: "ok" | "missing" | "invalid"; imprint: "ok" | "off" | "missing" };
}

export interface UpdateStatus {
  current: string;
  latest: string | null;
  newer: boolean;
  changelogUrl: string | null;
  checkedAt: string | null;
  error: string | null;
}

export interface InstallAttempt {
  version: string;
  at: string;
  by: "cron" | "admin";
  buildUuid: string | null;
  error: string | null;
}

/** Automatische Updates per Deploy Hook (ab Server v0.49.0) */
export interface AutoUpdateInfo {
  configured: boolean;
  invalid: boolean;
  enabled: boolean;
  last: InstallAttempt | null;
}

export interface ConfigImportResult {
  dryRun: boolean;
  applied: boolean;
  summary: {
    channels: { created: string[]; updated: string[] };
    forms: { created: string[]; updated: string[] };
    keys: number;
    routes: number;
    settings: boolean;
  };
  /** nur im Probelauf: Kanäle ohne (lesbare) Zugangsdaten */
  missingConfig: { id: string; type: ChannelType; label: string; reason: "none" | "other_key" }[];
  warnings: string[];
  statements: number;
}

export interface FileSettings {
  maxFiles: number;
  maxFileMb: number;
  types: string[];
  retentionDays: number;
}

export type UiField = "name" | "email" | "phone" | "subject" | "message" | "file";

export interface UiSettings {
  title: string;
  intro: string;
  fields: UiField[];
  submit: string;
  color: string;
  success: string;
  privacyUrl: string;
  hostedPage: boolean;
  lang: "auto" | "de" | "en";
}

export interface FormSummary {
  id: string;
  userId: string;
  ownerEmail: string | null;
  name: string;
  isActive: boolean;
  redirectUrl: string | null;
  allowedOrigins: string[];
  turnstileRequired: boolean;
  e2eMode: E2eMode;
  e2ePlainFields: string[];
  /** Datei-Uploads; null = aus */
  files: FileSettings | null;
  /** Gestaltung fertiger Formulare (eingebettet, Pop-up, Seite) */
  ui: UiSettings;
  /** Filter vor den Routen */
  filters: FormFilterDto[];
  /** Spam-Score nach den Filtern */
  spam: SpamSettings;
  routeCount: number;
  createdAt: string;
  updatedAt: string;
}

export type SpamMode = "off" | "mark" | "drop";
export interface SpamSettings {
  mode: SpamMode;
  threshold: number;
}

export interface FormFilterInput {
  label: string;
  condition: Extract<RouteCondition, { match: "all" | "any" }>;
  action: FilterAction;
}

export interface FormFilterDto extends FormFilterInput {
  conditionText: string;
  actionText: string;
  /** bei E2E verschlüsselte Felder in der Bedingung – greift dort nicht */
  hiddenFields: string[];
}

export interface RulesTestInput {
  fields: Record<string, string>;
  page?: string;
  origin?: string;
  country?: string;
}

export interface RulesTestResult {
  filter: { index: number; action: FilterAction; label: string; actionText: string } | null;
  spam: boolean;
  spamScore: {
    score: number;
    threshold: number;
    mode: SpamMode;
    verdict: "mark" | "drop" | null;
    reasons: { code: string; points: number; detail?: string; text: string }[];
  };
  routes: { id: string; channel: ChannelBrief & { verified: boolean }; conditionText: string; matched: boolean; delivered: boolean }[];
  ignoredFields: string[];
}

export interface ChannelBrief {
  id: string;
  type: ChannelType;
  label: string;
}

export interface Route {
  id: string;
  position: number;
  channel: ChannelBrief & { verified: boolean };
  fallback: ChannelBrief | null;
  condition: RouteCondition | null;
  conditionText: string;
  /** bei E2E verschlüsselte Felder in der Bedingung – greift dort nicht */
  conditionHidden: string[];
  template: RouteTemplate | null;
}

export type KeyAlg = "pgp" | "hpke-x25519-aes256gcm";
export const HPKE_ALG = "hpke-x25519-aes256gcm" as const;

export interface FormKey {
  id: string;
  alg: KeyAlg;
  fingerprint: string;
  label: string | null;
  active: boolean;
  createdAt: string;
  publicKey: string;
}

export type FormWarning =
  | "no_routes"
  | "turnstile_secret_missing"
  | "mailer_missing"
  | "telegram_token_missing"
  | "all_origins_allowed"
  | "routes_may_miss"
  | "condition_field_encrypted"
  | "files_bucket_missing"
  | "ui_file_without_uploads"
  | "turnstile_site_key_missing";

export interface FormDetail extends FormSummary {
  routes: Route[];
  keys: FormKey[];
  warnings: FormWarning[];
}

export interface Channel {
  id: string;
  userId: string;
  ownerEmail: string | null;
  type: ChannelType;
  label: string;
  hint: string | null;
  configOk: boolean;
  verified: boolean;
  routeCount: number;
  createdAt: string;
  /** Zustand: aufeinanderfolgende Fehlschläge usw.; null = nie ausgefallen */
  health: ChannelHealth | null;
}

export interface ChannelHealth {
  failCount: number;
  lastError: string | null;
  lastFailedAt: string | null;
  lastOkAt: string | null;
  alertedAt: string | null;
}

export interface DeliveryFailure {
  id: string;
  formId: string;
  formName: string;
  channel: { id: string | null; type: ChannelType; label: string };
  submissionId: string;
  error: string;
  attempts: number;
  failedAt: string;
  resentAt: string | null;
  resendable: boolean;
  expiresAt: string | null;
}

export interface SystemSettings {
  alertChannelId: string | null;
  failureRetentionHours: number;
  alertThreshold: number;
  reportChannelId: string | null;
}

export interface StatsCounts {
  received: number;
  delivered: number;
  failed: number;
  spam: number;
  filtered: number;
  rejected: number;
  unrouted: number;
}

export interface Stats {
  from: string;
  to: string;
  totals: StatsCounts;
  days: ({ day: string } & StatsCounts)[];
  forms: ({ formId: string; formName: string } & StatsCounts)[];
}

export type KeyScope = "read" | "write";

export interface ApiKey {
  id: string;
  name: string;
  prefix: string;
  scope: KeyScope;
  expiresAt: string | null;
  lastUsedAt: string | null;
  createdAt: string;
  expired: boolean;
}

export interface User {
  id: string;
  email: string;
  role: Role;
  formCount: number;
  channelCount: number;
  createdAt: string;
}

export interface TelegramLink {
  token: string;
  url: string;
  groupUrl: string;
  botUsername: string;
  expiresAt: string;
  webhook: "ok" | "skipped";
}

export interface TestResult {
  delivered: boolean;
  error: string | null;
  retryable: boolean;
}

export class ApiError extends Error {
  override name = "ApiError";
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

/** Wird bei 401 aufgerufen (Access-Sitzung abgelaufen). */
let onUnauthenticated: (() => void) | null = null;
export function setUnauthenticatedHandler(fn: () => void): void {
  onUnauthenticated = fn;
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method,
      credentials: "same-origin",
      headers: body !== undefined ? { "content-type": "application/json" } : {},
      body: body !== undefined ? JSON.stringify(body) : null,
    });
  } catch {
    throw new ApiError(0, "network", "Server nicht erreichbar.");
  }
  // Access leitet abgelaufene Sitzungen auf die Login-Seite um – das ist kein JSON
  const type = res.headers.get("content-type") ?? "";
  if (!type.includes("application/json")) {
    if (res.status === 401 || res.status === 403 || res.redirected || res.type === "opaqueredirect") onUnauthenticated?.();
    throw new ApiError(res.status, "unexpected_response", "Unerwartete Antwort – evtl. ist die Anmeldung abgelaufen.");
  }
  const data = (await res.json()) as { ok: boolean; error?: string; message?: string } & T;
  if (!res.ok || !data.ok) {
    if (res.status === 401) onUnauthenticated?.();
    throw new ApiError(res.status, data.error ?? "error", data.message ?? errorText(data.error));
  }
  return data;
}

function errorText(code: string | undefined): string {
  switch (code) {
    case "not_found":
      return "Nicht gefunden.";
    case "forbidden":
      return "Keine Berechtigung.";
    case "rate_limited":
      return "Zu viele Anfragen, bitte kurz warten.";
    default:
      return `Fehler (${code ?? "unbekannt"}).`;
  }
}

const get = <T>(p: string) => request<T>("GET", p);
const post = <T>(p: string, b: unknown = {}) => request<T>("POST", p, b);
const patch = <T>(p: string, b: unknown) => request<T>("PATCH", p, b);
const del = <T = { ok: true }>(p: string) => request<T>("DELETE", p);

export const api = {
  me: () => get<Me>("/me"),

  forms: {
    list: () => get<{ forms: FormSummary[] }>("/forms").then((r) => r.forms),
    get: (id: string) => get<{ form: FormDetail }>(`/forms/${id}`).then((r) => r.form),
    create: (input: { name: string; allowedOrigins?: string[]; redirectUrl?: string | null; turnstileRequired?: boolean; userId?: string }) =>
      post<{ form: FormDetail }>("/forms", input).then((r) => r.form),
    update: (id: string, input: Partial<Pick<FormSummary, "name" | "isActive" | "redirectUrl" | "allowedOrigins" | "turnstileRequired" | "e2eMode" | "e2ePlainFields" | "files" | "ui" | "spam">> & { filters?: FormFilterInput[] }) =>
      patch<{ form: FormDetail }>(`/forms/${id}`, input).then((r) => r.form),
    testRules: (id: string, input: RulesTestInput) => post<RulesTestResult & { ok: true }>(`/forms/${id}/rules/test`, input),
    remove: (id: string) => del(`/forms/${id}`),

    addRoute: (id: string, channelId: string, fallbackChannelId: string | null) =>
      post<{ form: FormDetail }>(`/forms/${id}/routes`, { channelId, fallbackChannelId }).then((r) => r.form),
    updateRoute: (id: string, routeId: string, input: { fallbackChannelId?: string | null; position?: number; condition?: RouteCondition | null; template?: RouteTemplate | null }) =>
      patch<{ form: FormDetail }>(`/forms/${id}/routes/${routeId}`, input).then((r) => r.form),
    removeRoute: (id: string, routeId: string) => del<{ form: FormDetail }>(`/forms/${id}/routes/${routeId}`).then((r) => r.form),

    addKey: (id: string, input: { alg?: KeyAlg; publicKey: string; label: string | null; enableE2e: boolean }) =>
      post<{ form: FormDetail; fingerprint: string }>(`/forms/${id}/keys`, input),
    updateKey: (id: string, keyId: string, input: { active?: boolean; label?: string | null }) =>
      patch<{ form: FormDetail }>(`/forms/${id}/keys/${keyId}`, input).then((r) => r.form),
    removeKey: (id: string, keyId: string) => del<{ form: FormDetail }>(`/forms/${id}/keys/${keyId}`).then((r) => r.form),
  },

  channels: {
    list: () => get<{ channels: Channel[] }>("/channels").then((r) => r.channels),
    create: (input: { type: ChannelType; label: string; config: Record<string, unknown>; userId?: string }) =>
      post<{ channel: Channel }>("/channels", input).then((r) => r.channel),
    update: (id: string, input: { label?: string; config?: Record<string, unknown> }) =>
      patch<{ channel: Channel }>(`/channels/${id}`, input).then((r) => r.channel),
    remove: (id: string) => del(`/channels/${id}`),
    test: (id: string) => post<{ result: TestResult }>(`/channels/${id}/test`).then((r) => r.result),
  },

  telegram: {
    createLink: (label: string | null, userId?: string) =>
      post<TelegramLink>("/telegram/links", { label, ...(userId ? { userId } : {}) }),
    linkStatus: (token: string) =>
      get<{ status: "pending" | "linked" | "expired"; channelId: string | null }>(`/telegram/links/${token}`),
  },

  keys: {
    list: () => get<{ keys: ApiKey[] }>("/keys").then((r) => r.keys),
    create: (input: { name: string; scope: KeyScope; expiresInDays: number | null }) =>
      post<{ key: string; apiKey: ApiKey }>("/keys", input),
    remove: (id: string) => del(`/keys/${id}`),
  },

  failures: {
    list: (formId?: string) => get<{ failures: DeliveryFailure[] }>(`/failures${formId ? `?formId=${encodeURIComponent(formId)}` : ""}`).then((r) => r.failures),
    resend: (id: string) => post<{ result: { delivered: boolean; error: string | null }; failure: DeliveryFailure }>(`/failures/${id}/resend`),
    remove: (id: string) => del(`/failures/${id}`),
  },

  settings: {
    get: () => get<{ settings: SystemSettings }>("/settings").then((r) => r.settings),
    update: (input: Partial<SystemSettings>) => request<{ settings: SystemSettings }>("PUT", "/settings", input).then((r) => r.settings),
    alertTest: () => post<{ delivered: boolean }>("/settings/alert-test").then((r) => r.delivered),
    reportTest: () => post<{ delivered: boolean }>("/settings/report-test").then((r) => r.delivered),
  },

  stats: {
    get: (days: number, formId?: string) => get<{ stats: Stats }>(`/stats?days=${days}${formId ? `&formId=${encodeURIComponent(formId)}` : ""}`).then((r) => r.stats),
  },

  /** nur Admins; null = Update-Prüfung abgeschaltet */
  update: () => get<{ update: UpdateStatus | null; autoUpdate?: AutoUpdateInfo }>("/update"),
  installUpdate: () => post<{ attempt: InstallAttempt }>("/update/install").then((r) => r.attempt),

  config: {
    /** Konfiguration als Datei (die Antwort ist die Datei selbst, kein { ok }) */
    export: async (secrets: "encrypted" | "none"): Promise<string> => {
      let res: Response;
      try {
        res = await fetch(`/api/config/export?secrets=${secrets}`, { credentials: "same-origin" });
      } catch {
        throw new ApiError(0, "network", "Server nicht erreichbar.");
      }
      const text = await res.text();
      if (!(res.headers.get("content-type") ?? "").includes("application/json")) {
        if (res.status === 401 || res.status === 403 || res.redirected) onUnauthenticated?.();
        throw new ApiError(res.status, "unexpected_response", "Unerwartete Antwort – evtl. ist die Anmeldung abgelaufen.");
      }
      if (!res.ok) {
        const err = JSON.parse(text) as { error?: string; message?: string };
        throw new ApiError(res.status, err.error ?? "error", err.message ?? errorText(err.error));
      }
      return text;
    },
    import: (file: unknown, dryRun: boolean) => post<ConfigImportResult>("/config/import", { file, dryRun }),
  },

  users: {
    list: () => get<{ users: User[] }>("/users").then((r) => r.users),
    create: (email: string, role: Role) => post<{ user: User }>("/users", { email, role }).then((r) => r.user),
    update: (id: string, role: Role) => patch(`/users/${id}`, { role }),
    remove: (id: string) => del(`/users/${id}`),
  },
};
