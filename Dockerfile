# syntax=docker/dockerfile:1.7
#
# Base images are pinned to exact tags on the SAME Alpine minor so the node
# binary copied into the nginx image links against the same musl / libstdc++.
# Dependabot (docker ecosystem) bumps these FROM lines; bump both together.
#   - node: current Active LTS line (26 since October 2026)
#   - nginx: mainline (1.31.x) from the official image — Alpine's own package
#     is the stable branch, so mainline has to come from nginx's build
FROM node:26.15.0-alpine3.24 AS node
FROM nginx:1.31.11-alpine3.24-slim AS nginx

# Build stage — build @iusehalo/halo-api once, then both Vite apps + the MCP server off it.
FROM node AS build
WORKDIR /app

# Workspace skeleton first so `npm ci` resolves cross-workspace deps without
# pulling in source. Each app's package.json gets copied into its workspace
# directory, then `npm ci` reads the root lockfile to install everything.
COPY package.json package-lock.json* ./
COPY packages/halo-api/package.json packages/halo-api/package.json
COPY apps/outlook/package.json apps/outlook/package.json
COPY apps/teams/package.json apps/teams/package.json
COPY apps/mcp/package.json apps/mcp/package.json

RUN npm ci || npm install

# Now the rest of the source — keeps the dep install layer cacheable.
COPY . .

# Builds in order: halo-api → mcp → docs site (reads the MCP build for the tool reference) → outlook → teams.
RUN npm run build:mcp && npm run build:site && npm run build:outlook && npm run build:teams

# MCP production deps (omit dev) for the runtime stage. We do a second
# workspace-aware install with --omit=dev so the runtime image carries only
# what's needed to run apps/mcp.
FROM node AS mcp-runtime-deps
WORKDIR /app
COPY package.json package-lock.json* ./
COPY packages/halo-api/package.json packages/halo-api/package.json
COPY apps/outlook/package.json apps/outlook/package.json
COPY apps/teams/package.json apps/teams/package.json
COPY apps/mcp/package.json apps/mcp/package.json
RUN npm ci --omit=dev --ignore-scripts || npm install --omit=dev --ignore-scripts

# Runtime stage — one container, two processes:
#   - nginx serves static SPAs and reverse-proxies /mcp/* + /auth/callback to node
#   - node runs the MCP HTTP server on localhost:3001
#
# The runtime is the official nginx mainline image (slim: no njs / geoip /
# image-filter modules, none of which we load) with the node binary copied in
# from the node image on the same Alpine minor. nginx is PID 1's foreground
# child; node runs as a backgrounded child. If node dies, the static surfaces
# keep serving (degraded — AI agents will fail until restart).
FROM nginx AS runtime
# apk upgrade first: base images are rebuilt on their own release days, so
# musl / openssl / zlib / busybox can lag the Alpine branch in between (the
# April-2026 node:20-alpine still carried musl and zlib with open High CVEs
# in December). nginx itself is newer than Alpine's package, so it stays.
# libatomic / libstdc++ (plus libgcc) are the node binary's shared-library
# dependencies beyond musl — the same set the official node image installs.
RUN apk upgrade --no-cache && apk add --no-cache libatomic libstdc++ libgcc tini
COPY --from=node /usr/local/bin/node /usr/local/bin/node
WORKDIR /app

# Static SPAs into the nginx docroot.
COPY --from=build /app/apps/outlook/dist /usr/share/nginx/html/outlook
COPY --from=build /app/apps/teams/dist /usr/share/nginx/html/teams
COPY landing/index.html /usr/share/nginx/html/index.html
COPY landing/favicon.png /usr/share/nginx/html/favicon.png
COPY landing/favicon.png /usr/share/nginx/html/favicon.ico
COPY landing/mcp-setup /usr/share/nginx/html/mcp-setup
# Docs site rendered from the repo Markdown + the MCP build (scripts/build-site.mjs).
COPY --from=build /app/landing/changelog /usr/share/nginx/html/changelog
COPY --from=build /app/landing/docs /usr/share/nginx/html/docs
# The official image's nginx.conf includes /etc/nginx/conf.d/*.conf inside
# http {}; our file is the one server block and replaces the stock default.
COPY nginx.conf /etc/nginx/conf.d/default.conf

# MCP runtime: halo-api dist + mcp dist + the hoisted production node_modules.
COPY --from=build /app/packages/halo-api/dist ./packages/halo-api/dist
COPY --from=build /app/packages/halo-api/package.json ./packages/halo-api/package.json
COPY --from=build /app/apps/mcp/dist ./apps/mcp/dist
COPY --from=build /app/apps/mcp/package.json ./apps/mcp/package.json
COPY --from=build /app/package.json ./package.json
COPY --from=mcp-runtime-deps /app/node_modules ./node_modules

COPY docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh
RUN chmod +x /usr/local/bin/docker-entrypoint.sh && node --version && nginx -v

ENV MCP_PORT=3001 \
    MCP_TRANSPORT=http \
    NODE_ENV=production

EXPOSE 80
# Our entrypoint replaces the nginx image's /docker-entrypoint.sh (template
# rendering we don't use); tini stays PID 1 for signal forwarding and reaping.
ENTRYPOINT ["/sbin/tini", "--"]
CMD ["/usr/local/bin/docker-entrypoint.sh"]
