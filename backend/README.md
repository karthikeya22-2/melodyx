---
title: MelodyX Backend API
emoji: 🎵
colorFrom: gray
colorTo: indigo
sdk: docker
app_port: 7860
pinned: false
---

# MelodyX Backend API (Hugging Face Docker Space)

This backend runs on **port 7860** using `node:20-slim` and exposes `/api/health`, `/api/catalog/*`, `/api/auth/*`, `/api/library/*`, `/api/recommendations/*`, `/api/updates/*`, `/api/servers`, and `/download/apk`.

## Required Space Variables & Secrets
Set these under **Space Settings -> Variables and secrets**:
- `JWT_SECRET` — **Same value** as your Render server so sessions stay valid across servers.
- `SERVER_ID` — e.g. `hf-space-1`
- `UPSTASH_REDIS_REST_URL` — Shared Upstash Redis URL (keeps playlists/likes/history persistent across restarts and synced with Render)
- `UPSTASH_REDIS_REST_TOKEN` — Shared Upstash Redis REST token
