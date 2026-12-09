import { useEffect, useState } from "react";
import {
  Button,
  makeStyles,
  tokens,
  Text,
  Field,
  Input,
  Combobox,
  Option,
  Switch,
  Radio,
  RadioGroup,
  Divider,
  Spinner,
} from "@fluentui/react-components";
import { ArrowLeft24Regular } from "@fluentui/react-icons";
import { getConfig } from "@iusehalo/halo-api";
import { getDefaults, setDefaults, type EnvelopePosition } from "../lib/defaults";
import { buildDiagnosticsReport } from "../lib/diagnostics";
import {
  listTicketTypes,
  ticketTypesForAgentCreate,
  clearReferenceCache,
  clearComposeCache,
  getClientCache,
} from "@iusehalo/halo-api";
import type { HaloTicketType } from "@iusehalo/halo-api";
import { MANIFEST_VERSION } from "../setup/version";
import {
  getEvents,
  getEventsAsync,
  getOnSendLastEntered,
  clearEvents,
  downloadEvents,
  type LogEntry,
} from "../lib/diagnostics";
import { buildMcpUrl, MCP_HOST } from "../lib/mcp-url";

const useStyles = makeStyles({
  root: {
    display: "flex",
    flexDirection: "column",
    height: "100%",
    overflowY: "auto",
  },
  header: {
    display: "flex",
    alignItems: "center",
    gap: "8px",
    padding: "8px 12px",
    borderBottom: `1px solid ${tokens.colorNeutralStroke2}`,
  },
  title: {
    fontWeight: tokens.fontWeightSemibold,
    fontSize: tokens.fontSizeBase300,
  },
  body: {
    display: "flex",
    flexDirection: "column",
    gap: "16px",
    padding: "16px",
    flex: 1,
  },
  sectionLabel: {
    fontSize: tokens.fontSizeBase200,
    fontWeight: tokens.fontWeightSemibold,
    color: tokens.colorNeutralForeground2,
    textTransform: "uppercase",
    letterSpacing: "0.04em",
  },
  meta: {
    fontSize: tokens.fontSizeBase200,
    color: tokens.colorNeutralForeground3,
  },
  dangerSection: {
    display: "flex",
    flexDirection: "column",
    gap: "8px",
  },
  diagButtons: {
    display: "flex",
    flexWrap: "wrap",
    gap: "6px",
    marginTop: "8px",
  },
  diagList: {
    display: "flex",
    flexDirection: "column",
    gap: "4px",
    maxHeight: "220px",
    overflowY: "auto",
    border: `1px solid ${tokens.colorNeutralStroke2}`,
    borderRadius: tokens.borderRadiusMedium,
    padding: "8px",
    backgroundColor: tokens.colorNeutralBackground2,
    fontFamily: "Consolas, ui-monospace, monospace",
    fontSize: "11px",
  },
  diagRow: {
    display: "grid",
    gridTemplateColumns: "auto auto 1fr",
    gap: "6px",
    alignItems: "baseline",
  },
  diagRowError: {
    color: tokens.colorPaletteRedForeground1,
  },
  diagRowWarn: {
    color: tokens.colorPaletteDarkOrangeForeground1,
  },
});

interface Props {
  onClose: () => void;
  onSignOut: () => void;
  onReconfigure: () => void;
}

export function SettingsScreen({ onClose, onSignOut, onReconfigure }: Props) {
  const styles = useStyles();
  const cfg = getConfig();
  const initialDefaults = getDefaults();
  const [ticketTypes, setTicketTypes] = useState<HaloTicketType[]>([]);
  const [defaultTypeId, setDefaultTypeId] = useState<number | undefined>(
    initialDefaults.defaultTicketTypeId,
  );
  const [defaultOutcome, setDefaultOutcome] = useState<string>(
    initialDefaults.defaultAppendOutcome ?? "Email Received",
  );
  const [includeAttach, setIncludeAttach] = useState<boolean>(
    initialDefaults.includeAttachmentsByDefault ?? true,
  );
  const [autoLogReplies, setAutoLogReplies] = useState<boolean>(
    initialDefaults.autoLogRepliesToTickets ?? false,
  );
  const [includeInlineImages, setIncludeInlineImages] = useState<boolean>(
    initialDefaults.includeInlineImages ?? true,
  );
  const [envelopePosition, setEnvelopePosition] = useState<EnvelopePosition>(
    initialDefaults.envelopePosition ?? "below",
  );
  const [apiTrace, setApiTrace] = useState<boolean>(initialDefaults.apiTrace ?? false);
  const [composeCache, setComposeCache] = useState<boolean>(initialDefaults.composeCacheEnabled !== false);
  const [reloadStatus, setReloadStatus] = useState<string | undefined>();
  const [reportCopyStatus, setReportCopyStatus] = useState<string | undefined>();
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(true);
  const [events, setEvents] = useState<LogEntry[]>(() => getEvents());
  const [onSendEntered, setOnSendEntered] = useState<string | undefined>();
  const [copyStatus, setCopyStatus] = useState<string | undefined>();
  const [mcpCopyStatus, setMcpCopyStatus] = useState<string | undefined>();
  const mcpUrl =
    cfg?.haloBaseUrl && cfg?.clientId
      ? buildMcpUrl(cfg.haloBaseUrl, cfg.clientId)
      : undefined;

  useEffect(() => {
    listTicketTypes()
      .then((all) => setTicketTypes(ticketTypesForAgentCreate(all)))
      .catch(() => {
        /* non-fatal — picker just stays empty */
      })
      .finally(() => setLoading(false));
  }, []);

  // Poll the diagnostic log every second so entries written by other runtimes
  // (notably the launch-event handler firing on Send) appear live without the
  // user having to click Refresh. Cheap — read is a JSON.parse off a small
  // localStorage key.
  // The async read also merges OfficeRuntime.storage (classic Outlook's
  // on-send runtime, when the host lets the pane read it) and the on-send
  // entry marker from every store.
  useEffect(() => {
    let cancelled = false;
    const tick = async () => {
      const [next, entered] = await Promise.all([getEventsAsync(), getOnSendLastEntered()]);
      if (cancelled) return;
      setOnSendEntered(entered);
      setEvents((prev) =>
        prev.length === next.length && prev[prev.length - 1]?.ts === next[next.length - 1]?.ts
          ? prev
          : next,
      );
    };
    void tick();
    const handle = window.setInterval(() => void tick(), 1000);
    return () => {
      cancelled = true;
      window.clearInterval(handle);
    };
  }, []);

  const refreshEvents = () => {
    void getEventsAsync().then(setEvents);
    void getOnSendLastEntered().then(setOnSendEntered);
  };
  const handleCopyEvents = async () => {
    try {
      await navigator.clipboard.writeText(JSON.stringify(events, null, 2));
      setCopyStatus("Copied to clipboard");
    } catch {
      setCopyStatus("Copy failed — use Download instead");
    }
    setTimeout(() => setCopyStatus(undefined), 2500);
  };
  const handleClearEvents = () => {
    clearEvents();
    setEvents([]);
  };
  // The trace flag persists immediately (not on Save) so a user can flip it,
  // reproduce the problem, and copy the report without leaving this screen.
  const handleToggleApiTrace = async (checked: boolean) => {
    setApiTrace(checked);
    try {
      await setDefaults({ ...getDefaults(), apiTrace: checked });
    } catch {
      /* non-fatal — the in-memory flag still applies for this session */
    }
  };
  const handleCopyReport = async () => {
    try {
      await navigator.clipboard.writeText(buildDiagnosticsReport(events));
      setReportCopyStatus("Report copied — paste it into your support message");
    } catch {
      setReportCopyStatus("Copy failed — use Download below instead");
    }
    setTimeout(() => setReportCopyStatus(undefined), 3000);
  };
  const handleCopyMcpUrl = async () => {
    if (!mcpUrl) return;
    try {
      await navigator.clipboard.writeText(mcpUrl);
      setMcpCopyStatus("Copied");
    } catch {
      setMcpCopyStatus("Copy failed — select and copy manually");
    }
    setTimeout(() => setMcpCopyStatus(undefined), 2500);
  };

  // Drop every cached copy of Halo reference data (ClientCache + its compact
  // compose slice + ticket types etc.) and fetch fresh, so a charge rate or
  // intake mailbox added in Halo shows up without waiting for the TTL.
  const handleReloadHaloData = async () => {
    setReloadStatus("Reloading…");
    try {
      clearComposeCache();
      clearReferenceCache();
      await getClientCache(true);
      setReloadStatus("Halo data reloaded");
    } catch (e) {
      setReloadStatus(`Reload failed: ${(e as Error).message}`);
    }
    setTimeout(() => setReloadStatus(undefined), 3000);
  };

  const save = async () => {
    setSaving(true);
    try {
      await setDefaults({
        defaultTicketTypeId: defaultTypeId,
        defaultAppendOutcome: defaultOutcome,
        includeAttachmentsByDefault: includeAttach,
        autoLogRepliesToTickets: autoLogReplies,
        includeInlineImages,
        envelopePosition,
        apiTrace,
        composeCacheEnabled: composeCache,
      });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className={styles.root}>
      <div className={styles.header}>
        <Button
          appearance="subtle"
          size="small"
          icon={<ArrowLeft24Regular />}
          onClick={onClose}
          aria-label="Back"
        />
        <Text className={styles.title}>Settings</Text>
      </div>

      <div className={styles.body}>
        <div>
          <Text className={styles.sectionLabel}>Connection</Text>
          <Text block className={styles.meta}>
            {cfg?.haloBaseUrl}
          </Text>
          <Text block className={styles.meta}>
            Client ID: {cfg?.clientId}
          </Text>
        </div>

        <Divider />

        <Text className={styles.sectionLabel}>Defaults</Text>

        <Field label="Default ticket type for Create">
          {loading ? (
            <Spinner size="extra-tiny" />
          ) : (
            <Combobox
              placeholder="No default"
              value={ticketTypes.find((t) => t.id === defaultTypeId)?.name ?? ""}
              onOptionSelect={(_, d) =>
                setDefaultTypeId(d.optionValue ? Number(d.optionValue) : undefined)
              }
            >
              <Option value="" text="No default">
                — No default —
              </Option>
              {ticketTypes.map((t) => (
                <Option key={t.id} value={String(t.id)} text={t.name}>
                  {t.name}
                </Option>
              ))}
            </Combobox>
          )}
        </Field>

        <Field
          label="Default action outcome for Append"
          hint="The HaloPSA Action outcome name applied when appending. Must exist in your Halo config."
        >
          <Combobox
            value={defaultOutcome}
            placeholder="Email Received"
            onOptionSelect={(_, d) => setDefaultOutcome(d.optionText ?? "Email Received")}
            freeform
          >
            <Option value="Email Received">Email Received</Option>
            <Option value="Note">Note</Option>
            <Option value="Internal Note">Internal Note</Option>
          </Combobox>
        </Field>

        <Switch
          checked={includeAttach}
          onChange={(_, d) => setIncludeAttach(d.checked)}
          label="Include attachments by default when logging"
        />

        <Switch
          checked={autoLogReplies}
          onChange={(_, d) => setAutoLogReplies(d.checked)}
          label="Auto-import replies into Halo tickets on send"
        />
        <Text className={styles.meta}>
          When enabled, Halo automatically logs your reply to the matching open ticket on
          send — no need to open the compose pane. If exactly one open ticket is found for
          the recipient it is logged silently; if multiple are found the email sends without
          logging (open the Halo pane to pick manually).
        </Text>

        <Switch
          checked={includeInlineImages}
          onChange={(_, d) => setIncludeInlineImages(d.checked)}
          label="Embed inline images when logging"
        />
        <Text className={styles.meta}>
          Uploads images embedded in the email body (signatures, pasted screenshots) to
          Halo and links them inline on the logged action. When off, embedded images are
          omitted from the logged note.
        </Text>

        <Field label="Email header position">
          <RadioGroup
            value={envelopePosition}
            onChange={(_, d) => setEnvelopePosition(d.value as EnvelopePosition)}
          >
            <Radio value="below" label="Below the message" />
            <Radio value="above" label="Above the message" />
          </RadioGroup>
        </Field>
        <Text className={styles.meta}>
          Where the From / To / Subject block goes in the logged note. Below keeps the
          message text first in Halo's ticket and action previews; above reads like an
          email client. Applies to appends, created tickets and log-on-send.
        </Text>

        <Switch
          checked={composeCache}
          onChange={(_, d) => setComposeCache(d.checked)}
          label="Use cached Halo data in compose windows"
        />
        <Text className={styles.meta}>
          Compose windows start from a small cached copy of your Halo data (your agent
          record, charge rates, intake mailboxes) saved by this pane, refreshed every 6
          hours. When off, every compose window downloads the full Halo cache (~3 MB).
          Turn off only to rule the cache out when troubleshooting.
        </Text>
        <div className={styles.diagButtons}>
          <Button appearance="secondary" size="small" onClick={() => void handleReloadHaloData()}>
            Reload Halo data now
          </Button>
          {reloadStatus && <Text className={styles.meta}>{reloadStatus}</Text>}
        </div>

        <Divider />

        <Button
          appearance="primary"
          onClick={save}
          disabled={saving}
          icon={saving ? <Spinner size="tiny" /> : undefined}
        >
          {saving ? "Saving…" : "Save"}
        </Button>

        <Button
          appearance="subtle"
          onClick={() => {
            clearReferenceCache();
            listTicketTypes(true)
              .then((all) => setTicketTypes(ticketTypesForAgentCreate(all)))
              .catch(() => {});
          }}
        >
          Refresh reference data
        </Button>

        <Divider />

        <div>
          <Text className={styles.sectionLabel}>AI assistants (MCP)</Text>
          <Text block className={styles.meta}>
            Expose your HaloPSA to Claude, ChatGPT, Cursor and any other Model
            Context Protocol client. Paste this URL into the MCP server settings
            of the assistant — sign-in goes through your Halo login. Requires{" "}
            <strong>{MCP_HOST}/auth/callback</strong> on your
            Halo Connect app's redirect URIs.
          </Text>
          {mcpUrl ? (
            <>
              <Field label="MCP server URL" style={{ marginTop: 8 }}>
                <Input value={mcpUrl} readOnly onFocus={(e) => e.currentTarget.select()} />
              </Field>
              <div className={styles.diagButtons}>
                <Button appearance="primary" size="small" onClick={handleCopyMcpUrl}>
                  Copy URL
                </Button>
                {mcpCopyStatus && (
                  <Text className={styles.meta}>{mcpCopyStatus}</Text>
                )}
              </div>
            </>
          ) : (
            <Text block className={styles.meta}>
              Configure your Halo connection first to generate your MCP URL.
            </Text>
          )}
        </div>

        <Divider />

        <div>
          <Text className={styles.sectionLabel}>Diagnostics</Text>
          <Text block className={styles.meta}>
            Recent events written by every runtime (task pane, compose, on-send).
            Useful when something fails in a runtime whose console isn't reachable
            from devtools. {events.length} entries captured.
          </Text>
          <Switch
            checked={apiTrace}
            onChange={(_, d) => void handleToggleApiTrace(d.checked)}
            label="Trace HaloPSA API requests"
          />
          <Text block className={styles.meta}>
            Records every request the add-in sends to HaloPSA (path, status, record count,
            timing — never your token). Turn on, reproduce the problem, then copy the report.
          </Text>
          <div className={styles.diagButtons}>
            <Button appearance="primary" size="small" onClick={handleCopyReport}>
              Copy support report
            </Button>
          </div>
          {reportCopyStatus && (
            <Text block className={styles.meta}>
              {reportCopyStatus}
            </Text>
          )}
          {/* Raw on-send entry tracer. Written by launchevent.js as the FIRST
              statement of the handler (localStorage in browser runtimes; the
              roamingSettings / OfficeRuntime.storage mirror in classic Outlook,
              persisted when the run ends). If this shows a timestamp but the
              log has no "handler entered" entry, the logging path is broken in
              the on-send runtime. If it shows "—" after a send attempt, the
              handler genuinely never ran — the problem is Outlook's dispatch
              or script download, not our code. In classic Outlook, reopen this
              pane after sending: roamingSettings is loaded once per pane. */}
          <Text block className={styles.meta} style={{ marginTop: 4 }}>
            On-send handler last entered:{" "}
            <code>{onSendEntered ? new Date(onSendEntered).toLocaleString() : "—"}</code>
          </Text>
          {events.length > 0 && (
            <div className={styles.diagList}>
              {events.slice(-25).reverse().map((e, i) => (
                <div
                  key={`${e.ts}-${i}`}
                  className={`${styles.diagRow} ${
                    e.level === "error"
                      ? styles.diagRowError
                      : e.level === "warn"
                        ? styles.diagRowWarn
                        : ""
                  }`}
                  title={e.data ? JSON.stringify(e.data) : e.ts}
                >
                  <span>{new Date(e.ts).toLocaleTimeString()}</span>
                  <span>[{e.source}]</span>
                  <span style={{ wordBreak: "break-word" }}>{e.message}</span>
                </div>
              ))}
            </div>
          )}
          <div className={styles.diagButtons}>
            <Button appearance="subtle" size="small" onClick={refreshEvents}>
              Refresh
            </Button>
            <Button
              appearance="subtle"
              size="small"
              onClick={handleCopyEvents}
              disabled={events.length === 0}
            >
              Copy
            </Button>
            <Button
              appearance="subtle"
              size="small"
              onClick={() => downloadEvents(events)}
              disabled={events.length === 0}
            >
              Download
            </Button>
            <Button
              appearance="subtle"
              size="small"
              onClick={handleClearEvents}
              disabled={events.length === 0}
            >
              Clear
            </Button>
          </div>
          {copyStatus && (
            <Text block className={styles.meta}>
              {copyStatus}
            </Text>
          )}
        </div>

        <Divider />

        <div className={styles.dangerSection}>
          <Text className={styles.sectionLabel}>Account</Text>
          <Button appearance="secondary" onClick={onSignOut}>
            Sign out
          </Button>
          <Button appearance="secondary" onClick={onReconfigure}>
            Switch HaloPSA tenant
          </Button>
        </div>

        <Divider />

        <Text block className={styles.meta}>
          HaloPSA for Outlook · manifest v{MANIFEST_VERSION}
          {(() => {
            try {
              const mv = new URLSearchParams(window.location.search).get("mv");
              return mv && mv.split(".").slice(0, 3).join(".") !== MANIFEST_VERSION
                ? ` (installed: ${mv})`
                : null;
            } catch {
              return null;
            }
          })()}
          {" · " + window.location.host}
          {" · "}
          <a href="/docs/outlook-settings/" target="_blank" rel="noopener noreferrer">
            Settings guide
          </a>
          {" · "}
          <a href="/changelog/" target="_blank" rel="noopener noreferrer">
            What's new
          </a>
        </Text>
      </div>
    </div>
  );
}
