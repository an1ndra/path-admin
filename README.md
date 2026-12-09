# path-admin

Read-only admin dashboard for [Path](https://github.com/an1ndra/path), the provider-agnostic
LLM gateway. Vite + React + TanStack Router, deployed as a static site to Cloudflare Pages.

Path ships the admin API; this is the window into it. Nothing here is required to run the
gateway.

## Screens

| Screen | Calls |
|---|---|
| Dashboard | `GET /admin/stats?window=<range>`, `GET /admin/providers`, `GET /admin/usage?window=<range>` |
| Usage | `GET /admin/usage?window=&keyId=&endUser=&page=`, `GET /admin/usage/export` |
| Audit | `GET /admin/audit?action=&page=` |
| Security | `GET /admin/usage?window=24h&limit=200` (key, IP, user agent, request id) |
| IP access | `GET/POST/PATCH/DELETE /admin/ip-rules`, `GET /admin/ip-observations` |
| End users | `GET /admin/end-users`, `POST/DELETE /admin/end-users/block` |
| Routes | `GET /admin/routes` |
| Keys | `GET/POST/PATCH /admin/keys`, `POST /admin/keys/{id}/revoke`, `POST /admin/keys/{id}/topup` |
| Providers | `GET/POST/PATCH/DELETE /admin/providers`, `POST /admin/providers/{id}/probe` |
| Configuration | `GET/PUT /admin/system-prompt`, `GET/PUT /admin/mail-settings`, `POST /admin/alerts/test`, `POST /admin/digest/test` |
| Settings | `GET /admin/settings`, `POST /admin/tokens`, `POST /admin/tokens/{id}/revoke` |

The sidebar language selector switches between English, Hindi, Bengali, Chinese, Korean
and Japanese and is remembered per browser. Configuration stores translated prompt
variants selected by the caller's `Accept-Language`.

Dashboard: range selector (24h / 48h / 3d / 7d / 30d or a custom range, in the URL so a
view can be shared), requests/spend/latency over time, spend and requests by model,
provider circuits, recent failures with the error message and the gateway request id. It
refreshes every 45 seconds while the tab is visible and shows the time of the last
successful load. Usage is a full browser over stored rows with key/end-user/window
filters (also in the URL), paging and a CSV export of the filtered set; Audit lists every
admin write with its actor, expandable details and a CSV export of the current page.
Client keys show credit burn against their cap, can be edited in place, copied into a new
key with a fresh secret (rotation), and revoked singly or in bulk (revocation is
permanent). ⌘K / Ctrl-K opens a palette over pages, keys, routes, providers and end users.
Destructive actions use a real dialog — the irreversible ones ask you to type the target's
name — instead of `window.confirm`.

Providers, routes and client keys can be created, edited and deleted from the UI; each one
is the audited admin endpoint, so `/admin/audit` stays complete. Configuration also edits
the gateway-wide default system prompt, which Path prepends ahead of the caller's own
system messages; it can be pasted, loaded from a `.txt`/`.md` file, or downloaded, and
the editor shows the character and approximate token cost against the gateway's live
limit. Errors show the message, HTTP status, error code and request id, with a copy
button for a bug report.

## Console auth

The console signs in with a username/password account or GitHub OAuth and keeps the
resulting session token in `sessionStorage` (sent as `X-Admin-Session`). The first visit
shows a setup form that creates the owner; later accounts are managed on the Users page
with `owner`, `admin` or `viewer` roles. `X-Admin-Token` remains supported for automation
and bootstrap, but the console no longer asks for it.

GitHub login needs an OAuth app with the callback
`https://<gateway>/admin/auth/github/callback`, plus `GATEWAY_GITHUB_CLIENT_ID`,
`GATEWAY_GITHUB_CLIENT_SECRET`, `GATEWAY_GITHUB_REDIRECT_URI` and
`GATEWAY_GITHUB_CONSOLE_URL` on the gateway.

The gateway is a different origin, so **`allowCredentials` stays off** on its side and
`GATEWAY_CORS_ORIGINS` must list this site's origin:

```bash
GATEWAY_CORS_ORIGINS=https://path-admin.pages.dev
```

## Develop

```bash
npm install
VITE_GATEWAY_URL=http://127.0.0.1:8080 npm run dev     # against a local gateway
npm test                                               # unit tests (Vitest)
npm run build                                          # dist/
npm run preview
```

`VITE_GATEWAY_URL` is baked in at build time. Leave it empty only if the gateway serves this
site from the same origin (for example behind a Cloudflare Worker that routes `/admin/*` to
the tunnel and everything else to these assets).

## Deploy

```bash
npm run build
npx wrangler pages deploy dist --project-name path-admin
```

Set `VITE_GATEWAY_URL` in the Pages project's build environment, not in a committed file.

Before pointing this at a public gateway, put the Pages site behind **Cloudflare Access**:
the token is the only thing standing between a stranger and your spend, keys and route
table otherwise. See the gateway's `docs/ADMIN-UI.md`.

## What this deliberately is not

- No charting library: the numbers that matter are small integers and currency, not
  sparklines.
- No state manager, no component library, ~150 KB gzipped total.
- No polling by default except the dashboard, which refreshes every 45 seconds while the
  tab is visible and says how old the data is.

## Deploy on Dokploy

Dokploy builds the `Dockerfile` and runs it; the image is 25 MB of nginx plus ~110 KB of
assets.

1. **Create an application** → source: this repository → build: Dockerfile.
2. **Environment** → `GATEWAY_URL=https://gw.example.com` (no trailing slash).
   Leave it **empty** if a reverse proxy serves this UI and the gateway on the same
   hostname — then the browser calls `/admin/**` on its own origin and there is no CORS.
3. **Port** → the container listens on `8080`. Point the domain at it and enable HTTPS.
4. **Healthcheck** → `GET /healthz` returns `200 ok`; the image already declares it.

On the gateway side, one setting decides whether the browser is allowed to call it:

```bash
# The UI's public origin, exactly (no wildcard, no trailing slash)
GATEWAY_CORS_ORIGINS=https://admin.example.com
```

`X-Admin-Token` is a custom header, so the browser sends a preflight; the gateway allows
`*` headers and the admin methods already.

Full walkthrough: [`deploy/dokploy/README.md`](deploy/dokploy/README.md).

### Same hostname instead (recommended)

Put both behind one hostname and skip CORS entirely:

```
https://path.example.com/          → gateway  :8080
https://path.example.com/admin-ui/ → this UI  :8080
```

Dokploy/Traefik `PathPrefix(/admin-ui)` routes to this container; strip the prefix so the
UI is served from `/`, and leave `GATEWAY_URL` empty. `_redirects` is unnecessary there —
nginx already falls back to `index.html`.

### Before it is reachable from the internet

- Put the UI behind **Cloudflare Access** or a VPN, or restrict the deployment so only your
  network reaches it; the admin token is the only other barrier.
- Use a **read-scoped** admin token for the dashboard and a write-scoped one only when you
  are making changes (`POST /admin/tokens`).
- The token lives in `sessionStorage` in this design, so it is per-tab and dies on close;
  no cookie, no `allowCredentials`, no CSRF surface.
