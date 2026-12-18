import { Hono } from "hono";
import { PRODUCT_NAME, VERSION } from "@sendseal/shared";
import type { AppEnv } from "./env.js";
import { ingest } from "./ingest/route.js";
import { keyRoute } from "./ingest/key-route.js";

const app = new Hono<AppEnv>();

app.get("/", (c) =>
  c.text(`${PRODUCT_NAME} v${VERSION} – sicher einsammeln, versiegelt weiterleiten.\n`),
);

app.get("/health", (c) =>
  c.json({
    ok: true,
    name: PRODUCT_NAME,
    version: VERSION,
    environment: c.env.ENVIRONMENT,
  }),
);

app.route("/", keyRoute);
app.route("/", ingest);

app.notFound((c) => c.json({ ok: false, error: "not_found" }, 404));

app.onError((err, c) => {
  console.error("unhandled_error", err);
  return c.json({ ok: false, error: "internal_error" }, 500);
});

export default app;
