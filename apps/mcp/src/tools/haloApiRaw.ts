import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { haloApiRaw } from "@iusehalo/halo-api";
import { shapeResponse } from "./shape.js";
import { SHAPING_INPUTS } from "./haloApiGet.js";

const inputSchema = {
  path: z
    .string()
    .min(1)
    .describe(
      "Halo REST path starting with '/', e.g. '/Agent' or '/Tickets/123'. The host + '/api' prefix are added automatically.",
    ),
  method: z
    .enum(["GET", "POST", "PUT", "PATCH", "DELETE"])
    .optional()
    .describe("HTTP method. Defaults to GET."),
  query: z
    .record(z.string(), z.union([z.string(), z.number(), z.boolean()]))
    .optional()
    .describe(
      "Object of query-string parameters. Values are coerced to strings.",
    ),
  body: z
    .unknown()
    .optional()
    .describe(
      "Optional JSON body for POST/PUT/PATCH. Pass an object or array; it will be JSON.stringify'd.",
    ),
  ...SHAPING_INPUTS,
};

export function registerHaloApiRaw(server: McpServer): void {
  server.registerTool(
    "haloApiRaw",
    {
      title: "Call a HaloPSA REST endpoint directly (writes / escape hatch)",
      description:
        "Escape-hatch passthrough to any HaloPSA REST endpoint, using the user's current OAuth token. This is the WRITE path — use it for POST/PUT/PATCH/DELETE, and for any one-off no typed tool covers. For READ-ONLY GETs prefer haloApiGet (it can't write, so it's safe to use freely and a restrictive policy can allow it while blocking this tool). Prefer the typed tools (findContact, searchTickets, createTicket, appendActionToTicket, uploadAttachment, getMspKpis, etc.) where they exist; they parse Halo's response variants for you. Returns the raw parsed JSON response, shaped the same way as haloApiGet (fields / schema_only / default trims / size cap). Defaults to GET if no method is given.\n\nHALO WRITE QUIRKS the typed tools handle for you: (1) attachments (`attachments[].data_base64` on /Actions and /Tickets, and `data_base64` on POST /Attachment) MUST be a data URI ('data:<mime>;base64,…') — bare base64 returns 200 with `_warning` and nothing stored; (2) an action that is the agent's reply only sets the ticket's response date when the body carries `action_isresponse: true` (outcomes configured to count as a response are not enough on the API); (3) a 200 can still carry `_warning` on the record — always read it. Errors are returned as JSON {error, status, message, halo} with Halo's own body.",
      inputSchema,
    },
    async ({ path, method, query, body, fields, schema_only, include_all }) => {
      const res = await haloApiRaw<unknown>(path, {
        method: method ?? "GET",
        query: query as Record<string, string | number | boolean> | undefined,
        body,
      });
      const shaped = shapeResponse(res, { path, fields, schemaOnly: schema_only, includeAll: include_all });
      return { content: [{ type: "text", text: shaped.text }] };
    },
  );
}
