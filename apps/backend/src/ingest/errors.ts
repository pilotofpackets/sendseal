/** Fehler, die als definierte Antwort an den Client gehen. */
export class IngestError extends Error {
  constructor(
    public readonly code: string,
    public readonly status: 400 | 403 | 404 | 405 | 413 | 415 | 422 | 429 | 501 | 503,
    message?: string,
  ) {
    super(message ?? code);
  }
}
