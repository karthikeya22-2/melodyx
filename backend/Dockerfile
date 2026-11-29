# Hugging Face Spaces & Container Deployment for MelodyX Backend
FROM node:20-slim

WORKDIR /app

# Copy package manifests first for clean Docker layer caching
COPY package*.json ./
RUN npm ci --omit=dev --no-audit --no-fund || npm install --omit=dev --no-audit --no-fund

# Copy backend source, public assets, server manifest, and release APKs
COPY src ./src
COPY public ./public
COPY servers.json ./servers.json
COPY apk ./apk

# Hugging Face Spaces runs containers as non-root (UID 1000); ensure runtime dirs are writable
RUN mkdir -p /app/data /app/apk && chmod -R 777 /app/data /app/apk

ENV NODE_ENV=production
ENV PORT=7860

EXPOSE 7860

CMD ["node", "--max-old-space-size=2048", "src/index.js"]
