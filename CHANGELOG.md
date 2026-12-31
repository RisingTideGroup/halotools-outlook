# Changelog

User-visible changes, newest first. Dates are the day the change reached `main`
(production rebuilds are triggered separately on EasyPanel). PR numbers link to
the dev → main promotion that carried the change.

## Unreleased

### MCP server

- Log settings: `MCP_LOG_LEVEL` (`off`, `error`, `warn`, `info`, `debug`),
  `MCP_LOG_CODES` (for example `401,5xx` or `!404`) and `MCP_LOG_EVENTS` (for
  example `refresh,signin`). Log lines are now one line each, with a timestamp.
- A refused token renewal is logged with Halo's error code and message, so a
  "reconnect" prompt in the AI client can be traced to its cause. New sign-ins
  and tokens rejected by Halo are logged too. No tokens are written.
- `MCP_LOG_REQUESTS` no longer writes query strings, which could contain
  one-time sign-in codes.

### Hosting

- nginx no longer logs an error for each missing file (robots.txt,
  security.txt and similar crawler requests).

## 2026-12-11

### Hosting

- Production image rebuilt on current lines: Node 26.15.0 (Active LTS; the
  9 December 2026 security release) and nginx mainline 1.31.11 (same day's
  release, carrying the November 2026 HTTP/2 fixes and CVE-2026-141133). The
  runtime is now the official `nginx:1.31.11-alpine3.24-slim` image with the
  node binary copied in from `node:26.15.0-alpine3.24`, replacing
  `node:20-alpine` (Node 20 reached end-of-life in April 2026 and received no
  December fixes). The image runs `apk upgrade` at build time so Alpine's
  musl, OpenSSL, zlib and BusyBox fixes land regardless of when the base
  images were last rebuilt. Both tags are pinned so Dependabot proposes bumps.
- Build-time dependency chain under the browser-extension bundler pinned past
  three `css-what` advisories via npm overrides.

## 2026-12-08

### Outlook add-in

- **Email header position** setting: put the From / To / Subject block below
  (default) or above the logged message. Applies to Append, Create and
  log-on-send. (#138)
- Inline images (pasted screenshots, signature logos) now land in Halo notes.
  Bytes are resolved from the message's attachments, then from the exported
  `.eml`, and uploaded with a proper filename; the pane warns when an image
  stays unresolved instead of failing silently. (#136, #137)

### MCP server

- New `getAttachment` tool downloads a ticket attachment or an inline screenshot
  (`/attachment/image?token=…`) and returns images as viewable image content,
  other files as `{filename, contentType, size, base64}`. 5 MB cap. Halo's JSON
  API never returns file bytes, so `haloApiGet` on those paths now fails with a
  clear non-JSON error that points here. (#139)
- New `uploadAttachment` tool stores a file on a ticket via `POST /Attachment`,
  normalising bare base64 to the data URI Halo requires (bare base64 was
  silently discarded). (#139)
- `appendActionToTicket` gains `is_response`: sends `action_isresponse: true`
  so Halo stamps the ticket's response date and SLA state and adds its
  "Responded" action, as the web app does on a first reply. (#139)
- Tool errors are now JSON `{error, status, message, halo}` carrying Halo's own
  response body. A 403 from Halo is reported as a permission error instead of
  "Session expired"; a report that Halo accepts but cannot run is flagged as an
  error with its `load_error`. (#139)
- New `runReport` tool runs an existing Report Center report by id
  through `GET /Report/{id}?loadreport=true`, with a reporting-period preset
  (today … last_12_months, all_time) or a custom date range. It is a plain
  read, so agents without permission to write SQL can still pull data from
  reports others saved; `runSql` and `exploreSchema` now tell the agent to fall
  back to it on a permissions refusal. `getReport` no longer claims to
  validate a report (a plain GET never ran it) and returns the output columns,
  date-filter flag and saved period instead. (#140, renamed from
  `runSavedReport` in #142)
- `haloApiGet` / `haloApiRaw` trim UI-only payload by default (agent language
  packs, avatar bytes, access-control rows everywhere; field metadata, address
  book, nav layout, dashboards, templates on `/ClientCache`), listed under
  `_trimmed` and restorable with `include_all`. Measured on a real tenant:
  `/Agent/me` with details 13.2 MB → 24 KB, `/ClientCache` 5.4 MB → 580 KB
  (90 KB as schema). A Report Center permission refusal ("Please contact the
  administrator" or a 403 on `/Report`) now carries a `hint` pointing at
  `listReports` + `runReport`. (#141)
- Every tool now accepts `fields` (return only the named properties, dot paths,
  applied inside list envelopes) and `schema_only` (the result's shape with
  types instead of values and array sizes), and every successful JSON result
  is capped at 200 k characters with a narrowing note. Added once at the tool
  registration layer, so typed tools, analytics tools and the raw REST tools
  all behave the same. (#142)
- New `whoAmI` tool: the agent this connection acts as (id, name, email, team,
  admin flag) and their effective permission claims, with the claims this
  kit's tools depend on called out. Use it to explain a refusal. (#142)
- `runSql` and `exploreSchema` are retitled "Database (advanced)" with the
  report-writer permission stated in the title; `runReport` is listed first in
  the reports group. (#142)
- `exploreSchema` gains `action: "lookup"`: without `lookup_id` it lists the
  tenant's LOOKUP categories and the map of which table holds the label for
  each coded column (status, request type, client, site, contact, agent, team,
  SLA, category, charge rate, outcome); with `lookup_id` it returns that
  category's codes and labels. `runSql` and `exploreSchema` now instruct the
  agent to join those tables for labels instead of hard-coding `CASE WHEN`
  values, which differ per tenant, and to `CAST(... AS NVARCHAR(max))` computed
  string columns, since the report engine does not offer varchar columns as
  filters. (#143)

### Docs

- [Settings reference](docs/outlook-settings.md) for the Outlook add-in and
  this changelog. (#139)
- Documentation is served on the site: `/docs/` with the Outlook settings
  reference, an MCP server user guide and a tool reference generated from the
  server build, plus this changelog at `/changelog/`. Rendered from the repo
  Markdown on every production build; linked from the landing page header and
  footer, the setup pages and the add-in's Settings pane. (#145, #146)

## 2026-12-07

- Removed the classic Outlook known-issue banner from the landing page and the
  setup wizard; Microsoft's fix for the "Halo is unavailable" send prompt
  reached Current Channel. (#135)

## 2026-10-27

- Known-issue banner for classic Outlook (Microsoft-side bug in the on-send
  runtime) on the landing page and setup wizard. (#133)

## 2026-10-23

### Outlook add-in

- On-send handler for classic Outlook: auto-logging replies now works in the
  JavaScript-only runtime (no localStorage; state goes through roaming
  settings). Diagnostics from every runtime merge into the Settings pane.
- Domain → client matching is exact and unique; a substring fallback that once
  logged mail.com senders to a gmail.com client is gone.
- Create-on-send is a single write; no more double-logged initial note.
- Fixed the "callbackName is null" failure on Outlook on the web / new Outlook.
- Dependencies moved to current majors (Vite 8, zod 4, MCP SDK 1.32) with CI
  running typecheck, builds and `npm audit`; Dependabot opens weekly updates. (#124)

## 2026-10-01

- Compose-window cache, Teams tab, browser extension and MCP server promoted
  together with the Outlook v1 feature set. (#120)

## 2026-06 (MCP server)

- Tool-name prefixing per Halo instance, selectable OAuth scope, OAuth failure
  logging, token auto re-auth, stateless transport, session auto-recovery.
  (#65–#114)
- Analytics tools: MRR from actual recurring invoices, recurring-contract
  profitability, prepay refill/deduction split, schema-discovery tools, SQL
  exclusion standards, similarity backend and threshold fixes, seats and
  reactive-scope corrections, drill-down dimensions.
