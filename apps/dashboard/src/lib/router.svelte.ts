/** Hash-Routing (#/forms/abc): kommt ohne Server-Regeln aus, /admin/ bleibt eine einzige statische Seite. */

let hash = $state(typeof location !== "undefined" ? location.hash : "");

if (typeof window !== "undefined") {
  window.addEventListener("hashchange", () => {
    hash = location.hash;
  });
}

export const router = {
  get path(): string {
    const p = hash.replace(/^#/, "");
    return p.startsWith("/") ? p : "/forms";
  },
  get segments(): string[] {
    return this.path.split("/").filter(Boolean);
  },
};

export function navigate(path: string): void {
  location.hash = path;
}

export function href(path: string): string {
  return `#${path}`;
}
