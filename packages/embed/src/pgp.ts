/**
 * embed-pgp.js – wird von embed.js nur bei E2E-Formularen nachgeladen (enthält openpgp.js).
 */
import { createMessage, encrypt, readKey } from "openpgp";
import type { SendSealPgp } from "./globals.js";

const api: SendSealPgp = {
  async fingerprint(armoredKey) {
    const key = await readKey({ armoredKey });
    return key.getFingerprint().toUpperCase();
  },
  async encrypt(armoredKey, text) {
    const key = await readKey({ armoredKey });
    const message = await createMessage({ text });
    return (await encrypt({ message, encryptionKeys: key })) as string;
  },
};

window.__SendSealPGP = api;
