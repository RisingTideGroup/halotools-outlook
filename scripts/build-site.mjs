#!/usr/bin/env node
// Renders the served documentation for tools.iusehalo.com from the Markdown
// that lives in the repo, so the site and GitHub share one source:
//
//   CHANGELOG.md            → landing/changelog/index.html        (/changelog/)
//   docs/outlook-settings.md → landing/docs/outlook-settings/     (/docs/outlook-settings/)
//   docs/mcp-server.md       → landing/docs/mcp-server/           (/docs/mcp-server/)
//   (generated)              → landing/docs/mcp-tools/            (/docs/mcp-tools/)
//   (generated)              → landing/docs/index.html            (/docs/)
//
// Links between these files are rewritten to the site routes; links to
// anything else in the repo go to GitHub. The MCP tool reference is read from
// the built server (apps/mcp/dist) over an in-memory MCP connection, so it
// always matches what clients see. No dependencies beyond the repo's own.
// Output directories are git-ignored; `npm run build:site` regenerates them.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const REPO = "https://github.com/RisingTideGroup/halotools-outlook";
const OUT = path.join(root, "landing");

/** Source file → site route. Everything else under the repo links to GitHub. */
const ROUTES = {
  "CHANGELOG.md": "/changelog/",
  "docs/outlook-settings.md": "/docs/outlook-settings/",
  "docs/mcp-server.md": "/docs/mcp-server/",
  "docs/mcp-tools.md": "/docs/mcp-tools/", // generated, no source file
};

const NAV = [
  ["/", "Home"],
  ["/outlook/setup/", "Outlook setup"],
  ["/mcp-setup/", "MCP setup"],
  ["/docs/", "Docs"],
  ["/changelog/", "What's new"],
];

const DOCS = [
  { route: "/docs/outlook-settings/", title: "Outlook add-in: settings reference", blurb: "Every control in the add-in's Settings pane — what it does, its options, default and where the value is stored." },
  { route: "/docs/mcp-server/", title: "MCP server: user guide", blurb: "What an AI assistant can do once connected, how permissions apply, how answers stay small, what happens on a refusal." },
  { route: "/docs/mcp-tools/", title: "MCP server: tool reference", blurb: "Every tool the server exposes, with its parameters, generated from the server build." },
  { route: "/changelog/", title: "What's new", blurb: "Release notes for the add-in and the MCP server, newest first." },
];

// ---------------------------------------------------------------- Markdown

function escapeHtml(s) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** Anchor id from heading text. Callers pass the raw Markdown heading, never
 *  HTML; everything but letters and digits collapses to "-", so no markup can
 *  survive into an id attribute. */
function slug(s) {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
}

/** Rewrite a Markdown link target relative to the source file. */
function resolveHref(href, sourceFile) {
  if (/^(https?:|mailto:|#)/i.test(href)) return href;
  if (href.startsWith("/")) return href; // already a site route
  const [file, hash] = href.split("#");
  const rel = path.posix.normalize(path.posix.join(path.posix.dirname(sourceFile), file));
  const route = ROUTES[rel];
  if (route) return hash ? `${route}#${hash}` : route;
  return `${REPO}/blob/main/${rel}${hash ? `#${hash}` : ""}`;
}

function inline(text, sourceFile) {
  const codes = [];
  let s = escapeHtml(text).replace(/`([^`]+)`/g, (_, c) => {
    codes.push(`<code>${c}</code>`);
    return `\u0000${codes.length - 1}\u0000`;
  });
  s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, label, href) => {
    const target = resolveHref(href, sourceFile);
    const ext = /^https?:/i.test(target) ? ' target="_blank" rel="noopener noreferrer"' : "";
    return `<a href="${target}"${ext}>${label}</a>`;
  });
  s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  s = s.replace(/(^|[\s(])\*([^*\n]+)\*(?=[\s).,;:]|$)/g, "$1<em>$2</em>");
  s = s.replace(/(^|[\s(])#(\d{2,6})\b/g, `$1<a href="${REPO}/pull/$2" target="_blank" rel="noopener noreferrer">#$2</a>`);
  return s.replace(/\u0000(\d+)\u0000/g, (_, i) => codes[Number(i)]);
}

/** Markdown subset → { title, html, toc }. */
function render(md, sourceFile) {
  const lines = md.replace(/\r\n/g, "\n").split("\n");
  const out = [];
  const toc = [];
  let title = "";
  let para = [];
  let introText = ""; // first paragraph as plain text, for <meta name="description">
  let list = null; // { ordered, items: [{ text: [], children: [] }] }
  let table = null; // { header: [], rows: [] }
  let code = null; // { lang, lines }
  let i = 0;

  const flushPara = () => {
    if (para.length) {
      const raw = para.join(" ");
      if (!introText) {
        // Plain text straight from the Markdown source (links → label,
        // emphasis and code markers dropped); never derived from HTML.
        introText = raw.replace(/\[([^\]]+)\]\([^)]*\)/g, "$1").replace(/[`*]/g, "");
      }
      out.push(`<p>${inline(raw, sourceFile)}</p>`);
    }
    para = [];
  };
  const renderList = (l) =>
    `<${l.ordered ? "ol" : "ul"}>${l.items
      .map((it) => `<li>${inline(it.text.join(" "), sourceFile)}${it.children.length ? `<ul>${it.children.map((c) => `<li>${inline(c, sourceFile)}</li>`).join("")}</ul>` : ""}</li>`)
      .join("")}</${l.ordered ? "ol" : "ul"}>`;
  const flushList = () => {
    if (list) out.push(renderList(list));
    list = null;
  };
  const flushTable = () => {
    if (table) {
      const th = table.header.map((c) => `<th>${inline(c, sourceFile)}</th>`).join("");
      const rows = table.rows.map((r) => `<tr>${r.map((c) => `<td>${inline(c, sourceFile)}</td>`).join("")}</tr>`).join("");
      out.push(`<div class="table-wrap"><table><thead><tr>${th}</tr></thead><tbody>${rows}</tbody></table></div>`);
    }
    table = null;
  };
  const flushAll = () => {
    flushPara();
    flushList();
    flushTable();
  };
  const cells = (line) =>
    line
      .trim()
      .replace(/^\|/, "")
      .replace(/\|$/, "")
      .split("|")
      .map((c) => c.trim());

  for (; i < lines.length; i++) {
    const line = lines[i].replace(/\s+$/, "");
    let m;

    if (code) {
      if (/^```/.test(line)) {
        out.push(`<pre><code${code.lang ? ` class="lang-${code.lang}"` : ""}>${escapeHtml(code.lines.join("\n"))}</code></pre>`);
        code = null;
      } else code.lines.push(line);
      continue;
    }
    if ((m = /^```(\w*)/.exec(line))) {
      flushAll();
      code = { lang: m[1], lines: [] };
      continue;
    }
    if ((m = /^(#{1,4}) (.+)$/.exec(line))) {
      flushAll();
      const level = m[1].length;
      const text = inline(m[2], sourceFile);
      if (level === 1 && !title) {
        title = m[2];
        continue; // the page template prints the title
      }
      const id = slug(m[2]);
      if (level === 2) toc.push({ id, text });
      out.push(`<h${level} id="${id}">${text}</h${level}>`);
      continue;
    }
    if (/^\|/.test(line)) {
      flushPara();
      flushList();
      if (/^\|?\s*:?-{3,}/.test(line)) continue; // separator row
      if (!table) table = { header: cells(line), rows: [] };
      else table.rows.push(cells(line));
      continue;
    }
    if (table) flushTable();
    if (/^(-{3,}|\*{3,})$/.test(line)) {
      flushAll();
      out.push("<hr />");
      continue;
    }
    if ((m = /^> ?(.*)$/.exec(line))) {
      flushAll();
      out.push(`<blockquote><p>${inline(m[1], sourceFile)}</p></blockquote>`);
      continue;
    }
    if ((m = /^([-*]|\d+\.) (.+)$/.exec(line))) {
      flushPara();
      flushTable();
      const ordered = /\d/.test(m[1]);
      if (!list || list.ordered !== ordered) {
        flushList();
        list = { ordered, items: [] };
      }
      list.items.push({ text: [m[2]], children: [] });
      continue;
    }
    if (list && (m = /^\s{2,}[-*] (.+)$/.exec(line))) {
      list.items[list.items.length - 1].children.push(m[1]);
      continue;
    }
    if (list && /^\s{2,}\S/.test(line)) {
      const last = list.items[list.items.length - 1];
      if (last.children.length) last.children[last.children.length - 1] += ` ${line.trim()}`;
      else last.text.push(line.trim());
      continue;
    }
    if (line === "") {
      flushAll();
      continue;
    }
    para.push(line);
  }
  if (code) out.push(`<pre><code>${escapeHtml(code.lines.join("\n"))}</code></pre>`);
  flushAll();
  return { title, html: out.join("\n"), toc, introText };
}

// ---------------------------------------------------------------- Layout

const CSS = `
:root { --brand:#002d5b; --brand-dark:#051830; --brand-soft:#e5f7fc; --ink:#1c1c1e; --ink-2:#45494e; --ink-3:#6c7079; --line:#e6e6e8; --bg:#fafafa; --bg-2:#f1f1f4; }
*{box-sizing:border-box} html,body{margin:0;padding:0}
body{font-family:"Segoe UI",system-ui,-apple-system,BlinkMacSystemFont,Roboto,"Helvetica Neue",Arial,sans-serif;color:var(--ink);background:linear-gradient(180deg,var(--bg) 0%,var(--bg-2) 100%);min-height:100vh;line-height:1.55}
a{color:var(--brand);text-decoration:none} a:hover{text-decoration:underline}
header{max-width:1080px;margin:0 auto;padding:28px 24px 12px;display:flex;align-items:center;gap:12px;flex-wrap:wrap}
header img{width:36px;height:36px;border-radius:50%} header .wordmark{font-size:18px;font-weight:700}
header nav{margin-left:auto;display:flex;gap:4px;flex-wrap:wrap}
header nav a{padding:6px 10px;border-radius:8px;font-size:14px;color:var(--ink-2)} header nav a:hover{background:#fff;text-decoration:none}
header nav a.current{background:var(--brand-soft);color:var(--brand);font-weight:600}
.layout{max-width:1080px;margin:16px auto 0;padding:0 24px;display:grid;grid-template-columns:220px minmax(0,1fr);gap:40px}
.layout.single{grid-template-columns:minmax(0,1fr)}
aside{font-size:14px} aside .group{font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.08em;color:var(--ink-3);margin:8px 0 6px}
aside a{display:block;padding:5px 8px;border-radius:6px;color:var(--ink-2)} aside a:hover{background:#fff;text-decoration:none} aside a.current{background:var(--brand-soft);color:var(--brand);font-weight:600}
aside .toc{margin-top:18px;padding-top:12px;border-top:1px solid var(--line)} aside .toc a{font-size:13px;color:var(--ink-3)}
main h1{font-size:34px;line-height:1.1;margin:8px 0 10px;letter-spacing:-.01em}
main .intro{color:var(--ink-2);margin:0 0 28px;max-width:680px}
main h2{font-size:20px;margin:36px 0 10px;padding-top:18px;border-top:1px solid var(--line)}
main h3{font-size:16px;margin:22px 0 8px} main h4{font-size:15px;margin:16px 0 6px}
main p{color:var(--ink-2);margin:0 0 12px} main li{color:var(--ink-2);margin:0 0 8px} main ul,main ol{margin:0 0 12px;padding-left:22px} main li ul{margin:6px 0 0}
main strong{color:var(--ink)}
code{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:.92em;background:#fff;border:1px solid var(--line);border-radius:5px;padding:1px 5px}
pre{background:#fff;border:1px solid var(--line);border-radius:10px;padding:14px 16px;overflow:auto;font-size:13px;line-height:1.5;margin:0 0 14px} pre code{border:0;padding:0;background:transparent}
.table-wrap{overflow:auto;margin:0 0 16px;border:1px solid var(--line);border-radius:10px;background:#fff}
table{border-collapse:collapse;width:100%;font-size:14px} th,td{text-align:left;vertical-align:top;padding:10px 12px;border-bottom:1px solid var(--line)} th{background:var(--bg);font-weight:600;white-space:nowrap} tr:last-child td{border-bottom:0} td{color:var(--ink-2)}
blockquote{margin:0 0 14px;padding:10px 16px;border-left:3px solid var(--brand);background:var(--brand-soft);border-radius:6px} blockquote p{margin:0}
.changelog h2{font-size:14px;font-weight:700;text-transform:uppercase;letter-spacing:.06em;color:var(--ink-3);margin:40px 0 6px} .changelog h2:first-of-type{margin-top:0;border-top:0;padding-top:0} .changelog h3{font-size:19px}
.cards{display:grid;grid-template-columns:1fr 1fr;gap:16px;margin:8px 0 24px}
.card{background:#fff;border:1px solid var(--line);border-radius:14px;padding:20px} .card h3{margin:0 0 6px;font-size:16px} .card p{font-size:14px;margin:0}
.tool{border:1px solid var(--line);border-radius:12px;background:#fff;padding:16px 18px;margin:0 0 14px} .tool h4{margin:0 0 4px;font-size:16px;display:flex;gap:10px;align-items:center;flex-wrap:wrap} .tool h4 code{font-size:15px}
.badge{font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:.06em;padding:2px 8px;border-radius:999px;background:var(--bg-2);color:var(--ink-3)} .badge.write{background:#fff4e5;color:#b85c00} .badge.read{background:var(--brand-soft);color:var(--brand)}
.tool .title{color:var(--ink-3);font-size:13px;margin:0 0 8px} .tool p{font-size:14px} .tool table{font-size:13px}
footer{max-width:1080px;margin:64px auto 32px;padding:16px 24px 0;border-top:1px solid var(--line);color:var(--ink-3);font-size:13px;display:flex;justify-content:space-between;flex-wrap:wrap;gap:12px}
@media (max-width:860px){.layout{grid-template-columns:minmax(0,1fr)} aside{order:2;border-top:1px solid var(--line);padding-top:16px} .cards{grid-template-columns:1fr} main h1{font-size:28px}}
`;

function page({ route, title, description, intro, body, toc = [], single = false, extraClass = "" }) {
  const nav = NAV.map(([href, label]) => `<a href="${href}"${href === route || (href === "/docs/" && route.startsWith("/docs/")) ? ' class="current"' : ""}>${label}</a>`).join("");
  const sidebar = single
    ? ""
    : `<aside>
      <div class="group">Documentation</div>
      ${DOCS.map((d) => `<a href="${d.route}"${d.route === route ? ' class="current"' : ""}>${d.title}</a>`).join("\n      ")}
      ${toc.length ? `<div class="toc"><div class="group">On this page</div>${toc.map((t) => `<a href="#${t.id}">${t.text}</a>`).join("")}</div>` : ""}
    </aside>`;
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${escapeHtml(title)} · Halo Tools</title>
    <link rel="icon" type="image/png" href="/favicon.png" />
    <meta name="description" content="${escapeHtml(description)}" />
    <script>(function(){if(location.protocol==="http:"&&location.hostname!=="localhost"&&location.hostname!=="127.0.0.1"){location.replace("https://"+location.host+location.pathname+location.search+location.hash);}})();</script>
    <style>${CSS}</style>
  </head>
  <body>
    <header>
      <img src="/favicon.png" alt="" />
      <span class="wordmark"><a href="/">Halo Tools</a></span>
      <nav>${nav}</nav>
    </header>
    <div class="layout${single ? " single" : ""}">
      ${sidebar}
      <main class="${extraClass}">
        <h1>${escapeHtml(title)}</h1>
        ${intro ? `<p class="intro">${intro}</p>` : ""}
        ${body}
      </main>
    </div>
    <footer>
      <div><strong>Halo Tools</strong> · built by <a href="https://risingtidegroup.net" target="_blank" rel="noopener noreferrer">Rising Tide Consulting Group</a></div>
      <div>${NAV.map(([href, label]) => `<a href="${href}">${label}</a>`).join(" · ")} · <a href="${REPO}" target="_blank" rel="noopener noreferrer">GitHub</a></div>
    </footer>
  </body>
</html>
`;
}

function write(route, html) {
  const dir = path.join(OUT, route.replace(/^\//, "").replace(/\/$/, ""));
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, "index.html"), html);
  return path.relative(root, path.join(dir, "index.html"));
}

// ---------------------------------------------------------------- Pages

const written = [];

// Markdown-backed pages.
for (const [file, route] of Object.entries(ROUTES)) {
  const abs = path.join(root, file);
  if (!existsSync(abs)) continue; // generated pages have no source
  const { title, html, toc, introText } = render(readFileSync(abs, "utf8"), file);
  const isChangelog = route === "/changelog/";
  // The first paragraph of a doc is its intro; the changelog's intro is its
  // own first paragraph too (dates, promotion convention).
  const introMatch = /^<p>([\s\S]*?)<\/p>\n?/.exec(html);
  const intro = introMatch ? introMatch[1] : "";
  const body = introMatch ? html.slice(introMatch[0].length) : html;
  const desc = introText.slice(0, 160);
  written.push(
    write(route, page({ route, title: isChangelog ? "What's new" : title, description: desc, intro, body, toc: isChangelog ? [] : toc, extraClass: isChangelog ? "changelog" : "" })),
  );
}

// MCP tool reference, read from the built server over an in-memory client.
async function toolReference() {
  const dist = path.join(root, "apps", "mcp", "dist");
  if (!existsSync(path.join(dist, "server.js"))) {
    console.warn("build-site: apps/mcp/dist not built — skipping /docs/mcp-tools/ (run npm run build:mcp first)");
    return null;
  }
  const { createHaloMcpServer } = await import(pathToFileURL(path.join(dist, "server.js")).href);
  const { Client } = await import("@modelcontextprotocol/sdk/client/index.js");
  const { InMemoryTransport } = await import("@modelcontextprotocol/sdk/inMemory.js");
  const server = createHaloMcpServer();
  const [ct, st] = InMemoryTransport.createLinkedPair();
  await server.connect(st);
  const client = new Client({ name: "build-site", version: "0" });
  await client.connect(ct);
  const { tools } = await client.listTools();
  await client.close();
  await server.close();

  const groups = new Map();
  for (const t of tools) {
    const full = t.annotations?.title ?? t.name;
    const [group, label] = full.includes(":") ? full.split(/:\s*/, 2) : ["Other", full];
    if (!groups.has(group)) groups.set(group, []);
    groups.get(group).push({ ...t, group, label: label ?? full });
  }
  const firstPara = (d) => (d ?? "").split(/\n\s*\n/)[0].trim();
  const section = (group, items) => `
<h2 id="${slug(group)}">${escapeHtml(group)}</h2>
${items
  .map((t) => {
    const props = t.inputSchema?.properties ?? {};
    const required = new Set(t.inputSchema?.required ?? []);
    const rows = Object.entries(props)
      .filter(([k]) => k !== "fields" && k !== "schema_only")
      .map(([k, p]) => {
        const type = p.type ?? (p.enum ? "enum" : p.anyOf ? "one of" : "object");
        const detail = p.enum ? ` (${p.enum.map((e) => `<code>${escapeHtml(String(e))}</code>`).join(", ")})` : "";
        const desc = inline((p.description ?? "").split(/(?<=\.)\s/)[0], "docs/mcp-tools.md");
        return `<tr><td><code>${escapeHtml(k)}</code>${required.has(k) ? " <span class=\"badge\">required</span>" : ""}</td><td>${escapeHtml(String(type))}${detail}</td><td>${desc}</td></tr>`;
      })
      .join("");
    const ro = t.annotations?.readOnlyHint;
    return `<div class="tool" id="${slug(t.name)}">
  <h4><code>${escapeHtml(t.name)}</code> <span class="badge ${ro ? "read" : "write"}">${ro ? "read-only" : "writes"}</span></h4>
  <p class="title">${escapeHtml(t.label)}</p>
  <p>${inline(firstPara(t.description), "docs/mcp-tools.md")}</p>
  ${rows ? `<div class="table-wrap"><table><thead><tr><th>Parameter</th><th>Type</th><th>Meaning</th></tr></thead><tbody>${rows}</tbody></table></div>` : "<p><em>No parameters.</em></p>"}
</div>`;
  })
  .join("\n")}`;
  const body = [...groups.entries()].map(([g, items]) => section(g, items)).join("\n");
  const toc = [...groups.keys()].map((g) => ({ id: slug(g), text: escapeHtml(g) }));
  return {
    count: tools.length,
    html: page({
      route: "/docs/mcp-tools/",
      title: "MCP server: tool reference",
      description: `The ${tools.length} tools the Halo MCP server exposes, with parameters, generated from the server build.`,
      intro: `The ${tools.length} tools the Halo MCP server exposes, grouped as AI clients list them. Every tool also accepts <code>fields</code> (return only the named properties) and <code>schema_only</code> (return the result's shape without data); those two are omitted from the tables below. "Writes" marks tools that change data in Halo. Generated from the server build, so it matches what a connected assistant sees. The <a href="/docs/mcp-server/">user guide</a> explains how to work with them.`,
      body,
      toc,
    }),
  };
}

const ref = await toolReference();
if (ref) written.push(write("/docs/mcp-tools/", ref.html));

// Docs index.
written.push(
  write(
    "/docs/",
    page({
      route: "/docs/",
      title: "Documentation",
      description: "Guides and reference for Halo for Outlook and the Halo MCP server.",
      intro: "Guides and reference for the Halo Tools hub. Setup lives in the wizards (<a href=\"/outlook/setup/\">Outlook</a>, <a href=\"/mcp-setup/\">MCP</a>); these pages cover what the tools do once they are running. Source for every page is in the <a href=\"" + REPO + "\" target=\"_blank\" rel=\"noopener noreferrer\">GitHub repository</a>, and each change ships with its docs.",
      body: `<div class="cards">${DOCS.map((d) => `<a class="card" href="${d.route}"><h3>${escapeHtml(d.title)}</h3><p>${escapeHtml(d.blurb)}</p></a>`).join("")}</div>`,
      single: true,
    }),
  ),
);

console.log(`build-site: ${written.length} pages${ref ? ` (tool reference: ${ref.count} tools)` : ""}\n  ${written.join("\n  ")}`);
