# The full image has the compiler better-sqlite3 needs; the final image stays slim.
FROM node:24-bookworm AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund
COPY site site
COPY scripts scripts
ARG COMMIT=local SITE_URL=http://localhost
RUN BACKEND=api BASE=/ SHA=$COMMIT SITE_URL=$SITE_URL node scripts/build.mjs

FROM node:24-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production PORT=8080 DATA_DIR=/data TRUST_PROXY=1
COPY --from=build /app/node_modules node_modules
COPY --from=build /app/dist dist
COPY package.json ./
COPY site/js site/js
COPY server server
COPY deploy/whatsapp-templates.json deploy/
RUN mkdir /data && chown node:node /data
VOLUME /data
USER node
ARG COMMIT=local
ENV COMMIT=$COMMIT
HEALTHCHECK --interval=15s --timeout=5s --start-period=10s CMD ["node", "-e", "fetch('http://127.0.0.1:8080/api/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
CMD ["node", "server/index.js"]
