# MaamulTech — Fly.io deploy
# Build: Vite + Nitro (TanStack Start). Runtime: node .output/server/index.mjs
# Env vars come from `fly secrets` (never a .env file in the image).

FROM node:22-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM node:22-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY --from=build /app/.output ./.output
COPY --from=build /app/public ./public
COPY --from=build /app/scripts ./scripts
RUN mkdir -p /app/uploads
EXPOSE 8080
CMD ["node", ".output/server/index.mjs"]
