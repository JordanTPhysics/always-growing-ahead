# AGA

UK job search & employment marketplace (Next.js App Router).

## Phase 1 status

Foundations are in place:

- Auth.js (email/password + optional Google)
- `[locale]` routing with **next-intl** (`en` + `ar`, RTL-aware layout)
- MySQL schema + migration runner
- Repository data layer (`lib/db/repositories/*`)
- Worker / employer profile CRUD
- Job CRUD (list browse only — map search is Phase 2)
- Entitlement helpers ready for Stripe (Phase 3)

## Setup

Local devtesting uses MySQL on this machine. `DB_LOCAL=1` forces the app and the migration runner onto `127.0.0.1`, and hosted runtimes (Netlify, Lambda) ignore that flag.

1. Install MySQL Server and leave it listening on `127.0.0.1:3306`.
2. In `.env.local` set `DB_LOCAL=1`, `DB_HOST=127.0.0.1`, `DB_PORT=3306`, `DB_USER`, `DB_PASSWORD`, `DB_NAME=AGA`, and `MYSQL_ROOT_PASSWORD` (the root password from the installer).
3. Create the empty database and app login, apply schema migrations, then load a small local seed (one employer, two jobs, one worker, one news excerpt, one education card). These commands do not create application accounts:

```bash
npm run db:init-local
npm run db:migrate
npm run db:seed-local
```

4. For the IONOS VPS, run [`infra/install.sh`](infra/install.sh) (see [`infra/README.md`](infra/README.md)). Common Docker commands: [`infra/DOCKER.md`](infra/DOCKER.md).

5. Start the app:

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) (redirects to `/en`).

### Dev-only tier switch (until Stripe)

```bash
curl -X POST http://localhost:3000/api/dev/set-tier \
  -H "Content-Type: application/json" \
  --cookie "..." \
  -d "{\"tier\":\"advanced\"}"
```

In development, job posting is allowed without Advanced so Phase 1 CRUD is usable.

## Scripts

| Script | Purpose |
|---|---|
| `npm run dev` | Next.js dev server |
| `npm run build` | Production build |
| `npm run db:init-local` | Create the local `AGA` database and app login (`DB_LOCAL=1`) |
| `npm run db:migrate` | Apply `lib/db/migrations/*.sql` |
| `npm run db:seed-local` | Insert a small local browse set. No user accounts |
