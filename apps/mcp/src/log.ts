// The one place this server writes log lines from. Everything goes to stderr
// (stdout is the JSON-RPC channel in stdio mode), one line per event:
//
//   <time> halo-mcp-server: ERROR refresh failed tenant=halo.acme.com status=400 code=invalid_grant ms=236 "<message>"
//
// Three env variables decide what is written; a line must pass all of them:
//   MCP_LOG_LEVEL   off | error | warn | info (default) | debug
//   MCP_LOG_CODES   status / error-code filter, e.g. "401,5xx" or "!404"
//   MCP_LOG_EVENTS  event filter, e.g. "refresh,signin" or "!tool"
//
// Never logged: tokens, sign-in codes, request bodies, query strings, tool
// arguments. Callers pass only the fields below, and every message goes through
// cleanMessage() as a second line of defence, because Halo's error text can
// echo what was sent to it.

export type LogLevel = "error" | "warn" | "info" | "debug";
export type LogEvent = "refresh" | "signin" | "challenge" | "tool" | "request" | "server";

export interface LogFields {
  /** What happened, in a word or two: "failed", "ok", "expired". */
  outcome: string;
  /** Halo base URL; only its host is written. */
  tenant?: string;
  /** Tool name, or method + redacted path. */
  subject?: string;
  status?: number;
  /** Machine-readable error code, e.g. invalid_grant. */
  code?: string;
  ms?: number;
  retryAfter?: string | null;
  message?: string;
  /** Values removed from the message wherever they appear. */
  secrets?: Array<string | null | undefined>;
}

export interface Logger {
  log(level: LogLevel, event: LogEvent, fields: LogFields): void;
  /** Active settings on one line, for the startup log. */
  describe(): string;
}

const RANK: Record<string, number> = { off: 0, error: 1, warn: 2, info: 3, debug: 4 };
const EVENTS: readonly string[] = ["refresh", "signin", "challenge", "tool", "request", "server"];
const MAX_MESSAGE = 300;
const SCAN_LIMIT = 20_000;

interface Filter {
  include: string[];
  exclude: string[];
}

function parseFilter(raw: string | undefined): Filter {
  const filter: Filter = { include: [], exclude: [] };
  for (const part of (raw ?? "").toLowerCase().split(/[\s,]+/)) {
    if (part.startsWith("!")) {
      if (part.length > 1) filter.exclude.push(part.slice(1));
    } else if (part) {
      filter.include.push(part);
    }
  }
  return filter;
}

function passes(filter: Filter, matches: (entry: string) => boolean): boolean {
  if (filter.exclude.some(matches)) return false;
  return filter.include.length === 0 || filter.include.some(matches);
}

/** Reduce text to one safe, short line: HTML error pages become their title,
 *  and anything that looks like a credential or an email address is removed. */
export function cleanMessage(raw: string, secrets: LogFields["secrets"] = []): string {
  let s = raw;
  for (const secret of secrets) {
    if (secret) s = s.split(secret).join("[redacted]");
  }
  s = s.slice(0, SCAN_LIMIT);
  if (/<html|<!doctype/i.test(s)) {
    s = /<title[^>]*>([^<]*)</i.exec(s)?.[1] || "HTML page";
  }
  s = s
    .replace(/\bBearer\s+[^\s"',]+/gi, "Bearer [redacted]")
    .replace(
      /\b(access_token|refresh_token|id_token|client_secret|code_verifier|password)(["']?\s*[=:]\s*["']?)[^\s"'&,}]+/gi,
      "$1$2[redacted]",
    )
    .replace(/\b(code|state|token)=[^\s"'&]+/g, "$1=[redacted]")
    .replace(/\beyJ[\w-]+(?:\.[\w-]*)*/g, "[redacted]")
    .replace(/[\w+/=~-]{24,}/g, (run) =>
      (/[a-z]/.test(run) && /[A-Z]/.test(run) && /\d/.test(run)) || /^[0-9a-f]{32,}$/i.test(run)
        ? "[redacted]"
        : run,
    )
    .replace(/[^\s@"'<>()]+@[^\s@"'<>()]+\.[a-z]{2,}/gi, "[email]")
    // Control characters too, so text from outside cannot forge a log line.
    .replace(/[\s\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, " ")
    .trim();
  return s.length > MAX_MESSAGE ? `${s.slice(0, MAX_MESSAGE)}…` : s;
}

export function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return "?";
  }
}

export function createLogger(
  env: Record<string, string | undefined>,
  write: (line: string) => void,
): Logger {
  const requested = (env.MCP_LOG_LEVEL ?? "").trim().toLowerCase();
  const level = requested in RANK ? requested : "info";
  const codes = parseFilter(env.MCP_LOG_CODES);
  const events = parseFilter(env.MCP_LOG_EVENTS);
  // Older switch, kept: request lines are debug detail unless it asks for them.
  const requests = /^(1|true)$/i.test(env.MCP_LOG_REQUESTS ?? "");

  const problems: string[] = [];
  if (requested && requested !== level) problems.push(`unknown MCP_LOG_LEVEL, using ${level}`);
  const unknown = [...events.include, ...events.exclude].filter((e) => !EVENTS.includes(e));
  if (unknown.length) problems.push(`unknown MCP_LOG_EVENTS: ${unknown.join(" ")}`);

  return {
    log(lineLevel, event, f) {
      const effective = event === "request" && requests && lineLevel === "debug" ? "info" : lineLevel;
      if (RANK[effective] > RANK[level]) return;
      if (!passes(events, (e) => e === event)) return;
      // Lines without any code (startup, a crash) are not subject to the code filter.
      const status = f.status ? String(f.status) : "";
      const code = f.code?.toLowerCase() ?? "";
      if (
        (status || code) &&
        !passes(codes, (c) => c === status || c === code || (status !== "" && c === `${status[0]}xx`))
      ) {
        return;
      }

      const parts = [new Date().toISOString(), "halo-mcp-server:", effective.toUpperCase(), event];
      if (f.subject) parts.push(cleanMessage(f.subject, f.secrets));
      parts.push(f.outcome);
      if (f.tenant) parts.push(`tenant=${hostOf(f.tenant)}`);
      if (status) parts.push(`status=${status}`);
      if (f.code) parts.push(`code=${cleanMessage(f.code, f.secrets).replace(/ /g, "_")}`);
      if (f.ms !== undefined) parts.push(`ms=${Math.round(f.ms)}`);
      if (f.retryAfter) parts.push(`retry_after=${cleanMessage(f.retryAfter).replace(/ /g, "_")}`);
      if (f.message) parts.push(JSON.stringify(cleanMessage(f.message, f.secrets)));
      write(`${parts.join(" ")}\n`);
    },
    describe() {
      const show = (raw: string | undefined) => cleanMessage(raw ?? "").replace(/ /g, "") || "all";
      const base = `log level=${level} codes=${show(env.MCP_LOG_CODES)} events=${show(env.MCP_LOG_EVENTS)}`;
      return problems.length ? `${base} (${cleanMessage(problems.join("; "))})` : base;
    },
  };
}

export const logger = createLogger(process.env, (line) => {
  process.stderr.write(line);
});
