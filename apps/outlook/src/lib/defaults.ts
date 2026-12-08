import { storage } from "@iusehalo/halo-api";

// Per-user, per-mailbox preferences. Roams with Outlook profile.
// Distinct from tenant config (haloUrl/clientId) because these are user-level choices.

const KEY = "halo.defaults.v1";

export type EnvelopePosition = "below" | "above";

export interface UserDefaults {
  /** Default ticket type ID to use on Create */
  defaultTicketTypeId?: number;
  /** Default outcome string for Append actions on INCOMING email; defaults to "Email Received" */
  defaultAppendOutcome?: string;
  /** Default outcome string for Append actions on OUTGOING email (sent items); defaults to "Outgoing Email" */
  defaultOutgoingOutcome?: string;
  /** Whether attachments toggle defaults to on */
  includeAttachmentsByDefault?: boolean;
  /** Auto-stage replies to Halo tickets based on recipient lookup */
  autoLogRepliesToTickets?: boolean;
  /** Upload + inline-render images embedded in the email when logging.
   *  Treated as on when undefined. */
  includeInlineImages?: boolean;
  /** Where the email envelope block (direction/date, From, To, Cc, Subject)
   *  goes in the logged note: "below" the message (default — Halo's list
   *  previews keep showing the message text first) or "above" it. Read by the
   *  pane and by the on-send handler (launchevent.js) via roamingSettings. */
  envelopePosition?: EnvelopePosition;
  /** Diagnostics flag: record every HaloPSA API request (path, status, count,
   *  timing — never the token) in the diagnostic log. Off by default. */
  apiTrace?: boolean;
  /** Compose windows boot from a compact ClientCache slice the task pane
   *  persists (agent, charge rates, intake mailboxes) instead of downloading
   *  the full ~3 MB /ClientCache every time. Treated as on when undefined;
   *  turn off to rule the cache out when troubleshooting. */
  composeCacheEnabled?: boolean;
}

export function getDefaults(): UserDefaults {
  return storage().get<UserDefaults>(KEY) ?? {};
}

export async function setDefaults(d: UserDefaults): Promise<void> {
  await storage().set(KEY, d);
}

export async function clearDefaults(): Promise<void> {
  await storage().remove(KEY);
}
