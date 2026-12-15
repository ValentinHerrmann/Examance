# F11 review: shell, ui primitives, settings, admin, dashboard, storage, help, home, modules, legal, logo, export, pdf, signup, exercises, root routes

## Coverage

Read completely, top to bottom (line counts from `wc -l`):

- `routes/+layout.svelte` (522), `+layout.css` (38), `+page.svelte` (80), `+error.svelte` (55), `routes/admin/users/+page.svelte` (361), `routes/settings/+page.svelte` (344), `routes/trash/+page.svelte` (201), `routes/exams/+page.svelte` (569), `routes/help/+page.svelte` (44), `routes/about/+page.svelte` (71), `routes/legal/impressum/+page.svelte` (20), `routes/legal/datenschutz/+page.svelte` (105).
- `components/ui/*` (all 37 files + `index.ts`, `inputStyles.ts`, `customIcons.ts`, `actionIcons.ts`), `layout/*` (all 12), `admin/*` (all 11), `settings/*` (all 16), `storage/*` (all 7), `dashboard/*` (all 6), `common/*` (all 8), `help/*` (all 8), `home/*` (4), `modules/*` (5), `legal/*` (3), `logo/*` (4), `export/*` (6), `pdf/ZoomOverlay`, `signup/TeamSignupForm`, `exercises/LazyExerciseEditorModal`.
- Also read for cross-checking: `lib/db/workspace.ts` (decide/openWorkspace/refreshCapabilities), `lib/db/hygiene.ts` (lockSession, wipeDatabase), `lib/stores/navigationStore.ts` (isPublicPath/isAdminPath), `examRepository.delete/deleteLocalCascade`.
- All files in the slice finished. `docs/dev/*.md` deep-dives not re-read (design intent taken from CLAUDE.md and code comments).

## Findings

### 1. HIGH · data-loss / retention (GDPR) · CONFIRMED
`routes/exams/+page.svelte:287` (`handleDeleteExpiredExam`) with `lib/repositories/examRepository.ts:195`.
The retention modal's "Delete data" calls only `examRepository.deleteLocalCascade(examId, { permanent: true })`. That clears the browser's Dexie tables and never calls `DELETE /exams/{id}` (only `examRepository.delete()` at :240 does the server-first delete).
Scenario, all-server account: the exam, its students and results live on the server. After the click the local cache row disappears, but the next `loadExamOverview` returns the exam again, and the same modal reappears on every refresh. The "retention expired, delete" promise is never kept for server data.
Scenario, hybrid account: the browser copy (the only copy of results) is permanently removed with `permanent: true`, no trash entry and no confirmation, while the exam stays on the server.
Also: the modal is non-dismissible and opens on page load, the destructive button has no confirm step, and neither handler has try/catch. A failed save in `handleExtendRetention` (`:277`) leaves the modal stuck with an unhandled rejection. `handleExtendRetention` also mutates the record held in `exams` in place.
Fix: use `examRepository.delete(id, { group })` (server first, trash) behind a `ConfirmDialog` that says what is removed. Wrap both handlers in try/catch with an inline error (RetentionModal has no `error` prop yet). Compute the new record immutably.

### 2. MEDIUM · data-loss · CONFIRMED
`routes/settings/+page.svelte:196` (`handleClearAllSessionData`, hygiene card) and `routes/+layout.svelte:249` (`handleCloseWorkspace` -> `clearWorkspace`).
Both wipe every vault table. For a hybrid account that is the only copy of all grading results, plus queued offline writes. The wording is `settings.hygiene.description` = "cached exam, student and scan data" and `settings.hygiene.confirm` = "Wipe all local session data from IndexedDB?", and `workspace.archive.confirmClear` = "...clear all local workspace data? Unsaved changes will be lost". None names results. `WorkspaceBlocked` does have a `resultsLoss` warning, so the mechanism exists but these two paths skip it.
`wipeDatabase()` also swallows failure (returns false) and the page then locks and redirects as if it had worked.
A further aspect of the settings handler is tracked in a private security advisory (A05).
Fix: in hybrid mode (`resultsAreLocal()`/`localResultCount()`) show a count-bearing confirm that offers a backup first. Both paths should call one shared "clear workspace" function, and a false return of `wipeDatabase` should be reported.

3. **medium** — Security/privacy finding, tracked in a private security advisory (A06).

### 4. MEDIUM · correctness (stale server data) · CONFIRMED by code
`components/dashboard/ExamBulkActions.svelte:~108` (`confirmDelete`): `statisticsRepository.setKeep(id, keepStatistics)` runs for all exams before any `examRepository.delete`. If a delete then fails for some exams (reported per exam), those still-existing exams have already had their statistics "keep" flag changed. The flag should be applied only for exams whose delete succeeded.

5. **medium** — Security/privacy finding, tracked in a private security advisory (A09).

### 6. MEDIUM · a11y · CONFIRMED
`ui/Field.svelte`: `hint` and `error` are rendered but never linked to the control (`children` only receives `{ id }`, no `aria-describedby` / `aria-invalid` hook), and `required` is only a visual asterisk. Every form built on `Field` loses the association for screen readers. Fix: pass `{ id, describedBy, invalid }` to the children snippet and let TextInput/Select/Textarea accept them.

### 7. MEDIUM · a11y · CONFIRMED
`common/SuggestInput.svelte`: `role="combobox"` with `role="option"` rows but no `aria-activedescendant` and no option ids, so arrow-key highlighting is silent. The remove "x" is mouse-only apart from the Shift+Delete shortcut (documented).

### 8. LOW-MEDIUM · a11y · CONFIRMED
- `layout/NavDrawer.svelte`: the phone drawer is an overlay `<nav>` with no `role="dialog"`/`aria-modal`, no focus move on open, no focus trap and no focus return, while it locks scroll. Keyboard and AT users can tab into the page behind it. Reuse `Modal`'s focus handling or give the drawer the same activate/deactivate code.
- `ui/FilterPills.svelte`: the selected pill is conveyed by colour only (no `aria-pressed`). `Button` already has `pressed`; build the pills on it.
- `ui/Tabs.svelte`: `role="tab"` without `aria-controls`/`role="tabpanel"` (used as a link strip in places).
- `ui/Tooltip.svelte`: tip is not linked with `aria-describedby`; touch cannot open it.
- `ui/Button.svelte`: `iconOnly` "requires `ariaLabel`" only by comment; nothing enforces it (a union type would).
- `ui/SelectionToolbar.svelte`: `role="toolbar"` gets `aria-label={hint || selectAllLabel}`, which is an empty string in some calls.
- `ui/SaveStatus.svelte`: both the `InfoTip` label and a `role="status"` sr-only span carry the text, so it is announced twice.

### 9. LOW-MEDIUM · correctness (state desync) · PLAUSIBLE
Radio/checkbox tiles that save asynchronously without the `gated()` pattern: `settings/GradingLayoutCard.svelte` (`onToggle={() => choose(..)}`), `PenInputCard`, `ReviewMailCard`, `ShareDefaultCard` (partly). `OptionTile`/`Switch`/`Checkbox` flip their own DOM/prop state; if the save fails, the displayed choice stays flipped while the store keeps the old value (the comment in `SettingsForm.gated` describes exactly this browser behaviour). `ui/Switch.svelte` and `Checkbox.svelte` assign `checked` locally, so a parent that rejects the change and re-sets the same value does not revert them. Fix: tiles driven by an async save use `onclick` + `preventDefault` (as `SettingsForm` does) or key the tile on the store.

### 10. LOW-MEDIUM · layout guard · PLAUSIBLE
`routes/+layout.svelte:131-136` (`holdRoute`): while locked and initialised, a non-public route is rendered (`children`) until the async `goto("/unlock")` completes (`signInRequired` effect at :288, `goto` is async). Teaching routes therefore mount for a tick with no session; each route has its own `isUnlocked` guard, but any that fire requests in `onMount` before it can produce a 401/HTTP-cat modal flash. Add `|| (!isInitializing && !$isUnlocked && signInRequired(...))` to `holdRoute`.
The other guards check out (see Clean).

### 11. LOW · reuse / duplication · CONFIRMED
- Three floating-panel implementations with the same clamp-to-viewport, outside-click, Escape and scroll-follow code: `ui/Menu.svelte` (`position`), `ui/Popover.svelte` (`reposition`), `ui/Tooltip.svelte` (`position`), plus a fourth in `common/SuggestInput.svelte` (`updateDropdownPosition`). Keeper: Popover (add `role`/menu keyboard handling or a shared `floatingPosition()` helper).
- `isActive(href)` is copy-pasted in `AppNavbar.svelte:72` and `NavDrawer.svelte:43`; `dataKeys`/`latexKeys` maps are duplicated in both. Keeper: `layout/mainNav.ts` (export `isNavActive`).
- Id generation has three styles: module `nextId` (`CollapsibleSection`, `ExpandableCard`, `ListFilterPanel`) and `Math.random().toString(36)` (`Field.svelte:32`, `SuggestInput.svelte:78`, `InfoTip.svelte:27`). Make one `uid(prefix)` helper in `ui/`.
- `Card` (title/actions row) and `Panel` (title/actions header) overlap; `ModuleBlockList` and `ModuleToggles` both render the `$moduleStates` tree with the same `indents` array (`["", "ml-6", "ml-12", "ml-18"]`).
- `Textarea`/`Select`/`SuggestInput` use `bind:value` plus a manual `value =` in the handler (redundant), `TextInput` only the manual form: pick one.
- `settings/GdprErasureTable` uses the `admin.gdprErasureTable.*` i18n namespace although it is a teacher setting (naming only).

### 12. LOW · project rules · CONFIRMED
- Hard-coded mode tiles in `settings/SettingsForm.svelte` (`all-server`, `hybrid`, also the `dataKeys` maps in navbar/drawer): rendering is gated by `allowedModes`, but the option list itself is literal rather than derived from `stores/capabilities.ts`, contrary to CLAUDE.md. Low impact while only two modes exist.
- `layout/AppNavbar.svelte`: the `!authenticated` branch (`workspace.session.localMode`, lock icon) is dead since "all-local" is gone; remove together with the `workspace.session.localMode`/`lock` i18n keys. `isAuthenticated` is also still threaded through the settings page for the same reason.
- `layout/UpdateNotice.svelte:13`: "TEMPORARY (issue #94) ... remove before merging" is still in the tree; previews always show the notes block.
- `pdf/ZoomOverlay.svelte`: raw `<button>`s and inline `<svg>` instead of `ui/Button`/`ui/Icon`.
- `ui/ConfirmDialog.svelte:18`: comment refers to a "legacy shim" that no longer exists in the repo (grep finds none).
- `any` use: `+layout.svelte:259`, `trash/+page.svelte` (x2), `WorkspaceBlocked.svelte`, `StorageModeSwitchWizard.svelte`, `settings/+page.svelte` (x3), `exams/+page.svelte`, `PreviewHost.svelte` (`PreviewFlow<any>`), `LogoPreview` (`as any`). Counted in the known list; listed only for location.
- Native `confirm()`/`alert()` used for destructive or failure paths in `+layout.svelte`, `settings/+page.svelte`, `ImportConflictModal`, `AccountLogoCard` (rest of the app uses `ConfirmDialog`).
- `HomeRecentExams.svelte`: an import is placed above the doc comment (nit).

### 13. LOW · correctness / quality · CONFIRMED unless noted
- `routes/+error.svelte`: `httpErrorStore.showError` is called twice per error (once in `onMount`, once in `$effect.pre`).
- `admin/MaintenanceControl.svelte`: the 10 s poll `load()` sets `error = ""` and overwrites `data`; an action error disappears after at most 10 s, and a poll that started before an `act()` can overwrite the fresher result (PLAUSIBLE). `startNow()` silently returns when `status.revision` is null.
- `admin/LayoutReports.svelte`: `setFilter`/`openReport` have no stale-response guard (`createLoadGuard` exists); `copied` timeout is not cleaned up.
- `admin/PendingAccounts.svelte` and `AccountList.svelte`: Props have a duplicated, orphaned JSDoc line ("The account a change is running for." directly above another doc comment).
- `routes/admin/users/+page.svelte`: `handleToggleUserFeature` optimistic update merges onto the `user` captured at click time, so two quick toggles before the first response show a stale combination until the server response lands; the row is disabled while busy, which mostly prevents it. Inviting an `admin` has no extra confirmation.
- `settings/RosterReminderCard.svelte`: an invalid value is skipped by autosave but the `SaveStatus` can still show "saved".
- `settings/RoomsCard.svelte`: `key={key()}` is evaluated once at render (non-reactive) so `RoomEditor` keeps a stale key after a re-unlock (PLAUSIBLE).
- `storage/WorkspaceBlocked.svelte`: `describeWorkspace()` in `onMount` has no catch (the `error` reason state is exactly when it is most likely to fail).
- Two further items of this list are tracked in a private security advisory (A09).
- `exercises/LazyExerciseEditorModal.svelte`: `{#await import(...)}` has no catch; a failed chunk load (offline after deploy) shows nothing.
- `storage/StorageModeSwitchWizard.svelte`: `prepare()` has no stale guard if `target` changes while it awaits `hasResultsToMove` (low).
- `dashboard/ExamBulkActions.svelte` and the exams page write exams with `saveExamEncrypted` directly although the repository exposes `save()`; CLAUDE.md says prefer the repository (3 other callers do the same).

## Clean (checked, no defect found)

- Root layout guard logic. Admins: `isAdmin` needs `$isUnlocked` and role admin; `holdRoute` keeps teaching routes unmounted while the role is unknown (`roleKnown`), while an unlocked tab has not proven ownership (`ownerPending`), and for admins on non-`isAdminPath` paths; the `$effect.pre` redirects them to `ADMIN_HOME` with `replaceState`. `openWorkspace` returns `admin` without touching the workspace (read `workspace.ts openAdminSession`), and settings/help/public paths are admin-reachable by `isAdminPath`; the settings page skips all teaching loads for admins (only the public `/training/status` is fetched). Navbar/drawer give admins only user management, settings and help; `/trash` is hidden for admins.
- Workspace states: `blocked`, `needs-choice` and the domain-move panel are rendered before `holdRoute`/`children` in the `{#if}` chain, so routes are unmounted in those states; `/unlock` is exempt. `needs-choice` shows the non-dismissible `StorageChoiceModal` (no `onClose`, Escape off). The wizard cannot be closed while moving; every `moveResults` failure returns to the explain step; a pending-writes guard blocks the move.
- `openWorkspaceNow` catches every failure (state `blocked/error`), so `onMount` cannot hang `isInitializing`. `lockForeignSession` resets without broadcasting.
- Admin user management client trust: every action goes to the server (role/approval enforced there); the UI only gates on `$sessionStore.role`. Roles are not changed in the UI (CLI only), the own account cannot be deleted from the list, the `?tab=` value is validated against `TABS`, and `rejecting`/`deleting` dialogs disable while busy.
- Capability-driven rendering: server-compile option disabled by `featuresStore.server_latex` and re-checked in `handleLatexChange`; `ShareDefaultCard` and nav items gated by `featuresStore`; module UI gated by `$moduleOn` in `HomeCourses`, settings nav, `ExamList`, `mainNav`, `examNavItems`, and the layout's `moduleOff` notice; admin switches rendered from `ACCOUNT_FEATURES` and `$moduleStates`.
- No `{@html}`/`innerHTML` anywhere in the slice; release notes are rendered through typed inline snippets, poster id is allow-listed by `posterById`, `mailto:` href comes from build variables only.
- Modal: stack-aware Escape/Tab, focus restore, scroll lock released in `onDestroy`; Popover/Menu/FilterLayout/ZoomOverlay/FloatingNotice/InfoTip clean up listeners and timers (`FloatingNotice.onDestroy`, `ZoomOverlay.onDestroy`, `FilterLayout` peek timer). `LogoPreview` revokes its object URL; `LayoutReports` revokes PDF URLs on destroy.
- Svelte 5 runes: no legacy `export let`, `on:` or `<slot>` in the slice; `$effect.pre` blocks use `untrack` and sit at the end of scripts; records reaching stores use `$state.raw`.
- i18n: typed keys throughout; the only literal user-facing strings are brand names and the locale toggle (`DE`/`EN`).
- Component sizes: `routes/exams/+page.svelte` (569) is the largest, under the 600-line limit.
