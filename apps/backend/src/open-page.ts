/**
 * /open/ (Entschlüsselungsseite) über den Worker ausliefern, um die CSP an die eigene Origin zu binden.
 *
 * Statisch (_headers) gilt connect-src 'none'. Für verschlüsselte Anhänge muss /open/ aber den Chiffretext
 * laden können – und zwar nur den: connect-src erlaubt hier ausschließlich <origin>/files/
 * (Pfad-Beschränkung, CSP Level 3). Admin-API, Formular-Endpunkte oder fremde Server bleiben unerreichbar.
 */
import { Hono, type Context } from "hono";
import type { AppEnv } from "./env.js";

export function openCsp(origin: string): string {
  return [
    "default-src 'none'",
    "script-src 'self'",
    "style-src 'self'",
    "img-src 'self' data:",
    `connect-src ${origin}/files/`,
    "font-src 'self'",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'",
  ].join("; ");
}

export const openPage = new Hono<AppEnv>();

const serve = async (c: Context<AppEnv>) => {
  if (!c.env.ASSETS) return c.notFound();
  const url = new URL(c.req.url);
  // "/open/" anfragen, nicht "/open/index.html": sonst leitet die Asset-Auslieferung auf "/open/" um (Schleife)
  const res = await c.env.ASSETS.fetch(new Request(new URL("/open/", url), { headers: c.req.raw.headers }));
  if (!res.ok) return c.notFound();
  const out = new Response(res.body, res);
  out.headers.set("Content-Security-Policy", openCsp(url.origin));
  out.headers.set("X-Robots-Tag", "noindex");
  out.headers.set("Referrer-Policy", "no-referrer");
  out.headers.set("X-Content-Type-Options", "nosniff");
  out.headers.set("X-Frame-Options", "DENY");
  out.headers.set("Cache-Control", "no-store");
  return out;
};

openPage.get("/open", (c) => c.redirect("/open/", 301));
openPage.get("/open/", serve);
openPage.get("/open/index.html", (c) => c.redirect("/open/", 301));
