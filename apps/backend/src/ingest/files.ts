/**
 * Datei-Uploads prüfen (vor dem Speichern in R2).
 *
 * - Ohne Klartext-E2E: Anzahl, Größe und Dateiendung laut Formular-Einstellungen.
 * - Bei E2E: nur Teile namens "_file" (im Browser verschlüsselt). Endung und Name kennt der Server nicht,
 *   er prüft nur Anzahl und Größe; der Name wird neutral vergeben (anhang-1.bin / anhang-1.pgp).
 */
import { isAllowedFile, type FileSettings, type FormConfig } from "@sendseal/shared";
import type { FileToStore } from "../files/store.js";
import { IngestError } from "./errors.js";
import { LIMITS } from "./limits.js";
import type { RawFile } from "./parse.js";

const MB = 1024 * 1024;

/** Größte erlaubte Body-Größe für ein Formular mit Uploads */
export function maxBodyFor(settings: FileSettings): number {
  return LIMITS.maxBodyBytes + settings.maxFiles * (settings.maxFileMb * MB + LIMITS.fileOverheadBytes);
}

export async function checkFiles(form: FormConfig, settings: FileSettings, files: RawFile[]): Promise<FileToStore[]> {
  if (files.length > settings.maxFiles) throw new IngestError("too_many_files", 422);
  const e2e = form.e2eMode !== "off";
  const out: FileToStore[] = [];
  for (const [i, { field, file }] of files.entries()) {
    if (e2e) {
      // Klartext-Dateien neben verschlüsselten Feldern wären ein Leck
      if (field !== "_file") throw new IngestError("e2e_required", 400);
      if (file.size > settings.maxFileMb * MB + LIMITS.fileOverheadBytes) throw new IngestError("file_too_large", 413);
      out.push({ name: `anhang-${i + 1}.${form.e2eMode === "pgp" ? "pgp" : "bin"}`, data: new Uint8Array(await file.arrayBuffer()), encrypted: true });
    } else {
      if (field === "_file") throw new IngestError("invalid_body", 400);
      if (file.size > settings.maxFileMb * MB) throw new IngestError("file_too_large", 413);
      if (!isAllowedFile(file.name, settings)) throw new IngestError("file_type_not_allowed", 422);
      out.push({ name: cleanName(file.name), data: new Uint8Array(await file.arrayBuffer()), encrypted: false });
    }
  }
  return out;
}

/** Pfadanteile und Steuerzeichen entfernen, Länge begrenzen (Endung bleibt erhalten) */
function cleanName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? "datei";
  // eslint-disable-next-line no-control-regex -- Steuerzeichen gezielt entfernen
  const clean = base.replace(/[\x00-\x1f\x7f]/g, "").trim() || "datei";
  if (clean.length <= 120) return clean;
  const dot = clean.lastIndexOf(".");
  const ext = dot > 0 ? clean.slice(dot) : "";
  return clean.slice(0, 120 - ext.length) + ext;
}
