// Minimal MIME (RFC 2045/2046) reader for one job: pull the inline-image
// parts out of a message exported with `item.getAsFileAsync()` (.eml,
// base64) so `cid:` references in the HTML body can be resolved to bytes
// without any mailbox token. Outlook on the web and new Outlook stopped
// issuing the legacy callback tokens the REST fallback needed, and their
// `item.attachments` doesn't reliably surface inline images, but the .eml
// always carries them as `Content-ID` parts (verified against a real export:
// multipart/related → multipart/alternative + image/png with Content-ID).
//
// Scope deliberately narrow: walk every multipart level, keep parts that have
// a Content-ID, and return their payload as base64 regardless of the
// transfer-encoding Outlook used. Everything else is ignored.

export interface InlinePart {
  /** Content-ID with angle brackets stripped, lower-cased. */
  contentId: string;
  contentType: string;
  /** Payload re-encoded as plain base64 (no data: prefix, no whitespace). */
  base64: string;
}

/** Parse a base64-encoded .eml and return every part that carries a Content-ID. */
export function inlinePartsFromEmlBase64(emlBase64: string): InlinePart[] {
  const raw = decodeBase64ToBinaryString(emlBase64);
  const out: InlinePart[] = [];
  walkEntity(raw, out);
  return out;
}

export function normaliseContentId(id: string): string {
  return id.trim().replace(/^<|>$/g, "").trim().toLowerCase();
}

// ---------- internals ----------

interface Headers {
  get(name: string): string | undefined;
}

function parseHeaders(block: string): Headers {
  const map = new Map<string, string>();
  // Unfold continuation lines (RFC 5322 §2.2.3) before splitting.
  const unfolded = block.replace(/\r?\n[ \t]+/g, " ");
  for (const line of unfolded.split(/\r?\n/)) {
    const i = line.indexOf(":");
    if (i <= 0) continue;
    const name = line.slice(0, i).trim().toLowerCase();
    const value = line.slice(i + 1).trim();
    if (!map.has(name)) map.set(name, value);
  }
  return { get: (n) => map.get(n.toLowerCase()) };
}

/** Split an entity into its header block and body at the first blank line. */
function splitEntity(entity: string): { headers: Headers; body: string } {
  const m = /\r?\n\r?\n/.exec(entity);
  if (!m) return { headers: parseHeaders(entity), body: "" };
  return {
    headers: parseHeaders(entity.slice(0, m.index)),
    body: entity.slice(m.index + m[0].length),
  };
}

function headerParam(value: string | undefined, param: string): string | undefined {
  if (!value) return undefined;
  const re = new RegExp(`;\\s*${param}\\s*=\\s*(?:"([^"]*)"|([^;\\s]+))`, "i");
  const m = re.exec(value);
  return m ? (m[1] ?? m[2]) : undefined;
}

function mediaType(value: string | undefined): string {
  if (!value) return "text/plain";
  return value.split(";")[0].trim().toLowerCase() || "text/plain";
}

function walkEntity(entity: string, out: InlinePart[]): void {
  const { headers, body } = splitEntity(entity);
  const ctype = headers.get("content-type");
  const type = mediaType(ctype);

  if (type.startsWith("multipart/")) {
    const boundary = headerParam(ctype, "boundary");
    if (!boundary) return;
    for (const child of splitMultipart(body, boundary)) walkEntity(child, out);
    return;
  }

  const cidRaw = headers.get("content-id");
  if (!cidRaw) return;
  const cte = (headers.get("content-transfer-encoding") ?? "7bit").trim().toLowerCase();
  const base64 = payloadToBase64(body, cte);
  if (!base64) return;
  out.push({
    contentId: normaliseContentId(cidRaw),
    contentType: type || "application/octet-stream",
    base64,
  });
}

/** Return the child entities between `--boundary` delimiters (RFC 2046 §5.1.1). */
function splitMultipart(body: string, boundary: string): string[] {
  const delim = `--${boundary}`;
  const parts: string[] = [];
  const lines = body.split(/\r?\n/);
  let current: string[] | null = null;
  for (const line of lines) {
    if (line === delim || line === `${delim}--`) {
      if (current) parts.push(current.join("\r\n"));
      current = line === delim ? [] : null;
      if (!current) break;
      continue;
    }
    if (current) current.push(line);
  }
  return parts;
}

function payloadToBase64(body: string, cte: string): string {
  if (cte === "base64") {
    // Outlook wraps at 76 columns; strip all whitespace and any trailing
    // epilogue noise that isn't base64.
    const compact = body.replace(/[^A-Za-z0-9+/=]/g, "");
    return compact;
  }
  let binary: string;
  if (cte === "quoted-printable") {
    binary = decodeQuotedPrintable(body);
  } else {
    // 7bit / 8bit / binary: the body is the bytes, as a binary string.
    binary = body;
  }
  return encodeBinaryStringToBase64(binary);
}

function decodeQuotedPrintable(s: string): string {
  return s
    .replace(/=\r?\n/g, "")
    .replace(/=([0-9A-Fa-f]{2})/g, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)));
}

// Base64 ↔ "binary string" (one char per byte). atob/btoa exist in every
// runtime this code targets (browser runtimes, and Node ≥ 16 for tests).
function decodeBase64ToBinaryString(b64: string): string {
  const compact = b64.replace(/^data:[^,]*,/, "").replace(/\s+/g, "");
  return atob(compact);
}

function encodeBinaryStringToBase64(binary: string): string {
  return btoa(binary);
}
