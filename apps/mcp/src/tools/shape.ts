import { z } from "zod";

/**
 * Response shaping. `fields` / `schema_only` and the size cap apply to EVERY
 * tool (withResponseShaping in index.ts); the trims below apply to the raw
 * REST tools (haloApiGet / haloApiRaw) via shapeResponse.
 *
 * Halo's bootstrap endpoints are built for its own UI and carry payloads an
 * agent never needs: `/Agent/me?includedetails=true` is 13 MB on a mid-size
 * tenant (a 9 MB language pack, a 160 KB access-control list, a base64 photo)
 * and `/ClientCache` is 5 MB (the same agent record plus field metadata, the
 * address book, nav layout, dashboards, templates). Measured 2026-12-08.
 *
 * Three independent controls, applied in this order:
 *   1. trims   — drop known-useless keys (always on unless include_all)
 *   2. fields  — keep only the named properties (dot paths)
 *   3. schema  — replace every value with its type (schema_only)
 * then a size guard so a surprise payload cannot blow the agent's context.
 */

/** Keys dropped wherever they appear (any depth) unless include_all. */
export const HEAVY_KEYS: ReadonlySet<string> = new Set([
  "languagepack", // 2–9 MB of UI strings on every agent record
  "agentphotodata", // base64 avatar
  "access_control", // per-entity ACL rows, 160 KB; irrelevant to API callers
]);

/** Top-level keys dropped for specific endpoints unless include_all. */
export const ENDPOINT_TRIMS: ReadonlyArray<{ match: RegExp; keys: ReadonlySet<string> }> = [
  {
    match: /^\/ClientCache(\?|$)/i,
    keys: new Set([
      "fieldinfos", // 735 KB field metadata for Halo's form builder
      "emailaddressbook", // 137 KB; use /Users or findContact instead
      "featuresvisible",
      "nav_layout",
      "help_menu_configuration",
      "dashboards",
      "templates",
      "chatprofiles",
      "customtables",
    ]),
  },
];

/** Hard cap on the text we hand back; above it the response is cut with a
 *  note telling the agent how to narrow the call. */
export const MAX_RESPONSE_CHARS = 200_000;

/** Input parameters every tool gains (see withResponseShaping in index.ts). */
export const SHAPING_INPUTS = {
  fields: z
    .array(z.string().min(1))
    .optional()
    .describe(
      "Return only these properties of the result (case-insensitive; dot paths such as 'agent.name' reach nested objects). Applies to the record, to every element of an array, and to every element of the collection arrays inside a {record_count, tickets:[…]} style envelope. Use it on anything bigger than one record.",
    ),
  schema_only: z
    .boolean()
    .optional()
    .describe(
      "Return the SHAPE of the result instead of its data: every value replaced by its type ('string', 'number', 'string(datetime)', 'string|null'), arrays collapsed to one merged element plus an '<n> items' marker. One cheap call to learn which properties exist before asking for them with `fields`.",
    ),
};

export interface ShapeResultOptions {
  fields?: string[];
  schemaOnly?: boolean;
  maxChars?: number;
}

type TextContent = { type: "text"; text: string };

/**
 * Apply `fields` / `schema_only` and the size cap to a tool result. Only
 * successful text content that parses as JSON is touched; images, plain
 * text and error results pass through unchanged.
 */
export function shapeToolResult<T extends { isError?: boolean; content?: unknown }>(
  result: T,
  opts: ShapeResultOptions,
): T {
  if (!result || result.isError || !Array.isArray(result.content)) return result;
  const cap = opts.maxChars ?? MAX_RESPONSE_CHARS;
  const content = (result.content as Array<{ type?: string }>).map((item) => {
    if (!item || item.type !== "text") return item;
    const { text } = item as TextContent;
    let out = text;
    if (opts.fields?.length || opts.schemaOnly) {
      let parsed: unknown;
      try {
        parsed = JSON.parse(text);
      } catch {
        return item; // not JSON — leave it
      }
      if (opts.fields?.length) parsed = pickFields(parsed, opts.fields);
      if (opts.schemaOnly) parsed = toSchema(parsed);
      out = JSON.stringify(parsed, null, 2) ?? "null";
    }
    if (out.length > cap) {
      out =
        out.slice(0, cap) +
        `\n… [truncated: ${out.length.toLocaleString()} chars; narrow the call with fields, schema_only, count/page_size, or a more specific tool]`;
    }
    return out === text ? item : { ...item, text: out };
  });
  return { ...result, content };
}

export interface ShapeOptions {
  path: string;
  /** Applied here only when the caller is not going through
   *  withResponseShaping (tests, scripts); the tool layer applies them. */
  fields?: string[];
  schemaOnly?: boolean;
  includeAll?: boolean;
  /** Size cap; Number.MAX_SAFE_INTEGER leaves capping to the tool layer. */
  maxChars?: number;
}

export interface Shaped {
  text: string;
  trimmed: string[];
  truncated: boolean;
}

/** Trim a raw REST response (and optionally project / schema it). */
export function shapeResponse(value: unknown, opts: ShapeOptions): Shaped {
  const trimmed: string[] = [];
  let out = value;
  if (!opts.includeAll) out = applyTrims(out, opts.path, trimmed);
  if (opts.fields?.length) out = pickFields(out, opts.fields);
  if (opts.schemaOnly) out = toSchema(out);

  const body: unknown =
    trimmed.length && out && typeof out === "object" && !Array.isArray(out)
      ? { ...(out as Record<string, unknown>), _trimmed: trimmed }
      : out;
  let text = JSON.stringify(body, null, 2) ?? "null";
  const cap = opts.maxChars ?? MAX_RESPONSE_CHARS;
  let truncated = false;
  if (text.length > cap) {
    truncated = true;
    text =
      text.slice(0, cap) +
      `\n… [truncated: ${text.length.toLocaleString()} chars; narrow the call with fields, schema_only, count/page_size, or a more specific endpoint]`;
  }
  return { text, trimmed, truncated };
}

// ---- 1. trims ----

function applyTrims(value: unknown, path: string, trimmed: string[]): unknown {
  const endpointKeys = ENDPOINT_TRIMS.find((t) => t.match.test(path))?.keys;
  const seen = new Set<string>();
  const walk = (v: unknown, depth: number, top: boolean): unknown => {
    if (depth > 6 || !v || typeof v !== "object") return v;
    if (Array.isArray(v)) return v.map((x) => walk(x, depth + 1, false));
    const out: Record<string, unknown> = {};
    for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
      const key = k.toLowerCase();
      if (HEAVY_KEYS.has(key) || (top && endpointKeys?.has(key))) {
        if (!seen.has(k)) {
          seen.add(k);
          trimmed.push(k);
        }
        continue;
      }
      out[k] = walk(val, depth + 1, false);
    }
    return out;
  };
  return walk(value, 0, true);
}

// ---- 2. fields ----

/**
 * Keep only the named properties. Dot paths reach into nested objects
 * (`agent.name`). The projection applies to the object itself, to every
 * element of an array, and — for Halo's `{record_count, tickets: [...]}`
 * list envelopes — to every element of each array-valued property while the
 * envelope's scalar keys are kept.
 */
export function pickFields(value: unknown, fields: string[]): unknown {
  const paths = fields.map((f) => f.split(".").filter(Boolean)).filter((p) => p.length);
  if (!paths.length) return value;
  if (Array.isArray(value)) return value.map((item) => pickFromObject(item, paths));
  if (!value || typeof value !== "object") return value;
  const obj = value as Record<string, unknown>;
  const arrayKeys = Object.keys(obj).filter((k) => Array.isArray(obj[k]));
  const direct = pickFromObject(obj, paths);
  const directHits = direct && typeof direct === "object" ? Object.keys(direct as object).length : 0;
  // Envelope: no requested field exists at the top level but there are
  // collection arrays — project each element and keep the scalar metadata.
  if (directHits === 0 && arrayKeys.length) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(obj)) {
      out[k] = Array.isArray(v) ? v.map((item) => pickFromObject(item, paths)) : v;
    }
    return out;
  }
  return direct;
}

function pickFromObject(item: unknown, paths: string[][]): unknown {
  if (!item || typeof item !== "object" || Array.isArray(item)) return item;
  const src = item as Record<string, unknown>;
  const lower = new Map(Object.keys(src).map((k) => [k.toLowerCase(), k]));
  const out: Record<string, unknown> = {};
  for (const p of paths) {
    const key = lower.get(p[0].toLowerCase());
    if (key === undefined) continue;
    const v = src[key];
    if (p.length === 1) {
      out[key] = v;
    } else {
      const nested = pickFromObject(v, [p.slice(1)]);
      if (nested && typeof nested === "object" && Object.keys(nested as object).length) {
        out[key] = mergeObjects(out[key], nested);
      } else if (Array.isArray(v)) {
        out[key] = v.map((x) => pickFromObject(x, [p.slice(1)]));
      }
    }
  }
  return out;
}

function mergeObjects(a: unknown, b: unknown): unknown {
  if (a && b && typeof a === "object" && typeof b === "object" && !Array.isArray(a) && !Array.isArray(b)) {
    return { ...(a as object), ...(b as object) };
  }
  return b;
}

// ---- 3. schema ----

const SCHEMA_SAMPLE = 25;

/**
 * Replace every value with its type name. Arrays become a one-element array
 * holding the union of the first SCHEMA_SAMPLE items' shapes (`"string|null"`
 * where types differ) followed by an `"<n> items"` marker, so the agent learns
 * the record shape and the collection size without a single data value.
 */
export function toSchema(value: unknown): unknown {
  if (Array.isArray(value)) {
    const sample = value.slice(0, SCHEMA_SAMPLE);
    const merged = sample.reduce<unknown>((acc, item) => unionSchema(acc, toSchema(item)), undefined);
    return [merged ?? "unknown", `${value.length} items`];
  }
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) out[k] = toSchema(v);
    return out;
  }
  if (value === null) return "null";
  if (typeof value === "string") return /^\d{4}-\d{2}-\d{2}T/.test(value) ? "string(datetime)" : "string";
  return typeof value;
}

function unionSchema(a: unknown, b: unknown): unknown {
  if (a === undefined) return b;
  if (typeof a === "string" && typeof b === "string") {
    if (a === b) return a;
    const set = new Set([...a.split("|"), ...b.split("|")]);
    return [...set].join("|");
  }
  if (Array.isArray(a) && Array.isArray(b)) return [unionSchema(a[0], b[0]), a[1]];
  if (a && b && typeof a === "object" && typeof b === "object" && !Array.isArray(a) && !Array.isArray(b)) {
    const out: Record<string, unknown> = { ...(a as Record<string, unknown>) };
    for (const [k, v] of Object.entries(b as Record<string, unknown>)) out[k] = unionSchema(out[k], v);
    return out;
  }
  return typeof a === "string" ? `${a}|object` : b;
}
