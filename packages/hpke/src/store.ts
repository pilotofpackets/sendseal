/**
 * Merkt sich Schlüssel-Backups im Browser (localStorage) – nur in verschlüsselter Form.
 * Dashboard (/admin/) und Entschlüsselungsseite (/open/) liegen auf derselben Origin und teilen sich die Liste.
 * Der private Schlüssel selbst wird nie unverschlüsselt gespeichert.
 */
import { parseBackup, type KeyBackup } from "./format.ts";

const STORAGE_KEY = "sendseal.keys.v1";

function read(): KeyBackup[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const list = JSON.parse(raw) as unknown;
    if (!Array.isArray(list)) return [];
    return list.flatMap((b) => {
      try {
        return [parseBackup(JSON.stringify(b))];
      } catch {
        return [];
      }
    });
  } catch {
    return [];
  }
}

export function storedBackups(): KeyBackup[] {
  return read();
}

export function findStoredBackup(fingerprint: string): KeyBackup | undefined {
  return read().find((b) => b.fingerprint === fingerprint);
}

/** Legt ein Backup ab bzw. ersetzt eines mit demselben Fingerprint. */
export function storeBackup(backup: KeyBackup): void {
  const list = read().filter((b) => b.fingerprint !== backup.fingerprint);
  list.unshift(backup);
  localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
}

export function forgetBackup(fingerprint: string): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(read().filter((b) => b.fingerprint !== fingerprint)));
}

/** Löst den Download einer Backup-Datei aus. */
export function downloadBackup(backup: KeyBackup, name: string): void {
  const safe = name.toLowerCase().replace(/[^a-z0-9äöüß_-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "formular";
  const blob = new Blob([JSON.stringify(backup, null, 2) + "\n"], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `sendseal-schluessel-${safe}-${backup.fingerprint.slice(0, 8).toLowerCase()}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
