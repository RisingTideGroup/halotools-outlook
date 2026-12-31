# Project notes for Claude Code

Quick context for picking this up in a new session.

## What this is

A monorepo of HaloPSA tools for the iusehalo.com tools hub. All apps share `@iusehalo/halo-api` — a framework-agnostic HaloPSA client (OAuth2+PKCE, fetch wrapper, RFC Message-ID threading). Pure SPAs, multi-tenant, no backend.

Deployed at `https://tools.iusehalo.com/` on EasyPanel (single static nginx serving multiple surfaces).

## Repo layout

```
/
├── package.json            # npm workspace root
├── Dockerfile, nginx.conf  # production image: builds outlook + teams, serves landing+outlook+teams
├── landing/                # marketing landing page (plain HTML)
├── packages/
│   └── halo-api/           # @iusehalo/halo-api — framework-agnostic HaloPSA client
│       └── src/            # api.ts, auth.ts, config.ts, storage.ts, pkce.ts, types.ts
└── apps/
    ├── outlook/            # Outlook task-pane add-in (Vite + React + Fluent UI v9)
    ├── teams/              # Microsoft Teams personal tab + message extension
    ├── mcp/                # Model Context Protocol server exposing HaloPSA as tools
    └── browser-ext/        # Chromium MV3 browser extension
```

Inside each app, imports of HaloPSA client logic come from `@iusehalo/halo-api`. Each app keeps its own surface-specific glue (Office.js helpers in outlook, Teams SDK in teams, etc.).

## Architecture invariants

- **No backend.** All Halo calls go from the browser/host directly. CORS is configured per-tenant on the Halo Connect application. Don't introduce a backend without explicit ask.
- **Multi-tenant.** Halo URL + Client ID live in per-host storage (roamingSettings in Outlook, localStorage elsewhere). Nothing about a specific MSP is in the build artifact.
- **Tokens never leave the client.** Refresh tokens stay in the per-host storage adapter. Auth is `signIn()` in `packages/halo-api/src/auth.ts`. The package is surface-agnostic — each app passes a `DialogOpener` adapter (Outlook → `apps/outlook/src/lib/office-dialog.ts`; others plug in their own).
- **Storage is pluggable.** Each app installs a Storage adapter at bootstrap via `setStorage(...)`. Outlook uses `roamingSettingsStorage(Office.context.roamingSettings)` from `@iusehalo/halo-api`; dev/non-Office contexts use `localStorageStorage()`.
- **Read surface only (Outlook v1).** v1 is `mailRead` context. Compose support uses a separate `mailCompose` runtime declared in the manifest.

## Conventions

- Fluent UI v9 only in UI apps. Don't pull in Fluent v8, MUI, Chakra, etc.
- Fluent stays in app workspaces; never depend on it from `packages/halo-api`.
- All Halo API calls go through `packages/halo-api/src/api.ts::call`. Adds bearer auth, 401-retry-on-refresh, and network-failure messaging.
- Components avoid persistent state. Tenant + tokens live in the `@iusehalo/halo-api` config module; per-user preferences live in app-specific defaults files.
- HaloPSA SQL constraints (Report Center, Runbooks): no single-line comments, no trailing semicolons, one statement, no variables. Computed string columns (`case when … then 'x' end`, concatenations, `coalesce(col, 'None')`) must be `CAST(... AS NVARCHAR(max))`: SQL Server types the literal as varchar and Halo's report engine omits varchar columns from `filterable_columns` (verified 2026-12-08); nvarchar ones are filterable.

## Common dev commands

All scripts run from the repo root; they delegate to the appropriate workspace via `npm -w`.

```bash
npm install                  # installs every workspace in one go
npm run dev                  # vite dev server (apps/outlook) on port 3000
npm run typecheck            # tsc -b across packages + outlook + teams
npm run build                # halo-api → outlook + teams
npm run build:outlook        # just halo-api + outlook
npm run build:teams          # just halo-api + teams
npm run build:mcp            # halo-api + mcp
npm run build:browser-ext    # halo-api + browser-ext
npm run validate-manifest    # office-addin-manifest validate apps/outlook/public/manifest.json
```

Manifest validation needs network access to `developer.microsoft.com` for the schema fetch.

Local HTTPS for Outlook sideloading: run `npx office-addin-dev-certs install` once; the
outlook vite config picks the cert up from `~/.office-addin-dev-certs`. The package is
deliberately not a dependency (its mkcert → node-forge chain carries an unpatched advisory).

## Dependencies and CI

- `.github/workflows/ci.yml` runs typecheck, every build and `npm audit --audit-level=moderate`
  on push/PR and weekly. A moderate-or-higher advisory in the lockfile fails the build; an
  accepted risk must be documented in `SECURITY.md` and excluded there explicitly (none today).
- `.github/dependabot.yml` opens weekly update PRs (npm grouped minor/patch, GitHub Actions, Docker).
- Stay on the latest stable major of each dependency. Vite 8 (rolldown) + `@vitejs/plugin-react` 6,
  TypeScript 7, zod 4, `@modelcontextprotocol/sdk` 1.32+, `office-addin-manifest` 3. Vite 8 needs
  Node 20.19+ / 22.12+. TypeScript 7 loads no ambient `@types/*` on its own: a workspace that uses
  Node or other global types must list them in its tsconfig `types` (`apps/mcp` lists `node`).
- **Runtime = official nginx mainline image + the node binary.** The Dockerfile pins two exact
  tags on the same Alpine minor (`node:26.15.0-alpine3.24` for build stages and the binary,
  `nginx:1.31.11-alpine3.24-slim` for the runtime) and copies `/usr/local/bin/node` into the
  nginx image with `libatomic`/`libstdc++`/`libgcc` (the official node image's runtime set; the build's `node --version` step fails if a library is missing). Alpine's own `nginx` package is the stable branch, so
  mainline has to come from nginx's image; the node line is the current Active LTS (26 since
  October 2026; Node 20 went EOL 2026-04-30 and received none of the December 2026 fixes).
  Dependabot's docker ecosystem bumps the `FROM` lines; bump both together and keep the Alpine
  minor equal. CI runs Node 26. The runtime stage runs `apk upgrade` first because base images
  are rebuilt on their own release days and musl / openssl / zlib / busybox lag in between.
  `nginx.conf` is one `server {}` block installed as `/etc/nginx/conf.d/default.conf` (the
  official image's layout; Alpine's package used `http.d`).
- `overrides` in the root `package.json` pin transitive packages past an advisory when the direct
  dependency has not caught up (today: `css-select` 7 / `css-what` 8.1 under
  `@crxjs/vite-plugin`, build-time only). Remove an override once the dependency updates.

## Threading model (Outlook)

Email-to-ticket threading uses RFC 5322 headers — no Halo custom fields, no admin setup.

- Halo's built-in email intake natively stamps `internetmessageid` on every Action it creates from an incoming email.
- This plugin does the same: when it appends an email or creates a ticket from an email, it sends `internetmessageid`, `inreplyto`, and `references` (space-separated) on the Action / Ticket payload.
- Resolving "which ticket(s) does this email belong to": collect the current email's Message-ID plus its `In-Reply-To` and `References` ancestors, then query `/Actions?internetmessageid=<id>` for each and dedupe the resulting `ticket_id`s. See `findTicketsForEmail` in `packages/halo-api/src/api.ts`.
- The In-Reply-To and References headers aren't on `Office.context.mailbox.item` directly — they require `getAllInternetHeadersAsync()`, which is async and Mailbox 1.8+. `getCurrentEmailContext()` (in `apps/outlook/src/lib/office.ts`) falls back to `references: []` on older Outlook.
- Message-IDs are normalized to have angle brackets stripped everywhere.

## Gotchas

- **Halo API payload variations.** Halo's REST endpoints vary slightly between versions. Two places to watch:
  1. Inline attachments on `/Actions` and `/Tickets`: the field is `data_base64` but the value MUST be a data URI (`data:<mime>;base64,<payload>`). Bare base64 returns 200 with `_warning: "Unable to save attachment…"` and `attachments[].id === 0` — nothing stored. Verified 2026-10-01 against Halo SaaS (also works for `message/rfc822` .eml). `appendAction`/`createTicket` in `packages/halo-api` normalise this; don't bypass them.
  2. Action `outcome` strings are tenant-configurable (`"Email Received"` is the assumed default).
  3. An API-posted action never sets the ticket's response date on its own, even when its
     outcome is configured to count as a response; send `action_isresponse: true` and Halo
     stamps `FResponseDate`/SLA state and emits its "Responded" action (verified 2026-12-08).
  4. Halo's JSON API never returns file bytes: `GET /Attachment/{id}` answers `{link}` (signed
     CDN URL) and `/attachment/image?token=…` serves bytes. `getAttachmentContent` in
     `packages/halo-api` follows the link (tenant host / `*.haloservicedesk.com` only, 5 MB cap).
     `POST /Attachment` stores a file only with a data-URI `data_base64` (`uploadAttachment`).
  5. Report Center has two execution paths with different permissions. `POST /api/Report`
     with `_loadreportonly` runs ad hoc SQL (`runReportSql`, needs the agent's create-report
     permission). `GET /api/Report/{id}?loadreport=true` runs a SAVED report under the
     report's own access rules (`runReport` (halo-api: `runSavedReport`)); a plain GET without `loadreport` never
     executes (`report.loaded: false`). `reportingperiod` codes: 0 today, 1 yesterday,
     2 last week, 3 last month, 4 last quarter, 5 last 12 months, 6 all time, 7 custom
     (`reportingperiodstartdate`/`reportingperiodenddate`, full ISO, any other parameter
     name is ignored), 8 this week, 9 this month, 10 this quarter, 11 this year,
     12 tomorrow (verified 2026-12-08). `REPORTING_PERIODS` in `api.ts` is the map.
  6. Coded columns decode by JOIN, never by hard-coded `CASE WHEN`: the labels are per
     tenant. `CODE_LOOKUPS` in `packages/halo-api/src/api.ts` is the verified column → table
     map (FAULTS.Status → TSTATUS.tstatusdesc, RequestTypeNew → REQUESTTYPE.rtdesc, Areaint →
     AREA.aareadesc, Assignedtoint → UNAME.uname, TeamId → SECTIONDETAIL, Slaid → SLAHEAD,
     categoryid2..5 → CATEGORYDETAIL) and the generic `LOOKUP` table (`fid` = category =
     REST `lookupid`, `fcode`, `fvalue`, `finactive`; 17 charge rates, 21 ITIL types, 45
     canned-text groups). `exploreSchema(action:'lookup')` exposes both. Only Halo-fixed
     values (SLA states 'I'/'O', ITIL codes) may be hard-coded.
  Halo also reports partial failures on a 200 via `_warning` on the returned record — always surface it.
  If something breaks at runtime, try the alternates before assuming a deeper bug.
- **`call()` auth classification is client-aware.** 401 always clears tokens and throws
  `NotAuthenticatedError`. 403 (and 400 bodies with OAuth error markers) do so only for
  interactive clients that hold a refresh token; a stateless caller (the MCP server passes
  an access token per request) gets a `HaloApiError` with Halo's body, because there a 403
  is a Halo permission denial the agent must read, not an expired session. Non-JSON 2xx
  bodies throw `HaloApiError` naming the content type instead of a bare SyntaxError.
- **The MCP server logs only through `apps/mcp/src/log.ts`.** Never write to stderr directly:
  the logger applies `MCP_LOG_LEVEL` / `MCP_LOG_CODES` / `MCP_LOG_EVENTS` and strips
  credentials and email addresses. Never pass it a token, request body or query string.
  `npm run test:mcp` drives the built server against a fake Halo and fails if a token
  reaches the log.
- **MCP tool errors are structured.** `withToolErrorReporting` in `apps/mcp/src/tools/index.ts`
  wraps every tool callback and returns `{error, status, message, halo}` as the tool result
  (`isError: true`); tool files just throw. `runSql` flags `load_error` responses the same way.
  `HaloApiError.path` lets the wrapper add a `hint` for endpoint-specific refusals (today: the
  Report Center permission denial → use `runReport` (halo-api: `runSavedReport`)).
- **Every MCP tool takes `fields` / `schema_only`.** `withResponseShaping` in
  `apps/mcp/src/tools/index.ts` merges the two parameters into each tool's zod raw shape at
  registration, strips them before the tool's callback runs, and applies `shapeToolResult`
  (projection, schema, 200 k-char cap) to successful JSON text content. Tool files never
  implement these themselves; a tool that defines its own `fields` key wins. Proxy order is
  prefix → error reporting → shaping → real server.
- **Raw REST tool responses are additionally trimmed** (`apps/mcp/src/tools/shape.ts`). Halo's bootstrap
  endpoints are sized for its UI, not an agent: `/Agent/me?includedetails=true` is 13 MB
  (9 MB `languagepack`, 160 KB `access_control`, base64 `agentphotodata`) and `/ClientCache`
  is 5 MB (same agent record + `fieldinfos` 735 KB, `emailaddressbook`, `nav_layout`,
  `dashboards`, `templates`…). `HEAVY_KEYS` are stripped at any depth and `ENDPOINT_TRIMS`
  at the top level unless `include_all`; `fields` projects (dot paths, into list envelopes);
  `schema_only` returns types + array counts; `MAX_RESPONSE_CHARS` cuts the rest with a
  narrowing note. Add new endpoint trims there, not in tool files.
- **Companion docs ship with the change.** `docs/outlook-settings.md` documents every pane
  setting (purpose, location, options, default, storage); `CHANGELOG.md` records user-visible
  changes per dev → main promotion. Update both in the same PR as the code.
- **The on-send handler runs in TWO runtimes; classic Outlook's has no
  localStorage.** `apps/outlook/public/launchevent.js` is loaded as a plain
  script by classic Outlook on Windows into a JavaScript-only runtime (no
  `window`, no DOM/`DOMParser`, no `localStorage`/cookies, no imports, no
  relative fetch URLs; Microsoft: "Runtimes in Office Add-ins"); Outlook on
  the web / new Outlook load `launchevent.html` in a browser runtime. So:
  anything the task pane prepares for the handler (agent/control/mailbox
  snapshots) goes through the halo-api storage adapter = roamingSettings
  (`writeSnapshot` in `api.ts`; the handler reads it fresh every run), and the
  handler's diagnostics are persisted to a bounded roamingSettings mirror +
  `OfficeRuntime.storage` before `event.completed()` (`diagnostics.ts` merges
  them). Never add a `window.localStorage` read to the handler path. Keep the
  file ES2016-safe. Classic caches the script as `bundle.js` under
  `%LOCALAPPDATA%\Microsoft\Office\16.0\Wef\...\Javascript\` and refreshes it on
  Outlook restart; `/.well-known/microsoft-officeaddins-allowed.json` must list
  the script URL or cross-origin fetch is refused (nginx.conf emits it).
- **Domain → client is exact and unique, never "first search result".**
  Halo's `/Client?search=` and `/Users?search=` are contains-matches. The only
  accepted evidence that a domain belongs to a client is (1) every contact on
  that exact domain sharing one `client_id`, else (2) exactly one client record
  with that exact domain configured (`findClientByDomain` / `pickClientByDomain`
  in `api.ts`, mirrored in `launchevent.js`). Free-mail domains
  (`FREE_MAIL_DOMAINS`) are never evidence of a client; an exact contact match
  at such an address still is. No match → log nothing. A substring fallback
  once logged mail.com senders to a gmail.com client.
- **Create-on-send is ONE write.** `POST /api/Ticket` with the email fields
  creates the ticket AND its initial action; appending the same note again
  afterwards double-logs it. Timer/charge rate ride on the ticket payload.
- **Never complete the send event with a Halo write in flight.** The
  handler's 4 s safety covers only the lookup phase; once a POST starts the
  budget is 25 s and the event completes after the write (and marker clear)
  finishes. Ending the runtime mid-write is what produced half-logged tickets.
- **Inline images (`src="cid:…"`) must be resolved to bytes client-side; the
  Outlook REST callback-token path is dead.** Microsoft turned legacy callback
  tokens off across Microsoft 365, so `getCallbackTokenAsync` + Outlook REST
  v2.0 returns nothing on Outlook on the web / new Outlook. `resolveInlineCidImages`
  in `apps/outlook/src/lib/office.ts` gets bytes from (1) `item.attachments`
  entries with a `contentId` (classic), then (2) the message exported with
  `getAsFileAsync` (.eml, Mailbox 1.14) parsed by `lib/mime.ts` for Content-ID
  parts (verified against a real new-Outlook export), then (3) REST as a
  last resort. Both append AND create must run it; it returns counts so the
  pane can warn when an image stays unresolved, and it logs every stage under
  diagnostics source `inline-images`. Uploads go to `/api/attachment/image`
  and are traced.
- **Office.js loads from MS CDN**, not from npm. The `<script>` tag in `index.html` and `auth/callback.html` pulls it. `@types/office-js` provides the TS types.
- **Office Dialog API for OAuth.** `displayDialogAsync` requires HTTPS even for localhost dev, and the initial URL must be on the add-in's own origin. We wrap third-party authorize URLs in a same-origin `/outlook/auth/start.html` bounce page.
- **Dialog cross-domain redirects → `validDomains`.** Once the OAuth dialog opens, every redirect it follows must stay within domains listed in `validDomains`. If a tenant's Halo uses Azure AD / Google / Okta SSO, the authorize endpoint redirects through `login.microsoftonline.com` etc. — those need to be in `validDomains` or Outlook kills the dialog with the generic "this add-in could not be started" error. Template lists Microsoft + Google by default; admins on Okta / Auth0 / custom SAML need to either add their SSO domain to the manifest or sign in to Halo directly in a separate tab first so the authorize endpoint short-circuits without an SSO bounce.
- **Bundle splitting.** Dashboard is lazy-loaded so the initial config/auth flow stays under 100 KB gzipped. Don't import Dashboard statically from `App.tsx`.
- **roamingSettings has a ~32 KB total cap.** Tokens + tenant config + defaults fit comfortably, but don't dump large objects in there.
- **Manifest version bumps.** M365 admin rejects update uploads whose version isn't strictly greater than the deployed one. The setup wizard's `package.ts` bumps the patch on every regeneration when an existing version is known, or falls back to a timestamp-based version.

## Manifest version policy

The outlook manifest carries a 4-segment Office version `major.minor.patch.revision`:

- **`major.minor.patch`** — single source of truth at `apps/outlook/src/setup/version.ts` (`MANIFEST_VERSION`). Bump **manually** when manifest CONTENT changes in a way that requires admins to re-upload the .zip. Code-only changes (anything served from our origin) don't qualify.
- **`revision`** — auto-bumped by the setup wizard on every regeneration so each download is strictly greater than the prior one (required by M365 admin's update flow). Invisible to admins; ignored by the upgrade banner.

**Bump `MANIFEST_VERSION` when adding/changing:**
- permissions (`MailboxItem.*`, `Mailbox.*`, scopes)
- runtime declarations (new runtimes, new actions, new event handlers like `OnMessageSend`)
- runtime URLs (host/path — query params are stamped by the wizard so those don't count)
- icons (URL or size set)
- `requirements.capabilities` minVersion bumps
- ribbon/command surface changes that admins should see reflected in their tenant

**Don't bump for:**
- code logic in any .ts/.tsx/.js bundled into the SPA
- task-pane UI changes
- bug fixes inside `launchevent.js` / `commands.js`
- adding/removing components, helpers, dependencies

When bumping, update `MANIFEST_VERSION` only — the wizard handles the `.revision` reset on the next regeneration. The build emits `/outlook/latest.json` from this constant; the running SPA fetches it and compares against the `mv` URL query stamped by the wizard. Mismatch on `major.minor.patch` triggers a banner prompting the admin to re-upload.

## Things explicitly deferred (don't add without asking)

- Backend proxy / API gateway — pure SPA is the design.
- Server-side detection / classification layer — v2 work.
- Halo webhook handling — needs a backend.
- Time-tracking beyond per-action `time_taken` minutes — full timer / charge code logic is out of scope.
- Refactoring `apps/teams` / `apps/browser-ext` to depend on `@iusehalo/halo-api` — they currently carry their own Halo client copies. (`apps/mcp` already imports `@iusehalo/halo-api`; its per-request tenant/token comes from `apps/mcp/src/halo/context.ts` via AsyncLocalStorage.)

## Likely first tasks after handoff

1. Replace the placeholder developer info in `apps/outlook/public/manifest.json` (privacyUrl, termsOfUseUrl, etc.) once you have the real URLs.
2. Test against a real Halo tenant — settle the payload variations listed under Gotchas.
3. Set up the EasyPanel deployment for `tools.iusehalo.com`.
4. Register the Halo Connect app in the Rising Tide tenant and run the first end-to-end auth.
