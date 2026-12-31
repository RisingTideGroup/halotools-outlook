# Halo MCP server — user guide

The Halo MCP server lets an AI assistant (Claude, ChatGPT, Cursor, or any Model Context
Protocol client) work with your HaloPSA tenant as a set of tools: look up contacts and
tickets, log notes, run reports, pull KPIs. Every call runs as the Halo agent who signed in,
through that agent's own permissions. Nothing about your tenant is stored on the server.

Setup is a copy-paste URL per tenant: see the [MCP setup wizard](/mcp-setup/). This page is
about what the assistant can do once it is connected. The full tool list with parameters is
in the [tool reference](mcp-tools.md).

## Signing in and permissions

- Connecting the MCP URL opens your tenant's normal Halo login. The access and refresh
  tokens stay inside the AI client; the server passes the access token through per request.
- The assistant can never see or change more than the signed-in agent can in Halo's own UI.
  Ask it to call `whoAmI` to show which agent it is acting as and that agent's permission
  claims.
- Halo's Report Center has two paths. Running an **existing saved report** (`runReport`)
  works for anyone who can see the report. Writing **ad hoc SQL** (`runSql`,
  `exploreSchema`) needs the agent's report-writer permission; without it Halo answers
  "Please contact the administrator" and the assistant is told to fall back to saved reports.
- Tools that write (create ticket, append action, log note, upload attachment, set category)
  are marked as such, so clients that ask before writes will prompt you.

## What the assistant can do

| Area | Tools | Notes |
| --- | --- | --- |
| Tickets and contacts | `findContact`, `searchTickets`, `listOpenTickets`, `getActivityFeed`, `createTicket`, `appendActionToTicket`, `logNote`, `searchCannedText` | `appendActionToTicket` can mark an action as the customer response (`is_response`) so Halo stamps the response date. |
| Attachments | `getAttachment`, `uploadAttachment` | Screenshots come back as images the assistant can look at; downloads are capped at 5 MB. |
| Saved reports | `listReports`, `runReport`, `getReport` | `runReport` takes a period preset (today, last week, last month, this quarter, last 12 months, all time) or a custom date range. |
| Database (advanced) | `exploreSchema`, `runSql` | Needs report-writer permission. `exploreSchema` discovers tables, columns, sample rows and the lookup tables that decode status, type and other codes. |
| KPIs and analytics | `getMspKpis`, `getMrrSnapshot`, `getServiceDeskHealth`, `getTechnicianScorecard`, `getClientHealthScorecard`, `getTicketBacklog`, `getProjectProfitability`, `getPrepayAccountBalance` and others | Canonical MSP definitions (reactive scope, billable hours, MRR by invoice line) so numbers match between questions. |
| Categorisation | `getTicketsToCategorize`, `setTicketCategory`, `createCategory`, `getNoiseTicketAnalysis` | AI-in-the-loop categorisation with the assistant proposing and you approving. |
| Anything else | `haloApiGet`, `haloApiRaw` | Direct REST access for endpoints no tool covers; `haloApiRaw` is the write path. |

## Keeping answers small

Every tool accepts two extra parameters the assistant uses on its own:

- `fields` returns only the named properties (dot paths such as `agent.name`), including
  inside list results.
- `schema_only` returns the shape of a result (property names and types, array sizes)
  without any data, so the assistant can learn what exists before asking for it.

Large UI-only payloads (agent language packs, avatar images, field metadata) are trimmed by
default, and any single result over 200 k characters is cut with a note telling the
assistant to narrow the call.

## When something is refused

Errors carry Halo's own message and status, so a bad request reads differently from a
permission refusal or an expired session. If the assistant reports a permission problem,
`whoAmI` shows the claims behind it; the fix is a role change in Halo, not in the server.

## Privacy

- The server is a stateless pass-through to your Halo API. It keeps no copy of ticket,
  contact or report data.
- Tokens are issued by your Halo tenant to the AI client. Revoke them in Halo (Config →
  Integrations → Halo API → your Connect application) at any time.
- The server logs failed calls, failed sign-ins and refused token renewals: the time, your
  Halo address, the status and Halo's error message (shortened, with email addresses and
  anything that looks like a credential removed). It never logs tokens, request bodies or
  what a tool was asked.

See also: [What's new](../CHANGELOG.md) and the [Outlook settings reference](outlook-settings.md).
