/**
 * Datei-Uploads in R2 (optional, Binding FILES).
 *
 * Ablage:  files/<letzter Tag>/<formId>/<submissionId>/<index>
 *   - Inhalt immer mit SECRETS_KEY verschlüsselt (AES-GCM, gebunden an den Pfad), der Dateiname auch.
 *     Bei E2E ist der Inhalt zusätzlich schon im Browser verschlüsselt.
 *   - Der Ablauftag steht im Pfad: Der tägliche Cron löscht alle Tage vor heute (cleanupExpiredFiles),
 *     eine Lifecycle-Regel am Bucket ist die zweite Sicherung (docs/setup.md).
 * Abruf:   GET /files/<tag>/<formId>/<submissionId>/<index>?s=<signatur>
 *   - HMAC über den Pfad, ohne Signatur kein Zugriff; nach dem Ablauftag 410.
 *   - Immer als Download (application/octet-stream, attachment), nie im Browser angezeigt.
 */
import { Hono } from "hono";
import {
  decryptBytes,
  decryptJson,
  encryptBytes,
  encryptJson,
  hmacSha256Hex,
  importSecretsKey,
  timingSafeEqual,
  type SubmissionFile,
} from "@sendseal/shared";
import type { AppEnv, Env } from "../env.js";
import { htmlPage } from "../ingest/respond.js";

const PREFIX = "files/";
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const FORM = /^[0-9A-Za-z_-]{8,64}$/;
const SUB = /^sub_[0-9A-Za-z]{8,32}$/;
const INDEX = /^\d{1,2}$/;

export interface FileToStore {
  /** Originalname (bei E2E ein neutraler Name, der echte steckt im Chiffretext) */
  name: string;
  data: Uint8Array<ArrayBuffer>;
  encrypted: boolean;
}

interface FileMeta {
  name: string;
  size: number;
}

/** Heute (UTC) als YYYY-MM-DD */
export function today(now = new Date()): string {
  return now.toISOString().slice(0, 10);
}

/** Letzter Tag, an dem eine heute hochgeladene Datei abrufbar ist */
export function expiryDay(retentionDays: number, now = new Date()): string {
  return today(new Date(now.getTime() + retentionDays * 86_400_000));
}

async function sign(env: Env, path: string): Promise<string> {
  return (await hmacSha256Hex(env.SECRETS_KEY, `file:v1:${path}`)).slice(0, 32);
}

/** Speichert die Dateien und gibt signierte Links zurück. */
export async function storeFiles(
  env: Env,
  bucket: R2Bucket,
  base: string,
  formId: string,
  submissionId: string,
  retentionDays: number,
  files: FileToStore[],
): Promise<SubmissionFile[]> {
  const key = await importSecretsKey(env.SECRETS_KEY);
  const day = expiryDay(retentionDays);
  return Promise.all(
    files.map(async (f, index) => {
      const path = `${day}/${formId}/${submissionId}/${index}`;
      const meta: FileMeta = { name: f.name, size: f.data.byteLength };
      await bucket.put(PREFIX + path, await encryptBytes(key, f.data, `file:${path}`), {
        httpMetadata: { contentType: "application/octet-stream" },
        customMetadata: { m: await encryptJson(key, meta, `file-meta:${path}`) },
      });
      return {
        name: f.name,
        size: f.data.byteLength,
        url: `${base}/files/${path}?s=${await sign(env, path)}`,
        expiresOn: day,
        encrypted: f.encrypted,
      };
    }),
  );
}

/** Dateiname für Content-Disposition (RFC 6266/5987) */
export function disposition(name: string): string {
  const ascii = name.toWellFormed().replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name.toWellFormed()).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)}`;
}

export const fileRoute = new Hono<AppEnv>();

fileRoute.get("/files/:day/:form/:sub/:index", async (c) => {
  const { day, form, sub, index } = c.req.param();
  const noStore = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex" };
  const notFound = () => htmlPage(404, "Datei nicht gefunden", "Diesen Anhang gibt es nicht (mehr).", null, noStore);
  if (!c.env.FILES || !DAY.test(day) || !FORM.test(form) || !SUB.test(sub) || !INDEX.test(index)) return notFound();

  const path = `${day}/${form}/${sub}/${index}`;
  if (!timingSafeEqual(c.req.query("s") ?? "", await sign(c.env, path))) return notFound();
  if (day < today()) {
    return htmlPage(410, "Anhang abgelaufen", "Dieser Anhang war nur begrenzt abrufbar und ist inzwischen gelöscht.", null, noStore);
  }

  const obj = await c.env.FILES.get(PREFIX + path);
  if (!obj) return notFound();
  const key = await importSecretsKey(c.env.SECRETS_KEY);
  let data: Uint8Array<ArrayBuffer>;
  let meta: FileMeta;
  try {
    meta = await decryptJson<FileMeta>(key, obj.customMetadata?.m ?? "", `file-meta:${path}`);
    data = await decryptBytes(key, new Uint8Array(await obj.arrayBuffer()), `file:${path}`);
  } catch {
    console.error("file_decrypt_failed", path);
    return htmlPage(500, "Fehler", "Der Anhang konnte nicht gelesen werden.", null, noStore);
  }

  return new Response(data, {
    headers: {
      ...noStore,
      // Nie im Browser darstellen: hochgeladenes HTML/SVG könnte sonst Skripte auf dieser Domain ausführen
      "Content-Type": "application/octet-stream",
      "Content-Disposition": disposition(meta.name),
      "Content-Length": String(data.byteLength),
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "X-Content-Type-Options": "nosniff",
      "Cross-Origin-Resource-Policy": "same-origin",
      "Referrer-Policy": "no-referrer",
    },
  });
});

/** Cron: alle Ablauftage vor heute löschen. Gibt die Zahl der gelöschten Dateien zurück. */
export async function cleanupExpiredFiles(bucket: R2Bucket, now = new Date()): Promise<number> {
  const cutoff = today(now);
  const days: string[] = [];
  let cursor: string | undefined;
  do {
    const res = await bucket.list({ prefix: PREFIX, delimiter: "/", cursor });
    for (const p of res.delimitedPrefixes) {
      const day = p.slice(PREFIX.length, -1);
      if (DAY.test(day) && day < cutoff) days.push(day);
    }
    cursor = res.truncated ? res.cursor : undefined;
  } while (cursor);

  let deleted = 0;
  for (const day of days) {
    let c: string | undefined;
    do {
      const res = await bucket.list({ prefix: `${PREFIX}${day}/`, cursor: c, limit: 1000 });
      const keys = res.objects.map((o) => o.key);
      if (keys.length) {
        await bucket.delete(keys);
        deleted += keys.length;
      }
      c = res.truncated ? res.cursor : undefined;
    } while (c);
  }
  return deleted;
}
