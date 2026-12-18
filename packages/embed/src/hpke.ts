/**
 * Krypto-Bundle für den E2E-Web-Modus (HPKE) – wird von embed.js nur bei solchen Formularen
 * nachgeladen, immer mit SRI-Hash.
 */
import { fingerprint, fromB64u, seal } from "@sendseal/hpke";
import type { SendSealHpke } from "./globals.js";

const api: SendSealHpke = {
  fingerprint: (publicKey) => fingerprint(fromB64u(publicKey)),
  seal: (publicKey, text, info) => seal(fromB64u(publicKey), text, info),
};

window.__SendSealHPKE = api;
