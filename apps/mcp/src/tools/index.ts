import { logger } from "../log.js";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";

import { registerFindContact } from "./findContact.js";
import { registerListOpenTickets } from "./listOpenTickets.js";
import { registerSearchTickets } from "./searchTickets.js";
import { registerCreateTicket } from "./createTicket.js";
import { registerAppendActionToTicket } from "./appendActionToTicket.js";
import { registerLogNote } from "./logNote.js";
import { registerSearchCannedText } from "./searchCannedText.js";
import { registerGetActivityFeed } from "./getActivityFeed.js";
import { registerGetAttachment } from "./getAttachment.js";
import { registerUploadAttachment } from "./uploadAttachment.js";

import { registerHaloApiRaw } from "./haloApiRaw.js";
import { registerHaloApiGet } from "./haloApiGet.js";
import { registerExploreSchema } from "./exploreSchema.js";
import { registerRunSql } from "./runSql.js";
import { registerListReports } from "./listReports.js";
import { registerGetReport } from "./getReport.js";
import { registerRunReport } from "./runReport.js";
import { registerWhoAmI } from "./whoAmI.js";
import { SHAPING_INPUTS, shapeToolResult } from "./shape.js";
import { registerListRecurringInvoices } from "./listRecurringInvoices.js";
import { registerListTimesheets } from "./listTimesheets.js";
import { registerListContracts } from "./listContracts.js";
import { registerListOpportunities } from "./listOpportunities.js";
import { registerGetMrrSnapshot } from "./getMrrSnapshot.js";
import { registerGetTechnicianUtilizationSnapshot } from "./getTechnicianUtilizationSnapshot.js";
import { registerGetRevenuePerTechSnapshot } from "./getRevenuePerTechSnapshot.js";
import { registerGetMrrPerSeatSnapshot } from "./getMrrPerSeatSnapshot.js";
import { registerGetMspKpis } from "./getMspKpis.js";
import { registerGetServiceDeskHealth } from "./getServiceDeskHealth.js";
import { registerGetTechnicianScorecard } from "./getTechnicianScorecard.js";
import { registerGetClientHealthScorecard } from "./getClientHealthScorecard.js";
import { registerGetTicketBacklog } from "./getTicketBacklog.js";
import { registerGetCategoryInsights } from "./getCategoryInsights.js";
import { registerGetTechnicianRiskSignals } from "./getTechnicianRiskSignals.js";
import { registerGetRecurringProblemClusters } from "./getRecurringProblemClusters.js";
import { registerGetDuplicateTickets } from "./getDuplicateTickets.js";
import { registerGetClientDejaVu } from "./getClientDejaVu.js";
import { registerGetSimilarTicketInsights } from "./getSimilarTicketInsights.js";
import { registerGetKnowledgeGaps } from "./getKnowledgeGaps.js";
import { registerGetTicketsToCategorize } from "./getTicketsToCategorize.js";
import { registerSetTicketCategory } from "./setTicketCategory.js";
import { registerCreateCategory } from "./createCategory.js";
import { registerTriggerTicketAiSummary } from "./triggerTicketAiSummary.js";
import { registerGetNoiseTicketAnalysis } from "./getNoiseTicketAnalysis.js";
import { registerGetProjectPortfolio } from "./getProjectPortfolio.js";
import { registerGetProjectProfitability } from "./getProjectProfitability.js";
import { registerGetResourceForecast } from "./getResourceForecast.js";
import { registerGetTechnicianUtilization } from "./getTechnicianUtilization.js";
import { registerGetPrepayAccountBalance } from "./getPrepayAccountBalance.js";
import { registerGetRecurringContractProfitability } from "./getRecurringContractProfitability.js";

/** Map of tool name → register function so suppression can decide per-tool
 *  whether to wire it up. The order here defines the order the agent sees
 *  in tools/list — kept the same as the prior registerAllTools calls. */
const TOOL_REGISTRY: Array<{ name: string; register: (s: McpServer) => void }> = [
  // Operational
  { name: "whoAmI", register: registerWhoAmI },
  { name: "findContact", register: registerFindContact },
  { name: "listOpenTickets", register: registerListOpenTickets },
  { name: "searchTickets", register: registerSearchTickets },
  { name: "createTicket", register: registerCreateTicket },
  { name: "appendActionToTicket", register: registerAppendActionToTicket },
  { name: "logNote", register: registerLogNote },
  { name: "searchCannedText", register: registerSearchCannedText },
  { name: "getActivityFeed", register: registerGetActivityFeed },
  { name: "getAttachment", register: registerGetAttachment },
  { name: "uploadAttachment", register: registerUploadAttachment },

  // Analytics — foundation reads
  { name: "listRecurringInvoices", register: registerListRecurringInvoices },
  { name: "listTimesheets", register: registerListTimesheets },
  { name: "listContracts", register: registerListContracts },
  { name: "listOpportunities", register: registerListOpportunities },

  // Analytics — composite KPIs
  { name: "getMrrSnapshot", register: registerGetMrrSnapshot },
  { name: "getTechnicianUtilizationSnapshot", register: registerGetTechnicianUtilizationSnapshot },
  { name: "getRevenuePerTechSnapshot", register: registerGetRevenuePerTechSnapshot },
  { name: "getMrrPerSeatSnapshot", register: registerGetMrrPerSeatSnapshot },
  { name: "getMspKpis", register: registerGetMspKpis },

  // Analytics — service-delivery KPIs (SQL-backed)
  { name: "getServiceDeskHealth", register: registerGetServiceDeskHealth },
  { name: "getTechnicianScorecard", register: registerGetTechnicianScorecard },
  { name: "getClientHealthScorecard", register: registerGetClientHealthScorecard },
  { name: "getTicketBacklog", register: registerGetTicketBacklog },
  { name: "getCategoryInsights", register: registerGetCategoryInsights },
  { name: "getTechnicianRiskSignals", register: registerGetTechnicianRiskSignals },

  // Analytics — similarity/embeddings (ticket vector graph)
  { name: "getRecurringProblemClusters", register: registerGetRecurringProblemClusters },
  { name: "getDuplicateTickets", register: registerGetDuplicateTickets },
  { name: "getClientDejaVu", register: registerGetClientDejaVu },
  { name: "getSimilarTicketInsights", register: registerGetSimilarTicketInsights },
  { name: "getKnowledgeGaps", register: registerGetKnowledgeGaps },

  // Ticket categorisation (AI-in-the-loop: fetch feed + apply)
  { name: "getTicketsToCategorize", register: registerGetTicketsToCategorize },
  { name: "setTicketCategory", register: registerSetTicketCategory },
  { name: "createCategory", register: registerCreateCategory },
  { name: "triggerTicketAiSummary", register: registerTriggerTicketAiSummary },
  { name: "getNoiseTicketAnalysis", register: registerGetNoiseTicketAnalysis },

  // Analytics — project management / profitability / resourcing
  { name: "getProjectPortfolio", register: registerGetProjectPortfolio },
  { name: "getProjectProfitability", register: registerGetProjectProfitability },
  { name: "getResourceForecast", register: registerGetResourceForecast },
  { name: "getTechnicianUtilization", register: registerGetTechnicianUtilization },
  { name: "getPrepayAccountBalance", register: registerGetPrepayAccountBalance },
  { name: "getRecurringContractProfitability", register: registerGetRecurringContractProfitability },

  // Reports (any agent who can see the report) → Database (advanced: needs
  // the agent's report-writer permission) → REST escape hatch
  { name: "listReports", register: registerListReports },
  { name: "runReport", register: registerRunReport },
  { name: "getReport", register: registerGetReport },
  { name: "exploreSchema", register: registerExploreSchema },
  { name: "runSql", register: registerRunSql },
  { name: "haloApiGet", register: registerHaloApiGet },
  { name: "haloApiRaw", register: registerHaloApiRaw },
];

/**
 * Per-tool display metadata applied as MCP `annotations` after registration.
 *
 *  - `title` is the human-readable label shown in MCP client UIs (Claude's
 *    connector panel reads `annotations.title`, falling back to the tool
 *    name). The colon convention soft-categorises tools even when clients
 *    render them flat — see Hecher's MCP for the same convention.
 *  - `readOnly` drives Claude's "Read-only tools / Write tools" bucketing.
 *    Tools that POST/PATCH/DELETE go into the write bucket; everything else
 *    is read-only. haloApiRaw is intentionally NOT marked read-only — it
 *    can do anything, including writes.
 */
interface ToolMetadata {
  title: string;
  readOnly: boolean;
}

const TOOL_METADATA: Record<string, ToolMetadata> = {
  // Operational
  whoAmI: { title: "Account: Signed-in agent and permissions", readOnly: true },
  findContact: { title: "Contact: Find by email", readOnly: true },
  listOpenTickets: { title: "Tickets: List open for client/user", readOnly: true },
  searchTickets: { title: "Tickets: Free-text search", readOnly: true },
  createTicket: { title: "Tickets: Create new", readOnly: false },
  appendActionToTicket: { title: "Tickets: Append action (note/email/time)", readOnly: false },
  logNote: { title: "CRM: Log non-ticket note", readOnly: false },
  searchCannedText: { title: "Snippets: Search canned text", readOnly: true },
  getActivityFeed: { title: "CRM: Get activity feed", readOnly: true },
  getAttachment: { title: "Tickets: Download attachment / view image", readOnly: true },
  uploadAttachment: { title: "Tickets: Attach a file", readOnly: false },

  // Analytics — foundation reads
  listRecurringInvoices: { title: "Financial: List recurring invoices", readOnly: true },
  listTimesheets: { title: "Time: List timesheet rows", readOnly: true },
  listContracts: { title: "Financial: List client contracts", readOnly: true },
  listOpportunities: { title: "Sales: List opportunities", readOnly: true },

  // Analytics — composite KPIs
  getMrrSnapshot: { title: "Analytics: MRR snapshot", readOnly: true },
  getTechnicianUtilizationSnapshot: { title: "Analytics: Technician utilisation (snapshot)", readOnly: true },
  getRevenuePerTechSnapshot: { title: "Analytics: Revenue per technician", readOnly: true },
  getMrrPerSeatSnapshot: { title: "Analytics: MRR per seat", readOnly: true },
  getMspKpis: { title: "Analytics: MSP KPI dashboard", readOnly: true },

  // Service-delivery KPIs (SQL-backed)
  getServiceDeskHealth: { title: "Service desk: Health overview", readOnly: true },
  getTechnicianScorecard: { title: "Service desk: Technician scorecard", readOnly: true },
  getClientHealthScorecard: { title: "Service desk: Client health scorecard", readOnly: true },
  getTicketBacklog: { title: "Service desk: Backlog & at-risk tickets", readOnly: true },
  getCategoryInsights: { title: "Service desk: Category insights", readOnly: true },
  getTechnicianRiskSignals: { title: "Service desk: Technician risk signals", readOnly: true },

  // Similarity / embeddings
  getRecurringProblemClusters: { title: "Insights: Recurring problem clusters", readOnly: true },
  getDuplicateTickets: { title: "Insights: Duplicate tickets", readOnly: true },
  getClientDejaVu: { title: "Insights: Clients with repeat issues", readOnly: true },
  getSimilarTicketInsights: { title: "Insights: Similar resolved tickets", readOnly: true },
  getKnowledgeGaps: { title: "Insights: Knowledge base gaps", readOnly: true },

  // Categorisation
  getTicketsToCategorize: { title: "Categorisation: Tickets to categorise", readOnly: true },
  setTicketCategory: { title: "Categorisation: Set ticket category", readOnly: false },
  createCategory: { title: "Categorisation: Create new category", readOnly: false },
  triggerTicketAiSummary: { title: "Categorisation: Trigger AI summary on ticket", readOnly: false },
  getNoiseTicketAnalysis: { title: "Categorisation: Noise ticket analysis", readOnly: true },

  // Projects & resourcing
  getProjectPortfolio: { title: "Projects: Portfolio overview", readOnly: true },
  getProjectProfitability: { title: "Projects: Profitability analysis", readOnly: true },
  getResourceForecast: { title: "Projects: Resource forecast", readOnly: true },
  getTechnicianUtilization: { title: "Projects: Technician utilisation (window)", readOnly: true },
  getPrepayAccountBalance: { title: "Projects: Prepay account balance", readOnly: true },
  getRecurringContractProfitability: { title: "Financial: Recurring contract profitability", readOnly: true },

  // Reports + Database (advanced) + escape hatch
  listReports: { title: "Reports: List saved reports", readOnly: true },
  runReport: { title: "Reports: Run a saved report", readOnly: true },
  getReport: { title: "Reports: Read a saved report's SQL", readOnly: true },
  exploreSchema: { title: "Database (advanced): Explore schema — needs report-writer permission", readOnly: true },
  runSql: { title: "Database (advanced): Run SQL SELECT — needs report-writer permission", readOnly: true },
  haloApiGet: { title: "API: Read Halo REST endpoint (GET only)", readOnly: true },
  haloApiRaw: { title: "API: Raw Halo REST call (writes / escape hatch)", readOnly: false },
};

/** Internal shape of the SDK's registered-tool record. The MCP SDK exposes
 *  `RegisteredTool.update()` for changing config post-registration, which is
 *  how we apply annotations from a central catalogue without editing 40+
 *  individual tool files. */
interface RegisteredToolLike {
  update: (cfg: { annotations?: Record<string, unknown> }) => void;
}

/**
 * Fail fast if the two static catalogues drift apart: every TOOL_REGISTRY entry
 * must have a TOOL_METADATA entry (else the tool registers with no title /
 * read-only annotation) and vice versa (else a stale metadata key). Runs on
 * every server creation — there's no separate test runner here. Throws with the
 * offending names so the fix is obvious.
 */
function assertToolCatalogueParity(): void {
  const registered = new Set(TOOL_REGISTRY.map((t) => t.name));
  const documented = new Set(Object.keys(TOOL_METADATA));
  const missingMetadata = [...registered].filter((n) => !documented.has(n));
  const orphanMetadata = [...documented].filter((n) => !registered.has(n));
  if (missingMetadata.length || orphanMetadata.length) {
    const parts: string[] = [];
    if (missingMetadata.length)
      parts.push(`in TOOL_REGISTRY but missing from TOOL_METADATA: ${missingMetadata.join(", ")}`);
    if (orphanMetadata.length)
      parts.push(`in TOOL_METADATA but not registered: ${orphanMetadata.join(", ")}`);
    throw new Error(`Tool catalogue mismatch — ${parts.join("; ")}`);
  }
}

/**
 * Wrap an McpServer so every `registerTool(name, …)` call is auto-namespaced to
 * `<prefix>_name`. This is the single chokepoint that gives each HaloPSA
 * instance unique tool names without touching the 46 individual tool files — so
 * any tool added later is prefixed automatically, with nothing to maintain or
 * revert. All other server methods pass through to the real instance unchanged.
 */
export function withToolPrefix(server: McpServer, prefix: string): McpServer {
  if (!prefix) return server;
  return new Proxy(server, {
    get(target, prop, receiver) {
      if (prop === "registerTool") {
        return (name: string, ...rest: unknown[]) =>
          (
            target as unknown as {
              registerTool: (n: string, ...r: unknown[]) => unknown;
            }
          ).registerTool(`${prefix}_${name}`, ...rest);
      }
      const value = Reflect.get(target, prop, receiver);
      return typeof value === "function"
        ? (value as (...a: unknown[]) => unknown).bind(target)
        : value;
    },
  }) as McpServer;
}

/** Shape every tool error is reported in. `halo` is Halo's own response body
 *  (parsed when it is JSON) so the agent can tell a bad request from a
 *  permissions refusal; `message` is the most specific line we can extract. */
export interface ToolErrorReport {
  error: "halo_api_error" | "not_authenticated" | "tool_error";
  status?: number;
  message: string;
  halo?: unknown;
  /** What to do instead, for refusals we recognise. */
  hint?: string;
}

const HALO_BODY_LIMIT = 4000;

/** Halo refuses ad hoc SQL on POST /Report for agents without the
 *  report-writer permission with a 400 "Please contact the administrator"
 *  (or a 403). Tell the agent the read path instead of letting it retry. */
const REPORT_PERMISSION_HINT =
  "This needs Halo's report-writer permission, which this agent does not have (whoAmI shows the agent's claims). Saved reports still run for anyone who can see them: call listReports, then runReport with the report id.";

function hintFor(status: number | undefined, path: string | undefined, message: string): string | undefined {
  if (!path || !/^\/Report(\?|\/|$)/i.test(path)) return undefined;
  if (status === 403 || (status === 400 && /contact the administrator|permission|not authori[sz]ed/i.test(message))) {
    return REPORT_PERMISSION_HINT;
  }
  return undefined;
}

export function describeToolError(err: unknown): ToolErrorReport {
  const e = err as { name?: string; message?: string; status?: number; body?: string; path?: string };
  if (e && e.name === "HaloApiError") {
    const raw = typeof e.body === "string" ? e.body : "";
    let halo: unknown = raw.length > HALO_BODY_LIMIT ? `${raw.slice(0, HALO_BODY_LIMIT)}…` : raw;
    let message = e.message ?? "Halo API error";
    try {
      const parsed = JSON.parse(raw) as unknown;
      halo = parsed;
      if (parsed && typeof parsed === "object") {
        const p = parsed as Record<string, unknown>;
        const detail = [p.Message, p.message, p.error_description, p.error, p.title]
          .find((v) => typeof v === "string" && v.length > 0) as string | undefined;
        if (detail) message = detail;
      } else if (typeof parsed === "string" && parsed) {
        message = parsed;
      }
    } catch {
      if (raw) message = raw.length > 500 ? `${raw.slice(0, 500)}…` : raw;
    }
    const hint = hintFor(e.status, e.path, message);
    return { error: "halo_api_error", status: e.status, message, halo, ...(hint ? { hint } : {}) };
  }
  if (e && e.name === "NotAuthenticatedError") {
    return {
      error: "not_authenticated",
      status: 401,
      message: `${e.message ?? "Not authenticated"} — the Halo token was rejected; reconnect the MCP server to sign in again.`,
    };
  }
  return { error: "tool_error", message: e?.message ?? String(err) };
}

/**
 * Wrap an McpServer so every tool callback reports a thrown error as a JSON
 * document (see ToolErrorReport) instead of the SDK's default — which is only
 * `error.message`, losing Halo's status and body. Like withToolPrefix, this is
 * a single chokepoint: tool files keep throwing and never format errors.
 */
export function withToolErrorReporting(server: McpServer): McpServer {
  return new Proxy(server, {
    get(target, prop, receiver) {
      if (prop === "registerTool") {
        return (name: string, config: unknown, cb: (...a: unknown[]) => unknown) =>
          (
            target as unknown as {
              registerTool: (n: string, c: unknown, f: (...a: unknown[]) => unknown) => unknown;
            }
          ).registerTool(name, config, async (...args: unknown[]) => {
            try {
              return await cb(...args);
            } catch (err) {
              const report = describeToolError(err);
              // 4xx is Halo turning a call down (a mandatory field, a missing
              // record): the assistant reads it and adjusts. The rest is a fault.
              const refused = report.status !== undefined && report.status >= 400 && report.status < 500;
              logger.log(refused ? "warn" : "error", "tool", {
                subject: name,
                outcome: "failed",
                status: report.status,
                code: report.error,
                message: report.message,
              });
              return {
                isError: true,
                content: [{ type: "text", text: JSON.stringify(report, null, 2) }],
              };
            }
          });
      }
      const value = Reflect.get(target, prop, receiver);
      return typeof value === "function"
        ? (value as (...a: unknown[]) => unknown).bind(target)
        : value;
    },
  }) as McpServer;
}

type RawShape = Record<string, unknown>;

/**
 * Wrap an McpServer so EVERY tool accepts `fields` and `schema_only` and has
 * its successful JSON output projected / schematised and size-capped
 * (shapeToolResult). Tool files stay unaware: the two parameters are merged
 * into their input shape here and stripped before their callback runs.
 * Only plain zod raw shapes are extended — which is every tool in this kit;
 * anything else registers untouched.
 */
export function withResponseShaping(server: McpServer): McpServer {
  return new Proxy(server, {
    get(target, prop, receiver) {
      if (prop === "registerTool") {
        return (name: string, config: { inputSchema?: unknown }, cb: (...a: unknown[]) => unknown) => {
          const raw = config?.inputSchema;
          const isRawShape =
            raw && typeof raw === "object" && !Array.isArray(raw) && typeof (raw as { parse?: unknown }).parse !== "function";
          const merged = isRawShape
            ? { ...SHAPING_INPUTS, ...(raw as RawShape) } // a tool's own definition wins
            : raw;
          const wrapped = async (args: unknown, ...rest: unknown[]) => {
            const { fields, schema_only, ...own } = (args ?? {}) as RawShape & {
              fields?: string[];
              schema_only?: boolean;
            };
            const result = (await cb(own, ...rest)) as { isError?: boolean; content?: unknown };
            return shapeToolResult(result, { fields, schemaOnly: schema_only });
          };
          return (
            target as unknown as {
              registerTool: (n: string, c: unknown, f: (...a: unknown[]) => unknown) => unknown;
            }
          ).registerTool(name, { ...config, inputSchema: merged }, wrapped);
        };
      }
      const value = Reflect.get(target, prop, receiver);
      return typeof value === "function"
        ? (value as (...a: unknown[]) => unknown).bind(target)
        : value;
    },
  }) as McpServer;
}

export const TOOL_COUNT = TOOL_REGISTRY.length;

export function registerAllTools(
  server: McpServer,
  suppress?: ReadonlySet<string>,
  prefix = "",
): void {
  assertToolCatalogueParity();

  // Outer → inner: prefix the name, report errors as JSON, shape the output.
  const target = withToolPrefix(withToolErrorReporting(withResponseShaping(server)), prefix);
  for (const tool of TOOL_REGISTRY) {
    if (suppress?.has(tool.name)) continue;
    tool.register(target);
  }

  // Walk the SDK's internal registered-tools record and patch annotations
  // from the central catalogue. Annotations:
  //   - title          → human-readable display name (Claude shows this)
  //   - readOnlyHint   → drives the Read-only vs Write/destructive bucketing
  //   - destructiveHint → inverse of readOnlyHint for completeness
  // SDK doesn't expose a typed accessor for the registered-tools map; the cast
  // is the minimum surface-area required and is bounded to the update API.
  const registeredTools = (
    server as unknown as { _registeredTools?: Record<string, RegisteredToolLike> }
  )._registeredTools;
  if (!registeredTools) return;

  for (const [name, meta] of Object.entries(TOOL_METADATA)) {
    if (suppress?.has(name)) continue;
    const rt = registeredTools[prefix ? `${prefix}_${name}` : name];
    if (!rt || typeof rt.update !== "function") continue;
    rt.update({
      annotations: {
        title: meta.title,
        readOnlyHint: meta.readOnly,
        destructiveHint: !meta.readOnly,
      },
    });
  }
}
