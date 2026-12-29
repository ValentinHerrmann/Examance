# Sources of the copied skills

The files are copies, not plugins, and unchanged except for the files left out below. To update one, copy it again from the source, leave the same files out and change the commit here. Licenses are in `licenses/`.

| Source | Commit | License | Copied |
|---|---|---|---|
| https://github.com/pbakaus/impeccable | `814eac1833422d0d17069e36d81cffcf32acd73e` | Apache 2.0 (`licenses/impeccable.LICENSE`, `licenses/impeccable.NOTICE.md`) | `impeccable`, `../agents/impeccable-*.md`, the hooks in `../settings.json` |
| https://github.com/lohbrandt/ui-ux-behaves | `d40de74bbb2f3d0bf835960218c6731b6aa833f2` | MIT (`licenses/ui-ux-behaves.LICENSE`) | `ui-ux`, `ui-ux-active`, `ui-ux-chart`, `ui-ux-date`, `ui-ux-dialog`, `ui-ux-form`, `ui-ux-passive`, `ui-ux-table`, `ui-ux-tabs` |
| https://github.com/jakubkrehel/skills | `0c1a63218beb7600046ab5e8b5bd6b6518468a36` | MIT (`licenses/jakubkrehel-skills.LICENSE`) | `afk`, `better-accessibility`, `better-colors`, `better-interface`, `better-layout`, `better-motion`, `better-typography`, `better-ui`, `better-writing`, `break`, `build-design`, `explain-interface`, `interface-review`, `state-machine`, `upskill`, `variant`, `viewport-audit` |

`caveman` names its own source in its `SKILL.md`.

## Left out of impeccable

- `scripts/live-browser*.js` and `scripts/modern-screenshot.umd.js`: the downloaded program contains them and uses its own copy when they are missing.
- `scripts/data/` (font catalog, 1.1 MB): only used to match fonts in design mockups; without it a short built-in list is used.

## Hooks

- `../settings.json` runs `impeccable/scripts/impeccable hook` at session start, after each Edit or Write, and when Claude stops.
- On first use the script downloads a program from impeccable's GitHub releases into `~/.impeccable` and checks it against `impeccable/scripts/engine-checksums.txt`. It then runs with the user's rights, without a sandbox.
- Our only change to the hooks: the session start timeout is 120 seconds instead of 5, so the first download can finish.
- `IMPECCABLE_HOOK_DISABLED=1` switches the hooks off for one shell.
