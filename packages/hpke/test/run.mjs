// Tests für @sendseal/hpke – laufen mit Node ≥ 22 direkt auf den TS-Quellen (Type-Stripping), ohne Testframework.
import assert from "node:assert/strict";
import { CipherSuite, HkdfSha256, Aes128Gcm } from "@hpke/core";
import { DhkemX25519HkdfSha256 } from "@hpke/dhkem-x25519";
import * as H from "../src/index.ts";

let failed = 0;
async function t(name, fn) {
  try {
    await fn();
    console.log("  ✓", name);
  } catch (e) {
    failed++;
    console.log("  ✗", name, "\n   ", e?.message ?? e);
  }
}
const hex = (s) => Uint8Array.from(s.match(/../g).map((b) => parseInt(b, 16)));

console.log("@sendseal/hpke");

await t("RFC 9180 A.1.1: Testvektor der verwendeten KEM-/KDF-Bibliotheken", async () => {
  // A.1.1 nutzt AES-128-GCM; KEM und KDF sind dieselben wie bei uns.
  const s = new CipherSuite({ kem: new DhkemX25519HkdfSha256(), kdf: new HkdfSha256(), aead: new Aes128Gcm() });
  const ctx = await s.createRecipientContext({
    recipientKey: await s.kem.deserializePrivateKey(hex("4612c550263fc8ad58375df3f557aac531d26850903e55a9f23f21d8534e8ac8")),
    enc: hex("37fda3567bdbd628e88668c3c8d7e97d1d1253b6d4ea6d44c150f741f1bf4431"),
    info: hex("4f6465206f6e2061204772656369616e2055726e"),
  });
  const pt = await ctx.open(
    hex("f938558b5d72f1a23810b4be2ab4f84331acc02fc97babc53a52ae8218a355a96d8770ac83d07bea87e13c512a"),
    hex("436f756e742d30"),
  );
  assert.equal(Buffer.from(pt).toString("hex"), "4265617574792069732074727574682c20747275746820626561757479");
});

await t("base64url: Hin- und Rückweg, ungültige Zeichen", () => {
  for (const n of [0, 1, 2, 3, 31, 32, 33, 255]) {
    const b = crypto.getRandomValues(new Uint8Array(n));
    assert.deepEqual(H.fromB64u(H.toB64u(b)), b);
  }
  assert.throws(() => H.fromB64u("ab+c"), /invalid_base64url/);
});

const pair = await H.generateKeyPair();
const info = H.infoFor("frm_test", "key_1");

await t("Schlüsselpaar: 32 Byte, Fingerprint 64 Hex-Zeichen", async () => {
  assert.equal(pair.publicKey.length, 32);
  assert.equal(pair.privateKey.length, 32);
  assert.match(await H.fingerprint(pair.publicKey), /^[0-9A-F]{64}$/);
});

await t("seal/open: Umlaute, Emoji, 50 KB", async () => {
  for (const msg of ["Hallo Welt – äöüß 🦭", "x".repeat(50_000)]) {
    const ct = await H.seal(pair.publicKey, msg, info);
    assert.match(ct, H.CIPHERTEXT_PATTERN);
    assert.equal(await H.open(pair.privateKey, ct, info), msg);
  }
});

await t("open scheitert bei anderem info, anderem Schlüssel und verändertem Chiffretext", async () => {
  const ct = await H.seal(pair.publicKey, "geheim", info);
  await assert.rejects(H.open(pair.privateKey, ct, H.infoFor("frm_other", "key_1")));
  await assert.rejects(H.open((await H.generateKeyPair()).privateKey, ct, info));
  const [e, c] = ct.split(".");
  const bytes = H.fromB64u(c);
  bytes[0] ^= 1;
  await assert.rejects(H.open(pair.privateKey, `${e}.${H.toB64u(bytes)}`, info));
  await assert.rejects(H.open(pair.privateKey, "kaputt", info), /invalid_ciphertext/);
});

await t("seal lehnt falsch lange Schlüssel ab", async () => {
  await assert.rejects(H.seal(new Uint8Array(31), "x", info), /invalid_public_key/);
});

await t("Öffnen-Link: Payload hin und zurück, kaputte Payload", () => {
  const p = { v: 1, f: "frm_test", n: "Kontakt", k: "key_1", ct: "a.b", t: "2026-12-18T10:00:00Z", p: { name: "Ada" } };
  assert.deepEqual(H.decodeOpenPayload(H.encodeOpenPayload(p)), p);
  assert.throws(() => H.decodeOpenPayload(H.toB64u(new TextEncoder().encode('{"v":2}'))), /invalid_payload/);
});

await t("Klartext-Format: Felder in Reihenfolge, Mehrfachwerte, Müll wird verworfen", () => {
  const m = { v: 1, page: "https://example.test/kontakt", time: "2026-12-18T10:00:00Z", fields: [["name", "Ada"], ["thema", "a"], ["thema", "b"]] };
  assert.deepEqual(H.decodeMessage(H.encodeMessage(m)), m);
  assert.deepEqual(H.decodeMessage('{"v":1,"fields":[["a","b"],[1,2],"x"]}').fields, [["a", "b"]]);
  assert.throws(() => H.decodeMessage('{"v":1}'), /invalid_message/);
});

const backup = await H.createBackup(pair, "richtig-langes-passwort", "Laptop");

await t("Backup: Format, kein Klartext-Schlüssel in der Datei", async () => {
  const text = JSON.stringify(backup);
  assert.equal(backup.kdf.iterations, 600_000);
  assert.equal(backup.fingerprint, await H.fingerprint(pair.publicKey));
  assert.ok(!text.includes(H.toB64u(pair.privateKey)));
  assert.deepEqual(H.parseBackup(text), backup);
  assert.throws(() => H.parseBackup("{}"), /invalid_backup/);
  assert.throws(() => H.parseBackup("kein json"), /invalid_backup/);
});

await t("Backup: richtiges Passwort entsperrt, falsches nicht", async () => {
  const k = await H.unlockBackup(backup, "richtig-langes-passwort");
  assert.deepEqual(k.privateKey, pair.privateKey);
  await assert.rejects(H.unlockBackup(backup, "falsches-passwort"), /wrong_password/);
});

await t("Backup: vertauschter öffentlicher Schlüssel fällt auf", async () => {
  const other = await H.generateKeyPair();
  await assert.rejects(H.unlockBackup({ ...backup, publicKey: H.toB64u(other.publicKey) }, "richtig-langes-passwort"), /invalid_backup/);
  await assert.rejects(H.createBackup(pair, "kurz", null), /password_too_short/);
});

await t("Anhänge: sealFile/openFile, Manipulation und falscher Schlüssel fallen auf", async () => {
  const F = await import("../src/file.ts");
  const plain = new TextEncoder().encode("Anhang äöü ".repeat(1000));
  const s = await F.sealFile(plain);
  assert.equal(s.data.length, plain.length + 16);
  assert.deepEqual(await F.openFile(s.data, s.key, s.iv), plain);
  const bad = s.data.slice(); bad[5] ^= 1;
  await assert.rejects(F.openFile(bad, s.key, s.iv), /file_tampered/);
  const other = await F.sealFile(plain);
  await assert.rejects(F.openFile(s.data, other.key, s.iv), /file_tampered/);
});

await t("Nachricht mit Anhängen: encode/decode, kaputte Einträge verworfen", async () => {
  const m = H.decodeMessage(JSON.stringify({ v: 1, fields: [], files: [{ field: "cv", name: "a.pdf", type: "", size: 3, key: "k", iv: "i" }, { name: 5 }] }));
  assert.equal(m.files.length, 1);
  assert.equal(m.files[0].name, "a.pdf");
  assert.equal(H.decodeMessage(JSON.stringify({ v: 1, fields: [] })).files, undefined);
});

if (failed) {
  console.log(`\n${failed} Test(s) fehlgeschlagen`);
  process.exit(1);
}
console.log("\nAlle Tests bestanden");
