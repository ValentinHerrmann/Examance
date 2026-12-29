/** The settings page's topics and cards: which card belongs to which topic, which ones an account sees, and which topic an address (`/settings#…`) opens. Pure, so every link used in the app is checked by a unit test. */

import type { TranslationKey } from '#lib/i18n';
import type { ModuleName } from '#lib/stores/capabilities';

export const SETTINGS_TOPICS = ['features', 'grading', 'printing', 'storage', 'courses', 'display', 'signIn', 'data'] as const;
export type SettingsTopicId = (typeof SETTINGS_TOPICS)[number];

/** What the account may see. */
export interface SettingsAccess {
  /** Admins hold no exams, results or student data (issue #58). */
  admin: boolean;
  /** The server's answer about the account is there; cards that edit it wait for it. */
  accountLoaded: boolean;
  moduleOn: (name: ModuleName) => boolean;
  modulesListed: boolean;
  sharing: boolean;
  /** Donations are possible, or consent is on and must stay withdrawable. */
  donation: boolean;
}

interface CardSpec {
  topic: SettingsTopicId;
  label: TranslationKey;
  /** Admins see only cards that say so; a topic here moves the card for them. */
  admin?: true | SettingsTopicId;
  needs?: (access: SettingsAccess) => boolean;
}

/** Every card by its anchor id, in page order within its topic. */
const CARDS = {
  features: { topic: 'features', label: 'modules.settings.heading', needs: (a) => a.modulesListed },
  omr: { topic: 'grading', label: 'settings.omr.heading', needs: (a) => a.moduleOn('omr') },
  'grading-layout': { topic: 'grading', label: 'settings.gradingLayout.heading', needs: (a) => a.accountLoaded && a.moduleOn('onscreen_grading') },
  'pen-input': { topic: 'grading', label: 'settings.penInput.heading', admin: 'display' },
  'review-mail': { topic: 'grading', label: 'review.settings.heading', needs: (a) => a.accountLoaded && a.moduleOn('objections') },
  donation: { topic: 'grading', label: 'settings.donation.heading', needs: (a) => a.moduleOn('omr') && a.donation },
  latex: { topic: 'printing', label: 'settings.latex.heading' },
  'latex-packages': { topic: 'printing', label: 'latexPackages.account.heading' },
  logo: { topic: 'printing', label: 'logo.account.heading' },
  examtimer: { topic: 'printing', label: 'settings.examTimer.heading', needs: (a) => a.moduleOn('exam_timer') },
  'storage-policy': { topic: 'storage', label: 'settings.storage.heading' },
  'share-default': { topic: 'storage', label: 'settings.shareDefault.heading', needs: (a) => a.sharing },
  'share-exam-default': { topic: 'storage', label: 'settings.shareExamDefault.heading', needs: (a) => a.sharing },
  'roster-reminder': { topic: 'courses', label: 'courses.settings.reminderLabel', needs: (a) => a.accountLoaded && a.moduleOn('courses') },
  rooms: { topic: 'courses', label: 'participation.rooms.heading', needs: (a) => a.moduleOn('seating_plans') },
  language: { topic: 'display', label: 'settings.language.heading', admin: true },
  theme: { topic: 'display', label: 'settings.theme.heading', admin: true },
  security: { topic: 'signIn', label: 'security.page.title', admin: true },
  // Agent tokens act for a teaching account (issue #361).
  agents: { topic: 'signIn', label: 'agents.heading' },
  // The account's data export and deletion (GDPR Art. 15, 17, 20) are there for every account.
  'account-data': { topic: 'data', label: 'settings.accountData.heading', admin: true },
  gdpr: { topic: 'data', label: 'admin.gdprErasureTable.title' },
  hygiene: { topic: 'data', label: 'settings.hygiene.heading' },
  'delete-account': { topic: 'data', label: 'settings.deleteAccount.heading', admin: true },
} as const satisfies Record<string, CardSpec>;

export type SettingsCardId = keyof typeof CARDS;
export const SETTINGS_CARDS = Object.keys(CARDS) as SettingsCardId[];

const specOf = (id: SettingsCardId): CardSpec => CARDS[id];
export const cardLabel = (id: SettingsCardId): TranslationKey => specOf(id).label;

/** Anchors of the page's former three groups, still in bookmarks. */
const OLD_GROUPS: Readonly<Record<string, SettingsTopicId>> = { 'group-workspace': 'features', 'group-general': 'display', 'group-account': 'signIn' };

/** A topic's own anchor; prefixed, because a card may carry the same name. */
export const topicAnchor = (id: SettingsTopicId) => `topic-${id}`;

function topicOf(card: SettingsCardId, admin: boolean): SettingsTopicId {
  const spec = specOf(card);
  return admin && typeof spec.admin === 'string' ? spec.admin : spec.topic;
}

export interface VisibleTopic {
  id: SettingsTopicId;
  cards: SettingsCardId[];
}

/** The topics with at least one card this account sees. */
export function visibleTopics(access: SettingsAccess): VisibleTopic[] {
  const shown = SETTINGS_CARDS.filter((id) => {
    const spec = specOf(id);
    return (!access.admin || !!spec.admin) && (spec.needs?.(access) ?? true);
  });
  // A card moved here from another topic comes after the topic's own.
  const inTopic = (id: SettingsTopicId, own: boolean) => shown.filter((card) => topicOf(card, access.admin) === id && (specOf(card).topic === id) === own);
  return SETTINGS_TOPICS.map((id) => ({ id, cards: [...inTopic(id, true), ...inTopic(id, false)] })).filter((topic) => topic.cards.length > 0);
}

export interface SettingsTarget {
  topic: SettingsTopicId;
  /** The card to scroll to; it may still be missing on the page while its data loads. */
  card: SettingsCardId | null;
}

/** What an address opens: a card in its topic, a topic, or the first visible topic for an unknown anchor or a topic this account does not see. */
export function resolveSettingsAnchor(anchor: string, topics: readonly VisibleTopic[], admin: boolean): SettingsTarget {
  const card = SETTINGS_CARDS.find((id) => id === anchor) ?? null;
  const wanted = card ? topicOf(card, admin) : (OLD_GROUPS[anchor] ?? SETTINGS_TOPICS.find((id) => topicAnchor(id) === anchor));
  if (wanted && topics.some((topic) => topic.id === wanted)) return { topic: wanted, card };
  return { topic: topics[0]?.id ?? 'display', card: null };
}
