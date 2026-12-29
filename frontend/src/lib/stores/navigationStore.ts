import { beforeNavigate, goto } from "$app/navigation";
import { get } from "svelte/store";
import { isUnlocked, sessionStore } from "./session";
import { askConfirm } from "./appDialogs";
import { translate } from "#lib/i18n";
import { parseShareLink, SHARE_PATH } from "#lib/sharing/shareCrypto";
import { SIGNUP_PATH } from "#lib/sharing/signupCrypto";
import { toBase64url } from "#lib/crypto/aesGcm";

/** Registers a navigation guard that warns about unsaved changes (sessionStore's isDirty flag). Call once at app init. */
export function registerNavigationGuard(): void {
  beforeNavigate(({ cancel, from, to }) => {
    // Another anchor of the same page (settings topics) leaves nothing.
    if (from && to && from.url.pathname === to.url.pathname && from.url.search === to.url.search && from.url.hash !== to.url.hash) return;
    const session = get(sessionStore);
    if (session.isDirty) {
      if (!confirm(translate("common.unsavedChangesConfirm"))) {
        cancel();
      } else {
        // The user chose to discard the changes: don't ask again on every later navigation.
        sessionStore.setDirty(false);
      }
    }
  });
}

/** False when a leave guard must let a navigation through: a locked session (the idle lock and sign-out) or a move to /unlock. */
export function mayGuardLeave(unlocked: boolean, to: URL | null | undefined): boolean {
  return unlocked && !(to && isUnlockPath(to.pathname));
}

/** Resumes a navigation a guard cancelled: back/forward by its delta, another origin as a full load (`goto` refuses it), else `goto`. */
export function resumeNavigation(target: URL, delta?: number): void {
  if (delta) history.go(delta);
  else if (target.origin !== location.origin) location.href = target.href;
  else void goto(target);
}

/** Asks before the page is left while *active* holds; closing the tab gets the browser's own prompt. Lock and sign-out pass, and so does a move within the page. Call during component init; it ends with the component. */
export function guardLeave(active: () => boolean, ask: () => Parameters<typeof askConfirm>): void {
  let leaving = false;
  beforeNavigate((nav) => {
    const target = nav.to?.url;
    if (leaving || !active() || !mayGuardLeave(get(isUnlocked), target)) return;
    if (nav.type !== "leave" && target && nav.from?.url.origin === target.origin && nav.from.url.pathname === target.pathname) return;
    nav.cancel();
    if (nav.type === "leave" || !target) return;
    void askConfirm(...ask()).then((leave) => {
      if (!leave) return;
      leaving = true;
      resumeNavigation(target, nav.type === "popstate" ? nav.delta : undefined);
    });
  });
}

/** True for a grading view: /grade within an exam with a student (`submissionId`), the full review (`view`) or an exercise pass (`exercise`, issue #236); the bare /grade is the grading start page. */
export function isGradeActivePath(pathname: string, search = ""): boolean {
  if (!pathname.includes("/exam/") || !pathname.endsWith("/grade")) return false;
  const params = new URLSearchParams(search);
  return ["submissionId", "view", "exercise"].some((p) => params.has(p));
}

/** True if the pathname is /unlock. */
export function isUnlockPath(pathname: string): boolean {
  return pathname === "/unlock";
}

/** Paths that must render without an unlocked session: Impressum and Datenschutzerklärung (§ 5 DDG, Art. 12 DSGVO; redirecting to /unlock would defeat them), password reset and self-registration pages, the manual and the info posters (no data, most useful before signing in), the page that opens a student's shared result and the team sign-up page. */
export function isPublicPath(pathname: string): boolean {
  return (
    isUnlockPath(pathname) ||
    pathname.startsWith("/legal") ||
    pathname.startsWith("/reset-password") ||
    pathname.startsWith("/forgot-password") ||
    pathname.startsWith("/register") ||
    pathname.startsWith("/verify-email") ||
    pathname.startsWith("/delete-account") ||
    pathname.startsWith("/help") ||
    pathname.startsWith("/about") ||
    // A student's result link (issue #207) and the team sign-up link (issue #434); exact, because "/r..." prefixes also match "/reset-password".
    pathname === SHARE_PATH ||
    pathname === SIGNUP_PATH
  );
}

/** The canonical student link for a URL whose path was damaged on the way (encoded `#`, changed case, extra characters), else null; signed-out students would otherwise land on the sign-in page. */
export function studentLinkRepair(url: URL): string | null {
  let path = url.pathname;
  try {
    path = decodeURIComponent(path);
  } catch {
    // A lone "%" cannot be decoded: match the raw path.
  }
  const target = [SHARE_PATH, SIGNUP_PATH].find((p) => path.toLowerCase().startsWith(p));
  if (!target || url.pathname === target) return null;
  const link = parseShareLink(url.href);
  return link ? `${url.origin}${target}#${link.shareId}.${toBase64url(link.token)}` : null;
}

/** Where an admin lands: admins manage users and the server only (issue #58). */
export const ADMIN_HOME = "/admin/users";

/** Paths an admin may open; every other route is teaching and redirects to `ADMIN_HOME`. */
export function isAdminPath(pathname: string): boolean {
  return (
    isPublicPath(pathname) ||
    pathname.startsWith("/admin") ||
    pathname.startsWith("/settings") ||
    pathname.startsWith("/help")
  );
}