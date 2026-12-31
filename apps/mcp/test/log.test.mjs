// Runs against dist/ (npm run test:mcp builds first).
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import http from "node:http";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";

import { cleanMessage, createLogger } from "../dist/log.js";

function capture(env) {
  const lines = [];
  return { lines, logger: createLogger(env, (l) => lines.push(l)) };
}

/** One line of each kind; returns the events + statuses that got through. */
function sample(env) {
  const { lines, logger } = capture(env);
  logger.log("info", "server", { outcome: "listening" });
  logger.log("debug", "refresh", { outcome: "ok", status: 200 });
  logger.log("error", "refresh", { outcome: "failed", status: 400, code: "invalid_grant" });
  logger.log("warn", "tool", { outcome: "failed", status: 404, code: "halo_api_error" });
  logger.log("error", "tool", { outcome: "failed", status: 504, code: "halo_api_error" });
  logger.log("debug", "request", { outcome: "answered", status: 200 });
  return lines.map((l) => {
    const event = l.split(" ")[3];
    return `${event}${/status=(\d+)/.exec(l)?.[1] ?? ""}`;
  });
}

test("levels", () => {
  assert.deepEqual(sample({ MCP_LOG_LEVEL: "off" }), []);
  assert.deepEqual(sample({ MCP_LOG_LEVEL: "error" }), ["refresh400", "tool504"]);
  assert.deepEqual(sample({ MCP_LOG_LEVEL: "WARN" }), ["refresh400", "tool404", "tool504"]);
  assert.deepEqual(sample({}), ["server", "refresh400", "tool404", "tool504"]);
  assert.equal(sample({ MCP_LOG_LEVEL: "debug" }).length, 6);
  assert.deepEqual(sample({ MCP_LOG_REQUESTS: "1" }).at(-1), "request200");
});

test("code filter: status, class, error code, exclusion", () => {
  assert.deepEqual(sample({ MCP_LOG_CODES: "404" }), ["server", "tool404"]);
  assert.deepEqual(sample({ MCP_LOG_CODES: "5xx, invalid_grant" }), ["server", "refresh400", "tool504"]);
  assert.deepEqual(sample({ MCP_LOG_CODES: "!404" }), ["server", "refresh400", "tool504"]);
  assert.deepEqual(sample({ MCP_LOG_CODES: "4xx,!404" }), ["server", "refresh400"]);
});

test("event filter, and combined with the others", () => {
  assert.deepEqual(sample({ MCP_LOG_EVENTS: "refresh" }), ["refresh400"]);
  assert.deepEqual(sample({ MCP_LOG_EVENTS: "!tool" }), ["server", "refresh400"]);
  assert.deepEqual(sample({ MCP_LOG_LEVEL: "error", MCP_LOG_EVENTS: "tool", MCP_LOG_CODES: "4xx" }), []);
});

test("a mistyped setting falls back and is reported", () => {
  const { logger } = capture({ MCP_LOG_LEVEL: "loud", MCP_LOG_EVENTS: "refersh" });
  assert.match(logger.describe(), /level=info .*unknown MCP_LOG_LEVEL.*refersh/);
});

test("messages are one short line without credentials", () => {
  assert.equal(
    cleanMessage("<html>\r\n<head><title>504 Gateway Time-out</title></head>\r\n<body></body></html>"),
    "504 Gateway Time-out",
  );
  assert.equal(cleanMessage("a\nERROR forged\u2028line"), "a ERROR forged line");
  assert.equal(cleanMessage("x".repeat(20) + " ".repeat(5) + "y ".repeat(400)).length, 301);
  assert.equal(cleanMessage("contact jo@acme.com now"), "contact [email] now");
  assert.equal(cleanMessage("refused short1 here", ["short1"]), "refused [redacted] here");
  for (const leak of [
    "eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiIxIn0.c2lnbmF0dXJl",
    "Bearer abc123",
    '"refresh_token":"abc123"',
    "code_verifier=abc123",
    "callback?code=abc123&state=abc123",
    "aB3dE5fG7hI9jK1lM3nO5pQ7",
    "0123456789abcdef0123456789abcdef",
  ]) {
    const out = cleanMessage(`before ${leak} after`);
    assert.match(out, /redacted/, leak);
    assert.doesNotMatch(out, /abc123|eyJ|aB3dE5|0123456789abcdef/, leak);
  }
  // Halo's ordinary messages stay readable.
  for (const plain of [
    "The specified refresh token is invalid.",
    "CODE:APPOINTMENT01 There are Appointments or Tasks that haven't been completed.",
    "Cannot insert the value NULL into column 'RTIncludeInMobileDBsync', table 'acme.dbo.REQUESTTYPE'",
  ]) {
    assert.equal(cleanMessage(plain), plain);
  }
});

// ---- The real server against a fake Halo ----

const OLD_TOKEN = "CANARY-old-refresh";
const NEW_TOKENS = { access_token: "CANARY-new-access", refresh_token: "CANARY-new-refresh", expires_in: 3600 };
const HTML_403 = "<html><head><title>403 Forbidden</title></head><body></body></html>";
let halo;
let child;
let base;
let output = "";
let mode;

before(async () => {
  halo = http.createServer((req, res) => {
    req.resume();
    if (req.url !== "/auth/token") {
      res.writeHead(401).end();
    } else if (mode === "ok") {
      res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(NEW_TOKENS));
    } else if (mode === "html") {
      res.writeHead(403, { "Content-Type": "text/html" }).end(HTML_403);
    } else if (mode === "drop") {
      res.destroy();
    } else {
      res
        .writeHead(400, { "Content-Type": "application/json", "Retry-After": "30" })
        .end(JSON.stringify({ error: "invalid_grant", error_description: `No longer valid: ${OLD_TOKEN}` }));
    }
  });
  await new Promise((r) => halo.listen(0, "127.0.0.1", r));

  const probe = http.createServer();
  await new Promise((r) => probe.listen(0, r));
  const port = probe.address().port;
  await new Promise((r) => probe.close(r));

  const env = { ...process.env, PORT: String(port), MCP_LOG_LEVEL: "debug" };
  for (const k of ["MCP_LOG_CODES", "MCP_LOG_EVENTS", "MCP_LOG_REQUESTS"]) delete env[k];
  child = spawn(process.execPath, [fileURLToPath(new URL("../dist/index.js", import.meta.url)), "--http"], { env });
  child.stderr.on("data", (d) => (output += d));
  await waitFor(/listening/);

  const config = Buffer.from(
    JSON.stringify({ halo: `http://127.0.0.1:${halo.address().port}`, clientId: "client-1" }),
  ).toString("base64url");
  base = `http://127.0.0.1:${port}/mcp/t/${config}`;
});

after(() => {
  child?.kill("SIGKILL");
  halo?.close();
});

async function waitFor(re) {
  for (let i = 0; i < 100; i += 1) {
    if (re.test(output)) return;
    await new Promise((r) => setTimeout(r, 50));
  }
  assert.fail(`no ${re} in log:\n${output}`);
}

async function renew(as) {
  mode = as;
  output = "";
  const res = await fetch(`${base}/token`, {
    method: "POST",
    body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: OLD_TOKEN }),
  });
  const body = await res.text();
  await waitFor(/ request /);
  assert.doesNotMatch(output, /CANARY/);
  return { status: res.status, body, line: output.split("\n").find((l) => l.includes(" refresh ")) };
}

test("refused renewal: logged with Halo's reason, passed to the client unchanged", async () => {
  const r = await renew("refuse");
  assert.equal(r.status, 400);
  assert.equal(JSON.parse(r.body).error_description, `No longer valid: ${OLD_TOKEN}`);
  assert.match(
    r.line,
    /ERROR refresh failed tenant=127\.0\.0\.1:\d+ status=400 code=invalid_grant ms=\d+ retry_after=30 "No longer valid: \[redacted\]"$/,
  );
});

test("successful renewal: tokens reach the client, not the log", async () => {
  const r = await renew("ok");
  assert.deepEqual(JSON.parse(r.body), NEW_TOKENS);
  assert.match(r.line, /DEBUG refresh ok .*status=200 ms=\d+$/);
});

test("gateway page and dropped connection", async () => {
  const html = await renew("html");
  assert.equal(html.status, 403);
  assert.equal(html.body, HTML_403);
  assert.match(html.line, /status=403 ms=\d+ "403 Forbidden"$/);

  const dropped = await renew("drop");
  assert.equal(dropped.status, 502);
  assert.match(dropped.line, /ERROR refresh failed .*status=502 code=\w+ .*"Halo unreachable: /);
});

test("a token Halo rejects is logged; query strings and bearer tokens are not", async () => {
  output = "";
  const res = await fetch(`${base}/?code=CANARY-code`, {
    method: "POST",
    headers: { Authorization: "Bearer CANARY-access" },
    body: "{}",
  });
  assert.equal(res.status, 401);
  await waitFor(/ request /);
  assert.match(output, /WARN challenge token rejected by Halo tenant=127\.0\.0\.1:\d+ status=401/);
  assert.match(output, /request POST \/mcp\/t\/127\.0\.0\.1:\d+\/ answered status=401/);
  assert.doesNotMatch(output, /CANARY/);
});

test("a malformed Halo address in the URL does not stop the server", async () => {
  const bad = Buffer.from(JSON.stringify({ halo: "https://", clientId: "x" })).toString("base64url");
  output = "";
  await fetch(new URL(`/mcp/t/${bad}/nope`, base)).then((r) => r.text());
  await waitFor(/ request /);
  assert.equal((await fetch(new URL("/health", base))).status, 200);
});
