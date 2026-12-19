# Loopy — creator and brand workspace

## Current development build

Run `npm start` with Node 24+. The local `.env` connects the agent chats to Ollama at `127.0.0.1:11434`, using the installed `gemma3:1b` model. Start Ollama before sending a message. AI_URL, AI_MODEL and AI_API_KEY can select another compatible chat-completions service. The model key stays on the server.

From Overview, creators open Spark to draft content, get feedback or combine both in one conversation. Create and Coach are starter prompts. Brands open Kin to draft campaigns, find public creators and prepare invitations. The server assigns the agent from the signed-in role.

Each account has its own timeline. Open earlier messages to find past work, and use Continue in Spark on a Cue reply to carry its selected records into a follow-up. Past Cue messages retain their original attribution. The model uses up to three relevant completed turns and attachments the account can still access.

Open generated drafts in the project or campaign editor to review the fields before saving. Brands preview and send invitations explicitly. Campaign guidance is shared only after both parties accept the agreement. Both account roles can use Discover and manage their collaborations in the workspace.

Open Spark or Kin → **Loops** to save a reusable task, run it now, schedule it daily or weekly, or respond to a project save or new campaign. See [how Loops work](AGENT-CONCEPT.md#loops-for-spark-and-kin). Keep the server running for automatic replies.

Regular chat uses one model call. Loops can use two calls including an editorial check. Failed or interrupted runs expose a retry action, and a restart marks unfinished runs as interrupted. The default development limit is 60 runs per account per day. Click the dock character to open chat or double-click to expand it. Reduced-motion settings disable animation.

`npm test` covers role routing, Cue continuations, selected-context access, duplicate requests, timeouts, reviewed draft handoffs, invitation sending and chat expansion.

For deployment, use a single Node service with persistent SQLite storage. Set NODE_ENV=production, COOKIE_SECURE=true and INVITED_EMAILS to the comma-separated invited addresses. Terminate HTTPS at the host's proxy. Server startup checks the pilot access configuration. Backups and public deployment are pending selection of hosting.

The sections below describe the original local editorial and marketplace workflows. The legacy template action remains available alongside the live agent chat.

A runnable creator studio, two-way marketplace and brand campaign workspace. Built from an empty authorized workspace for ALG-3. No existing source was accessible. The desktop landing page uses the approved Loopy logo with an outline-to-fill introduction, a black background, purple sections and yellow calls to action. Creator photography and video retain their original colors. The page includes a keyboard-accessible Create/Collaborate/Learn product tour, workflow explanations, practical guides, FAQs and sign-in. The film has a pause control, and the introduction and playback respect reduced-motion preferences.

## Run

Requires **Node.js 24+** (uses built-in `node:sqlite`). Run `npm ci` to install dependencies. No service accounts or build step are required.

```sh
cp .env.example .env
node --env-file=.env src/server.js
```

Open http://127.0.0.1:3000. Create an account (password at least 12 characters). The database is created and the SQL migration applied automatically. The application contains no seeded accounts, customers or outcomes. Create a creator account and a brand account in separate browser profiles to try collaboration.

`npm start` also works with the defaults. `npm run dev` watches server code. Node currently labels its SQLite module experimental. In this restricted build environment Node required `OPENSSL_CONF=/dev/null` before commands because the system OpenSSL config was unreadable; that is an environment workaround, not a normal setup requirement.

## Local Spark Reel demo

Use Node 24+, `npm ci`, and FFmpeg with ffprobe, libx264 and AAC on PATH. The canvas package draws the test labels and caption. Run `npm start`, sign in as a creator at http://127.0.0.1:3000 and open Spark → Make a Reel. This flow works offline without Ollama.

- Use the three generated test cards with tones, or replace them with MP4 clips (H.264 + AAC, 0.5–30 seconds, up to 2,073,600 pixels and 12 MiB each).
- Make first cut takes the opening 3 seconds or less from each clip in order and center-crops to 540 × 960. The caption is editable sample text, up to 36 printable ASCII characters excluding angle brackets.
- Play the preview, edit the caption, save, and approve v2. Save another edit to try v3. Export approved v2 and download MP4 and SRT. The project dropdown reopens prior Reels. Approval here only affects your Reel.
- The single Node service stores source clips and rendered revisions in private SQLite rows. Export references the approved render directly. Account deletion cascades to the media. For local testing use trusted clips and allow disk space for each revision.

Run `node --test test/reels.test.js` for the HTTP and restart checks and `node scripts/reel-smoke.mjs` with Google Chrome installed for playback, download and probe checks. Both use isolated accounts. The browser test writes to ignored `artifacts/reel/`.

### Director Diff

On an existing Neutral draft, enter “Make it warmer and keep my opening line.” in Ask Spark, then choose Preview edit. Switch between A and B and play the first three seconds. Warm affects the entire picture, including the opening. It copies the audio and keeps the caption and cut timings. Keep original dismisses the preview. Apply saves the proposed MP4 as a new draft. Undo Warm restores the parent as another draft. Approval remains separate.

Run `node scripts/reel-smoke.mjs --director` to include the two-tab conflict, failure recovery, A/B playback, decoded audio and approved file hash checks. The script uses an isolated in-memory database.

### Packing edit in Spark

With Ollama running locally and the smaller model installed, run `SPARK_MODEL=gemma3:1b npm start`. Spark's optional planner uses only loopback Ollama with a 90-second limit. The chat model and credentials are separate. Leaving SPARK_MODEL unset preserves the original Warm-only action. The other supported local model is `qwen2.5-coder:7b`.

Open Spark → Make a Reel → New Reel → Make packing demo. The three illustrated clips and synthetic line are local fixtures. Regenerate them on macOS with `node scripts/packing-fixtures.mjs`. The planner receives timeline data, caption, locks and authored observations tied to exact fixture bytes. Other uploads have no inferred shot descriptions. Neither footage nor frame samples are sent to a cloud provider.

Choose Preview edit with the prefilled request. Compare A and B using Play first 3 seconds. In Refine, enter “Keep my original first shot, just make the captions bigger.” and choose Revise preview. Apply creates a draft and Undo edit restores the parent in another revision. The original caption stays on screen for the entire cut, including after speech ends. Only the opening picture is replaced, so the source shot also appears in its original closing slot.

- `node scripts/packing-smoke.mjs --interactive` runs the same app on http://127.0.0.1:3013 with temporary accounts and scripted, labeled offline responses for the two demo phrases. This mode does not run AI.
- `node scripts/packing-smoke.mjs` exercises the browser flow offline and writes the comparison files, scripted decisions and revision evidence in `artifacts/packing-offline/`.
- `node --test test/edit-plan.test.js` covers invalid results, unavailable evidence, stale and out-of-order results, replay and privacy. The optional `--live` flag on the packing smoke script uses SPARK_MODEL (default gemma3:1b) with Ollama and local test data only.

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

All private endpoints require the HttpOnly session cookie. Mutations use JSON (MP4 bytes for Reel uploads) and the `X-CSRF-Token` returned by sign-in or `/api/me`. Identifiers are opaque server-generated IDs.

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
| LLM / LangGraph / tracing | Configurable chat model and SQLite Loops worker. No LangGraph or external tracing. |
| Social analytics / posting | Manual creator-provided data and links only; no scraping or auto-publishing |
| Payments | Manually recorded status and evidence notes; no processing or verification |
| Hosting | Not deployed |
| Brand design | Approved circular-metal assets, palette and typography applied to the opening screen and workspace |

This is a local development implementation, not a production-ready service. Before public launch: choose hosting and managed database/auth, add email verification and password recovery, HTTPS/proxy configuration, shared rate limiting, abuse controls, automated backups and restore checks, a migration runner, accessibility/browser review, audit/retention policy, legal terms and rights review, load testing and operational monitoring. No services were purchased, messages sent, campaigns launched, money moved or production deployments made.

Agreement terms are immutable in this edition; changed terms require a new campaign agreement. Revision allowances are recorded but not automatically enforced or billed. Delivery tracks submitted links rather than file storage, malware scanning or independent publication verification. No in-app chat, notifications or campaign scheduling worker is provided. Recommendations describe workflow gaps, not autonomous paid distribution or spend optimization.

## Data operations

Local database files live under `data/`, excluded from source. Stop the server before copying the SQLite database and any WAL/SHM companions for backup; SQLite's online backup API is preferable for a running service. Store backups privately, define retention, and delete copies consistently when implementing a production deletion policy. Do not put real personal data in shared demo workspaces.

The source archive includes only source, migration, dependency lockfile, tests, `.env.example`, documentation and this guide. It excludes `.env`, database files, dependencies, browser binaries, caches, screenshots, build artifacts and credentials.
