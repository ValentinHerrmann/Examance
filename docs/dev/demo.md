# The demo (issue #608)

`demo.examance.de` is the real frontend with example data, without an account and without a backend. `npm run build:demo` builds it as static files. Hosting: [deployment](../deployment.md#demo).

## Rules

- **The demo never talks to a backend.** `fetch` is replaced before the app starts (`lib/demo/boot.ts`, called from `hooks.client.ts`), and every `/api` request is answered in the tab. The demo's Content Security Policy also has no API address in `connect-src`, so the browser would block such a request anyway.
- **Nothing is kept.** All data lives in memory; reloading, signing out or closing the tab starts over. `localStorage` is replaced by memory except for language and appearance (`utils/storage.ts`), and each tab has its own IndexedDB name, whose key exists only in that tab. Leftover databases are deleted at the next start.
- **No demo code in a normal build.** Reach it only through `if (__IS_DEMO__)`, a constant the build replaces. `scripts/build.mjs` fails when `DEMO_MARKER` turns up in a normal build or is missing from a demo build.
- **Only invented people.** The data is `static/example-data/` and `docs/demo-instance/data/library.json`.

## A new endpoint

A page that calls a new endpoint works in the demo only if the demo answers it. `tests/demoApi.test.ts` walks `docs/openapi.json` and fails for a GET nobody answers.

1. Usually: add it to `lib/demo/memoryApi.ts`. The Playwright suite and the archive tests use the same file as their backend.
2. Needs a server or other people: add it to `UNAVAILABLE` in `lib/demo/unavailable.ts`. The button stays; the visitor sees "Not available in the demo". A write that no route knows answers the same by itself.
3. Only the demo needs it: write a route (`DemoRoute`) and add it to the list in `lib/demo/demoApi.ts`.

## Parts

| File in `frontend/src/lib/demo/` | Job |
|---|---|
| `boot.ts` | Replaces `fetch`, signs in an invented teacher with a random data key, keeps links in the tab |
| `seed.ts` | Loads the example data after `openWorkspace()`, with the ids of the file, so addresses survive a reload |
| `demoApi.ts` | Order of the routes: unavailable, demo-only, `memoryApi.ts` |
| `memoryApi.ts` | The API in memory |
| `trash.ts` | Compares the state before and after a DELETE and keeps what went, for the trash |
| `shares.ts`, `resultLinks.ts` | Result links, objections and replies; the Share page offers the links, since nobody can scan a slip |
| `colleague.ts`, `sharedLibrary.ts` | Exercises shared by an invented colleague |
| `account.ts`, `logos.ts` | Settings, capabilities, app modules, logos |
| `sampleScans.ts` | The two booklets the example exam still waits for |
| `tab.ts` | The tab's own suffix for the database and the session channel |

`MODULE_NEEDS` in `account.ts` is a copy of `backend/app/services/app_modules.py`; a test compares them.

`npm run build:demo` runs `scripts/fetch-demo-tex.mjs`, the normal build with `PUBLIC_DEMO=1`, and the CSP step, which also adds `X-Robots-Tag: noindex`. To look at it, serve `build/` with any static server that answers unknown paths with `index.html`.

## TeX files

LaTeX compiles in the browser. The engine normally reads TeX Live from the API; the demo reads the same paths below `/demo-tex/`.

- The files are one ZIP on a GitHub **pre-release** named `demo-tex-<hash>`. Git holds only `scripts/demo-tex.lock.json` with its address and SHA-256; a download with another hash fails the build.
- `npm run demo:tex-pack` builds it (`frontend/demo-tex.zip`): every template sample, example exercise, shared exercise, subject snippet and subject package is compiled on a local TeX Live, and what the engine reads goes in, plus the rest of each package and font family it touched. A package outside the pack gives the usual "File not found" error.
- The hash covers the inputs (TeX Live snapshot, package list, template, example data, scripts). When one changes, the workflow **Demo TeX files** publishes a new pack and stays red until the lock it prints is committed. A published pack is never replaced; delete one only when no deployed version names it.
- `DEMO_TEX_PACK=demo-tex.zip npm run build:demo` uses a local pack instead.
