# GYMORA | جيمورا — لوحة إدارة التراخيص

This folder contains a Cloudflare Worker + D1 control service and a small Arabic admin panel. The service stores license/account metadata and aggregate counts only; it has no endpoint or table for member records, attendance details, cash transactions, or backups.

## Features implemented here

- Admin bearer-token authentication (`ADMIN_API_TOKEN` secret; minimum 32 characters).
- Create lifetime or monthly licenses and issue a one-time activation code.
- Suspend, reactivate, permanently revoke, renew monthly plans, and reset a gym activation for device transfer.
- One gym identity per license at a time. Activation codes and client tokens are stored only as SHA-256 hashes.
- Client activation and heartbeat endpoints. Heartbeats accept only four integer aggregates: total members, active members, attendance today, and active subscriptions.
- A P-256 signed offline lease valid for at most 72 hours. Monthly leases are additionally bounded by the subscription expiry. While the app is online, Durable Object WebSocket pushes suspension/revocation immediately; a 15-second read-only status check is the fallback if push is unavailable. An offline client cannot receive a remote command and is expected to stop when its signed lease expires.
- A responsive Arabic admin panel served by the Worker Assets binding, with searchable license rows, clear account/first-activation state, floating notices, and automatic refresh.
- Normalized, database-enforced unique gym names; historical duplicate licenses remain intact and are flagged as legacy duplicates instead of being silently deleted or renamed.
- Optional remember-me sessions use signed `HttpOnly; Secure; SameSite=None; Partitioned` cookies (12-hour session or 30 days when remembered). In the Arena `.e2b.app` preview only, an expiring signed session credential is stored in session or local storage as a fallback when preview cookies are unavailable (12 hours, or 30 days when remembered); the admin master token is never persisted in browser storage.
- Desktop activation screen and main-process licensing controller: stores the client credential encrypted with Electron `safeStorage`, verifies signed leases, permits valid offline leases, gates club IPC after setup, and sends only four aggregate counts (no member/contact/financial rows). A live authenticated status socket pushes revocations while connected, with a read-only 15-second poll fallback; lease renewal and metrics updates run at launch and hourly.

## Local setup

1. Install the isolated control-plane tools: `cd control-plane && npm install`.
2. Generate one production signing key pair from the repository root: `node control-plane/scripts/generate-license-keys.mjs`. Keep `control-plane/.secrets/license-private.jwk.json` secret and back it up securely. Commit/distribute only the public JWK generated at `src/shared/licensing/license-public.jwk.json`.
3. Create a D1 database with `cd control-plane && npm run db:create`, then replace `database_id` in `wrangler.toml` with the ID returned by Wrangler.
4. Put the D1 schema in the local database: `npm run db:local`.
5. Create `control-plane/.dev.vars` (never commit it) containing:

   ```dotenv
   ADMIN_API_TOKEN=use-a-long-random-secret-of-at-least-32-characters
   LICENSE_PRIVATE_JWK={paste-the-private-JWK-json}
   LICENSE_PUBLIC_JWK={paste-the-public-JWK-json}
   ```

6. Run `npm run dev` and open the local URL Wrangler prints.

For deployment, configure `ADMIN_API_TOKEN` and `LICENSE_PRIVATE_JWK` using Wrangler secrets and set `LICENSE_PUBLIC_JWK` as a public Worker variable. The repository workflow `.github/workflows/deploy-control-plane.yml` can deploy the Worker from **Actions → Deploy Cloudflare control plane → Run workflow** after `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` are saved as GitHub Actions repository secrets. Its `npm run deploy` command applies pending D1 migrations before deploying. Then set `apiUrl` in `src/shared/licensing/license-config.json` to the deployed HTTPS Worker origin and place the matching public JWK in `src/shared/licensing/license-public.jwk.json` (the key script generates both files). Rebuild and test the Windows desktop app before distributing it. Do not put secrets in `wrangler.toml`, the admin page, Git, or chat. The live Worker is administered separately; this repository stores only its public origin and verification key, never the private signing key or admin token. Development runs unmanaged, while packaged desktop builds fail closed and cannot activate/use the workspace until the public configuration is present.

## API overview

- `POST /api/admin/session` — exchange `{ token, remember }` for a short-lived, signed admin cookie; `GET` verifies the current cookie and `DELETE` logs out.
- `POST /api/admin/licenses` — create `{ gymName, licenseType: "lifetime" | "monthly", subscriptionEndsAt? }`; returns a one-time activation code and rejects duplicate normalized gym names.
- `GET /api/admin/licenses` — account/first-activation state, last contact, historical-duplicate flags and aggregate metrics.
- `DELETE /api/admin/licenses/:id` — permanently delete one license after confirming the exact gym name; `DELETE /api/admin/licenses` requires the exact phrase `حذف الكل` and permanently deletes all license rows. Both actions retain a non-PII admin audit summary; disconnected devices may continue until their current offline lease expires (up to 72 hours).
- `POST /api/admin/licenses/:id/actions` — `suspend`, `reactivate`, `revoke`, `renew`, or `reset-activation`.
- `POST /api/client/activate` — `{ activationCode, gymId }`; returns a client token and signed lease.
- `GET /api/client/live?licenseId=…&gymId=…` — authenticated-after-upgrade WebSocket for live status changes; the client sends its bearer token in the first encrypted WebSocket message.
- `POST /api/client/status` — license ID and gym ID headers plus bearer client token; returns current active status without writing metrics.
- `POST /api/client/heartbeat` — license ID and gym ID headers, bearer client token, optional strictly validated aggregate metrics; returns a renewed signed lease.

## Important limits

A machine with no network cannot receive revocation immediately. This implementation provides the requested 72-hour offline lease, not instantaneous remote control while disconnected. Device transfer resets server activation and issues a one-time new code, but the old offline device can keep working until its current lease expires (up to 72 hours) or it reconnects. The desktop and Worker logic have passed local automated checks, but this is still an initial implementation, not a deployed or production-reviewed service. Do not issue production licenses until deployment, key handling, Windows testing, and backup/restore procedures have been reviewed. Free Cloudflare quotas and service availability are not guaranteed forever.
