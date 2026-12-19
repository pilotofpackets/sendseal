// Tests laufen direkt auf den TS-Quellen (Node-Type-Stripping). Die Quellen importieren sich untereinander mit
// ".js" (wie es der Build braucht) – hier auf die .ts-Datei umbiegen, wenn es keine .js-Datei gibt.
import { registerHooks } from "node:module";

registerHooks({
  resolve(specifier, context, next) {
    try {
      return next(specifier, context);
    } catch (err) {
      if (specifier.startsWith(".") && specifier.endsWith(".js")) return next(specifier.slice(0, -3) + ".ts", context);
      throw err;
    }
  },
});
