import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { getReport } from "@iusehalo/halo-api";

const inputSchema = {
  id: z
    .number()
    .int()
    .positive()
    .describe("The saved report's id (from listReports)."),
};

export function registerGetReport(server: McpServer): void {
  server.registerTool(
    "getReport",
    {
      title: "Read a saved HaloPSA report's SQL",
      description:
        "Fetch one saved HaloPSA report's definition INCLUDING its SQL, without running it. Use after listReports to read how an existing report derives its values — saved reports are worked examples of THIS tenant's idioms and column choices (Guideline 6: reverse-engineer from existing reports). To get the report's DATA, call runSavedReport (a GET that needs no SQL permission); it also reveals whether the SQL still loads, so do that before trusting a report's logic. A report flagged `usesDynamicSql` / hand-edited with $variables is not a reliable example; confirm the columns are real via exploreSchema before reusing it. `sqlHasDateFilter` says whether a reporting period changes the result, `savedReportingPeriod` is the default period runSavedReport uses, `columns` are the output columns. `mainEntity` is Halo's primary entity for the report and is almost always the primary DB table name (e.g. \"Faults\" = FAULTS), a useful bridge from REST/UI naming to the schema. Bulky permission/schedule/chart metadata is stripped.",
      inputSchema,
    },
    async ({ id }) => {
      const report = await getReport(id);
      return { content: [{ type: "text", text: JSON.stringify(report, null, 2) }] };
    },
  );
}
