# Host Examance

How to run your own Examance installation: one backend stack on a Linux server and the frontend on any static host, **on one site**: the browser loads the app from `https://examance.example.org/` and reaches the API at `https://api.examance.example.org/` (or another address on the same registrable domain, section 5.1). To run it exactly like the maintainer's installation (two stacks, deployed automatically by GitHub Actions on every release and pull request), set up what this page describes and then follow [Host it like the maintainer: GitHub Actions](deployment.md).

## 1. What you run

```mermaid
flowchart LR
  B["Browser"]
  subgraph FH["Static host"]
    FE["Frontend<br/>examance.example.org"]
  end
  subgraph S["Linux server"]
    RP["Reverse proxy (TLS)<br/>api.examance.example.org"]
    subgraph C["docker compose -p examance"]
      BE["backend<br/>127.0.0.1:8000"]
      LX["latex worker"]
      DB[("Postgres")]
      RD[("Redis")]
      RC["retention-cron"]
    end
  end
  B -->|"HTML, JS, WASM"| FE
  B -->|"HTTPS /api/v1"| RP --> BE
  BE --> LX
  BE --> DB
  BE --> RD
  RC --> DB
```

- **Frontend**: a static build (HTML, JavaScript, WebAssembly). Encryption, decryption, scan processing and the browser LaTeX engine run in the browser, so the frontend host never sees plaintext.
- **One site**: the API is at the address the frontend build gets in `PUBLIC_API_URL` (section 5.1). It shares the frontend's registrable domain, because the session cookies are `SameSite=Strict`. CORS admits only the frontend's origins (`FRONTEND_ORIGINS`).
- **Backend stack** (`deploy/docker-compose.deploy.yml`): the API, a separate LaTeX worker (TeX Live, no secrets, no database access, no internet), Postgres, Redis, a daily retention job, and optionally encrypted backups. Postgres and Redis publish no ports; the API binds only to loopback, behind your reverse proxy.

## 2. Requirements

- A Linux server with Docker and the Compose plugin, with a correct clock (NTP): sign-in codes from authenticator apps are time-based, so a drifting clock rejects correct codes.
- Two host names with HTTPS on the same registrable domain: one for the frontend and one for the API (for example `examance.example.org` and `api.examance.example.org`, or `examance-api.example.org` to avoid a second subdomain level).
- A reverse proxy that terminates TLS on the server. [Caddy](https://caddyserver.com) gets and renews certificates by itself; the examples use it.
- An SMTP account. Self-registration, invitations and password resets send links by e-mail.
- Outbound internet access for image builds: `texlive.info` (the pinned TeX Live snapshot). Running containers need no internet for LaTeX.
- A static host for the frontend that can set response headers (the Content Security Policy) and fall back to `index.html` for unknown paths. Cloudflare Pages and Netlify do both from the files the build writes.

## 3. Versions

Every release has one version number for frontend and backend. Deploy both from the same release: **a different major version means they are incompatible**. Releases are listed on [GitHub](https://github.com/ValentinHerrmann/Examance/releases).

`GET /api/health` reports the backend's version and needs no sign-in:

```json
{ "status": "ok", "version": "1.4.0" }
```

The frontend probes it and shows the result in its footer:

```mermaid
stateDiagram-v2
    [*] --> Unknown
    Unknown: unknown — grey<br/>server unreachable or reports no version
    Match: match — normal<br/>identical version strings (a preview's [built-at] stamp is ignored)
    Mismatch: mismatch — amber<br/>same major, out of sync
    Incompatible: incompatible — red, bold<br/>different major

    Unknown --> Match: probe succeeds, versions equal
    Unknown --> Mismatch: same major
    Unknown --> Incompatible: different major
    Match --> Mismatch: one side redeployed
    Mismatch --> Incompatible: major bump on one side
    Incompatible --> Match: other side redeployed
```

The label reads `v1.4.0` when both match and `v1.4.0 / 1.3.2` when they differ. A mismatch also puts a badge in the navigation bar; an incompatible major version shows a banner that cannot be dismissed. The version is public on purpose: it is how the frontend detects an incompatible backend, and it is the same class of information a `Server` header carries.

## 4. Backend

### 4.1 Files

```bash
mkdir -p ~/examance && cd ~/examance
# From the release you deploy (replace 1.4.0):
curl -fsSLO https://raw.githubusercontent.com/ValentinHerrmann/Examance/1.4.0/deploy/docker-compose.deploy.yml
curl -fsSLO https://raw.githubusercontent.com/ValentinHerrmann/Examance/1.4.0/deploy/restore-backup.sh
chmod +x restore-backup.sh
curl -fsSL -o .env https://raw.githubusercontent.com/ValentinHerrmann/Examance/1.4.0/deploy/env.prod.example
chmod 600 .env
```

The backend image is public: `ghcr.io/valentinherrmann/examance-backend:<version>`. To build it yourself instead: `docker build --build-arg APP_VERSION=1.4.0 -t examance-backend:1.4.0 backend/` from a checkout of the release, and use that name as `BACKEND_IMAGE`.

### 4.2 Settings

Fill in `.env`. The template explains every setting; these are the ones you must get right:

| Setting | What to set | Why it matters |
|---|---|---|
| `BACKEND_IMAGE` | `ghcr.io/valentinherrmann/examance-backend:1.4.0` | Pin a version rather than `latest`, so an update is a deliberate step. |
| `SECRET_KEY` | `openssl rand -hex 32` | Signs all sessions. Changing it signs everyone out. Never share it between installations. |
| `POSTGRES_PASSWORD` | `openssl rand -hex 24` | Database password; the database is reachable only inside the stack. |
| `FRONTEND_URL` | `https://examance.example.org/` | Used in e-mailed links, and its host name is the passkey relying party. Never a `*.pages.dev` address: that domain is on URL blocklists, so mail servers reject the e-mails (`550 5.7.1 … (B-URL)`), and the backend refuses to start with one when SMTP is configured. Serving it from the same domain as `SMTP_FROM_EMAIL` also keeps spam filters calm. |
| `FRONTEND_ORIGINS` | empty, or `["https://examance.example.org"]` | The frontend origins: the only ones CORS, the CSRF guard and passkey ceremonies accept. Empty means the origin of `FRONTEND_URL`, which is all a normal installation needs; a domain move adds the old origin ([Move to another domain](domain_move.md)). No wildcard or pattern. |
| `ALLOWED_HOSTS` | `["api.examance.example.org","127.0.0.1","localhost"]` | Host names the API answers to (the API host, plus the old one during a domain move); loopback keeps the health checks working. |
| `APP_PORT` | `8000` | Loopback port the reverse proxy forwards to. |
| `NETWORK_SUBNET` | e.g. `172.23.0.0/16` | Fixed subnet of the stack's network, so the proxy address below stays stable. |
| `PROXY_ALLOWED_IPS` | the network's gateway, see 4.3 | Addresses whose `X-Forwarded-For` the backend trusts. **Never `*`**: anyone could then fake their address, escape rate limits and falsify the audit log. |
| `SMTP_*` | your mail account | Without SMTP, links are only written to the log. |
| `MAIL_TLS_CA_FILE` | optional: path of a PEM file inside the backend container | The mail servers' certificates (SMTP with `SMTP_USE_TLS`, IMAP of the result mailbox) are always checked against the system CAs. A server with a certificate from a private CA needs that CA's file here (mount it into the container); a certificate whose name does not match the host name is refused either way. |
| `RESULT_MAIL_*` | optional: a dedicated result mailbox, e.g. `examance-noreply@example.org` | Result mails to students are sent from it, and teachers see which ones came back ([below](#result-mailbox)). Leave empty to switch it off. |
| `RESULT_MAILS_PER_TEACHER_PER_DAY` | `250` (default) | How many result mails (graded exams, answers to objections, criterion sheets) one teacher may send to students per day (UTC). Mails the mail server refuses do not count. The hourly limit per teacher grows with this value, so the whole amount can go out in one run. Above the limit, sending is refused until the next day; links stay valid. Raise it for teachers with many large classes. |
| `ARTEMIS_ALLOWED_HOSTS` | `artemis.tum.de` (default) | Artemis servers teachers may send graded results to (comma list or JSON array, bare host names). The backend only talks to these hosts. The "result delivery" switch per account (admin) enables it; e-mailing result links additionally needs SMTP. |
| `INITIAL_ADMIN_EMAIL` / `INITIAL_ADMIN_PASSWORD` | your admin account | Creates the first admin on startup if it does not exist yet ([details](account_creation_and_management.md#_1-initial-admin-bootstrap-automatic-startup)). Remove the password afterwards. |

Passkeys belong to the host name in `FRONTEND_URL`: a passkey created on one installation or domain does not work on another, by design of WebAuthn. To move an installation to a new domain without locking teachers out, follow [Move to another domain](domain_move.md) (`WEBAUTHN_LEGACY_RP_IDS`).

`WEBAUTHN_RP_ID` is per stack: a passkey registered against production does not work against preview. During a domain move `WEBAUTHN_LEGACY_RP_IDS` names the old RP ID: ceremonies pick the RP ID from the request `Origin` (`services/webauthn.rp_id_for_origin`) and carry it in the challenge handle, new passkeys are refused on the old address, and `{"legacy": true}` asks for old passkeys from the new one via related origins ([domain move](domain_move.md)). Rotating `SECRET_KEY` invalidates every TOTP enrollment.

#### Result mailbox

Result mails can come back (unknown address, full mailbox). Examance can watch for that and tell the teacher, without reading the sender's inbox (issue #221):

- Create a **mailbox of its own** for result mails, e.g. `examance-noreply@example.org` (never `SMTP_FROM_EMAIL`: the backend refuses to start then). Set `RESULT_MAIL_ADDRESS`, `RESULT_MAIL_PASSWORD` and `RESULT_MAIL_IMAP_HOST`; optionally `RESULT_MAIL_USERNAME` (default: the address), `RESULT_MAIL_SMTP_HOST` (default: `SMTP_HOST`, with `SMTP_PORT` and `SMTP_USE_TLS`), `RESULT_MAIL_IMAP_PORT` (993, TLS) and `RESULT_MAIL_IMAP_FOLDER` (`INBOX`). The password is a secret like `SMTP_PASSWORD`. Without all three required settings, result mails go out from `SMTP_FROM_EMAIL` as before and nothing is watched.
- Result mails are **sent from that mailbox** with its own login, so sender and envelope sender are the mailbox itself: no send-as permission and no subaddressing (`+tag`) are needed. Each mail carries a random token in its Message-ID, which bounces quote back. The mail asks students not to reply and to contact their teacher another way. Account mails (sign-in, invitations, notices) keep using `SMTP_FROM_EMAIL`.
- Examance reads only unread messages of that mailbox: while a teacher's share dialog waits (30 s after sending, every 5 s) and every 5 minutes from the `bounce-cron` service. Every message it handles is **deleted** from the mailbox, because bounces contain students' addresses. A bounce that arrives after the dialog closed is forwarded to the teacher who sent the mail; every other message (a student's reply, an out-of-office answer, spam, a report Examance cannot match) changes no delivery status and is forwarded to `SMTP_FROM_EMAIL`. A message whose forward fails stays unread and is retried.
- Never point it at a mailbox people use: Examance empties it. Production and preview each need their own mailbox (or only one of them uses it): each stack deletes the messages it reads.
- The server keeps only each student's status (sent, failed, delayed, not delivered) under their pseudonym, for `DELIVERY_STATUS_RETENTION_DAYS` (30) days; addresses and bounce texts are never stored or logged.

Self-registration needs nothing beyond SMTP; its token lifetimes and the retention of unapproved accounts have defaults that only need an entry to change. Approval, features and allowed domains: [Accounts and administration](account_creation_and_management.md#_7-self-registration-approval-and-features).

### 4.3 First start

```bash
cd ~/examance
COMPOSE="docker compose -p examance -f docker-compose.deploy.yml --env-file .env"
$COMPOSE pull
$COMPOSE --profile tools run --rm migrate
$COMPOSE up -d

# The gateway of the stack's network is the address the proxy's requests arrive from:
docker network inspect examance_default -f '{{(index .IPAM.Config 0).Gateway}}'
# Put it into .env as PROXY_ALLOWED_IPS, then:
$COMPOSE up -d
```

The project name (`-p examance`) prefixes the containers and volumes. Use a different one for every stack on the same server, so their data can never mix.

### 4.4 Reverse proxy

```
api.examance.example.org {
    reverse_proxy 127.0.0.1:8000
}
```

No timeout tuning is needed. Server-side LaTeX compiles run as background jobs that the browser polls with short requests, so no request comes near the 100 s limit of proxies such as Cloudflare. Do not set a response timeout shorter than `COMPILE_TIMEOUT_SECONDS` plus a margin: a proxy that answers first sends its own error page without CORS headers, and the browser then reports a CORS error instead of a timeout.

Check: `curl -s https://api.examance.example.org/api/health`.

**Behind a CDN such as Cloudflare (proxied DNS)** Caddy sees the CDN's edge addresses, not the visitors'. Without the lines below every rate limit, the login cooloff and the audit log's address hashes are shared by everyone who reaches the same edge, and a class opening its result or team sign-up links at once runs into 429. Trust the CDN's ranges and take the visitor's address from its header (Cloudflare publishes its ranges at cloudflare.com/ips; update them when they change):

```
{
    servers {
        trusted_proxies static 173.245.48.0/20 103.21.244.0/22 103.22.200.0/22 103.31.4.0/22 141.101.64.0/18 108.162.192.0/18 190.93.240.0/20 188.114.96.0/20 197.234.240.0/22 198.41.128.0/17 162.158.0.0/15 104.16.0.0/13 104.24.0.0/14 172.64.0.0/13 131.0.72.0/22 2400:cb00::/32 2606:4700::/32 2803:f800::/32 2405:b500::/32 2405:8100::/32 2a06:98c0::/29 2c0f:f248::/32
        client_ip_headers CF-Connecting-IP
    }
}

api.examance.example.org {
    reverse_proxy 127.0.0.1:8000 {
        header_up X-Forwarded-For {client_ip}
    }
}
```

Check that the backend sees visitors' addresses, not the proxy's or the CDN's: sign in, then compare the hash of your own public address (here `203.0.113.7`; IPv4 or IPv6, whichever the browser used) with the newest sign-in in the audit log. Both commands must print the same value:

```bash
$COMPOSE exec backend python -c "from app.services.crypto import hash_ip; print(hash_ip('203.0.113.7'))"
$COMPOSE exec db sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Atc "SELECT ip_hash FROM audit_logs WHERE action = '"'LOGIN'"' ORDER BY created_at DESC LIMIT 1"'
```

### 4.5 LaTeX worker and format cache

TeX documents are untrusted, so LaTeX never runs inside the API and every run gets its own job folder and, with Landlock (below), opens only that and the TeX installation. The `latex` service runs the same image without secrets in its environment, with a read-only file system, no capabilities and only its format-cache volume; its network is internal, so it reaches neither the internet nor the database or Redis (TeX Live needs no downloads). If it is down, server compiles answer `503 ERR_COMPILE_UNAVAILABLE` and the browser engine still works.

**Without the `latex` service** the server compiles no LaTeX: the backend uses it only through `LATEX_WORKER_URL`, which the supplied compose file sets. If you run your own setup without that variable, accounts see "Server" switched off under Settings and compile in the browser; to offer server compiles, add the `latex` service from `deploy/docker-compose.deploy.yml` and set `LATEX_WORKER_URL=http://latex:8001` for the backend. Only `ENVIRONMENT=development` compiles inside the backend process.

The limit per run uses Landlock, part of the Linux kernel since 5.13 (for example Debian 12 or Ubuntu 22.04), with a current Docker; nothing has to be set up. Without it the service compiles one document at a time, so compiles queue longer when several teachers work at once. To see which mode a server uses:

```bash
$COMPOSE logs latex | grep "TeX runs"
```

The `latex` container may use at most 1 GB of memory, so a runaway document ends its own compile instead of slowing the other services. `LATEX_MEMORY_LIMIT` in `.env` changes that; raise it together with `LATEX_MAX_CONCURRENT_COMPILES` (about 400 MB for each further compile).

The backend image contains a pinned TeX Live 2026 (XeLaTeX) in `/opt/texlive`, installed by `backend/latex-texlive/install.sh` from a dated snapshot of the TeX Live repository. The image is about 2.0 GB. Per document preamble, the runner dumps a precompiled format once and stores it in the `latex_formats` volume (`LATEX_FORMAT_DIR`, at most 64 formats or 2 GB, least recently used first), which makes later compiles of the same preamble faster. A missing or empty volume is rebuilt on demand and a failed format build falls back to a plain compile. After an update, warm it up once (the image build already compiles the warm-up document, which also seeds a new volume):

```bash
$COMPOSE exec latex sh /app/latex-warmup/warmup.sh
```

To start from scratch: stop the stack, `docker volume rm examance_latex_formats`, and `up -d` again. The cache holds formats built from the part of a document before its content (layout options and packages) and is rebuilt on demand. Servers updated from the Tectonic engine can remove the unused `examance_tectonic_cache` volume with `docker volume rm`.

**The browser engine reads the same tree.** The API serves `/opt/texlive` read-only at `GET /api/v1/texlive/*` (signed-in accounts only; documentation, sources and scripts are left out). A browser fetches only the files its documents read (about 18 MB for the exam template) and keeps them until the image's tree changes. A host without the image's TeX Live answers `503 ERR_TEXLIVE_UNAVAILABLE`, and the browser engine then cannot compile.

**Upgrading TeX Live.** The version is pinned by two build arguments in `backend/Dockerfile`: `TL_SNAPSHOT` (a date, for example `2026/11/01`, taken from `https://texlive.info/tlnet-archive/<YYYY/MM/DD>/tlnet`) and `TL_INSTALLER_SHA256`. To upgrade, pick a snapshot date, download `install-tl-unx.tar.gz` from that snapshot, run `sha256sum` on it, set both arguments and rebuild. The build fails if the checksum does not match or the warm-up document no longer compiles. Page breaks of new compiles can move slightly between snapshots; exams printed before keep their pinned print layout. The browser engine loads the image's `xelatex.fmt`, so a snapshot of a new TeX Live year also needs a rebuilt browser engine (`frontend/scripts/latex-engine/build-engine.sh` with that year's sources); snapshots within one year keep the format compatible.

### 4.6 Scan storage and backups

By default every scan stays in Postgres. To keep scans on another disk or a cloud mount, and to turn on the nightly encrypted backup with restic (`COMPOSE_PROFILES=backup`), follow [Storage partitions](dev/storage_partitions.md). What the backups cover and how to restore: [Backup and restore](backup_and_restore.md). After a restore, a domain move or a storage change, run `python -m app.cli check-blobs` in the backend container: it lists scans the database names but the store lacks. Note that `--profile …` on the command line replaces `COMPOSE_PROFILES` from `.env` for that command: name both profiles or neither.

## 5. Frontend

### 5.1 Build

Build from the same release tag as the backend, with the Node version in `frontend/.node-version`:

```bash
git clone --branch 1.4.0 --depth 1 https://github.com/ValentinHerrmann/Examance.git
cd Examance/frontend
npm ci
PUBLIC_API_URL="https://api.examance.example.org" \
VITE_LEGAL_NAME="…" VITE_LEGAL_STREET="…" VITE_LEGAL_POSTCODE_CITY="…" VITE_LEGAL_EMAIL="…" \
npm run build
```

The build downloads about 500 MB of browser LaTeX engine files and writes the site to `frontend/build/`. Its version comes from the `VERSION` file of the release. It also bundles the AI-agent connector (`npm run bridge:build`, issue #361) into `build/agent/`: the launcher `examance-mcp.mjs`, which teachers download once in Settings, and the signed connector it fetches on every start (`connector.mjs`, `manifest.json`). Serve them with the `/agent/*` headers from `_headers`.

#### Connector signing key

The build signs the connector, and the launcher runs only connectors signed with this installation's key, so **a build without a key fails**. Create the key once, keep it and back it up like any other secret:

```bash
npm run bridge:keygen
```

It writes `frontend/.bridge-signing-key` (git-ignored), which later builds read, and prints a one-line `BRIDGE_SIGNING_KEY=…` for build environments that start from a clean checkout (CI, Cloudflare Pages). Use the **same key for every build** of an installation. A new key means teachers must download the connector again, unless you build with the old *public* key (printed by the build) in `BRIDGE_SIGNING_PREVIOUS_PUBLIC_KEYS`, which keeps launchers from before the change working.

Set them in the build environment or in `frontend/.env` (template: `frontend/.env.example`, git-ignored once copied); the environment wins over the file.

| Build variable | Purpose |
|---|---|
| `PUBLIC_API_URL` | **Required**: the API's address, for example `https://api.examance.example.org`; the build stops without it. It must share the frontend's registrable domain, or the `SameSite=Strict` session cookies are not sent. The build puts this exact origin into the Content Security Policy's `connect-src`. For a build you only try out on your own computer use `http://localhost:8000`; `npm run dev` does not need it. |
| `VITE_LEGAL_NAME`, `VITE_LEGAL_STREET`, `VITE_LEGAL_POSTCODE_CITY`, `VITE_LEGAL_EMAIL`, optional `VITE_LEGAL_PHONE` | Operator details on the legal notice and privacy policy (`/legal/impressum`, `/legal/datenschutz`). They are built into the public pages, not stored in the repository. Without them both pages show marked placeholders and a "not configured" banner. Retention periods on the privacy page come from the backend at runtime. |
| `BRIDGE_SIGNING_KEY` | **Required** unless `frontend/.bridge-signing-key` exists: the connector's Ed25519 signing key ([above](#connector-signing-key)). Optional `BRIDGE_SIGNING_PREVIOUS_PUBLIC_KEYS` lists old public keys during a key change. |
| `PUBLIC_DOCS_URL` | Optional: base URL of this documentation site, for the footer's "Documentation" link and the in-app help's links to user-guide sections (default: `https://docs.examance.de/`). |
| `PUBLIC_DEMO_URL` | Optional: address of a demo without an account ([how to host one](deployment.md#demo)). The sign-in and About pages link to it when set. |
| `PUBLIC_DOMAIN_MOVE_FROM`, `PUBLIC_DOMAIN_MOVE_FROM_API_URL`, `PUBLIC_DOMAIN_MOVE_TO`, `PUBLIC_DOMAIN_MOVE_REDIRECT_DATE` | Only while moving to a new domain: the old frontend host, the API it keeps using until the redirect, the new origin and the day the old host starts forwarding ([Move to another domain](domain_move.md)). |

### 5.2 Serve

Serve `frontend/build/` with:

- **A fallback to `index.html`** for paths that are not files (the app routes in the browser), **except under `/_app/immutable/`**: a missing file there must answer 404 without a long cache, or the HTML is cached for a year under a script's name and breaks the app in that browser (nginx: `location /_app/immutable/ { try_files $uri =404; }`). On Cloudflare Pages the bundled Function in `frontend/functions/` does this.
- **The response headers from `build/_headers`**, above all the Content Security Policy. Its script hashes are computed for each build, so take the file from every new build. Cloudflare Pages and Netlify apply it as is; on nginx, Caddy or Apache, translate it into header directives.
- **Nothing injected into the HTML.** Analytics snippets, Cloudflare Web Analytics, Rocket Loader and e-mail obfuscation rewrite the pages after the build, so their scripts don't match the policy (see 5.3). Turn them off: they would also send visitor data to a third party, which the privacy policy rules out.

The frontend must be served from the origin you put in `FRONTEND_URL`, on its own domain rather than a shared `*.pages.dev` address (see 4.2).

### 5.3 Troubleshooting: "Executing inline script violates … Content Security Policy"

If this appears in the browser console:

```
Executing inline script violates the following Content Security Policy directive
'script-src 'self' 'wasm-unsafe-eval' 'sha256-…''
```

**It is not a failed build**, though it reads like one. Work through it in this order:

1. **Does the host inject anything?** On Cloudflare that is Web Analytics, Rocket Loader, Email Obfuscation or Bot Fight Mode's JavaScript detections (an inline `window.__CF$cv$params=…` script), the cause in every case so far. Bot Fight Mode can also challenge API calls from some mobile networks, VPNs and iCloud Private Relay; such a call fails without CORS headers and a student's link "could not be opened" (Security → Events shows them). They change the HTML after the build hashed it. The app's own script still matches, so the page works and the console noise is the only symptom. Turn the feature off.
2. **Does the served `_headers` still contain `__INLINE_SCRIPT_HASHES__`?** Then the header step of the build did not run and every inline script is blocked: the page stays blank. `npm run build` checks this itself and fails, so a deploy should never get this far.
3. **Is the deployment mixed?** Headers from one build served with files from another give a valid-looking hash that matches nothing. Deploy the whole build again.

The app explains this in the console itself. **Never fix it by widening `script-src`**: allowing an analytics host starts sending visitor data to a third party.

## 6. Updating

1. Read the release notes, especially for a new major version.
2. Announce maintenance in the admin area (User management → Maintenance) so signed-in teachers save their work; it can back up the database first ([Maintenance mode](dev/maintenance_mode.md)).
3. Backend: set `BACKEND_IMAGE` in `.env` to the new version, then

   ```bash
   $COMPOSE pull
   $COMPOSE --profile tools run --rm migrate
   $COMPOSE up -d --remove-orphans
   $COMPOSE exec latex sh /app/latex-warmup/warmup.sh
   ```

   Also take `docker-compose.deploy.yml` and `restore-backup.sh` from the new release, and compare `.env` with the new `deploy/env.prod.example`.
4. Frontend: build and deploy the same release (section 5), with the required build variables: `PUBLIC_API_URL` and the installation's connector signing key. Check them before you update the backend; if the build stops, set the missing variable and build again.
5. Check that the footer shows one version without colour.

Migrations run forward only: going back to an older image does not undo them.

## 7. Operating

**Logs**

```bash
$COMPOSE logs --tail 200 backend
```

The backend logs operating and error messages, not single requests, and no IP addresses; the privacy page says so. Caddy writes an access log only if you add a `log` directive, and a CDN keeps its own logs: if you switch such a log on, add it to your privacy statement.

**What is deployed**: `curl -s https://api.examance.example.org/api/health`.

**Rollback**

```bash
sed -i 's|^BACKEND_IMAGE=.*|BACKEND_IMAGE=ghcr.io/valentinherrmann/examance-backend:1.3.2|' .env
$COMPOSE up -d
```

Before rolling back:

- **Migrations stay applied.** An older backend that cannot read the newer schema needs a deliberate `alembic downgrade`, by hand, after a database dump.
- Scans stored as files (`BLOB_STORAGE_BACKEND=fs`) cannot be read by releases before issue #114: move them back first ([Storage partitions](dev/storage_partitions.md), "Moving scans").
- Rolling the backend back **across a major version** makes it incompatible with the frontend until you roll the frontend back too.

**Restore from backup**: `./restore-backup.sh` in the stack directory. `list` shows the snapshots, `db <id|latest>` replaces the whole database (the state before is kept for `undo`), `scans <id|latest>` copies missing scan files back. A database restore rolls back every account, so use it for disasters, not for one teacher's mistake. Step by step per situation: [Backup and restore](backup_and_restore.md).

**Accounts**: invitations, approvals, password resets and the management CLI: [Accounts and administration](account_creation_and_management.md).

### 7.1 Moving to a new domain

A move keeps every account, exam and exercise, but passkeys belong to the old domain and hybrid results live in the old origin's browser storage. Examance bridges both in three phases (both addresses run, the old one forwards, old passkeys end): follow the checklist in [Move to another domain](domain_move.md), with a generic and a Cloudflare variant.

## 8. Legal responsibilities

Whoever runs an installation is responsible for its legal notice and privacy policy and, depending on who uses it, acts as controller or processor for teacher and pupil data. The [legal audit](legal_audit_dsgvo.md) describes the possible role models (a school, a school authority or a private individual hosting for teachers) and the documents each one needs; several of them are templates with placeholders that must be completed before a school uses the installation.
