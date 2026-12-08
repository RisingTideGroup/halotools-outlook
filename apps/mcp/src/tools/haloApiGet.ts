import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { haloApiRaw } from "@iusehalo/halo-api";
import { shapeResponse, MAX_RESPONSE_CHARS } from "./shape.js";

export const SHAPING_INPUTS = {
  fields: z
    .array(z.string().min(1))
    .optional()
    .describe(
      "Return only these properties (case-insensitive; dot paths such as 'agent.name' reach nested objects). Applies to the record, to every element of an array, and to every element of the collection arrays inside Halo's {record_count, tickets:[…]} list envelopes. Use it on anything bigger than one record.",
    ),
  schema_only: z
    .boolean()
    .optional()
    .describe(
      "Return the SHAPE of the response instead of its data: every value replaced by its type ('string', 'number', 'string(datetime)', 'string|null'), arrays collapsed to one merged element plus an '<n> items' marker. Costs one call and tells you which properties exist before you ask for them with `fields`.",
    ),
  include_all: z
    .boolean()
    .optional()
    .describe(
      "Disable the default trims. By default agent language packs, avatar bytes and access-control rows are dropped everywhere, and /ClientCache loses its UI-only sections (field metadata, address book, nav layout, dashboards, templates); the response lists what was removed under `_trimmed`.",
    ),
};

const inputSchema = {
  path: z
    .string()
    .min(1)
    .describe(
      "Halo REST path starting with '/', e.g. '/Agent', '/Tickets/123', '/Site'. The host + '/api' prefix are added automatically.",
    ),
  query: z
    .record(z.string(), z.union([z.string(), z.number(), z.boolean()]))
    .optional()
    .describe(
      "Object of query-string parameters (e.g. {count: 5, includedetails: true}). Values are coerced to strings.",
    ),
  ...SHAPING_INPUTS,
};

export function registerHaloApiGet(server: McpServer): void {
  server.registerTool(
    "haloApiGet",
    {
      title: "Read a HaloPSA REST endpoint (GET only)",
      description:
        `Read-only passthrough to any HaloPSA REST endpoint (GET only), using the user's current OAuth token. Safe to use freely — it cannot write. Prefer the typed tools (findContact, searchTickets, listOpenTickets, getMspKpis, etc.) where they exist; reach for this to probe an endpoint or inspect field shapes no typed tool covers. For writes (POST/PUT/PATCH/DELETE) use haloApiRaw instead.\n\nSHAPE THE RESPONSE: first call with schema_only:true to learn the properties, then call again with fields:[…] for just the ones you need. Halo's bootstrap endpoints are huge for its own UI (/Agent/me with includedetails is 13 MB, /ClientCache 5 MB); the obvious dead weight is trimmed by default and anything over ${MAX_RESPONSE_CHARS.toLocaleString()} characters is cut with a note — a truncated response means narrow the call, not retry it.\n\nSCHEMA DISCOVERY: the REST API is a second lens on the same data as runSql/exploreSchema, and the two cross-reference. The endpoint name is more often than not the database table name (e.g. /Site ↔ SITE, /Faults ↔ FAULTS, /Users ↔ USERS), and a report's \`mainEntity\` confirms it. When a database column's meaning is unclear, GET the matching endpoint for one record and compare the API field names/values against the row from exploreSchema(action:'sample') — the friendly API label next to the raw column value tells you what the column means. Returns the raw parsed JSON response.\n\nFILES: Halo's JSON API never returns file bytes — /Attachment/{id} answers a signed link and /attachment/image?token=… serves raw bytes, which this tool reports as a non-JSON error. Use getAttachment to view a screenshot or download an attachment. Errors are returned as JSON {error, status, message, halo} with Halo's own body.`,
      inputSchema,
    },
    async ({ path, query, fields, schema_only, include_all }) => {
      const res = await haloApiRaw<unknown>(path, {
        method: "GET",
        query: query as Record<string, string | number | boolean> | undefined,
      });
      const shaped = shapeResponse(res, { path, fields, schemaOnly: schema_only, includeAll: include_all });
      return { content: [{ type: "text", text: shaped.text }] };
    },
  );
}
