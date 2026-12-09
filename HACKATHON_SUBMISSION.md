# BriefReady — Hackathon Submission Package

**Repository:** https://github.com/ShrishanthBuilds/BriefReady.git  
**Live Website:** https://briefready-lbo2.onrender.com  

---

## 1. Round 1 — The Plan

### Problem Definition & Evidence
Freelancers and small teams frequently receive unstructured project requests via email or chat (for example: *"Build a modern e-commerce website quickly."*). These requests omit critical scope details—pages, core features, product count, payment methods, content ownership, budget, and concrete deadlines. When builders or generic AI tools silently guess those missing details, clients and freelancers end up with mismatched expectations, rework, and scope creep.

### Target Users & Organisational Setting
- **Freelancers & Independent Builders:** Need to convert vague client messages into verified, sign-off-ready project briefs before starting implementation outside BriefReady.
- **Clients:** Often non-technical; need plain-language clarifying questions tailored to their comfort level without technical jargon.
- **Organisational Setting:** Solo freelancer–client intake and scoping workflows (single owner per project, optional submitting client account or one-time client link).

### Research & Supporting Observations
- Analysis of typical client intake prompts (e.g., *"Build a modern e-commerce website quickly"*) shows two recurring failure modes:
  1. **Vague adjectives/urgency words** (`modern`, `simple`, `fast`, `quickly`, `ASAP`, `affordable`) are mistaken for concrete specifications or deadlines.
  2. **Implicit feature assumptions** (assuming `"e-commerce"` confirms Stripe payments, shipping rules, or user accounts) create unverified scope.

### Proposed Solution, Value Proposition & End-to-End Workflow
BriefReady separates **verified facts** from **interpretations** and never presents an assumption as a confirmed requirement:
1. **Request Intake:** Either a client selects a registered freelancer (with optional mobile-number call consent) and submits a request, or a freelancer pastes a raw client email/message. The original text is stored verbatim and never modified.
2. **AI Extraction & Evidence Verification:** AI extracts 10 requirement/context groups, flags vague terms, and proposes internal clarifying questions. A server-side verifier checks every `Confirmed` or `Unclear` quote against normalized client text and runs a 2nd-pass semantic check to downgrade inferred claims.
3. **Client Technical Comfort Rating Gate (`0–10` or `Prefer not to say`):** Before seeing any questions, the client answers a single plain-language comfort rating (with a `"no wrong answer"` note). Questions are filtered server-side (`none` for all, `basic` for `4–10`, `technical` for `8–10`) and capped at `MAX_QUESTIONS_PER_ROUND = 6`.
4. **Clarification, Lock-Fenced Re-analysis & Contradictions:** Clients answer via authenticated intake or a secure one-time link (`/c/[token]` → `httpOnly` session cookie). Re-analysis acquires a versioned lock (`LOCKED_ANALYSIS` → `HELD_FOR_REVIEW`), records exact answer versions in `AnalysisAnswer`, and flags contradictions neutrally without silently picking a winner.
5. **Editable Brief, Decisions & Confirmation (`Brief Ready`):** The freelancer edits the 19-section brief (autosave with optimistic concurrency), ticks deliverables, records explicit `accept` / `defer` / `exclude` decisions (with blocking risk acknowledgement) for every unresolved item, confirms scope (`Brief Ready`), and exports a Unicode multi-page PDF.

### Planned Features, Tech Stack & Data Sources
- **Frontend:** Next.js 15 (App Router), React 19, TypeScript, Tailwind CSS v4.
- **Backend & Database:** Next.js Route Handlers, PostgreSQL 16 (Docker Compose), Prisma 6 ORM, Zod validation.
- **Auth & Security:** Email/password (`scrypt`), Google OAuth2, `httpOnly` + `sameSite=lax` cookies, CSRF + Origin checks, SHA-256 hashed tokens, persistent HMAC-SHA-256 rate-limit buckets.
- **AI Layer:** OpenAI-compatible API via environment variables + deterministic `DEMO MODE` when no API key is configured.
- **PDF Export:** `pdf-lib` + `@pdf-lib/fontkit` + `dejavu-fonts-ttf` (no headless browser required).

### Responsible-Design Considerations (Privacy, Security & Human Oversight)
- **Human-in-the-loop:** BriefReady never auto-confirms scope or auto-publishes AI summaries; the freelancer must review and confirm every unresolved item.
- **Prompt-injection defense:** Untrusted client text is delimited inside `<untrusted_client_data>` tags; the AI has no tools/network access and outputs schema-validated JSON only.
- **Privacy & Isolation:** Cross-user access to any project or nested resource returns `404`; client view never exposes internal AI analysis or freelancer notes; mobile number is shared only on explicit client consent.

### Development Plan & Role Allocation
Built in 7 incremental, test-verified stages:
1. Stage 1: Database schema & migrations, auth, CSRF, ownership isolation, lock fencing, rate limiting.
2. Stage 2: Landing page, real-data dashboard, new project intake, auth UI.
3. Stage 3: Roles, Google OAuth, client intake with mobile consent, AI engine, evidence verification.
4. Stage 4a: Rating gate, server-side question filtering, budget parsing, manual fallback, custom questions.
5. Stage 4b: Public client links, `httpOnly` sessions, security headers, idempotent submissions, notifications.
6. Stage 4c: Snapshot re-analysis, contradiction detection, answer withdrawal (`EvidenceWithdrawal`), quick demo login.
7. Stage 5–6: 19-section brief editor, optimistic concurrency, checklist, item decisions, `Brief Ready` confirmation, Unicode PDF export, documentation.

---

## 2. Round 2 — The Build (Architecture, Libraries & 3 Named Improvements)

### Repository & Live Demo
- **Live Deployed Website:** https://briefready-lbo2.onrender.com
- **Source Repository:** https://github.com/ShrishanthBuilds/BriefReady.git
- **Architecture & API Docs:** See [README.md](README.md) for the full endpoint table, security headers, and backup/restore instructions.

### Three Key Improvements Planned & Delivered
1. **Anti-Hallucination Quote Verification & 2nd-Pass Semantic Support Check** (`src/lib/ai/evidence.ts`):
   - Normalizes Unicode (NFC), whitespace, and curly/straight quotes before verifying substring match offsets against stored client text.
   - A separate validation pass downgrades inferred `Confirmed` claims (e.g., `"e-commerce website"` never confirms Stripe payments; `"quickly"` never confirms a deadline).
2. **Server-Enforced Client Technical Comfort Rating Gate** (`src/lib/questions.ts`, `src/app/api/client/rating/route.ts`):
   - Clients first answer `0–10` or `Prefer not to say` (logged append-only in `RatingHistory`).
   - Ratings `0–3` and `Prefer not to say` receive zero technical/jargon questions; forged requests for restricted questions are rejected server-side (`403`).
3. **Lock-Fenced Snapshot Re-analysis & Unicode Multi-Page PDF Export** (`src/lib/locks.ts`, `src/lib/reanalysis.ts`, `src/lib/pdf.ts`):
   - Monotonic `lockVersion` fencing (`OPEN` → `LOCKED_ANALYSIS` → `HELD_FOR_REVIEW`) prevents stale worker commits and blocks edits during review.
   - `pdf-lib` + `DejaVuSans` embeds Unicode fonts directly (tested with accented Latin and Cyrillic across multiple pages) without requiring a headless browser.

### APIs, AI Models & Libraries Used
- **Frameworks/Libraries:** `next` (`15.5.29`), `react` (`19.1.0`), `typescript` (`5.8.3`), `tailwindcss` (`4.1.3`), `zod` (`3.24.2`), `@prisma/client` / `prisma` (`6.19.3`), `lucide-react`, `pdf-lib`, `@pdf-lib/fontkit`, `dejavu-fonts-ttf`, `vitest`.
- **External Services (Configurable via `.env`):** PostgreSQL 16 (Docker), Google OAuth2 (`accounts.google.com` / `oauth2.googleapis.com`), OpenAI-compatible Chat Completions API (optional; deterministic `DEMO MODE` when `AI_API_KEY` is unset).

---

## 3. Round 3 — The Finish (Testing, Security & Roadmap)

### Testing & Reliability Evidence
All checks were executed locally against PostgreSQL (`briefready_postgres`) and Next.js production build:
- **Automated Test Suite (`$env:RUN_DB_TESTS="1"; npm test`):** **37 / 37 tests passed** across 11 test files:
  - Unit tests: `stage1-security.test.ts` (7), `stage3-ai-evidence.test.ts` (7), `stage4a-rating.test.ts` (3), `stage6-pdf-edge.test.ts` (2).
  - PostgreSQL integration tests: `stage1-db.test.ts` (5), `stage2-pages-api.test.ts` (2), `stage3-analysis.test.ts` (2), `stage4a-questions.test.ts` (2), `stage4b-links.test.ts` (3), `stage4c-locks-reanalysis.test.ts` (3), `stage5-brief-confirm.test.ts` (1).
- **Static Checks & Build:** `npm run typecheck`, `npm run lint`, and `npm run build` (45 routes) passed with 0 errors.
- **Browser Responsive Verification (`http://localhost:3000`):** Verified end-to-end flows across Desktop (`1280×800`), Tablet (`768×1024`), and Phone (`375×812`) with zero console errors and zero horizontal overflow, including PDF download (`200 application/pdf`, `brief-v1.pdf`).

### Privacy, Security & Accessibility Summary
- `httpOnly` + `sameSite=lax` session cookies with session rotation on login and revocation on logout.
- Strict `ownerId` ownership checks on every project and nested resource (`404` for unauthorized users).
- Public `/c/*` and `/api/client/*` routes enforce `Content-Security-Policy` (`frame-ancestors 'none'`, no third-party scripts), `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `X-Robots-Tag: noindex, nofollow`, CSRF tokens, `Origin` checks, and hashed `RateLimitBucket` limits.
- Semantic HTML labels, `role="alert"` / `role="status"` live announcements, and mobile-first responsive layout.

### Known Limitations & Future Roadmap
- **Known Limitations:** Single freelancer owner per project (no multi-user team sharing), no automated data retention/deletion policy, no deployment IaC/CI/CD pipeline, and single clean PDF theme.
- **Future Roadmap:** Hosted deployment with managed PostgreSQL, multi-member agency workspaces, custom PDF branding templates, and automated retention policies.

---

## 4. Submission Integrity & Disclosures
- **AI Assistance Disclosure:** This project was designed and built with AI coding assistance (Google Antigravity) across architecture, TypeScript/Next.js implementation, Prisma migrations, and automated Vitest test suites, with all code reviewed, executed, and verified in terminal and browser runs.
- **Open-Source Libraries & Services:** All third-party packages are standard open-source npm dependencies listed in [package.json](package.json). No pre-existing proprietary templates or external closed-source codebases were reused.
- **Team Contributions:** *(Fill in your team member names/roles here before submitting to the hackathon portal.)*
