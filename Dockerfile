FROM node:22-alpine

WORKDIR /app
ENV NODE_ENV=production

COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund

COPY src ./src

RUN mkdir -p /data && chown -R node:node /data /app
USER node

ENV PORT=20250 \
    DATA_DIR=/data

EXPOSE 20250
VOLUME ["/data"]

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- http://127.0.0.1:20250/health || exit 1

CMD ["node", "src/index.js"]
