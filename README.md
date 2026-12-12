# BriefReady

Turn unclear client requests into clear project briefs.

BriefReady helps freelancers and clients align on project scope before development begins. It separates verified facts from interpretations, extracts vague wording, adapts clarifying questions to the client's technical comfort rating (`0–10` or `Prefer not to say`), supports versioned briefs and explicit scope decisions, and exports Unicode multi-page PDFs.

---

## Tech Stack
- **Framework**: Next.js 15 (App Router), React 19, TypeScript
- **Styling**: Tailwind CSS v4
- **Database**: PostgreSQL 16 + Prisma 6 ORM (`docker-compose.yml` locally)
- **Validation**: Zod
- **PDF Export**: `pdf-lib` + `@pdf-lib/fontkit` + `dejavu-fonts-ttf` (no headless browser required)
- **Testing**: Vitest

---

## Prerequisites & Setup
- Node.js 24 LTS (`.nvmrc`)
- npm 11+
- Docker & Docker Compose (for PostgreSQL)

### Exact Setup & Run Commands
```powershell
cd C:\Users\mdnik\.gemini\antigravity\scratch\briefready
copy .env.example .env
docker compose up -d --wait
npm install
npx prisma generate
npx prisma migrate deploy
$env:RUN_DB_TESTS="1"; npm test
npm run build
npm run start
```
Open `http://localhost:3000`.

### Optional Real-Model Evaluation (Non-Deterministic)
```powershell
$env:AI_API_KEY="your-key"
node scripts/eval-real-model.mjs
```

---

## Architecture Overview
- **Auth & Roles (`src/lib/auth.ts`, `src/app/api/auth/*`)**:
  - Supports `FREELANCER` and `CLIENT` roles via email/password (`scrypt` hashing, `httpOnly` + `sameSite=lax` cookies, session rotation on login, CSRF token + `Origin` verification) and Google OAuth (`/api/auth/google`, `/api/auth/google/callback`).
  - Quick Demo Login (`/api/auth/demo-login`) can be disabled in production with `DISABLE_DEMO_LOGIN=1`.
- **AI Engine & Evidence Verification (`src/lib/ai/*`)**:
  - OpenAI-compatible provider (`AI_BASE_URL`, `AI_API_KEY`, `AI_MODEL`) with `<untrusted_client_data>` prompt-injection delimiting, Zod schema validation, normalized substring quote verification (`NFC`, whitespace, curly quotes), and 2nd-pass semantic support checks.
  - Falls back to deterministic, clearly badged `DEMO MODE` only when `AI_API_KEY` is blank. Never falls back to demo data on provider errors.
- **Rating Gate & Question Filtering (`src/lib/questions.ts`)**:
  - Server-enforced rating gate (`0–10` or `prefer_not_to_say`, append-only `RatingHistory`).
  - Technical level filtering: `none` (all), `basic` (`4–10`), `technical` (`8–10`), capped at `MAX_QUESTIONS_PER_ROUND = 6`.
  - Versioned `Answer`s enforced by PostgreSQL partial unique index `Answer_questionId_isCurrent_key`.
- **Client Links, Lock Fencing & Re-analysis (`src/lib/client-links.ts`, `src/lib/locks.ts`, `src/lib/reanalysis.ts`)**:
  - 32+ byte random tokens stored as SHA-256 hashes; exchanged for `httpOnly` `ClientSession` cookies (max 5 active sessions/link, `min(24h, link.expiresAt)`).
  - Transactional `lockVersion` fencing (`OPEN` → `LOCKED_ANALYSIS` → `HELD_FOR_REVIEW`), `AnalysisAnswer` snapshot join table, contradiction detection, and immutable `EvidenceWithdrawal`.
- **Brief Editor, Decisions & PDF (`src/lib/brief.ts`, `src/lib/pdf.ts`)**:
  - 19-section editable brief with debounced autosave, optimistic concurrency conflict resolution, `contentHash`-deduplicated `BriefVersion`, `accept`/`defer`/`exclude` item decisions, append-only `BriefConfirmation`, and Unicode PDF export.
  - Brief sections are generated from extracted requirement categories (features, deadlines, client/freelancer responsibilities, constraints), and a clean draft is refreshed automatically when an analysis is accepted.

### Automation & Backend Logic
- **Auto-analysis on creation**: `POST /api/projects` with `autoAnalyze: true` runs the initial analysis immediately, so a new project arrives with requirements and questions.
- **Safe auto-accept**: analyses with no contradictions, no AI downgrades, and no failed provenance checks are accepted automatically. Flagged analyses stay in `PENDING_REVIEW` for a human.
- **Auto re-analysis after client answers**: when a client submits answers through a link, a locked re-analysis runs after the response is sent, then auto-accepts when safe. No "Re-run analysis" click required.
- **One-call summary approval + link**: `POST /api/projects/[id]/summary` accepts `generateLink: true`, returning the one-time client URL in the same response.
- **Bulk decisions**: `POST /api/projects/[id]/decisions` accepts `{ decisions: [...] }` and applies them atomically; "Accept All Non-Blocking" uses a single request.
- **Confirmation defaults**: `POST /api/projects/[id]/confirm` auto-accepts unresolved non-blocking items (with an audit reason). Blocking items still require explicit acknowledgement.

---

## API Reference
| Endpoint | Methods | Purpose |
| --- | --- | --- |
| `/api/auth/register`, `login`, `logout`, `me`, `demo-login` | `GET`/`POST` | Freelancer & client authentication |
| `/api/auth/google`, `/api/auth/google/callback` | `GET` | Google OAuth2 sign-in |
| `/api/auth/password-reset`, `confirm` | `POST` | Password reset flow |
| `/api/freelancers` | `GET` | List registered freelancers for client intake |
| `/api/projects` | `GET`/`POST` | List owned/client projects or create new project (`autoAnalyze` optional) |
| `/api/projects/[id]` | `GET` | Project details (ownership-checked; client view strips internal data) |
| `/api/projects/[id]/analyze` | `POST`/`PATCH`/`DELETE` | Run AI analysis / re-analysis, accept/reject, cancel hold |
| `/api/projects/[id]/requirements/[reqId]` | `GET`/`PATCH`/`DELETE` | Soft-edit or soft-delete requirement |
| `/api/projects/[id]/vague-terms/[termId]` | `PATCH` | Resolve/reopen vague term |
| `/api/projects/[id]/rating` | `POST` | Submit technical comfort rating |
| `/api/projects/[id]/questions` | `GET`/`POST` | Filtered round questions & custom questions |
| `/api/projects/[id]/answers` | `POST` | Submit answers (`text`, `not_sure`, `you_decide`, `skip`) |
| `/api/projects/[id]/summary` | `POST` | Save/approve neutral public summary (optionally generate client link) |
| `/api/projects/[id]/links` | `GET`/`POST`/`DELETE` | List, generate/reopen, or revoke client links |
| `/api/projects/[id]/brief` | `GET`/`PATCH`/`POST` | Get, autosave (optimistic concurrency), or version brief |
| `/api/projects/[id]/brief/pdf` | `GET` | Download Unicode PDF for a saved brief version |
| `/api/projects/[id]/deliverables` | `GET`/`POST`/`PATCH` | Manage deliverables checklist |
| `/api/projects/[id]/decisions` | `GET`/`POST` | Record `accept`/`defer`/`exclude` decisions (single or bulk) |
| `/api/projects/[id]/confirm` | `POST` | Confirm scope (`Brief Ready`) & close active client link |
| `/api/notifications` | `GET`/`PATCH` | List & mark in-app notifications read |
| `/c/[token]` | `GET` | Exchange raw link token for `httpOnly` session cookie |
| `/api/client/session`, `rating`, `submit`, `withdraw` | `GET`/`POST` | Public client clarification endpoints |

---

## Security & Log Redaction
- **URL-Path Token Redaction**: Client link tokens are exchanged on `GET /c/[token]` for an `httpOnly` cookie and redirected to `/c/session`. Configure reverse proxies, hosts, and monitoring/APM tools to redact `/c/*` path segments in access logs so raw tokens are never logged.
- **Public Security Headers**: `/c/*` and `/api/client/*` set `Content-Security-Policy` (`frame-ancestors 'none'`, no third-party scripts), `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, and `X-Robots-Tag: noindex, nofollow`.
- **Rate Limiting**: Persistent `RateLimitBucket` with HMAC-SHA-256 hashed keys (`RATE_LIMIT_SALT`) and atomic PostgreSQL increments.

---

## Database Backup & Recovery
```bash
# Backup
docker exec briefready_postgres pg_dump -U briefready -Fc briefready > briefready_backup.dump

# Restore
docker exec -i briefready_postgres pg_restore -U briefready -d briefready --clean --if-exists < briefready_backup.dump
```

---

## Known Limitations
- Multi-user project sharing is not built (each project has one freelancer owner and optional submitting client).
- Automated data retention and deletion policies are not built.
- Deployment infrastructure (IaC / CI/CD) is not included.
- Advanced custom PDF layout themes are not included.
