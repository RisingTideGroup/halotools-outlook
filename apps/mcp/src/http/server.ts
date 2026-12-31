// Streamable HTTP MCP transport with OAuth bridge to Halo.
//
// URL layout (every endpoint under /mcp/t/<config>/ where <config> encodes
// {halo, clientId}):
//
//   POST   /mcp/t/<config>/                                       JSON-RPC
//   GET    /mcp/t/<config>/.well-known/oauth-protected-resource   metadata
//   GET    /mcp/t/<config>/.well-known/oauth-authorization-server metadata
//   GET    /mcp/t/<config>/authorize                              OAuth bounce
//   POST   /mcp/t/<config>/token                                  OAuth token
//   POST   /mcp/t/<config>/register                               RFC 7591 (stub)
//
//   GET    /auth/callback                                         shared callback
//   GET    /health                                                healthcheck

import http from "node:http";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";

import { createHaloMcpServer } from "../server.js";
import { withRequestAuth, isAccessTokenExpired } from "../halo/context.js";
import { checkHaloToken } from "../halo/token-validity.js";
import {
  detectHaloMcp,
  registerHaloProxyTools,
  bustHaloMcpDetection,
  OVERLAPPING_TOOL_NAMES,
} from "../halo/native-mcp.js";

import { parseTenantPath } from "./tenant.js";
import { withToolPrefix } from "../tools/index.js";
import { resolveInstanceSlug } from "../halo/instance-info.js";
import { getPublicOrigin } from "./origin.js";
import {
  emitProtectedResourceMetadata,
  emitAuthorizationServerMetadata,
  handleRegistration,
} from "./metadata.js";
import { handleAuthorize, handleToken } from "./oauth.js";
import { handleAuthCallback } from "./callback.js";
import { hostOf, logger } from "../log.js";

function readBody(req: http.IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

function writeJson(
  res: http.ServerResponse,
  status: number,
  body: unknown,
  extraHeaders: Record<string, string> = {},
): void {
  res.writeHead(status, {
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
    "Access-Control-Allow-Origin": "*",
    ...extraHeaders,
  });
  res.end(JSON.stringify(body));
}

function notFound(res: http.ServerResponse): void {
  res.writeHead(404, { "Content-Type": "text/plain" });
  res.end("Not found");
}

function methodNotAllowed(res: http.ServerResponse, allowed: string[]): void {
  res.writeHead(405, {
    Allow: allowed.join(", "),
    "Content-Type": "text/plain",
  });
  res.end("Method not allowed");
}

// RFC 6750 / RFC 9728 re-auth challenge. Returning this real HTTP 401 (rather
// than a 200 tool-error) is what makes the MCP client silently refresh via its
// refresh_token, or fall back to a fresh sign-in when that's dead too.
function challengeReauth(
  res: http.ServerResponse,
  issuer: string,
  description: string,
): void {
  res.writeHead(401, {
    "Content-Type": "application/json",
    "WWW-Authenticate":
      `Bearer error="invalid_token", ` +
      `error_description="${description}", ` +
      `resource_metadata="${issuer}/.well-known/oauth-protected-resource"`,
    "Access-Control-Allow-Origin": "*",
  });
  res.end(JSON.stringify({ error: "invalid_token", message: `${description}; re-authenticate.` }));
}

function preflight(res: http.ServerResponse): void {
  res.writeHead(204, {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Authorization, Content-Type, Mcp-Session-Id",
    "Access-Control-Max-Age": "86400",
  });
  res.end();
}

/** Request path for the log: no query string (it can carry sign-in codes), and
 *  the encoded tenant config replaced by the Halo host it stands for. */
function loggablePath(rawUrl: string): string {
  const path = rawUrl.split("?", 1)[0];
  return path.replace(/\/mcp\/t\/[^/]+/, (prefix) => {
    const parsed = parseTenantPath(prefix);
    return `/mcp/t/${parsed ? hostOf(parsed.tenant.halo) : "?"}`;
  });
}

export function createHttpServer(): http.Server {
  return http.createServer(async (req, res) => {
    const started = Date.now();
    res.on("finish", () => {
      logger.log("debug", "request", {
        subject: `${req.method ?? "?"} ${loggablePath(req.url ?? "?")}`,
        outcome: "answered",
        status: res.statusCode,
        ms: Date.now() - started,
        message: `ua=${(req.headers["user-agent"] ?? "-").slice(0, 80)}`,
      });
    });
    try {
      await route(req, res);
    } catch (err) {
      logger.log("error", "server", {
        outcome: "handler error",
        status: 500,
        message: (err as Error).stack ?? String(err),
      });
      if (!res.headersSent) {
        writeJson(res, 500, { error: "internal_error", message: (err as Error).message });
      }
    }
  });
}

async function route(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
  if (req.method === "OPTIONS") {
    preflight(res);
    return;
  }

  const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`);
  const path = url.pathname;

  if (path === "/health" && req.method === "GET") {
    writeJson(res, 200, { status: "ok" });
    return;
  }

  if (path === "/auth/callback" && req.method === "GET") {
    await handleAuthCallback(req, res);
    return;
  }

  // RFC 8414 §3.1 path-insertion form: clients (Claude does this) look for
  // metadata at <host>/.well-known/<suffix>/<issuer-path> rather than the
  // suffix form <issuer>/.well-known/<suffix>. We need to serve both.
  // openid-configuration is a fallback Claude tries when the OAuth one 404s.
  const insertion = path.match(
    /^\/\.well-known\/(oauth-authorization-server|openid-configuration|oauth-protected-resource)(\/.*)?$/,
  );
  if (insertion && req.method === "GET") {
    const suffix = insertion[1];
    const innerPath = insertion[2] ?? "";
    const inner = parseTenantPath(innerPath);
    if (inner) {
      const issuer = `${getPublicOrigin(req)}/mcp/t/${inner.configBlob}`;
      if (suffix === "oauth-protected-resource") {
        emitProtectedResourceMetadata(res, issuer);
      } else {
        emitAuthorizationServerMetadata(res, issuer);
      }
      return;
    }
  }

  const tenantPath = parseTenantPath(path);
  if (!tenantPath) {
    notFound(res);
    return;
  }

  const { configBlob, tenant, rest } = tenantPath;
  const issuer = `${getPublicOrigin(req)}/mcp/t/${configBlob}`;

  // Metadata endpoints — readable without auth.
  if (rest === ".well-known/oauth-protected-resource" && req.method === "GET") {
    emitProtectedResourceMetadata(res, issuer);
    return;
  }
  if (
    (rest === ".well-known/oauth-authorization-server" ||
      rest === ".well-known/openid-configuration") &&
    req.method === "GET"
  ) {
    emitAuthorizationServerMetadata(res, issuer);
    return;
  }

  if (rest === "authorize") {
    if (req.method !== "GET") return methodNotAllowed(res, ["GET"]);
    handleAuthorize(req, res, configBlob, tenant);
    return;
  }

  if (rest === "token") {
    if (req.method !== "POST") return methodNotAllowed(res, ["POST"]);
    const body = await readBody(req);
    await handleToken(body, req, res, tenant);
    return;
  }

  if (rest === "register") {
    if (req.method !== "POST") return methodNotAllowed(res, ["POST"]);
    const body = await readBody(req);
    await handleRegistration(body, res);
    return;
  }

  // Anything else under /mcp/t/<config>/ — the JSON-RPC transport. Handles
  // POST (client → server) and GET (SSE stream back) and DELETE (session end).
  if (rest === "" || rest === "/") {
    await handleMcpTransport(req, res, configBlob, tenant);
    return;
  }

  notFound(res);
}

// Stateless transport: a fresh McpServer + transport per request, no session
// pool. Everything that varies per call — the Bearer token and the tenant
// {halo, clientId} from the path — arrives on every request and is resolved via
// AsyncLocalStorage (withRequestAuth), so there is no per-connection state worth
// keeping. That means restarts and multiple replicas need no session affinity:
// nothing to lose, nothing to share. (The SDK requires a fresh transport per
// request in stateless mode — reusing one collides message ids.) We don't offer
// the server→client SSE stream (no server-initiated notifications), so only POST
// is supported here.
async function handleMcpTransport(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  configBlob: string,
  tenant: { halo: string; clientId: string },
): Promise<void> {
  const authHeader = req.headers["authorization"];
  if (typeof authHeader !== "string" || !authHeader.startsWith("Bearer ")) {
    const issuer = `${getPublicOrigin(req)}/mcp/t/${configBlob}`;
    res.writeHead(401, {
      "Content-Type": "application/json",
      "WWW-Authenticate": `Bearer resource_metadata="${issuer}/.well-known/oauth-protected-resource"`,
      "Access-Control-Allow-Origin": "*",
    });
    res.end(JSON.stringify({ error: "unauthorized", message: "Bearer token required." }));
    return;
  }

  const accessToken = authHeader.slice("Bearer ".length).trim();
  if (!accessToken) {
    writeJson(res, 401, { error: "unauthorized", message: "Empty bearer token." });
    return;
  }

  if (req.method !== "POST") {
    return methodNotAllowed(res, ["POST"]);
  }

  // Reject a stale token at the gate with a real 401 + WWW-Authenticate. A Halo
  // 401 raised *inside* a tool call is returned by the SDK as a 200 error-result
  // which never prompts the client to refresh — so the only way to make Claude
  // re-mint its token automatically is to challenge here, before running.
  //
  // Two layers: (1) the JWT `exp` claim catches clock expiry locally, for free;
  // (2) a cached Halo probe catches tokens Halo rejects while still inside `exp`
  // (revoked, agent disabled, etc.). The probe fails open — only an explicit
  // Halo 401/403 blocks, so a flaky Halo can't trap every request in re-auth.
  const issuer = `${getPublicOrigin(req)}/mcp/t/${configBlob}`;
  if (isAccessTokenExpired(accessToken)) {
    // Routine: every client gets this about once an hour and then renews.
    logger.log("debug", "challenge", { outcome: "token expired", tenant: tenant.halo, status: 401 });
    challengeReauth(res, issuer, "The access token expired");
    return;
  }
  if ((await checkHaloToken(tenant.halo, accessToken)) === "invalid") {
    logger.log("warn", "challenge", { outcome: "token rejected by Halo", tenant: tenant.halo, status: 401 });
    challengeReauth(res, issuer, "The access token was rejected by Halo");
    return;
  }

  const rawBody = await readBody(req);
  const parsedBody = rawBody ? safeJson(rawBody) : undefined;

  // Two tenant-scoped lookups, both cached: which local tools to hide in favour
  // of Halo's native MCP, and the per-instance tool-name slug (from
  // /api/instanceinfo). Run them together.
  const [haloMcp, slug] = await Promise.all([
    detectHaloMcp(tenant.halo, accessToken),
    resolveInstanceSlug(tenant.halo),
  ]);
  const suppress = haloMcp.enabled ? OVERLAPPING_TOOL_NAMES : undefined;

  const server = createHaloMcpServer({
    suppressTools: suppress,
    tenant: { haloBaseUrl: tenant.halo, clientId: tenant.clientId },
    toolPrefix: slug,
  });
  if (haloMcp.enabled) {
    // Same per-instance prefix as the local tools so Halo's native tools also
    // get unique names across connectors (e.g. `settonconsulting_halo_<tool>`).
    registerHaloProxyTools(withToolPrefix(server, slug), haloMcp.tools, tenant.halo);
  }
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined, // stateless
    enableJsonResponse: true,
  });
  // Nothing is pooled — tear both down once the response is done.
  res.on("close", () => {
    transport.close().catch(() => undefined);
    server.close().catch(() => undefined);
  });

  try {
    await server.connect(transport);
    await withRequestAuth(
      { baseUrl: tenant.halo, accessToken, clientId: tenant.clientId },
      () => transport.handleRequest(req, res, parsedBody),
    );
  } catch (err) {
    // Real transport/connection failure (not a tool-level error, which the SDK
    // returns as a result) — bust the cached Halo-MCP detection so the next
    // request re-probes from scratch, then surface the error to the caller.
    bustHaloMcpDetection(tenant.halo);
    throw err;
  }
}

function safeJson(s: string): unknown {
  try {
    return JSON.parse(s);
  } catch {
    return undefined;
  }
}
