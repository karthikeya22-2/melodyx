# MelodyX Cloudflare Worker (Free Edge Cache & Failover Proxy)

Sits in front of your Render backend (`https://melodyx-zday.onrender.com`) on Cloudflare's free plan (**100,000 requests/day, no credit card, 0ms cold start**):
- **Caches** `/api/catalog/home`, `/api/catalog/search`, `/api/catalog/suggest`, `/api/catalog/album/*`, `/api/catalog/artist/*`, `/api/updates/check`, and `/api/auth/google-config` at Cloudflare's global edge (`10–30 min`), absorbing ~80–90% of repeat multi-user traffic before it ever hits Render.
- **Keep-Alive Cron (`*/12 * * * *`)** configured in `wrangler.jsonc` pings Render `/api/health` every 12 minutes so Render stays warm without 45-second cold starts.
- **Multi-Origin Failover:** Comma-separated `UPSTREAM_SERVERS` automatically balances and fails over across Render and any future backup servers.

---

## Option A: Deploy via Browser Dashboard (Fastest — Zero CLI Setup)
1. Sign up / log in at [dash.cloudflare.com](https://dash.cloudflare.com) (free, no credit card needed).
2. Go to **Workers & Pages → Create → Create Worker**.
3. Name it `melodyx-api-edge` and click **Deploy**.
4. Click **Edit code**, paste the entire contents of `src/worker.js`, and click **Deploy**.
5. Go to **Settings → Variables and Secrets** and add:
   - `UPSTREAM_SERVERS` = `https://melodyx-zday.onrender.com`
   - `APK_REDIRECT_URL` = `https://melodyx-zday.onrender.com/download/apk`
6. Go to **Settings → Triggers → Cron Triggers → Add** and set `*/12 * * * *`.
7. Copy your new `https://melodyx-api-edge.<your-subdomain>.workers.dev` URL and add it to `backend/servers.json` (with `"priority": 1`) or test it in the app under **Settings → Backend Servers (Failover)**!

## Option B: Deploy via Terminal (`wrangler`)
```powershell
cd cloudflare-worker
npm install
npx wrangler login
npx wrangler deploy
```
