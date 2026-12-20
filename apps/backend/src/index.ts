import { Hono } from "hono";
import { PRODUCT_NAME, VERSION } from "@sendseal/shared";
import type { AppEnv } from "./env.js";
import { ingest } from "./ingest/route.js";
import { keyRoute } from "./ingest/key-route.js";
import { adminApi } from "./admin/index.js";
import { restApi } from "./rest.js";
import { telegramWebhook } from "./telegram/webhook.js";
import { cleanupExpiredFiles, fileRoute } from "./files/store.js";
import { openPage } from "./open-page.js";
import { imprintPath, legalRoutes } from "./legal.js";
import { handleDeadLetters, handleDeliveryBatch, type DeliveryJob } from "./dispatch/queue.js";
import { cleanupFailures } from "./failures.js";
import { cleanupStats, monthlyReportIfDue } from "./stats.js";
import type { Env } from "./env.js";
import { autoUpdate, checkForUpdate } from "./update.js";

const app = new Hono<AppEnv>();

app.get("/", (c) => {
  const imprint = imprintPath(c.env);
  return c.text(
    `${PRODUCT_NAME} v${VERSION} – sicher einsammeln, versiegelt weiterleiten.\n` +
      (imprint ? `\nImpressum: ${new URL(imprint, c.req.url)}\nImprint:   ${new URL("/imprint", c.req.url)}\n` : ""),
  );
});

app.get("/health", (c) =>
  c.json({
    ok: true,
    name: PRODUCT_NAME,
    version: VERSION,
    environment: c.env.ENVIRONMENT,
  }),
);

app.route("/api", adminApi);
app.route("/v1", restApi);
app.route("/", telegramWebhook);
app.route("/", keyRoute);
app.route("/", fileRoute);
app.route("/", openPage);
app.route("/", legalRoutes);
app.route("/", ingest);

app.notFound((c) => c.json({ ok: false, error: "not_found" }, 404));

app.onError((err, c) => {
  console.error("unhandled_error", err);
  return c.json({ ok: false, error: "internal_error" }, 500);
});

export default {
  fetch: app.fetch,
  async queue(batch, env, ctx) {
    if (batch.queue.endsWith("-dlq")) await handleDeadLetters(batch, env, ctx);
    else await handleDeliveryBatch(batch, env, ctx);
  },
  /**
   * Täglicher Cron (wrangler.toml [triggers]): aufbewahrte Fehlschläge, alte Zähler und abgelaufene Anhänge löschen,
   * am 1. des Monats den Monatsbericht schicken.
   */
  async scheduled(event, env, ctx) {
    console.info("cron", new Date(event.scheduledTime).toISOString());
    ctx.waitUntil(
      cleanupFailures(env.DB).then((r) => (r.payloads || r.rows) && console.info("failures_cleanup", JSON.stringify(r))),
    );
    ctx.waitUntil(cleanupStats(env.DB).then((n) => n > 0 && console.info("stats_cleanup", n)));
    ctx.waitUntil(monthlyReportIfDue(env, new Date(event.scheduledTime)));
    ctx.waitUntil(
      checkForUpdate(env, { force: true }).then((u) => {
        if (u?.newer) console.info("update_available", u.latest);
        return autoUpdate(env, u);
      }),
    );
    if (!env.FILES) return;
    ctx.waitUntil(
      cleanupExpiredFiles(env.FILES).then(
        (n) => n > 0 && console.info("files_cleanup", n),
        (err) => console.error("files_cleanup_failed", err instanceof Error ? err.message : String(err)),
      ),
    );
  },
} satisfies ExportedHandler<Env, DeliveryJob>;
