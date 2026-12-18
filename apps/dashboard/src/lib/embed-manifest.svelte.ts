/** Veröffentlichte embed.js-Versionen mit SRI-Hashes (/embed-manifest.json, aus packages/embed/releases). */
export interface EmbedPin {
  version: string;
  path: string;
  integrity: string;
}

interface Manifest {
  latest: string | null;
  versions: Record<string, { "embed.js": { path: string; integrity: string } }>;
}

export const embed = $state<{ pin: EmbedPin | null; loaded: boolean }>({ pin: null, loaded: false });

export async function loadEmbedManifest(): Promise<void> {
  if (embed.loaded) return;
  try {
    const res = await fetch("/embed-manifest.json", { cache: "no-cache" });
    if (res.ok) {
      const m = (await res.json()) as Manifest;
      const entry = m.latest ? m.versions[m.latest]?.["embed.js"] : undefined;
      if (m.latest && entry) embed.pin = { version: m.latest, ...entry };
    }
  } catch {
    // ohne Manifest: unversionierter Code
  }
  embed.loaded = true;
}
