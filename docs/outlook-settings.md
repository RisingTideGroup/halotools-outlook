# HaloPSA for Outlook — settings reference

Every setting in the add-in's task pane, what it does, where it lives and what it defaults to.
Open the pane from the **HaloPSA** button on a message, then choose **Settings** from the **…** menu in the pane header.

Settings are per user and per mailbox. They are stored in Outlook's roaming settings for the
mailbox (`Office.context.roamingSettings`), so they follow the user across Outlook on the web,
new Outlook and classic Outlook on any device. Nothing is stored on a server. **Save** at the
bottom of the Defaults section writes every Defaults value at once; the Diagnostics and MCP
sections apply immediately.

## Connection

Shown read-only at the top of Settings.

| Field | Meaning |
| --- | --- |
| HaloPSA URL | The tenant the add-in talks to, entered on first launch. |
| Client ID | The Halo Connect application the add-in signs in with. |

Change either with **Switch HaloPSA tenant** under Account (below). Both values come from the
setup wizard your admin ran; see the [README](../README.md#setup-on-the-halopsa-side-per-tenant).

## Defaults

| Setting | Options | Default | What it changes |
| --- | --- | --- | --- |
| Default ticket type for Create | Any ticket type your agent can create, or *No default* | No default | Pre-selects the ticket type in the Create-ticket form. The list comes from Halo's ticket types filtered to the ones agents may create; **Refresh reference data** reloads it. |
| Default action outcome for Append | `Email Received`, `Note`, `Internal Note`, or any outcome typed in | `Email Received` | The Halo action outcome stamped on actions logged from a received email. Must match an outcome name configured in your Halo tenant, or Halo rejects the action. Sent emails always log with the `Outgoing Email` outcome. |
| Include attachments by default when logging | on / off | on | Whether the *Include attachments* toggle in Append and Create starts checked. You can still change it per email. |
| Auto-import replies into Halo tickets on send | on / off | off | When on, sending a reply logs it to the matching open ticket without opening the pane. Exactly one open ticket for the recipient logs silently; several matches send the email without logging (open the pane to pick). Requires the on-send event the manifest declares. |
| Embed inline images when logging | on / off | on | Uploads images embedded in the email body (pasted screenshots, signature logos) to Halo and links them inline in the logged note. When off, embedded images are dropped from the note; file attachments are unaffected. The pane warns when an image could not be resolved. |
| Email header position | Below the message / Above the message | Below the message | Where the From / To / Cc / Subject / date block sits in the logged note. *Below* keeps the message text first in Halo's ticket and action previews. *Above* reads like an email client. Applies to Append, Create and auto-logged replies on send. |
| Use cached Halo data in compose windows | on / off | on | Compose windows start from a small cached slice of Halo data (your agent record, charge rates, intake mailboxes) that the pane refreshes every 6 hours. Off makes every compose window download Halo's full client cache (about 3 MB). Turn off only to rule the cache out while troubleshooting. |

Buttons in this section:

- **Reload Halo data now** drops every cached copy of Halo reference data and fetches it again, so a charge rate or mailbox added in Halo shows up immediately.
- **Save** writes the Defaults above and closes Settings.
- **Refresh reference data** reloads the ticket-type list without saving anything.

## AI assistants (MCP)

Shows the URL of the hosted Model Context Protocol server for your tenant, with **Copy URL**.
Paste it into the MCP server settings of Claude, ChatGPT, Cursor or any other MCP client;
sign-in goes through your own Halo login. Your Halo Connect app must list the server's
`/auth/callback` URL among its redirect URIs. See the [MCP server README](../apps/mcp/README.md).

## Diagnostics

| Control | What it does |
| --- | --- |
| Trace HaloPSA API requests | Records every request the add-in sends to Halo (path, status, record count, timing; never the token) in the diagnostic log. Off by default. Turn it on, reproduce the problem, then copy the report. Takes effect immediately. |
| Copy support report | Copies a text report to the clipboard for a support email: build and installed manifest version, Office host facts, tenant URL, agent id, whether tracing is on, the current email context and the last 80 log events (API trace entries included when tracing is on). No token or email body is included. |
| On-send handler last entered | Timestamp of the last time the on-send handler started. A dash after a send attempt means Outlook never ran the handler. In classic Outlook, reopen the pane after sending to refresh it. |
| Event list | The last 25 events written by every runtime (task pane, compose, on-send), newest first. **Refresh** re-reads them, **Copy** and **Download** export the full list, **Clear** empties it. |

## Account

- **Sign out** discards the Halo tokens for this mailbox. The tenant URL and Client ID stay.
- **Switch HaloPSA tenant** signs out and returns to the first-launch configuration screen.

The footer shows the manifest version the add-in was installed with. When the deployed add-in
is newer than the installed manifest, a banner asks the admin to re-upload the manifest from
the setup wizard.

## Where each value is stored

| Group | Storage key | Notes |
| --- | --- | --- |
| Connection | `halo.tenantConfig.v1` in roaming settings | Tenant URL, Client ID, callback mode. |
| Tokens | `halo.tokens.v1` in roaming settings | Access and refresh tokens; never leave the client. |
| Defaults, Email header position, Diagnostics flags | `halo.defaults.v1` in roaming settings | One object; the on-send handler reads it on every run. |
| Diagnostic events | `halo.diagLog.v1` in localStorage plus a bounded roaming-settings mirror (`halo.diagLogOnSend.v1`) | Classic Outlook's on-send runtime has no localStorage, so it writes the mirror. |

Roaming settings are capped at about 32 KB per mailbox; the add-in stays well under it.
