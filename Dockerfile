# ---------- build ----------
FROM node:20-alpine AS build
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts --no-audit --no-fund

COPY index.html vite.config.js ./
COPY src ./src
COPY public ./public
RUN npm run build

# ---------- runtime ----------
FROM node:20-alpine AS runtime

ENV NODE_ENV=production
ENV PORT=3000
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund && npm cache clean --force

COPY --chown=node:node server ./server
COPY --chown=node:node --from=build /app/dist ./dist

# Niektóre systemy plików (i kopiowanie z dysku) gubią prawa odczytu dla innych.
RUN chmod -R a+rX /app/server /app/dist

EXPOSE 3000
USER node

HEALTHCHECK --interval=30s --timeout=4s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "server/index.js"]
