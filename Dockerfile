# One container: the Express server serves the API, the kiosk at / and the admin at /admin.
# The server runs its TypeScript directly (Node 24 strips types), so only the two React apps are built.

FROM node:24-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY server/package.json server/
COPY apps/kiosk/package.json apps/kiosk/
COPY apps/admin/package.json apps/admin/
RUN npm ci --no-audit --no-fund
COPY tsconfig.base.json ./
COPY shared shared
COPY apps apps
RUN npm run build

FROM node:24-slim
WORKDIR /app
ENV NODE_ENV=production \
    PORT=8080
COPY package.json package-lock.json ./
COPY server/package.json server/
COPY apps/kiosk/package.json apps/kiosk/
COPY apps/admin/package.json apps/admin/
RUN npm ci --omit=dev --workspace=server --no-audit --no-fund && npm cache clean --force
COPY shared shared
COPY server server
COPY --from=build /app/apps/kiosk/dist apps/kiosk/dist
COPY --from=build /app/apps/admin/dist apps/admin/dist
# Templates and kiosk settings are written by the admin app at runtime.
RUN chown -R node:node server/data
USER node
EXPOSE 8080
CMD ["node", "--disable-warning=ExperimentalWarning", "server/src/index.ts"]
