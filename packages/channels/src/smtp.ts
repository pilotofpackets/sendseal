/**
 * Minimaler SMTP-Client (RFC 5321) für den Kanal „E-Mail (SMTP)“ – ohne Abhängigkeiten.
 *
 * Die Verbindung kommt von außen (im Worker: cloudflare:sockets), damit sich der Client auch ohne Worker testen lässt.
 * Unterstützt: implizites TLS (Port 465), STARTTLS (587), AUTH PLAIN/LOGIN, Dot-Stuffing, ein Empfänger.
 * Port 25 ist bei Cloudflare für ausgehende Verbindungen gesperrt.
 */
import { utf8 } from "@sendseal/shared";

export type SmtpSecurity = "tls" | "starttls" | "none";

/** Ausschnitt aus dem Socket von cloudflare:sockets */
export interface SmtpSocket {
  readable: ReadableStream<Uint8Array>;
  writable: WritableStream<Uint8Array>;
  startTls(): SmtpSocket;
  close(): Promise<void>;
}

export type SmtpConnect = (host: string, port: number, security: SmtpSecurity) => SmtpSocket;

export interface SmtpEnvelope {
  host: string;
  port: number;
  security: SmtpSecurity;
  username?: string;
  password?: string;
  from: string;
  /** alle Empfänger (To und Cc) – jeder bekommt ein RCPT TO */
  to: string | string[];
  /** Name für EHLO (Domain des Absenders) */
  helo: string;
  /** fertige MIME-Nachricht mit CRLF */
  data: string;
}

/** Fehler mit SMTP-Code; permanent = 5xx bzw. Konfigurationsfehler (kein Retry) */
export class SmtpError extends Error {
  readonly code: string;
  readonly permanent: boolean;
  constructor(code: string, permanent: boolean, message: string) {
    super(message);
    this.name = "SmtpError";
    this.code = code;
    this.permanent = permanent;
  }
}

interface Reply {
  code: number;
  lines: string[];
}

class Conn {
  private reader: ReadableStreamDefaultReader<Uint8Array>;
  private writer: WritableStreamDefaultWriter<Uint8Array>;
  private buf = "";
  private decoder = new TextDecoder();
  socket: SmtpSocket;

  constructor(socket: SmtpSocket) {
    this.socket = socket;
    this.reader = socket.readable.getReader();
    this.writer = socket.writable.getWriter();
  }

  async line(): Promise<string> {
    for (;;) {
      const i = this.buf.indexOf("\n");
      if (i >= 0) {
        const l = this.buf.slice(0, i).replace(/\r$/, "");
        this.buf = this.buf.slice(i + 1);
        return l;
      }
      if (this.buf.length > 64 * 1024) throw new SmtpError("smtp_protocol", false, "Antwortzeile zu lang");
      const { value, done } = await this.reader.read();
      if (done) throw new SmtpError("smtp_closed", false, "Server hat die Verbindung beendet");
      this.buf += this.decoder.decode(value, { stream: true });
    }
  }

  /** Mehrzeilige Antwort lesen („250-…“ bis „250 …“) */
  async reply(): Promise<Reply> {
    const lines: string[] = [];
    for (;;) {
      const l = await this.line();
      const m = /^(\d{3})([ -])(.*)$/.exec(l);
      if (!m) throw new SmtpError("smtp_protocol", false, `Unerwartete Antwort: ${l.slice(0, 80)}`);
      lines.push(m[3]!);
      if (m[2] === " ") return { code: Number(m[1]), lines };
      if (lines.length > 100) throw new SmtpError("smtp_protocol", false, "Antwort zu lang");
    }
  }

  async write(text: string): Promise<void> {
    await this.writer.write(utf8.encode(text));
  }

  async cmd(text: string, expect: number[], what: string): Promise<Reply> {
    await this.write(text + "\r\n");
    return expectReply(await this.reply(), expect, what);
  }

  /** Für STARTTLS: Streams freigeben und auf den TLS-Socket wechseln */
  upgrade(): void {
    this.reader.releaseLock();
    this.writer.releaseLock();
    this.socket = this.socket.startTls();
    this.reader = this.socket.readable.getReader();
    this.writer = this.socket.writable.getWriter();
    this.buf = "";
  }

  async close(): Promise<void> {
    try {
      this.reader.releaseLock();
      this.writer.releaseLock();
    } catch {
      // egal
    }
    await this.socket.close().catch(() => {});
  }
}

function expectReply(r: Reply, expect: number[], what: string): Reply {
  if (expect.includes(r.code)) return r;
  const text = r.lines.join(" ").slice(0, 160);
  const permanent = r.code >= 500;
  const code = what === "auth" ? "smtp_auth_failed" : what === "rcpt" ? "smtp_rejected_recipient" : `smtp_${r.code}`;
  throw new SmtpError(code, permanent || what === "auth", `${what}: ${r.code} ${text}`);
}

/** Zeilen mit „.“ am Anfang verdoppeln, CRLF erzwingen, Abschluss „.“ */
export function dotStuff(data: string): string {
  const body = data.replace(/\r?\n/g, "\r\n").replace(/^\./gm, "..");
  return (body.endsWith("\r\n") ? body : body + "\r\n") + ".\r\n";
}

function b64(text: string): string {
  let bin = "";
  for (const byte of utf8.encode(text)) bin += String.fromCharCode(byte);
  return btoa(bin);
}

/** Header-Injection über Adressen verhindern */
function addr(a: string): string {
  if (/[\r\n<>]/.test(a)) throw new SmtpError("smtp_config", true, "Ungültige Adresse");
  return a;
}

export async function sendSmtp(connect: SmtpConnect, mail: SmtpEnvelope, timeoutMs: number): Promise<void> {
  let conn: Conn | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new SmtpError("timeout", false, "Zeitüberschreitung")), timeoutMs);
  });
  const run = async () => {
    try {
      conn = new Conn(connect(mail.host, mail.port, mail.security));
    } catch (err) {
      throw new SmtpError("network_error", false, err instanceof Error ? err.message : String(err));
    }
    const c = conn;
    expectReply(await c.reply(), [220], "greeting");
    let ehlo = await c.cmd(`EHLO ${mail.helo}`, [250], "ehlo");
    if (mail.security === "starttls") {
      if (!ehlo.lines.some((l) => /^STARTTLS\b/i.test(l))) throw new SmtpError("smtp_no_starttls", true, "Server bietet kein STARTTLS an");
      await c.cmd("STARTTLS", [220], "starttls");
      c.upgrade();
      ehlo = await c.cmd(`EHLO ${mail.helo}`, [250], "ehlo");
    }
    if (mail.username) {
      if (mail.security === "none") throw new SmtpError("smtp_config", true, "Anmeldung nur über TLS");
      const auth = ehlo.lines.find((l) => /^AUTH\b/i.test(l))?.toUpperCase() ?? "";
      if (/\bPLAIN\b/.test(auth) || !/\bLOGIN\b/.test(auth)) {
        await c.cmd(`AUTH PLAIN ${b64(`\0${mail.username}\0${mail.password ?? ""}`)}`, [235], "auth");
      } else {
        await c.cmd("AUTH LOGIN", [334], "auth");
        await c.cmd(b64(mail.username), [334], "auth");
        await c.cmd(b64(mail.password ?? ""), [235], "auth");
      }
    }
    await c.cmd(`MAIL FROM:<${addr(mail.from)}>`, [250], "mail");
    for (const rcpt of Array.isArray(mail.to) ? mail.to : [mail.to]) await c.cmd(`RCPT TO:<${addr(rcpt)}>`, [250, 251], "rcpt");
    await c.cmd("DATA", [354], "data");
    await c.write(dotStuff(mail.data));
    expectReply(await c.reply(), [250], "data");
    await c.write("QUIT\r\n").catch(() => {});
  };
  try {
    await Promise.race([run(), timeout]);
  } catch (err) {
    if (err instanceof SmtpError) throw err;
    // TLS-Fehler, Verbindungsabbrüche usw.
    throw new SmtpError("network_error", false, err instanceof Error ? err.message : String(err));
  } finally {
    if (timer !== undefined) clearTimeout(timer);
    await (conn as Conn | null)?.close();
  }
}
