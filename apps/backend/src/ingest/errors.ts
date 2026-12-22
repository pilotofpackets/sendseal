type IngestStatus = 400 | 403 | 404 | 405 | 413 | 415 | 422 | 429 | 501 | 503;

/** Fehler, die als definierte Antwort an den Client gehen. */
export class IngestError extends Error {
  readonly code: string;
  readonly status: IngestStatus;

  constructor(code: string, status: IngestStatus, message?: string) {
    super(message ?? code);
    this.code = code;
    this.status = status;
  }
}
