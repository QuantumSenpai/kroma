FROM node:26-bookworm-slim AS dependencies
WORKDIR /app
RUN npm install -g pnpm@12.10.0
COPY . .
RUN pnpm install --prod --frozen-lockfile --ignore-scripts
FROM node:26-bookworm-slim
WORKDIR /app
COPY --from=dependencies /app /app
ENV HOST=0.0.0.0
USER node
EXPOSE 8787
CMD ["node","apps/api/server.ts"]
