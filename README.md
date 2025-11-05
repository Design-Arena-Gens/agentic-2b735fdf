# Automation Builder

Create simple HTTP automations (manual or interval) that run in the browser and via a serverless CORS proxy.

- Local-only data: automations and logs are saved in your browser.
- Actions: HTTP requests (GET/POST/PUT/PATCH/DELETE) via `/api/proxy` to avoid CORS issues.
- Triggers: Manual or interval (runs while the page is open).

## Development

```bash
npm install
npm run dev
```

## Build

```bash
npm run build
npm start
```

## Deploy (Vercel CLI)

```bash
vercel deploy --prod --yes --token $VERCEL_TOKEN --name agentic-2b735fdf
```
