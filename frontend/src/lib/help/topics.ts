import type { IconDefinition } from "@fortawesome/free-solid-svg-icons";
import {
  faBook,
  faCamera,
  faChalkboardUser,
  faChartColumn,
  faClipboardList,
  faChartLine,
  faDatabase,
  faFilePen,
  faGear,
  faHand,
  faKey,
  faLayerGroup,
  faLock,
  faPenToSquare,
  faRobot,
  faRocket,
  faTrashCan,
  faUsers,
} from "@fortawesome/free-solid-svg-icons";
import type { TranslationKey } from "#lib/i18n";
import type { DocsPath } from "./docsLink";

/** The in-app manual as data: a quick pointer per screen, each section linking its user-guide section (`docs`) for the details. Content lives in the `help` i18n namespace (German is the source); this registry only fixes the order of headings and paragraphs, with `TranslationKey`-typed keys so a typo is a `svelte-check` error. Feeds the help modal, the `/help` route and the contextual `?` buttons. */
export type HelpTopicId =
  | "gettingStarted"
  | "storageModes"
  | "exercises"
  | "examCreation"
  | "scanning"
  | "grading"
  | "stats"
  | "analytics"
  | "courses"
  | "gradebook"
  | "rubrics"
  | "collected"
  | "participation"
  | "trash"
  | "settings"
  | "agents"
  | "security"
  | "accounts"
  | "privacy";

export interface HelpSection {
  headingKey: TranslationKey;
  /** Paragraphs, in order. */
  bodyKeys: TranslationKey[];
  /** Bullet list rendered after the paragraphs. */
  bulletKeys?: TranslationKey[];
  /** The user-guide section with the details; the help itself stays a quick pointer. */
  docs: DocsPath;
}

export interface HelpTopic {
  id: HelpTopicId;
  icon: IconDefinition;
  titleKey: TranslationKey;
  summaryKey: TranslationKey;
  /** The user-guide page (or section) covering the whole topic. */
  docs: DocsPath;
  sections: HelpSection[];
}

export const HELP_TOPICS: HelpTopic[] = [
  {
    id: "gettingStarted",
    icon: faRocket,
    titleKey: "help.topics.gettingStarted.title",
    summaryKey: "help.topics.gettingStarted.summary",
    docs: "",
    sections: [
      { headingKey: "help.topics.gettingStarted.s1.h", bodyKeys: ["help.topics.gettingStarted.s1.p1", "help.topics.gettingStarted.s1.p2", "help.topics.gettingStarted.s1.p3"], docs: "" },
      { headingKey: "help.topics.gettingStarted.home.h", bodyKeys: ["help.topics.gettingStarted.home.p1"], docs: "#navigation" },
      { headingKey: "help.topics.gettingStarted.s2.h", bodyKeys: [], bulletKeys: ["help.topics.gettingStarted.s2.l1", "help.topics.gettingStarted.s2.l2", "help.topics.gettingStarted.s2.l3", "help.topics.gettingStarted.s2.l4", "help.topics.gettingStarted.s2.l5"], docs: "workflow" },
      { headingKey: "help.topics.gettingStarted.s3.h", bodyKeys: ["help.topics.gettingStarted.s3.p1", "help.topics.gettingStarted.s3.p2"], docs: "#help-and-docs" },
      { headingKey: "help.topics.gettingStarted.s4.h", bodyKeys: ["help.topics.gettingStarted.s4.p1"], docs: "backup" },
      { headingKey: "help.topics.gettingStarted.s5.h", bodyKeys: ["help.topics.gettingStarted.s5.p1"], docs: "exams#bulk" },
      { headingKey: "help.topics.gettingStarted.organise.h", bodyKeys: ["help.topics.gettingStarted.organise.p1"], docs: "exams#organise" },
    ],
  },
  {
    id: "storageModes",
    icon: faDatabase,
    titleKey: "help.topics.storageModes.title",
    summaryKey: "help.topics.storageModes.summary",
    docs: "settings#storage",
    sections: [
      { headingKey: "help.topics.storageModes.s1.h", bodyKeys: [], bulletKeys: ["help.topics.storageModes.s1.l1", "help.topics.storageModes.s1.l2", "help.topics.storageModes.s1.l3"], docs: "settings#storage" },
      { headingKey: "help.topics.storageModes.s2.h", bodyKeys: ["help.topics.storageModes.s2.p1"], docs: "security#encryption" },
      { headingKey: "help.topics.storageModes.s3.h", bodyKeys: ["help.topics.storageModes.s3.p1"], docs: "settings#switching" },
      { headingKey: "help.topics.storageModes.s4.h", bodyKeys: ["help.topics.storageModes.s4.p1"], docs: "settings#notices" },
      { headingKey: "help.topics.storageModes.s5.h", bodyKeys: ["help.topics.storageModes.s5.p1"], docs: "trash" },
    ],
  },
  {
    id: "exercises",
    icon: faBook,
    titleKey: "help.topics.exercises.title",
    summaryKey: "help.topics.exercises.summary",
    docs: "exercises",
    sections: [
      { headingKey: "help.topics.exercises.s1.h", bodyKeys: ["help.topics.exercises.s1.p1"], docs: "exercises#library" },
      { headingKey: "help.topics.exercises.noLatex.h", bodyKeys: ["help.topics.exercises.noLatex.p1", "help.topics.exercises.noLatex.p2"], docs: "exercises#without-latex" },
      { headingKey: "help.topics.exercises.favorites.h", bodyKeys: ["help.topics.exercises.favorites.p1"], docs: "exercises#favorites" },
      { headingKey: "help.topics.exercises.bulk.h", bodyKeys: ["help.topics.exercises.bulk.p1"], docs: "exercises#bulk" },
      { headingKey: "help.topics.exercises.s2.h", bodyKeys: ["help.topics.exercises.s2.p1", "help.topics.exercises.s2.p2"], docs: "exercises#editor" },
      { headingKey: "help.topics.exercises.s3.h", bodyKeys: ["help.topics.exercises.s3.p1", "help.topics.exercises.s3.p2"], docs: "exercises#score" },
      { headingKey: "help.topics.exercises.s4.h", bodyKeys: ["help.topics.exercises.s4.p1"], docs: "exercises#variants" },
      { headingKey: "help.topics.exercises.s5.h", bodyKeys: ["help.topics.exercises.s5.p1"], docs: "exercises#multiple-choice" },
      { headingKey: "help.topics.exercises.s6.h", bodyKeys: ["help.topics.exercises.s6.p1"], docs: "exercises#packages" },
      { headingKey: "help.topics.exercises.s7.h", bodyKeys: ["help.topics.exercises.s7.p1"], docs: "exercises#compile-errors" },
      { headingKey: "help.topics.exercises.s8.h", bodyKeys: ["help.topics.exercises.s8.p1"], docs: "sharing#share" },
      { headingKey: "help.topics.exercises.s9.h", bodyKeys: ["help.topics.exercises.s9.p1"], docs: "sharing#proposals" },
      { headingKey: "help.topics.exercises.s10.h", bodyKeys: ["help.topics.exercises.s10.p1"], docs: "exercises#export" },
    ],
  },
  {
    id: "examCreation",
    icon: faFilePen,
    titleKey: "help.topics.examCreation.title",
    summaryKey: "help.topics.examCreation.summary",
    docs: "exams",
    sections: [
      { headingKey: "help.topics.examCreation.s1.h", bodyKeys: ["help.topics.examCreation.s1.p1"], docs: "exams#header" },
      { headingKey: "help.topics.examCreation.s2.h", bodyKeys: ["help.topics.examCreation.s2.p1", "help.topics.examCreation.s2.p2"], docs: "exams#assemble" },
      { headingKey: "help.topics.examCreation.s3.h", bodyKeys: ["help.topics.examCreation.s3.p1"], docs: "results#grading-key" },
      { headingKey: "help.topics.examCreation.s4.h", bodyKeys: ["help.topics.examCreation.s4.p1"], docs: "exams#layout" },
      { headingKey: "help.topics.examCreation.s5.h", bodyKeys: ["help.topics.examCreation.s5.p1"], docs: "exams#typeset" },
      { headingKey: "help.topics.examCreation.s6.h", bodyKeys: ["help.topics.examCreation.s6.p1"], docs: "students#special-needs" },
      { headingKey: "help.topics.examCreation.s7.h", bodyKeys: ["help.topics.examCreation.s7.p1"], docs: "exams#versions" },
      { headingKey: "help.topics.examCreation.share.h", bodyKeys: ["help.topics.examCreation.share.p1"], docs: "sharing#share-exam" },
    ],
  },
  {
    id: "scanning",
    icon: faCamera,
    titleKey: "help.topics.scanning.title",
    summaryKey: "help.topics.scanning.summary",
    docs: "scanning",
    sections: [
      { headingKey: "help.topics.scanning.s1.h", bodyKeys: ["help.topics.scanning.s1.p1"], docs: "scanning#import" },
      { headingKey: "help.topics.scanning.s2.h", bodyKeys: ["help.topics.scanning.s2.p1"], docs: "scanning#pseudonyms" },
      { headingKey: "help.topics.scanning.s3.h", bodyKeys: ["help.topics.scanning.s3.p1"], docs: "scanning#assignment" },
      { headingKey: "help.topics.scanning.s4.h", bodyKeys: ["help.topics.scanning.s4.p1"], docs: "scanning#mc-verification" },
      { headingKey: "help.topics.scanning.s5.h", bodyKeys: ["help.topics.scanning.s5.p1"], docs: "scanning#rerun" },
      { headingKey: "help.topics.scanning.s6.h", bodyKeys: ["help.topics.scanning.s6.p1"], docs: "students#qr-stickers" },
    ],
  },
  {
    id: "grading",
    icon: faPenToSquare,
    titleKey: "help.topics.grading.title",
    summaryKey: "help.topics.grading.summary",
    docs: "grading",
    sections: [
      { headingKey: "help.topics.grading.s1.h", bodyKeys: ["help.topics.grading.s1.p1"], docs: "grading#blind" },
      { headingKey: "help.topics.grading.s8.h", bodyKeys: ["help.topics.grading.s8.p1"], docs: "grading#by-exercise" },
      { headingKey: "help.topics.grading.s2.h", bodyKeys: ["help.topics.grading.s2.p1", "help.topics.grading.s2.p2"], docs: "grading#tools" },
      { headingKey: "help.topics.grading.s6.h", bodyKeys: ["help.topics.grading.s6.p1"], docs: "grading#parts" },
      { headingKey: "help.topics.grading.s7.h", bodyKeys: ["help.topics.grading.s7.p1"], docs: "grading#exercise-check" },
      { headingKey: "help.topics.grading.s9.h", bodyKeys: ["help.topics.grading.s9.p1"], docs: "grading#solution" },
      { headingKey: "help.topics.grading.s3.h", bodyKeys: ["help.topics.grading.s3.p1"], docs: "grading#multiple-choice" },
      { headingKey: "help.topics.grading.s4.h", bodyKeys: ["help.topics.grading.s4.p1"], docs: "grading#paper" },
      { headingKey: "help.topics.grading.s5.h", bodyKeys: ["help.topics.grading.s5.p1"], docs: "grading#saving" },
    ],
  },
  {
    id: "stats",
    icon: faChartColumn,
    titleKey: "help.topics.stats.title",
    summaryKey: "help.topics.stats.summary",
    docs: "results",
    sections: [
      { headingKey: "help.topics.stats.s1.h", bodyKeys: ["help.topics.stats.s1.p1"], docs: "results#distribution" },
      { headingKey: "help.topics.stats.s2.h", bodyKeys: ["help.topics.stats.s2.p1"], docs: "results#borderline" },
      { headingKey: "help.topics.stats.s3.h", bodyKeys: ["help.topics.stats.s3.p1"], docs: "results#partial" },
      { headingKey: "help.topics.stats.s4.h", bodyKeys: ["help.topics.stats.s4.p1"], docs: "results#export" },
      { headingKey: "help.topics.stats.s5.h", bodyKeys: ["help.topics.stats.s5.p1"], docs: "students#share-results" },
      { headingKey: "help.topics.stats.s6.h", bodyKeys: ["help.topics.stats.s6.p1"], docs: "students#grading-review" },
    ],
  },
  {
    id: "analytics",
    icon: faChartLine,
    titleKey: "help.topics.analytics.title",
    summaryKey: "help.topics.analytics.summary",
    docs: "results#analytics",
    sections: [
      { headingKey: "help.topics.analytics.s1.h", bodyKeys: ["help.topics.analytics.s1.p1"], docs: "results#analytics" },
      { headingKey: "help.topics.analytics.s2.h", bodyKeys: ["help.topics.analytics.s2.p1"], docs: "results#topics" },
      { headingKey: "help.topics.analytics.s3.h", bodyKeys: ["help.topics.analytics.s3.p1"], docs: "results#variant-fairness" },
      { headingKey: "help.topics.analytics.s4.h", bodyKeys: ["help.topics.analytics.s4.p1"], docs: "results#personal-statistics" },
    ],
  },
  {
    id: "courses",
    icon: faChalkboardUser,
    titleKey: "help.topics.courses.title",
    summaryKey: "help.topics.courses.summary",
    docs: "courses",
    sections: [
      { headingKey: "help.topics.courses.s1.h", bodyKeys: ["help.topics.courses.s1.p1"], docs: "courses#create" },
      { headingKey: "help.topics.courses.s2.h", bodyKeys: ["help.topics.courses.s2.p1"], docs: "courses#exams" },
      { headingKey: "help.topics.courses.s3.h", bodyKeys: ["help.topics.courses.s3.p1"], docs: "courses#years" },
      { headingKey: "help.topics.courses.s4.h", bodyKeys: ["help.topics.courses.s4.p1"], docs: "courses#privacy" },
    ],
  },
  {
    id: "gradebook",
    icon: faChartColumn,
    titleKey: "help.topics.gradebook.title",
    summaryKey: "help.topics.gradebook.summary",
    docs: "gradebook",
    sections: [
      { headingKey: "help.topics.gradebook.s1.h", bodyKeys: ["help.topics.gradebook.s1.p1"], docs: "gradebook#scheme" },
      { headingKey: "help.topics.gradebook.s2.h", bodyKeys: ["help.topics.gradebook.s2.p1"], docs: "gradebook#items" },
      { headingKey: "help.topics.gradebook.s3.h", bodyKeys: ["help.topics.gradebook.s3.p1"], docs: "gradebook#entry" },
      { headingKey: "help.topics.gradebook.s4.h", bodyKeys: ["help.topics.gradebook.s4.p1"], docs: "gradebook#averages" },
    ],
  },
  {
    id: "rubrics",
    icon: faClipboardList,
    titleKey: "help.topics.rubrics.title",
    summaryKey: "help.topics.rubrics.summary",
    docs: "criterion-sheets",
    sections: [
      { headingKey: "help.topics.rubrics.s1.h", bodyKeys: ["help.topics.rubrics.s1.p1"], docs: "criterion-sheets#create" },
      { headingKey: "help.topics.rubrics.s2.h", bodyKeys: ["help.topics.rubrics.s2.p1"], docs: "criterion-sheets#grading" },
      { headingKey: "help.topics.rubrics.s3.h", bodyKeys: ["help.topics.rubrics.s3.p1"], docs: "criterion-sheets#teams" },
      { headingKey: "help.topics.rubrics.s4.h", bodyKeys: ["help.topics.rubrics.s4.p1"], docs: "criterion-sheets#sharing" },
    ],
  },
  {
    id: "collected",
    icon: faLayerGroup,
    titleKey: "help.topics.collected.title",
    summaryKey: "help.topics.collected.summary",
    docs: "collected-grades",
    sections: [
      { headingKey: "help.topics.collected.parts.h", bodyKeys: ["help.topics.collected.parts.p1"], docs: "collected-grades#parts" },
      { headingKey: "help.topics.collected.rules.h", bodyKeys: ["help.topics.collected.rules.p1"], docs: "collected-grades#rules" },
      { headingKey: "help.topics.collected.import.h", bodyKeys: ["help.topics.collected.import.p1"], docs: "collected-grades#import" },
      { headingKey: "help.topics.collected.absences.h", bodyKeys: ["help.topics.collected.absences.p1"], docs: "collected-grades#absences" },
    ],
  },
  {
    id: "participation",
    icon: faHand,
    titleKey: "help.topics.participation.title",
    summaryKey: "help.topics.participation.summary",
    docs: "participation",
    sections: [
      { headingKey: "help.topics.participation.notes.h", bodyKeys: ["help.topics.participation.notes.p1"], docs: "participation#notes" },
      { headingKey: "help.topics.participation.seating.h", bodyKeys: ["help.topics.participation.seating.p1"], docs: "participation#seating" },
      { headingKey: "help.topics.participation.log.h", bodyKeys: ["help.topics.participation.log.p1"], docs: "participation#log" },
      { headingKey: "help.topics.participation.grade.h", bodyKeys: ["help.topics.participation.grade.p1"], docs: "participation#grade" },
    ],
  },
  {
    id: "trash",
    icon: faTrashCan,
    titleKey: "help.topics.trash.title",
    summaryKey: "help.topics.trash.summary",
    docs: "trash",
    sections: [
      { headingKey: "help.topics.trash.s1.h", bodyKeys: ["help.topics.trash.s1.p1", "help.topics.trash.s1.p2"], docs: "trash#contents" },
      { headingKey: "help.topics.trash.s2.h", bodyKeys: ["help.topics.trash.s2.p1"], docs: "trash#restore" },
      { headingKey: "help.topics.trash.s3.h", bodyKeys: ["help.topics.trash.s3.p1"], docs: "trash#hybrid" },
      { headingKey: "help.topics.trash.s4.h", bodyKeys: ["help.topics.trash.s4.p1", "help.topics.trash.s4.p2"], docs: "trash#gdpr" },
    ],
  },
  {
    id: "settings",
    icon: faGear,
    titleKey: "help.topics.settings.title",
    summaryKey: "help.topics.settings.summary",
    docs: "settings",
    sections: [
      { headingKey: "help.topics.settings.s1.h", bodyKeys: ["help.topics.settings.s1.p1"], docs: "settings#storage" },
      { headingKey: "help.topics.settings.s2.h", bodyKeys: ["help.topics.settings.s2.p1"], docs: "settings#latex" },
      { headingKey: "help.topics.settings.s3.h", bodyKeys: ["help.topics.settings.s3.p1"], docs: "settings#language" },
      { headingKey: "help.topics.settings.s4.h", bodyKeys: ["help.topics.settings.s4.p1"], docs: "settings#logo" },
      { headingKey: "help.topics.settings.s5.h", bodyKeys: ["help.topics.settings.s5.p1"], docs: "settings#mc-detection" },
      { headingKey: "help.topics.settings.s6.h", bodyKeys: ["help.topics.settings.s6.p1"], docs: "settings#donation" },
      { headingKey: "help.topics.settings.shareDefault.h", bodyKeys: ["help.topics.settings.shareDefault.p1"], docs: "settings#share-default" },
      { headingKey: "help.topics.settings.s7.h", bodyKeys: ["help.topics.settings.s7.p1"], docs: "settings#deletion" },
      { headingKey: "help.topics.settings.s8.h", bodyKeys: ["help.topics.settings.s8.p1"], docs: "settings#maintenance" },
    ],
  },
  {
    id: "agents",
    icon: faRobot,
    titleKey: "help.topics.agents.title",
    summaryKey: "help.topics.agents.summary",
    docs: "agents",
    sections: [
      { headingKey: "help.topics.agents.s1.h", bodyKeys: ["help.topics.agents.s1.p1"], docs: "agents#setup" },
      { headingKey: "help.topics.agents.s2.h", bodyKeys: ["help.topics.agents.s2.p1"], docs: "agents#permissions" },
      { headingKey: "help.topics.agents.s3.h", bodyKeys: ["help.topics.agents.s3.p1"], docs: "agents#student-data" },
      { headingKey: "help.topics.agents.s4.h", bodyKeys: ["help.topics.agents.s4.p1"], docs: "agents#revoke" },
    ],
  },
  {
    id: "security",
    icon: faKey,
    titleKey: "help.topics.security.title",
    summaryKey: "help.topics.security.summary",
    docs: "security",
    sections: [
      { headingKey: "help.topics.security.s1.h", bodyKeys: ["help.topics.security.s1.p1"], docs: "security#security-page" },
      { headingKey: "help.topics.security.s2.h", bodyKeys: ["help.topics.security.s2.p1"], docs: "security#change-password" },
      { headingKey: "help.topics.security.s3.h", bodyKeys: ["help.topics.security.s3.p1"], docs: "security#codes" },
      { headingKey: "help.topics.security.s4.h", bodyKeys: ["help.topics.security.s4.p1"], docs: "security#remove-factor" },
      { headingKey: "help.topics.security.s5.h", bodyKeys: ["help.topics.security.s5.p1"], docs: "security#lost-factor" },
      { headingKey: "help.topics.security.s6.h", bodyKeys: ["help.topics.security.s6.p1"], docs: "security#confirm" },
    ],
  },
  {
    id: "accounts",
    icon: faUsers,
    titleKey: "help.topics.accounts.title",
    summaryKey: "help.topics.accounts.summary",
    docs: "#account",
    sections: [
      { headingKey: "help.topics.accounts.s1.h", bodyKeys: ["help.topics.accounts.s1.p1"], docs: "#account" },
      { headingKey: "help.topics.accounts.s2.h", bodyKeys: ["help.topics.accounts.s2.p1"], docs: "admin#features" },
      { headingKey: "help.topics.accounts.s3.h", bodyKeys: ["help.topics.accounts.s3.p1"], docs: "security#factors" },
      { headingKey: "help.topics.accounts.s4.h", bodyKeys: ["help.topics.accounts.s4.p1"], docs: "security#passkeys" },
      { headingKey: "help.topics.accounts.s5.h", bodyKeys: ["help.topics.accounts.s5.p1"], docs: "security#reset-password" },
      { headingKey: "help.topics.accounts.s12.h", bodyKeys: ["help.topics.accounts.s12.p1"], docs: "security#key-copy" },
      { headingKey: "help.topics.accounts.s6.h", bodyKeys: ["help.topics.accounts.s6.p1"], docs: "security#recovery-code" },
      { headingKey: "help.topics.accounts.s7.h", bodyKeys: ["help.topics.accounts.s7.p1"], docs: "security#lockout" },
      { headingKey: "help.topics.accounts.s8.h", bodyKeys: ["help.topics.accounts.s8.p1"], docs: "admin#roles" },
      { headingKey: "help.topics.accounts.s9.h", bodyKeys: ["help.topics.accounts.s9.p1"], docs: "admin#invite" },
      { headingKey: "help.topics.accounts.s10.h", bodyKeys: ["help.topics.accounts.s10.p1"], docs: "admin#layout-reports" },
      { headingKey: "help.topics.accounts.s11.h", bodyKeys: ["help.topics.accounts.s11.p1"], docs: "admin#maintenance" },
    ],
  },
  {
    id: "privacy",
    icon: faLock,
    titleKey: "help.topics.privacy.title",
    summaryKey: "help.topics.privacy.summary",
    docs: "security#encryption",
    sections: [
      { headingKey: "help.topics.privacy.s1.h", bodyKeys: ["help.topics.privacy.s1.p1"], docs: "security#encryption" },
      { headingKey: "help.topics.privacy.s2.h", bodyKeys: ["help.topics.privacy.s2.p1"], docs: "settings#session" },
      { headingKey: "help.topics.privacy.s3.h", bodyKeys: ["help.topics.privacy.s3.p1"], docs: "security#retention" },
      { headingKey: "help.topics.privacy.s4.h", bodyKeys: ["help.topics.privacy.s4.p1"], docs: "security#recovery-code" },
    ],
  },
];

export function getHelpTopic(id: HelpTopicId): HelpTopic | undefined {
  return HELP_TOPICS.find((topic) => topic.id === id);
}

/** The topic of a page inside an exam. */
function examTopicForPath(pathname: string): HelpTopicId {
  if (pathname.includes("/scan") || pathname.includes("/grade/mc")) return "scanning";
  if (/\/grade(\/|$)/.test(pathname) || pathname.endsWith("/manual")) return "grading";
  if (/\/(stats|results|review|export)(\/|$)/.test(pathname)) return "stats";
  return "examCreation";
}

/** The topic a page opens by default. Matched on the plain pathname, the same way `lib/stores/navigationStore.ts` does it — no route-id lookup needed. */
export function topicForPath(pathname: string): HelpTopicId {
  if (pathname.startsWith("/exercises")) return "exercises";
  if (pathname.startsWith("/exam/new")) return "examCreation";
  if (pathname.startsWith("/exam/")) return examTopicForPath(pathname);
  if (pathname.startsWith("/analytics")) return "analytics";
  if (pathname.startsWith("/settings")) return "settings";
  if (pathname.startsWith("/trash")) return "trash";
  if (/^\/courses\/[^/]+\/participation(\/|$)/.test(pathname)) return "participation";
  if (/^\/courses\/[^/]+\/collected(\/|$)/.test(pathname)) return "collected";
  if (pathname.startsWith("/courses")) return "courses";
  if (pathname.startsWith("/admin")) return "accounts";
  if (pathname.startsWith("/legal")) return "privacy";
  if (
    pathname.startsWith("/unlock") ||
    pathname.startsWith("/forgot-password") ||
    pathname.startsWith("/register") ||
    pathname.startsWith("/verify-email")
  )
    return "accounts";
  return "gettingStarted";
}
