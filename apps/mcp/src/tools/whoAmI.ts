import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { haloApiRaw, getConfig } from "@iusehalo/halo-api";

interface AgentRecord {
  id?: number;
  name?: string;
  firstname?: string;
  surname?: string;
  email?: string;
  jobtitle?: string;
  team?: string;
  timezone?: string;
  isdisabled?: boolean;
  is_sales?: boolean;
  licence_type?: number;
  lastlogindate?: string;
  _is_a_teamleader?: boolean;
  _is_a_teammanager?: boolean;
  _is_a_departmentmanager?: boolean;
  claims?: Array<{ type?: string; value?: string }>;
}

/** Claims that gate tools in this kit, in the order an agent cares about. */
const TOOL_RELEVANT_CLAIMS = [
  "Administration",
  "Can_Administer_Reports",
  "Report_Publish_Level",
  "Can_Use_DataSources",
  "Can_Log_Tickets",
  "Can_Edit_Actions",
  "Can_Edit_Others_Tickets",
  "Can_View_Unassigned_Tickets",
  "Can_View_Tech_Tickets",
  "Can_Reassign_Tickets",
  "Can_Change_Ticket_Types",
  "Can_Delete_Tickets",
  "CRM_Level",
  "BillingDetail_Level",
  "Ledgers_level",
  "Can_View_Agent_Costs",
  "Can_View_Item_Costs",
  "Can_View_Item_Price",
  "Allow_All_Clients",
  "Allow_All_TicketTypes",
  "Can_Export_Tickets",
  "Can_Administer_Lists",
  "Can_Administer_Canned_Texts",
  "APIAgent",
];

export function registerWhoAmI(server: McpServer): void {
  server.registerTool(
    "whoAmI",
    {
      title: "Who am I: the signed-in Halo agent and their permissions",
      description:
        "Return the Halo agent this connection acts as — id, name, email, team, job title, time zone, admin flag — and their effective permission claims (the role flags Halo evaluates, e.g. Can_Log_Tickets, Can_Edit_Actions, CRM_Level, Can_Administer_Reports). Call it when a tool is refused, to explain WHY in terms of the agent's permissions, or before a bulk write to confirm you are acting as the right person. `Administration: true` means every other claim is implied even where it reads empty. Every tool in this kit runs as this agent: it can never see or change more than they can in Halo's UI. `permissions` lists the claims this kit's tools depend on; `all_claims` is the full map.",
      inputSchema: {},
    },
    async () => {
      // The plain record is still 3 MB (language pack); ask for details off
      // and let the tool layer's HEAVY_KEYS handling keep it out of the output.
      const a = await haloApiRaw<AgentRecord>("/Agent/me");
      const claims: Record<string, string> = {};
      for (const c of a.claims ?? []) if (c.type) claims[c.type] = c.value ?? "";
      const isAdmin = /^true$/i.test(claims.Administration ?? "");
      const permissions: Record<string, string | boolean> = {};
      for (const key of TOOL_RELEVANT_CLAIMS) {
        if (!(key in claims)) continue;
        permissions[key] = claims[key] === "" && isAdmin ? "(implied by Administration)" : claims[key];
      }
      const body = {
        tenant: getConfig()?.haloBaseUrl,
        agent: {
          id: a.id,
          name: a.name ?? [a.firstname, a.surname].filter(Boolean).join(" "),
          email: a.email,
          job_title: a.jobtitle || undefined,
          team: a.team || undefined,
          timezone: a.timezone || undefined,
          is_admin: isAdmin,
          is_team_leader: a._is_a_teamleader || undefined,
          is_team_manager: a._is_a_teammanager || undefined,
          is_department_manager: a._is_a_departmentmanager || undefined,
          is_sales: a.is_sales || undefined,
          disabled: a.isdisabled || undefined,
          last_login: a.lastlogindate || undefined,
        },
        permissions,
        all_claims: claims,
      };
      return { content: [{ type: "text", text: JSON.stringify(body, null, 2) }] };
    },
  );
}
