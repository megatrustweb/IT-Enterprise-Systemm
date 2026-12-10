# IT Enterprise System

Internal enterprise platform for Mega Trust — a Next.js application that brings the
company's operations into one place: WhatsApp inbox and campaigns, a call center and
CRM, HR, assets and custodies, invoicing, moderation, and admin tooling.

> **Private repository.** Not for public distribution.

---

## Stack

| Layer | Technology |
|-------|------------|
| Framework | Next.js 15 (App Router) |
| Language | TypeScript / React 18 |
| Database | Supabase (self-hosted, PostgreSQL) |
| Process manager | pm2 (production) |
| Runtime | Node.js 20 |

---

## Local development

**Prerequisites:** Node.js 20+ and npm.

```bash
# 1. install dependencies
npm install

# 2. create your environment file
cp .env.example .env
#    then fill in the values (ask an admin for the real ones — never commit .env)

# 3. run the dev server
npm run dev          # http://localhost:3000
```

### Scripts

| Command | What it does |
|---------|--------------|
| `npm run dev` | Start the development server (hot reload) |
| `npm run build` | Production build |
| `npm run start` | Serve a production build |
| `npm run lint` | Run the linter |

---

## Project structure

```
src/
  app/
    api/          REST endpoints (Next.js route handlers)
    dashboard/    internal workspaces (call center, CRM, HR, assets, invoices, …)
    login/        authentication
    embed/        pages embedded by Odoo (iframe)
    m/            mobile-web views
    invoices/     invoice pages
  lib/            shared logic (auth, rbac, db clients, integrations)
public/           static assets
supabase/         database-related files
whatsapp-gateway/ the WhatsApp gateway service (has its own README)
.github/workflows CI and deployment pipelines
```

Secrets and runtime state are **never** committed: `.env` (environment variables) and
`.data/` (runtime files) are git-ignored.

---

## Branches & deployment

This repository deploys to production automatically. The flow:

```
edit locally → push `development` → open a Pull Request → review → merge to `main` → auto-deploy
```

- **`development`** — the working branch. Pushing here runs a CI build-check.
- **`main`** — what is live in production. Merging here triggers a zero-downtime deploy
  (build in place, swap, `pm2 reload`, health check, automatic rollback on failure).

Moving code from `development` to `main` is a deliberate review step — the deploy itself
is the only automatic part.

> **Operating the server, the deploy key, manual deploy/rollback, and what to preserve
> when changing server access** are documented in the deploy handover runbook kept with
> the operations team. Read it before touching server access or the GitHub secrets.

---

## Conventions

- Keep `.env` out of git. Add new variables to `.env.example` (names only, no values).
- Branch off `development`, open a PR into `main`, let CI pass before merging.
- Runtime files live under `.data/` and are not part of the codebase.
