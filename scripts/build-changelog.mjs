#!/usr/bin/env node
// Renders CHANGELOG.md into landing/changelog/index.html — the "What's new"
// page served at /changelog/ — so release notes ship with every prod build
// without a second source of truth. No dependencies: the changelog is our
// own file and uses a small Markdown subset (h1–h3, paragraphs, "- " bullets
// with two-space continuation lines, **bold**, `code`, [text](url), (#123)).
// Run via `npm run build:changelog`; the output directory is git-ignored.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const src = path.join(root, "CHANGELOG.md");
const outDir = path.join(root, "landing", "changelog");
const REPO = "https://github.com/RisingTideGroup/halotools-outlook";

const md = readFileSync(src, "utf8").replace(/\r\n/g, "\n");

// ---- Markdown subset → HTML ----

function escapeHtml(s) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function inline(text) {
  // Protect code spans first so nothing inside them is re-interpreted.
  const codes = [];
  let s = escapeHtml(text).replace(/`([^`]+)`/g, (_, c) => {
    codes.push(`<code>${c}</code>`);
    return `\u0000${codes.length - 1}\u0000`;
  });
  s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, label, href) => {
    const abs = /^https?:/i.test(href) ? href : `${REPO}/blob/main/${href.replace(/^\.?\//, "")}`;
    const ext = /^https?:/i.test(href) ? ' target="_blank" rel="noopener noreferrer"' : "";
    return `<a href="${abs}"${ext}>${label}</a>`;
  });
  s = s.replace(/#(\d{2,6})\b/g, `<a href="${REPO}/pull/$1" target="_blank" rel="noopener noreferrer">#$1</a>`);
  return s.replace(/\u0000(\d+)\u0000/g, (_, i) => codes[Number(i)]);
}

const lines = md.split("\n");
const parts = [];
let title = "Changelog";
let intro = [];
let para = [];
let list = null;
let sections = 0;
let firstDate = null;

const flushPara = () => {
  if (para.length) {
    parts.push(`<p>${inline(para.join(" "))}</p>`);
    para = [];
  }
};
const flushList = () => {
  if (list) {
    parts.push(`<ul>${list.map((item) => `<li>${inline(item.join(" "))}</li>`).join("")}</ul>`);
    list = null;
  }
};

for (const raw of lines) {
  const line = raw.replace(/\s+$/, "");
  let m;
  if ((m = /^# (.+)$/.exec(line))) {
    title = m[1];
    continue;
  }
  if ((m = /^## (.+)$/.exec(line))) {
    flushPara();
    flushList();
    sections++;
    if (!firstDate) firstDate = m[1];
    const id = m[1].toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
    parts.push(`<h2 id="${id}">${inline(m[1])}</h2>`);
    continue;
  }
  if ((m = /^### (.+)$/.exec(line))) {
    flushPara();
    flushList();
    parts.push(`<h3>${inline(m[1])}</h3>`);
    continue;
  }
  if ((m = /^- (.+)$/.exec(line))) {
    flushPara();
    if (!list) list = [];
    list.push([m[1]]);
    continue;
  }
  if (list && /^\s{2,}\S/.test(line)) {
    list[list.length - 1].push(line.trim());
    continue;
  }
  if (line === "") {
    flushPara();
    flushList();
    continue;
  }
  // Plain paragraph text. Before the first section it is the page intro.
  if (sections === 0) intro.push(line);
  else para.push(line);
}
flushPara();
flushList();

const introHtml = intro.length ? `<p class="intro">${inline(intro.join(" "))}</p>` : "";

// ---- Page ----

const html = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>What's new · Halo Tools</title>
    <link rel="icon" type="image/png" href="/favicon.png" />
    <meta name="description" content="Release notes for Halo for Outlook and the Halo MCP server, newest first." />
    <meta name="x-changelog-latest" content="${escapeHtml(firstDate ?? "")}" />
    <script>
      (function () {
        if (location.protocol === "http:" && location.hostname !== "localhost" && location.hostname !== "127.0.0.1") {
          location.replace("https://" + location.host + location.pathname + location.search + location.hash);
        }
      })();
    </script>
    <style>
      :root {
        --brand: #002d5b;
        --brand-dark: #051830;
        --brand-soft: #e5f7fc;
        --ink: #1c1c1e;
        --ink-2: #45494e;
        --ink-3: #6c7079;
        --line: #e6e6e8;
        --bg: #fafafa;
        --bg-2: #f1f1f4;
      }
      * { box-sizing: border-box; }
      html, body { margin: 0; padding: 0; }
      body {
        font-family: "Segoe UI", system-ui, -apple-system, BlinkMacSystemFont, Roboto, "Helvetica Neue", Arial, sans-serif;
        color: var(--ink);
        background: linear-gradient(180deg, var(--bg) 0%, var(--bg-2) 100%);
        min-height: 100vh;
        line-height: 1.55;
      }
      a { color: var(--brand); text-decoration: none; }
      a:hover { text-decoration: underline; }
      header { max-width: 860px; margin: 0 auto; padding: 32px 24px 16px; display: flex; align-items: center; gap: 12px; }
      header img { width: 36px; height: 36px; border-radius: 50%; }
      header .wordmark { font-size: 18px; font-weight: 700; }
      header .by { margin-left: auto; font-size: 13px; color: var(--ink-3); }
      main { max-width: 860px; margin: 24px auto 0; padding: 0 24px; }
      main h1 { font-size: 36px; line-height: 1.1; margin: 0 0 8px; letter-spacing: -0.01em; }
      .intro { color: var(--ink-2); margin: 0 0 32px; max-width: 640px; }
      main h2 {
        font-size: 15px;
        font-weight: 700;
        text-transform: uppercase;
        letter-spacing: 0.06em;
        color: var(--ink-3);
        margin: 40px 0 8px;
        padding-top: 16px;
        border-top: 1px solid var(--line);
      }
      main h2:first-of-type { border-top: 0; padding-top: 0; margin-top: 0; }
      main h3 { font-size: 20px; margin: 20px 0 8px; }
      main ul { margin: 0 0 8px; padding-left: 22px; }
      main li { margin: 0 0 10px; color: var(--ink-2); }
      main li strong { color: var(--ink); }
      main p { color: var(--ink-2); }
      code {
        font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
        font-size: 0.92em;
        background: #fff;
        border: 1px solid var(--line);
        border-radius: 5px;
        padding: 1px 5px;
      }
      footer {
        max-width: 860px; margin: 64px auto 32px; padding: 16px 24px 0;
        border-top: 1px solid var(--line); color: var(--ink-3); font-size: 13px;
        display: flex; justify-content: space-between; flex-wrap: wrap; gap: 12px;
      }
      @media (max-width: 640px) {
        main h1 { font-size: 28px; }
        header .by { display: none; }
      }
    </style>
  </head>
  <body>
    <header>
      <img src="/outlook/assets/icon-128.png?v=2026-09" alt="Halo Tools" />
      <span class="wordmark"><a href="/">Halo Tools</a></span>
      <span class="by">by <a href="https://risingtidegroup.net" target="_blank" rel="noopener noreferrer">Rising Tide</a></span>
    </header>
    <main>
      <h1>What's new</h1>
      ${introHtml}
      ${parts.join("\n      ")}
    </main>
    <footer>
      <div><strong>Halo Tools</strong> · built by <a href="https://risingtidegroup.net" target="_blank" rel="noopener noreferrer">Rising Tide Consulting Group</a></div>
      <div>
        <a href="/">Home</a> ·
        <a href="/outlook/setup/">Outlook setup</a> ·
        <a href="/mcp-setup/">MCP setup</a> ·
        <a href="${REPO}/blob/main/CHANGELOG.md" target="_blank" rel="noopener noreferrer">Source</a>
      </div>
    </footer>
  </body>
</html>
`;

mkdirSync(outDir, { recursive: true });
writeFileSync(path.join(outDir, "index.html"), html);
console.log(`changelog: ${sections} release sections → ${path.relative(root, path.join(outDir, "index.html"))} (latest ${firstDate ?? "n/a"})`);
