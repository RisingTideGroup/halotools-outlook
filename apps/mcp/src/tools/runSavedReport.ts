import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { runSavedReport, REPORTING_PERIODS } from "@iusehalo/halo-api";

const PERIOD_NAMES = Object.keys(REPORTING_PERIODS).filter((k) => k !== "custom") as [
  string,
  ...string[],
];

const DEFAULT_MAX_ROWS = 500;

const inputSchema = {
  id: z.number().int().positive().describe("The saved report's id (from listReports)."),
  period: z
    .enum(PERIOD_NAMES)
    .optional()
    .describe(
      "Reporting period preset for reports whose SQL uses @startdate/@enddate: today, yesterday, this_week, last_week, this_month, last_month, this_quarter, last_quarter, this_year, last_12_months, all_time, tomorrow. Omit to use the period the report was saved with. Weeks run Sunday–Saturday.",
    ),
  start_date: z
    .string()
    .optional()
    .describe("Custom range start, 'YYYY-MM-DD' or ISO datetime. Requires end_date; overrides period."),
  end_date: z
    .string()
    .optional()
    .describe("Custom range end (exclusive), 'YYYY-MM-DD' or ISO datetime. Requires start_date."),
  max_rows: z
    .number()
    .int()
    .positive()
    .max(10000)
    .optional()
    .describe(`Rows to return (default ${DEFAULT_MAX_ROWS}). result_count always reports the full size.`),
};

export function registerRunSavedReport(server: McpServer): void {
  server.registerTool(
    "runSavedReport",
    {
      title: "Run a saved HaloPSA report and return its rows",
      description:
        "Execute an existing Report Center report by id and return its result rows. This is a plain GET on the saved report (`/Report/{id}?loadreport=true`), so it works for agents who are NOT allowed to write their own SQL: Halo applies the report's own access rules and the 'create reports' permission is not involved. Use it (1) whenever runSql / exploreSchema is refused with a permissions error — find a report with listReports, then run it here; (2) whenever the MSP already has a saved report that answers the question, since its numbers are the ones they trust. Set `period` for date-filtered reports (the response echoes the resolved period_start / period_end so you can confirm the window), or give start_date + end_date for a custom range. A report whose SQL is broken comes back as an error carrying Halo's load_error. Cell values are strings; rows are capped by max_rows (default 500) with `truncated: true` when the report has more.",
      inputSchema,
    },
    async ({ id, period, start_date, end_date, max_rows }) => {
      if ((start_date === undefined) !== (end_date === undefined)) {
        return {
          isError: true,
          content: [{ type: "text", text: "Give both start_date and end_date, or neither." }],
        };
      }
      const run = await runSavedReport(id, {
        period: period as keyof typeof REPORTING_PERIODS | undefined,
        start: start_date,
        end: end_date,
      });
      const limit = max_rows ?? DEFAULT_MAX_ROWS;
      const rows = run.rows.slice(0, limit);
      const body = {
        id: run.id,
        name: run.name,
        reporting_period: run.reportingPeriod,
        period_start: run.periodStart,
        period_end: run.periodEnd,
        loaded: run.loaded,
        load_error: run.loadError,
        result_count: run.resultCount,
        returned: rows.length,
        truncated: run.rows.length > rows.length,
        columns: run.columns,
        rows,
        _warning: run._warning,
      };
      return {
        ...(run.loadError || !run.loaded ? { isError: true } : {}),
        content: [{ type: "text", text: JSON.stringify(body, null, 2) }],
      };
    },
  );
}
