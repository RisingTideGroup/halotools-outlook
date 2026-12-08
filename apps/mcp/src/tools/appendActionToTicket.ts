import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { appendAction } from "@iusehalo/halo-api";

const inputSchema = {
  ticket_id: z
    .number()
    .int()
    .positive()
    .describe("The Halo ticket ID to append an action to."),
  note: z
    .string()
    .min(1)
    .describe("Body of the action — what was done, observed, or communicated."),
  outcome: z
    .string()
    .optional()
    .describe(
      "Halo action outcome label. Default 'Note'. Other common values: 'Email Received', 'Phone Call', 'Internal Note'. Outcomes are tenant-configurable so unusual labels may 4xx.",
    ),
  hiddenfromuser: z
    .boolean()
    .optional()
    .describe("If true, marks this action as internal-only (not visible to the requester)."),
  timetaken: z
    .number()
    .nonnegative()
    .optional()
    .describe("Time spent in decimal hours (e.g. 0.25 = 15 minutes)."),
  is_response: z
    .boolean()
    .optional()
    .describe(
      "Set true when this action is the agent's reply to the customer (an 'Email User' / first response). Halo then stamps the ticket's response date and SLA response state and adds its 'Responded' system action, exactly as the web app does — the API does NOT do this on its own, even for outcomes configured to count as a response. Leave unset for internal notes and time entries. Check the ticket's responsedate first if you only want to flag the first reply.",
    ),
};

export function registerAppendActionToTicket(server: McpServer): void {
  server.registerTool(
    "appendActionToTicket",
    {
      title: "Append an action (note) to a HaloPSA ticket",
      description:
        "Append an action to an existing HaloPSA ticket — e.g. log a phone call, add an internal note, or record what was done. Use this rather than createTicket when continuing work on an existing issue. Default outcome is 'Note'.",
      inputSchema,
    },
    async ({ ticket_id, note, outcome, hiddenfromuser, timetaken, is_response }) => {
      const action = await appendAction({
        ticket_id,
        note,
        outcome: outcome ?? "Note",
        hiddenfromuser,
        timetaken,
        ...(is_response ? { action_isresponse: true } : {}),
      });
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(
              {
                id: action.id,
                ticket_id: action.ticket_id,
                outcome: action.outcome,
                actionnumber: action.actionnumber,
                datetime: action.datetime,
                _warning: action._warning,
              },
              null,
              2,
            ),
          },
        ],
      };
    },
  );
}
