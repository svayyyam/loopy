# Loopy — creator and brand workspace

## Current development build

Run `npm start` with Node 24+. The local `.env` connects the agent chats to Ollama at `127.0.0.1:11434`, using the installed `gemma3:1b` model. Start Ollama before sending a message. AI_URL, AI_MODEL and AI_API_KEY can select another compatible chat-completions service. The model key stays on the server.

From Overview, type a goal or pick a starter. Auto uses prompt keywords to select Spark for drafting, Cue for coaching or Kin for campaigns and partnerships. The left buttons override routing. All three share one saved timeline. The latest 80 turns appear in chat. Up to three completed turns with the same selected records supply follow-up context. Switching specialists keeps the current draft and attachments.

Creators can turn a reply into an editable project script and brands can use it to prepare a campaign brief. Review the fields and save to continue. Overview shows recent work and flags pending invitations, terms, submissions and revisions.

Users explicitly save reusable preferences. Each run makes one bounded consultation with another agent, and continues when the user switches specialists. Failed or interrupted runs expose a retry action. A server restart marks unfinished runs as interrupted. The default development limit is 60 runs per account per day.

The left-side metallic character buttons peek out at an angle. Clicking reveals the character upright beside its chat. Double-clicking expands the chat, with a separate expand/restore control available. Characters blink and rock while working. Reduced-motion settings disable animation.

Campaign guidance is shared after both parties accept. The creator's campaign response hides the full brief before acceptance, and the agreement picker includes creators with accepted interest even if their public profile is later hidden.

`npm test` covers the existing workflows plus selected-context access, consultations, duplicate requests, timeouts, invitation gating, guidance access, agent switching and chat expansion. A live local Ollama run was verified with Spark consulting Cue. Hosted AI and the online pilot still need the user's provider and hosting choice.

For deployment, use a single Node service with persistent SQLite storage. Set NODE_ENV=production, COOKIE_SECURE=true and INVITED_EMAILS to the comma-separated invited addresses. Terminate HTTPS at the host's proxy. Server startup checks the pilot access configuration. Backups and public deployment are pending selection of hosting.

The sections below describe the original local editorial and marketplace workflows. The legacy template action remains available alongside the live agent chat.

A runnable creator studio, two-way marketplace and brand campaign workspace. Built from an empty authorized workspace for ALG-3. No existing source was accessible. The desktop landing page uses the approved Loopy logo with an outline-to-fill introduction, a black background, purple sections and yellow calls to action. Creator photography and video retain their original colors. The page includes a keyboard-accessible Create/Collaborate/Learn product tour, workflow explanations, practical guides, FAQs and sign-in. The film has a pause control, and the introduction and playback respect reduced-motion preferences.

## Run

Requires **Node.js 24+** (uses built-in `node:sqlite`). No runtime packages, service accounts, build step or credentials are required.

```sh
cp .env.example .env
node --env-file=.env src/server.js
```

Open http://127.0.0.1:3000. Create an account (password at least 12 characters). The database is created and the SQL migration applied automatically. The application contains no seeded accounts, customers or outcomes. Create a creator account and a brand account in separate browser profiles to try collaboration.

`npm start` also works with the defaults. `npm run dev` watches server code. Node currently labels its SQLite module experimental. In this restricted build environment Node required `OPENSSL_CONF=/dev/null` before commands because the system OpenSSL config was unreadable; that is an environment workaround, not a normal setup requirement.

## Try all three phases

1. Creator: save profile preferences in English, Roman Hindi or Devanagari Hindi. Public discovery and analytics consent both default **off**. Create a studio project, edit its hook/script/caption, save, then generate local ideas and explained hook feedback. Workflow runs persist with the project. Create an experiment; later update its publication link, timestamp, voice rating and time spent. Link a later experiment to prior learning.
2. Marketplace: publish only the intended profile fields. Filter discovery by role, city, category or language. A creator can send an application; a brand can send an invitation. Only its recipient can accept or decline. An interest is not a commercial commitment.
3. Brand: save a campaign brief and propose fixed agreement terms to a public creator. Both parties accept the fees, deliverables, usage rights, revision allowance and deadline. Creator submits content and optional delivery URL. Brand approves that specific version or requests changes. A new version is pending again; history remains available. Track payment separately, import manual observations, open the campaign report and download its JSON.
4. Privacy: export your records from Profile. Account deletion requires your password and exact confirmation. It immediately deletes the account and related records from the active database.

## Verification

Install the development-only test dependencies:

```sh
npm ci
node --test
node --check src/server.js
node --check src/app.js
node --check public/app.js
```

Six passing tests cover real HTTP requests, a JSDOM interface workflow, cross-user and role restrictions, CSRF, discovery opt-in, bilateral acceptance, version approval invalidation, stale reviews, independent payments, consent/missing analytics, export, deletion and SQLite persistence after reopening. Tests create isolated databases, never real production data.

Optional actual-browser smoke test:

```sh
npx playwright install chromium
node scripts/browser-smoke.mjs
```

The browser test includes desktop/mobile screenshots and an overflow assertion. It was **not verified here**: Chromium terminated before launching with macOS `SystemAppearance not found`. JSDOM tests passed but do not verify layout, visual quality, focus behavior or actual browser accessibility. No screenshots are offered as verified evidence.

## Architecture and boundaries

- `src/server.js`: HTTP entry point and environment configuration.
- `src/app.js`: authenticated JSON API, ownership/role checks, local editorial workflow, SQLite persistence.
- `migrations/001_initial.sql`: schema, checks, foreign keys, cascades and indexes. Startup is idempotent; future schema changes need numbered migrations and a migration ledger before release.
- `public/`: dependency-free browser interface, responsive CSS, reduced-motion support and escaped user content.
- `test/`: API and DOM workflow verification.

The brief suggested Next.js/TypeScript, Supabase/Postgres and LangGraph. The original edition used JavaScript/Node/SQLite to provide a runnable app with no configured external services. The current build uses a shared agent runtime in `src/agents.js` and a configurable model connection in `src/model.js`. Supabase/Postgres, LangGraph and external tracing are not configured. The persistent workflow is a local editorial template and rule-based feedback run. Do not represent it as AI generation. Hindi templates are starting points requiring native review; script scaffolding is English with the selected-language hook. Feedback is editorial judgment, never a probability of virality.

## API outline

All private endpoints require the HttpOnly session cookie. Mutations require JSON and the `X-CSRF-Token` returned by sign-in or `/api/me`. Identifiers are opaque server-generated IDs.

| Area | Endpoints |
| --- | --- |
| Auth | `POST /api/register`, `/api/login`, `/api/logout`; `GET /api/me` |
| Profile | `PUT /api/profile`; `GET /api/discovery?role=&city=&category=&language=` |
| Studio | `GET/POST /api/projects`; `PUT /api/projects/:id`; `GET/POST /api/projects/:id/workflow`; `GET/POST /api/projects/:id/experiments`; `PUT /api/experiments/:id` |
| Marketplace | `GET/POST /api/interests`; `PUT /api/interests/:id` |
| Campaigns | `GET/POST /api/campaigns`; `GET /api/campaigns/:id/report` |
| Agreements | `GET/POST /api/agreements`; `GET /api/agreements/:id`; `POST /api/agreements/:id/accept`; `PUT /api/agreements/:id/payment` |
| Content | `POST /api/agreements/:id/submissions`; `POST /api/submissions/:id/review` |
| Evidence | `GET/POST /api/metrics`; `GET /api/agreements/:id/metrics` |
| Privacy | `GET /api/export`; `DELETE /api/account` |
| Status | `GET /api/health` |

Metrics are imported one structured observation at a time, with platform, surface, definition, unit, timestamp, post age, paid/organic/unknown flag, sample size, missingness and evidence source. Ratio numerator/denominator and attribution-window notes are available. Missing values remain null. A measured value with zero denominator is rejected. No aggregate causal-lift calculation is made. Reports keep raw observations separate and offer rule-based next-step recommendations. There is no CSV parser, order-level deduplication engine or platform API ingestion.

## Privacy and security model

- Passwords use scrypt with random salts. Sessions use random tokens hashed in the database, expire after seven days, and use HttpOnly/SameSite=Strict cookies. Logout revokes the current session.
- Mutations require CSRF tokens; Origin is checked when present. Content Security Policy blocks external scripts and inline scripts/styles. Prepared statements bind all user values. Requests are bounded at 100 KB; auth attempts are limited per direct client address in memory.
- Every private lookup scopes ownership or agreement membership on the server. No client-side role claim is trusted. Role is fixed at registration.
- Public discovery exposes only ID, role, display name, language, category, city and bio. Email, private notes, drafts, experiments and private analytics never appear there.
- Campaign observations explicitly attached to an agreement are visible to its two parties. Private experiment observations stay owner-only. Consent withdrawal blocks new imports; existing records remain until account deletion.
- Deletion cascades through linked shared agreements, versions, reviews and metrics too. **Deleting a brand removes its campaigns; deleting a creator removes its agreements, including counterparty records attached to them.** The UI discloses this and recommends exporting first. Counterparty downloads and filesystem backups cannot be recalled. No statutory retention/archive design is implemented.
- The active database retains records until deletion. Export requests are logged while the account exists. There is no background retention scheduler or durable deletion log after the account is removed.

## Integration and production status

| Capability | Actual status |
| --- | --- |
| Local sign-in / persistence | Implemented and tested |
| LLM / LangGraph / tracing | Not connected; local templates only |
| Social analytics / posting | Manual creator-provided data and links only; no scraping or auto-publishing |
| Payments | Manually recorded status and evidence notes; no processing or verification |
| Hosting | Not deployed |
| Brand design | Approved circular-metal assets, palette and typography applied to the opening screen and workspace |

This is a local development implementation, not a production-ready service. Before public launch: choose hosting and managed database/auth, add email verification and password recovery, HTTPS/proxy configuration, shared rate limiting, abuse controls, automated backups and restore checks, a migration runner, accessibility/browser review, audit/retention policy, legal terms and rights review, load testing and operational monitoring. No services were purchased, messages sent, campaigns launched, money moved or production deployments made.

Agreement terms are immutable in this edition; changed terms require a new campaign agreement. Revision allowances are recorded but not automatically enforced or billed. Delivery tracks submitted links rather than file storage, malware scanning or independent publication verification. No in-app chat, notifications or campaign scheduling worker is provided. Recommendations describe workflow gaps, not autonomous paid distribution or spend optimization.

## Data operations

Local database files live under `data/`, excluded from source. Stop the server before copying the SQLite database and any WAL/SHM companions for backup; SQLite's online backup API is preferable for a running service. Store backups privately, define retention, and delete copies consistently when implementing a production deletion policy. Do not put real personal data in shared demo workspaces.

The source archive includes only source, migration, dependency lockfile, tests, `.env.example`, documentation and this guide. It excludes `.env`, database files, dependencies, browser binaries, caches, screenshots, build artifacts and credentials.
