/** Benutzerliste für Admins (Besitzer-Auswahl), einmal geladen und geteilt. */
import { api, type User } from "./api.js";
import { isAdmin } from "./session.svelte.js";

export const users = $state<{ list: User[]; loaded: boolean }>({ list: [], loaded: false });

export async function loadUsers(force = false): Promise<void> {
  if (!isAdmin() || (users.loaded && !force)) return;
  users.list = await api.users.list();
  users.loaded = true;
}
