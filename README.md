# BriefReady

Turn unclear client requests into clear project briefs.

## Tech Stack
- **Framework**: Next.js (App Router), TypeScript, Tailwind CSS
- **Database**: PostgreSQL with Prisma ORM
- **Validation**: Zod
- **Testing**: Vitest

## Prerequisites
- Node.js 24 LTS (`.nvmrc`)
- npm 11+
- Docker & Docker Compose (for local PostgreSQL)

## Local Setup
1. Copy `.env.example` to `.env` and set secrets (`RATE_LIMIT_SALT`, etc.):
   ```bash
   cp .env.example .env
   ```
2. Start PostgreSQL:
   ```bash
   docker compose up -d
   ```
3. Install dependencies, generate Prisma client, and run migrations:
   ```bash
   npm install
   npx prisma generate
   npx prisma migrate deploy
   ```
4. Run tests:
   ```bash
   npm test
   # With PostgreSQL running, also run DB integration tests:
   RUN_DB_TESTS=1 npm test
   ```
5. Start development server:
   ```bash
   npm run dev
   ```

## Security & Log Redaction
- **URL-Path Token Redaction**: Client link tokens are exchanged on first load for an `httpOnly` session cookie and redirected to a clean URL. Configure your reverse proxy, host, and monitoring/APM logs to redact or strip token query/path segments on `/c/*` routes so raw tokens are never persisted in access logs.
- **Token Storage**: Only SHA-256 hashes of session, password-reset, and client-link tokens are stored in PostgreSQL; raw tokens are never logged or persisted.

## Database Backup & Recovery
- **Backup**:
  ```bash
  docker exec briefready_postgres pg_dump -U briefready -Fc briefready > briefready_backup.dump
  ```
- **Restore**:
  ```bash
  docker exec -i briefready_postgres pg_restore -U briefready -d briefready --clean --if-exists < briefready_backup.dump
  ```

## Known Limitations
- Multi-user project sharing is not supported (each project has a single owner).
- Data retention and deletion policy automation is not included.
- Deployment infrastructure (IaC/CI/CD) is not included.
- Advanced custom PDF layout themes are not included.
