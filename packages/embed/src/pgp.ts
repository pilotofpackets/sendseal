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
  async encryptFile(armoredKey, bytes, filename) {
    const key = await readKey({ armoredKey });
    // Binär (nicht armored); der Originalname steckt verschlüsselt im Literal-Paket (gpg --use-embedded-filename)
    const message = await createMessage({ binary: bytes, filename, format: "binary" });
    return (await encrypt({ message, encryptionKeys: key, format: "binary" })) as Uint8Array<ArrayBuffer>;
  },
};

window.__SendSealPGP = api;
