# Host it like the maintainer: GitHub Actions

How the maintainer's installation runs: two isolated stacks (production and preview) on one server, deployed by GitHub Actions on every release and every pull request, with the frontend on Cloudflare Pages. Each stack is an ordinary installation as described in [Host Examance](hosting.md); this page covers only what the pipeline adds. Read that page first.

Examance ships as two artefacts that always carry **the same version number, deployed at the same time**:

- **Frontend** — static SvelteKit build on Cloudflare Pages.
- **Backend** — Docker image on GHCR, run as a `docker compose` stack on an SSH-reachable server.

There are two fully independent instances, **production** and **preview**.

| | Production | Preview |
|---|---|---|
| Trigger | GitHub Release published | Non-draft PR opened / pushed to |
| Version | `1.4.0` (from the release tag) | `1.4.0-PR#123 [18.08.2026 \| 14:32]` (latest release + PR number + build timestamp) |
| Frontend branch | `release` | `preview` |
| Pages environment | Production | Preview |
| Image tag | `ghcr.io/…/examance-backend:1.4.0` + `:latest` | `…:sha-<full-sha>` + `:preview` |
| Compose project | `examance-prod` | `examance-preview` |
| Loopback port (`APP_PORT`) | `9002` in the template | `9001` in the template |
| Volumes | `examance-prod_pg_data`, `examance-prod_latex_formats`, `examance-prod_blob_data`, `examance-prod_restic_cache` | `examance-preview_pg_data`, `examance-preview_latex_formats`, `examance-preview_blob_data`, `examance-preview_restic_cache` |
| Files CI writes | `docker-compose.deploy.yml`, `restore-backup.sh` (next to `.env`) | same |
| Server env file | `$DEPLOY_APP_DIR/prod/.env` | `$DEPLOY_APP_DIR/preview/.env` |

Publishing a GitHub Release is the **only** action needed to ship production. Nothing else is manual.

### Copy this setup

1. Fork the repository. The backend image is pushed to `ghcr.io/<owner>/examance-backend`, so nothing names the maintainer there.
2. On the server, set up one directory per stack, each with its own `.env` ([section 6](#_6-two-stacks-on-one-server)).
3. In the repository: the `DEPLOY_*` secrets, and the environments `production` and `preview` with their variables ([section 5](#_5-secrets-and-variables)). Set `BACKEND_PUBLIC_URL` in both: the workflows fall back to the maintainer's API addresses.
4. Create the Cloudflare Pages project for `frontend/` with your own custom domains and build variables ([Cloudflare Pages](#cloudflare-pages-dashboard-managed)).
5. Optional: the documentation site ([Documentation site](#documentation-site-issue-174)).
6. Publish a release. It builds the image, pushes `release`, deploys production and records `VERSION` on the default branch.

---

## 1. Topology

```mermaid
flowchart LR
  subgraph GH["GitHub"]
    REL["Release published<br/>tag v1.4.0"]
    PR["Non-draft PR<br/>opened / synchronize /<br/>reopened / ready_for_review"]
  end

  subgraph WF["Workflows"]
    WREL["deploy-release.yml"]
    WPRE["deploy-preview.yml"]
  end

  REL --> WREL
  PR --> WPRE

  WREL -->|"write VERSION,<br/>commit to main,<br/>force-push"| BREL["branch: release"]
  WPRE -->|"force-push PR head"| BPRE["branch: preview"]

  BREL --> CFP["Cloudflare Pages<br/>Production"]
  BPRE --> CFV["Cloudflare Pages<br/>Preview"]

  WREL -->|"build --build-arg APP_VERSION"| GHCR[("ghcr.io/valentinherrmann/<br/>examance-backend")]
  WPRE -->|"build --build-arg APP_VERSION"| GHCR

  GHCR --> SRV

  subgraph SRV["SSH host — one machine"]
    SP["compose -p examance-prod<br/>127.0.0.1:8000"]
    SV["compose -p examance-preview<br/>127.0.0.1:8001"]
  end

  WREL -.->|"ssh: pull, migrate, up -d"| SP
  WPRE -.->|"ssh: pull, migrate, up -d"| SV

  CFP -->|"HTTPS /api/v1"| SP
  CFV -->|"HTTPS /api/v1"| SV
```

Each environment is a complete, isolated stack. The compose **project name** namespaces both container names and named volumes, so the two databases can never collide and **no preview process can reach production data**.

```mermaid
flowchart TB
  NG["Caddy<br/>(managed on the host,<br/>not by these workflows)"]

  subgraph P["docker compose -p examance-prod"]
    PB["backend<br/>127.0.0.1:8000"]
    PD["db · postgres:16<br/>examance-prod_pg_data"]
    PR2["redis:8.2"]
    PC["retention-cron<br/>daily sweep"]
    PB --> PD
    PB --> PR2
    PC --> PD
  end

  subgraph V["docker compose -p examance-preview"]
    VB["backend<br/>127.0.0.1:8001"]
    VD["db · postgres:16<br/>examance-preview_pg_data"]
    VR["redis:8.2"]
    VC["retention-cron<br/>daily sweep"]
    VB --> VD
    VB --> VR
    VC --> VD
  end

  NG --> PB
  NG --> VB
```

Postgres and Redis publish **no ports at all**; only the API is bound, and only to loopback. TLS terminates at the host's Caddy.

---

## 2. Release flow (production)

```mermaid
sequenceDiagram
    autonumber
    actor M as Maintainer
    participant GA as GitHub Actions
    participant R as branch release
    participant CF as Cloudflare Pages
    participant GR as GHCR
    participant S as SSH host

    M->>GA: Publish release v1.4.0
    GA->>GA: Strip "v", assert [major].[minor].[patch]
    GA->>GR: build backend image --build-arg APP_VERSION=1.4.0<br/>push :1.4.0 and :latest
    par Frontend
        GA->>R: released commit + VERSION, RELEASE_NOTES.md, force-push
        R->>CF: build (CF_PAGES_BRANCH=release)
        CF->>CF: vite define __APP_VERSION__ = "1.4.0"
        GA->>GA: same two files on the tip of main ("[skip ci]")
    and Backend deploy
        GA->>S: ssh — docker login, pull the image
        GA->>S: ssh — cli maintenance start (5 min warning)
        S->>S: cli maintenance freeze --wait, wait-backup
        S->>S: compose run --rm migrate (alembic upgrade head)
        S->>S: compose up -d --remove-orphans
        GA->>S: poll /api/health until version == 1.4.0
        GA->>S: ssh — cli maintenance stop
    end
```

Frontend and image are built from the same commit, the one the run was started for (`GITHUB_SHA`: the tag's commit, or the chosen branch's on a manual run; a re-run keeps it). `.github/scripts/publish-release.sh` puts `VERSION` and `RELEASE_NOTES.md` on top of it and force-pushes `release`, then records the two files on the current tip of `main`, whatever was merged meanwhile; run again, it changes nothing there. The commit on `main` carries `[skip ci]`; the one on `release` must **not**, or Cloudflare Pages skips the production build. To deploy an older version by hand, choose its tag under "Run workflow", not only its number.

After pushing, both deploy workflows' `frontend` job waits for Cloudflare Pages to finish (`.github/scripts/wait-for-cloudflare-pages.sh`, polling the `Cloudflare Pages: <project>` check run Cloudflare posts on the pushed commit; 15 min timeout; projects whose name ends in `-docs` or `-demo` are skipped, because they build the same commits). A run is therefore green only once the frontend is live, and a failed Pages build fails the run. It uses the job's own `GITHUB_TOKEN` (`checks: read`) — no Cloudflare API token.

Both halves consume the same resolved version, which is what guarantees frontend and backend always ship the same number together.

### Documentation site (issue #174)

The Markdown under `docs/` is also published as a [VitePress](https://vitepress.dev) site (Mermaid diagrams render through `vitepress-plugin-mermaid`), linked in the app footer and from every in-app help section (`PUBLIC_DOCS_URL` at frontend build time, from the environment or `frontend/.env`, default `https://docs.examance.de/`).

- **Production and previews: Cloudflare Pages** (its own project, next to the app's). Settings: root directory `docs`, build command `npm ci --ignore-scripts && npm run docs:build`, build output directory `.vitepress/dist`, environment variables `NODE_VERSION=22.22.0` (as `frontend/.node-version`) and `SKIP_DEPENDENCY_INSTALL=1` (Pages' own install would run lifecycle scripts; the build command installs without them), production branch `release`, preview deployments for all other branches. Served at `/`.
- **Backup: GitHub Pages** (`https://valentinherrmann.github.io/Examance/`, served at `/Examance/` via `DOCS_BASE`). The `docs` job of the release workflow calls `.github/workflows/docs.yml` after the `frontend` job has pushed `release`; a reusable workflow rather than a `push: release` trigger because pushes made with `GITHUB_TOKEN` never start other workflows. "Run workflow" republishes by hand; its `ref` input publishes another branch, tag or commit. One-time setup: Settings → Pages → Source "GitHub Actions", and allow the `v*` tags (release runs) under Settings → Environments → `github-pages`.

The sources stay readable on GitHub; `docs/.vitepress/markdown.ts` fixes what only GitHub renders: task lists become checkboxes, code spans naming a docs page or a repo file become links (page, or GitHub on `release`), issue numbers link to GitHub, and the PDFs under `pitches/`/`posters/` plus `openapi.json` are copied into the site so they open in the browser. CI builds the site on every push and PR, so a dead internal link fails before release. Locally: `cd docs && npm install && npm run docs:dev`.

### Maintenance window on every backend deploy (issue #130)

The `backend-deploy` job starts once the "Build backend image" job has succeeded, so a slow or failed build announces nothing; a build that installs TeX Live anew can take over 20 minutes (limit: 60). On a release the frontend waits for the image too, so both sides start together and a failed build ships neither. The job first pulls the image on the server, then announces a deployment maintenance window through the running backend's CLI (production: 5 minutes, second reminder 1 minute before; preview: 30 seconds, second reminder 10 seconds before). Signed-in teachers are reminded to save their work, sign-in pauses at the second reminder, and only the freeze, backup and restart are downtime. The job then runs `maintenance freeze --wait` (waits out the warning, then stops teaching writes) and `maintenance wait-backup` (the `maintenance-backup` service dumps the database). A failed backup aborts the deploy **before** `migrate`. A final `if: always()` step ends the window by revision (also after a failed deploy); deployment windows also end by themselves 15 minutes after the announced start if never frozen, or 45 minutes after the freeze. The announcement never replaces an open manual maintenance or a frozen deploy: it waits up to 25 minutes for it to end, else the deploy fails before touching anything. An admin who sees nobody online can cut the wait short ("Start now" in the maintenance tab). Frontend-only deploys announce nothing. The deploy that introduces this feature runs without a window (the old image has no `maintenance` command). Details: `docs/dev/maintenance_mode.md`.

## 3. Preview flow

```mermaid
sequenceDiagram
    autonumber
    actor D as Developer
    participant GA as GitHub Actions
    participant P as branch preview
    participant CF as Cloudflare Pages
    participant GR as GHCR
    participant S as SSH host

    D->>GA: Open non-draft PR / push to it
    Note over GA: Draft PRs and fork PRs deploy nothing
    GA->>GA: version = cat VERSION + "-PR#<number> [<built-at>]"
    GA->>GA: decide which sides changed vs. what the stack runs
    par Frontend (if changed)
        GA->>P: commit PREVIEW_VERSION, force-push PR head
        P->>CF: build (CF_PAGES_BRANCH=preview)
        CF->>CF: __APP_VERSION__ = "1.4.0-PR#123 [18.08.2026 | 14:32]"
        GA->>CF: wait for the "Cloudflare Pages" check run
    and Backend (if changed)
        GA->>GR: build, push :sha-<full> and :preview
        GA->>S: ssh — pull the image
        GA->>S: ssh — cli maintenance start (30 s warning)
        GA->>S: ssh — freeze + backup, migrate, up -d (project examance-preview)
        GA->>S: poll /api/health until version matches
        GA->>GA: force-push PR head to marker branch preview-backend
    end
```

There is exactly **one** preview instance, shared by all open PRs — the newest non-draft push wins. `concurrency: cancel-in-progress: false`: a newer push queues behind the running deploy (GitHub keeps only the newest pending run), so a deploy is never cancelled mid-freeze or mid-migration; production uses the same so a release deploy is never interrupted.

**Migrations of another PR (preview only).** Two open PRs can each add a migration on the same parent (say both a `0083_…`). When the preview database sits at a revision the new image does not know, the deploy step rewinds it after the maintenance backup and before `migrate`: the image still running, which has those migration files, runs `alembic downgrade` to the newest revision both chains share, and the new image then upgrades as usual. The other PR's tables and their preview data are dropped; its next deploy rewinds the other way. Production never rewinds: there, migrations run forward only. Every migration's `downgrade()` therefore has to work (a no-op is fine where Postgres cannot undo, such as an enum value).

**Selective deploys (pull requests only).** The `version` job's *Decide which sides to deploy* step skips a side when the stack already runs it from the same `<VERSION>-PR#<n>` and none of its inputs changed:

| Side | Baseline (what is deployed) | Inputs compared | Also required |
|---|---|---|---|
| Frontend | branch `preview` (what Cloudflare built) | `frontend/`, `VERSION` | its Cloudflare Pages check run succeeded |
| Backend | branch `preview-backend`, moved only after a healthy deploy | `backend/`, `deploy/` | `/api/health` reports the same PR |

Changes to `deploy-preview.yml` or `.github/scripts/` count for both. The baseline is the running stack, never the PR's previous push, so PR B never ships half of itself on top of PR A. Pushes to `main` and manual runs always deploy both sides; so does the release workflow. Because the two sides then carry different build times, the status bar compares versions without the `[<built-at>]` stamp. Cloudflare Pages builds only `preview`, so the `preview-backend` marker branch triggers nothing.

---

## 4. Versioning

`/VERSION` at the repository root is the single source of truth. It holds a bare semver (`1.4.0`, no `v`) and is written by the release workflow from the release tag. `frontend/package.json` and `backend/pyproject.toml` versions are **not** part of this chain.

```
Production build   1.4.0                                  VERSION verbatim
Preview build       1.4.0-PR#123 [18.08.2026 | 14:32]        VERSION + "-PR#<number> [<built-at>]"
Local dev           0.0.0-dev
```

How it reaches each artefact:

- **Frontend** — `frontend/vite.config.ts` reads `../VERSION` at config-eval time and inlines the result via Vite `define` as `__APP_VERSION__`. For a preview build (`CF_PAGES_BRANCH` set to anything other than `release`) it instead reads `../PREVIEW_VERSION` — a file `deploy-preview.yml`'s `frontend` job stamps as an extra commit on the `preview` branch, since Cloudflare Pages has no notion of PR numbers on its own. A preview build that never went through that job (a manual push straight to `preview`) falls back to `VERSION` + the short commit SHA. The same condition inlines `__IS_PREVIEW__`, which makes the root layout show the "Preview" corner ribbon (`PreviewBanner.svelte`); production and local dev never show it. Because `define` substitutes a literal into an already-bundled same-origin chunk, no new inline script appears and the CSP hashing in `frontend/scripts/generate-csp-headers.mjs` is unaffected.
- **Backend** — `docker build --build-arg APP_VERSION=…` → `ENV APP_VERSION` in `backend/Dockerfile` → `Settings.APP_VERSION` in `backend/app/config.py` → reported by `GET /api/health` and used as the FastAPI `version`.

`GET /api/health` reports it; how the frontend compares the two versions: [Host Examance, section 3](hosting.md#_3-versions).

---

## 5. Secrets and variables

SSH credentials are declared **once**, at repository level, and shared by both environments:

| Repository secret | Purpose |
|---|---|
| `DEPLOY_HOST` | SSH hostname or IP |
| `DEPLOY_USER` | SSH username |
| `DEPLOY_SSH_KEY` | PEM private key matching the server's `authorized_keys` |
| `DEPLOY_PORT` | SSH port (optional, defaults to `22`) |
| `DEPLOY_HOST_FINGERPRINT` | SHA256 fingerprint of the server's SSH host key, e.g. `SHA256:…` from `ssh-keyscan -t ed25519 <host> \| ssh-keygen -lf -` (recommended; without it the deploy accepts any host key) |

Neither pushing to GHCR from CI nor the server's pull needs a stored registry credential — both use the workflow's own `GITHUB_TOKEN`. Each job mints its own copy, valid only for that job's duration, so the `backend-deploy` job's token is still live during its SSH step and can be handed to the server's `docker login` for that one pull. It requires `permissions: packages: read` on that job (already set in both workflows) but no secret you have to create or rotate.

Everything that differs per environment is a GitHub **Environment variable** (Settings → Environments → `production` / `preview` → Variables), not a secret:

| Environment variable | Production | Preview |
|---|---|---|
| `DEPLOY_APP_DIR` | `/home/deploy/examance` | `/home/deploy/examance` |
| `BACKEND_PUBLIC_URL` | `https://api.examance.de/` | `https://preview-api.examance.de/` |

`BACKEND_PUBLIC_URL` is the API address the deploy health check calls; it is the same address the frontend uses (`PUBLIC_API_URL` below).

Per-environment `SECRET_KEY` and `POSTGRES_PASSWORD` live **only** in the server's `.env` files and never pass through CI. Production and preview must use **different** values for both — sharing a `SECRET_KEY` would let a preview build mint tokens production accepts.

### Cloudflare Pages (dashboard-managed)

One Pages project builds the frontend for both stacks. What each build variable means and what the static host must do: [Host Examance, section 5](hosting.md#_5-frontend).

- Root directory `frontend/`, build command `npm run build`, output `build/`.
- Production branch: `release`.
- Preview branches: **only** `preview` (Settings → Builds → "Include only certain branches"). This keeps every feature branch from consuming build minutes and gives preview a stable URL, `preview.examance.de`.
- **Custom domains for both environments** (Settings → Custom domains): `examance.de` for `release`, `preview.examance.de` for `preview`, plus the old `*.valentin-herrmann.com` domains until the end of the [domain move](#domain-move-to-examance-de). Each stack's `FRONTEND_URL` points at its domain, never at `*.pages.dev` ([why](hosting.md#_4-2-settings)).
- Variables (Settings → Variables and Secrets), per environment: `PUBLIC_API_URL` (`https://api.examance.de` / `https://preview-api.examance.de`; without it the build fails, [why](hosting.md#_5-1-build)), for **both** environments the `VITE_LEGAL_*` operator details, since the legal pages are public on both stacks, and `BRIDGE_SIGNING_KEY` as an **encrypted** variable with a **different** key per environment (from `npm run bridge:keygen`; without it the build fails, [why](hosting.md#connector-signing-key)), so a preview connector never runs under a production launcher.
- **Web Analytics, Rocket Loader and Email Obfuscation stay off**: they inject scripts after the build, which the Content Security Policy blocks ([troubleshooting](hosting.md#_5-3-troubleshooting-executing-inline-script-violates-content-security-policy)).

### Demo without an account (issue #608) {#demo}

`demo.examance.de` is the frontend with example data and no backend ([how it works](dev/demo.md)). It is a Pages project of its own, built from the same `release` branch:

- Name ending in **`-demo`** (e.g. `examance-demo`), so the deploy workflows do not mistake its build for the app's.
- Root directory `frontend/`, build command `npm run build:demo`, output `build/`, production branch `release`, no preview branches (or only `preview`, to look at a pull request's demo).
- Custom domain `demo.examance.de`.
- Variables: `PUBLIC_APP_URL=https://examance.de` (the "Go to Examance" link) and the `VITE_LEGAL_*` operator details. **No** `PUBLIC_API_URL` and no `BRIDGE_SIGNING_KEY`: the demo has neither a backend nor the agent connector.
- On the **app's** project, set `PUBLIC_DEMO_URL=https://demo.examance.de`; without it the sign-in and About pages show no link.
- The build downloads the TeX files named in `frontend/scripts/demo-tex.lock.json` from a GitHub pre-release. When the workflow **Demo TeX files** fails, commit the lock file it prints.
- Search engines are told not to list it (`X-Robots-Tag: noindex`).

### Former BusyTeX mirror

Builds used to fetch ~500 MB of BusyTeX assets from an R2 mirror. The browser LaTeX engine is now committed to the repository and reads its TeX Live files from the API (issue #346), so nothing is fetched during a build any more. On an existing setup, the R2 bucket, the `R2_*` secrets, the `R2_BUCKET` variable and the Pages variable `BUSYTEX_MIRROR_URL` are unused and can be deleted.

---

## 6. Two stacks on one server

Set up each stack as in [Host Examance, section 4](hosting.md#_4-backend), with these differences:

- **Directories**: `$DEPLOY_APP_DIR/prod` and `$DEPLOY_APP_DIR/preview`, each with its own `.env` from `deploy/env.prod.example` / `deploy/env.preview.example` (mode 0600, never committed). Nothing else: every deploy writes `docker-compose.deploy.yml` and `restore-backup.sh` next to `.env` and sets `BACKEND_IMAGE`.
- **Project names** `examance-prod` and `examance-preview`, so containers and volumes never mix and no preview process can reach production data.
- **Different values** for `SECRET_KEY` and `POSTGRES_PASSWORD` (a shared key would let preview mint tokens production accepts), `APP_PORT`, `NETWORK_SUBNET` and therefore `PROXY_ALLOWED_IPS`, `FRONTEND_URL` (so each stack has its own passkeys), `FRONTEND_ORIGINS` and `ALLOWED_HOSTS`; with backups, a separate blob directory, restic repository prefix and password per stack.
- **First boot by hand** (pull, migrate, `up -d`, gateway into `PROXY_ALLOWED_IPS`) as in [section 4.3](hosting.md#_4-3-first-start), with `-p examance-prod` / `-p examance-preview`. Afterwards every deploy does pull, migrate and restart itself, plus the cache warm-up in the `latex` container (bounded to 300 s, non-fatal).
- **Caddy** has one site block per stack (`api.examance.de`, `preview-api.examance.de`; during the domain move also the old API hosts), each a `reverse_proxy` to its `APP_PORT` that passes `X-Forwarded-For {client_ip}`, with Cloudflare's ranges as `trusted_proxies` and `CF-Connecting-IP` as client address header ([hosting 4.4](hosting.md#_4-4-reverse-proxy)); without them every visitor shares the rate limits of their Cloudflare edge. It is managed on the host and deliberately **not** touched by the workflows.

---

## 7. Runbook

Generic operations (logs, rollback, restore): [Host Examance, section 7](hosting.md#_7-operating). The commands there use `$COMPOSE`; here that is `docker compose -p examance-prod -f docker-compose.deploy.yml --env-file .env` (or `examance-preview`) in the stack's directory.

**Manual redeploy**: Actions → *Deploy Release* → Run workflow → enter the version (e.g. `1.4.0`). Preview: Actions → *Deploy Preview* → Run workflow.

**Transient GitHub failures**: GitHub sometimes answers pushes and release downloads with 5xx during its own incidents. The deploy workflows absorb that: branch pushes go through `.github/scripts/retry.sh`, `drone-ssh` (used by `appleboy/ssh-action`) is prefetched and checksum-checked by `.github/scripts/prefetch-drone-ssh.sh` with minutes of retries, and a refused build-cache write no longer fails the image build. When you bump the pinned `appleboy/ssh-action`, update the drone-ssh version and SHA-256 in that script to the action's new default. A failure that survives these retries is real or a long outage; re-run the job once it is over.

**After a failed deploy**: read the log of the red job first.

- **"Re-run failed jobs"** is the normal way on: it uses the same commit and keeps what already succeeded. A fault in the code or in the workflow itself needs a new version instead. After a time-out first check with `docker ps` whether an `examance-prod-migrate-run-…` container is still running; if so, wait until it has ended. An update from 0.10.7 or later whose migration was interrupted can be run again: it starts over at the last revision that was committed, which may be later than the one before the deploy.
- **Do not run `up -d` on the server** (or a script that does) while `BACKEND_IMAGE` in `.env` names the new version: a deploy sets it before the migration, so `up -d` would start the new image on the old database. Set it back to the version that runs, or let the re-run finish.
- **Back to the previous version**: set `BACKEND_IMAGE` in `.env` to it, then `$COMPOSE up -d`. A database that is already migrated normally stays as it is; check the release's migrations if unsure. After 0.11.0 has been in use, 0.10.7 cannot show everything 0.11.0 wrote: the admin's audit log once a password was blocked, the delivery status of an exam with mails marked waiting or unclear, and restoring items that 0.11.0 moved to the trash (they still expire after 7 days). Going forward to 0.11.0 again shows it. Only for damaged data restore the dump taken before the update: `./restore-backup.sh maintenance <file>`; everything entered since is lost.
- **Maintenance still on**: the deploy ends its window itself, also when the API does not start. By hand: `$COMPOSE --profile tools run --rm --no-deps -T migrate python -m app.cli maintenance stop`. Otherwise it ends 45 minutes after the freeze, and a re-run waits at most 25 minutes for it.

**Rollback**: set `BACKEND_IMAGE` by hand as described there; the next release deploy overwrites it again. To roll the frontend back too, re-point the `release` branch at the older commit.

**Check what is actually deployed**

```bash
curl -s https://api.examance.de/api/health
# {"status":"ok","version":"1.4.0"}
```

**Reset the preview database** (safe — preview holds no production data). The restic repository and a host blob directory (`BLOB_STORAGE_HOST_DIR`) are not touched; empty them separately if needed:

```bash
cd ~/examance/preview
docker compose -p examance-preview -f docker-compose.deploy.yml --env-file .env down -v
```

**Verify the two stacks are really isolated**

```bash
docker volume ls | grep examance   # expect <project>_pg_data, _latex_formats, _blob_data (and _restic_cache with backups) for prod and preview
```

---

## 8. Domain move to examance.de (issue #198) {#domain-move-to-examance-de}

Follow the [Cloudflare checklist](domain_move.md#cloudflare-like-the-maintainer) with these values:

| | Old (until the redirect) | New |
|---|---|---|
| Production app | `examance.valentin-herrmann.com` | `examance.de` |
| Preview app | `prev-examance.valentin-herrmann.com` | `preview.examance.de` |
| Production API | `api-examance.valentin-herrmann.com` | `api.examance.de` |
| Preview API | `prev-api-examance.valentin-herrmann.com` | `preview-api.examance.de` |

Until the redirect, the old frontends keep calling their old APIs (`fromApiUrl` in `frontend/scripts/domain-move.mjs`), so their cookies stay on their own site.

Defaults built into `frontend/scripts/domain-move.mjs`: redirect date **2026-11-23** (`PUBLIC_DOMAIN_MOVE_REDIRECT_DATE` overrides it). Old passkeys are accepted until `WEBAUTHN_LEGACY_RP_IDS` is emptied, planned for **2027-01-31**.

**Maintainer-specific steps**

- Caddy: production `api.examance.de` → `127.0.0.1:9002`, preview `preview-api.examance.de` → `127.0.0.1:9001`, each with the `examance.de` Origin CA certificate; the old API blocks stay until the redirect date.
- `.env` templates: `deploy/env.prod.example`, `deploy/env.preview.example` (already carry the phase-1 values).
- Scan stores, for each stack whose `.env` has `BLOB_STORAGE_BACKEND=fs`, right after its restart with the new `FRONTEND_URL`:

  ```bash
  cd ~/examance/prod && docker compose -p examance-prod -f docker-compose.deploy.yml --env-file .env exec backend python -m app.cli init-blob-store --rebind-from https://examance.valentin-herrmann.com
  ```

  ```bash
  cd ~/examance/preview && docker compose -p examance-preview -f docker-compose.deploy.yml --env-file .env exec backend python -m app.cli init-blob-store --rebind-from https://prev-examance.valentin-herrmann.com
  ```
- Redirect rules live in the `valentin-herrmann.com` zone: `examance.valentin-herrmann.com` → `https://examance.de`, `prev-examance.valentin-herrmann.com` → `https://preview.examance.de`.
- Phase 3 (2027-01-31) also needs a follow-up PR that removes the defaults in `frontend/scripts/domain-move.mjs`.
