FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
RUN npm run build

# Immagine del sito: solo il server compilato, utente senza privilegi.
FROM node:22-bookworm-slim AS web
WORKDIR /app
ENV NODE_ENV=production PORT=3000 HOSTNAME=0.0.0.0 DATA_DIR=/data NEXT_TELEMETRY_DISABLED=1
COPY --from=build --chown=node:node /app/.next/standalone ./.next/standalone
COPY --from=build --chown=node:node /app/scripts/start.mjs ./scripts/start.mjs
RUN mkdir -p /data && chown node:node /data
VOLUME /data
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s CMD node -e "fetch('http://127.0.0.1:3000/api/stato').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node", "scripts/start.mjs"]

# Immagine degli strumenti: migrazioni, importazione, manutenzione, video dimostrativi.
FROM build AS tools
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg unzip && rm -rf /var/lib/apt/lists/*
ENV DATA_DIR=/data
CMD ["npm", "run", "db:migrate"]
