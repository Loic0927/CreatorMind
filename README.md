# PostBridge

PostBridge is a full-stack creator app. One email-based account is shared by the responsive
Next.js web app and the Expo mobile app. Creators connect Instagram, generate captions with
Gemini, publish image posts, and track per-post Instagram insights.

- Production deployment (OCI, `postbridge.dev`): `docs/oci-deployment.md`
- Backup and restore: `docs/oci-backup-restore.md`
- Product plan and progress log: `plan.md`
- Archived YouTube analysis (not deployed): `archive/youtube/README.md`

## Stack

| Part | Technology |
| --- | --- |
| Web | Next.js + TypeScript + Tailwind (`frontend/`) |
| Mobile | Expo / React Native (`mobile/`) |
| API | FastAPI (`backend/`), Alembic migrations |
| Storage | PostgreSQL 17 locally and in production; private OCI Object Storage for media |
| AI | Gemini, server-side only |

## Environment files

FastAPI, Next.js, Expo, and the OCI deployment load different files. Only the templates belong
in Git; copy the one you need and fill in real values. Client files must never contain provider
secrets, OAuth client secrets, database credentials, or permanent access tokens.

| Runtime | Template | Runtime file |
| --- | --- | --- |
| FastAPI | `backend/.env.example` | `backend/.env` |
| Next.js | `frontend/.env.local.example` | `frontend/.env.local` |
| Expo | `mobile/.env.example` | `mobile/.env.local` |
| OCI production | `.env.oci.example` | `.env.oci` |

## Local development

Local development uses the same PostgreSQL-backed SQLAlchemy repositories as production. The
default database URL targets the `db` service in `docker-compose.oci.yml`; run the API inside
that Compose network, or set `POSTBRIDGE_DATABASE_URL` to a host-reachable URL when running the
API directly on the host. Do not rely on the legacy JSON store for application development.

```bash
# Start the PostgreSQL 17 service used by the API.
docker compose --env-file .env.oci -f docker-compose.oci.yml up -d db

# API (from the repository root)
# The default `db` hostname is for a process running in the Compose network.
# For a host-run process, set POSTBRIDGE_DATABASE_URL to a host-reachable URL.
python -m pip install -r backend/requirements.txt
python -m uvicorn backend.main:app --reload     # http://127.0.0.1:8000/docs

# Web
cd frontend && npm install && npm run dev       # http://localhost:3000

# Mobile
cd mobile && npm install && npx expo start
```

The web app expects `NEXT_PUBLIC_API_BASE_URL=http://127.0.0.1:8000`.

## Shared API types

The FastAPI OpenAPI document is the source for the shared web/mobile API contract in
`shared/api.ts`. After changing a route or schema, refresh the schema artifacts from the
repository root:

```bash
python scripts/generate_api_types.py
```

The command exports `shared/openapi.json` and regenerates `shared/openapi.ts` with
`openapi-typescript`; the clients import their shared contract rather than maintaining
separate API response declarations. CI regenerates both artifacts and fails if the committed
schema output is stale.

## Checks

CI (`.github/workflows/ci.yml`) runs the same commands on every push and pull request:

| Area | Commands |
| --- | --- |
| Backend | `ruff check`, `ruff format --check`, `python -m pytest backend` |
| Web | `npm run typecheck`, `npm run format:check`, `npm test`, `npm run build` |
| Mobile | `npm run format:check`, `npm run typecheck`, `npm run lint`, `npm test` |

Use `ruff format` and `npm run format` to fix formatting.

## API overview

All routes except sign-in and health checks require `Authorization: Bearer <session token>`.

| Area | Routes |
| --- | --- |
| Auth | `POST /auth/request-code`, `POST /auth/verify-code`, `POST /auth/reviewer-password`, `GET /auth/session`, `POST /auth/logout`, `DELETE /auth/account`, `GET/POST/DELETE /auth/ai-processing-consent` |
| Account context | `GET/PATCH /auth/account-context`, `GET /auth/account-context/suggest`, `POST /auth/account-context/preview` |
| Instagram | `/api/instagram/connection`, `/api/instagram/connect/start`, `/api/instagram/connect/callback`, `/api/instagram/account`, `/api/instagram/media` |
| TikTok | `/api/tiktok/connection`, `/api/tiktok/connect/start`, `/api/tiktok/connect/callback`, `/api/tiktok/creator-info`, `/api/tiktok/publishing/status` |
| Tracking and insights | `/tracked-posts`, `/tracked-posts/{id}`, `/tracked-posts/{id}/refresh`, `/insights/account`, `/insights/instagram` |
| Create and publish | `POST /mobile/caption`, `POST /media-assets`, `/drafts`, `/drafts/{id}/publish`, `GET /publishing/capabilities`, `POST /publications` |
| Health | `GET /`, `GET /health` |

The public Meta callbacks are deliberately unauthenticated: `POST /api/instagram/deauthorize`,
`POST /api/instagram/data-deletion`, and `GET /api/instagram/data-deletion/status?code=...`.
They validate Meta's signed request before acting; never send a signed request through a client route.

## App Review sign-in

### Web password sign-in

With the backend dependencies installed, run this command from the repository root in an
interactive local terminal:

```bash
python -m backend.services.reviewer_login
```

Type the reviewer password at the hidden prompt and press Enter. The command prints only the
salted scrypt hash to standard output. Enter the password directly at the terminal prompt or
the sign-in form. Keep plaintext out of chat, shell command arguments, and environment files.

Set `REVIEWER_LOGIN_EMAIL` to the email of an existing reviewer account and copy the full
`scrypt:…` output into `REVIEWER_LOGIN_PASSWORD_HASH` in the backend runtime. For local testing,
use the Git-ignored `backend/.env`. Both variables are required to enable password sign-in,
which uses the existing account and its data.

1. Use a local or test database. Ensure the reviewer email already has an account there.
   If needed, create it through the normal **Create account** and verification-code flow.
2. Start or restart the API and start the web app as described in [Local development](#local-development).
   Open `http://localhost:3000/dashboard` while signed out, click **Reviewer sign-in**, and use
   the reviewer email and password. Confirm that the dashboard opens under the existing account.
3. Sign out and try a wrong password for the reviewer and the correct reviewer password for a
   different account. Both should show **The email or password is incorrect.** On the password
   form, click **Use an email code** to verify code sign-in for both accounts.
4. To verify the password rate limit, use a fresh 15-minute window and submit five attempts for the
   same email in the test environment. The next attempt returns HTTP `429`. Code sign-in remains available.

### Review code sign-in

For an App Store or Meta reviewer using a preconfigured code, set both `POSTBRIDGE_REVIEW_LOGIN_EMAIL` and
`POSTBRIDGE_REVIEW_LOGIN_CODE_HASH` in the backend runtime. The code hash is a SHA-256 hash of
the six-digit reviewer code. When (and only when) the incoming email matches that mailbox
case-insensitively, the normal rate-limited sign-in flow accepts the configured code without
mailing it. The code is never logged. Leave either code variable empty to disable the preconfigured code.
Before handing the credentials to a reviewer, use the configured email and code once through
**Create account** and accept the registration notices; subsequent review sessions use **Sign in**.

## AI-processing consent

New accounts are created only after the creator reviews the Privacy Policy, Terms, and AI-processing
notice and explicitly accepts sending selected media, captions, audience comments, and performance
facts to Google Gemini for requested AI features. Web and mobile send that acceptance with the
sign-up verification request, so no user record is created before consent. Legacy accounts without
consent continue to receive the feature-level consent prompt. The backend revocation endpoint remains
available and clears generated-text caches; non-AI deterministic summaries may still be produced from
stored performance facts. Settings intentionally does not show a separate AI-processing container.

## Abuse protection

- Sign-in codes: 60-second cooldown, 5 attempts per code, and at most `POSTBRIDGE_LOGIN_CODES_PER_DAY`
  (default 10) codes per email per 24 hours. Nginx also limits the sign-in routes per IP.
- Reviewer passwords: 5 attempts per email per 15 minutes, with a separate per-IP limit in Nginx.
- Caption generation: `POSTBRIDGE_CAPTION_LIMIT_PER_HOUR` (default 30) per user per API worker.
- Gemini features require explicit per-user AI-processing consent; caption generation returns
  `consent_required` until the user grants it.
- Deleting an account removes the user's database rows and their private media in OCI.
