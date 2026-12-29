import { describe, expect, it } from 'vitest';
import { resolveSettingsAnchor, SETTINGS_CARDS, SETTINGS_TOPICS, topicAnchor, visibleTopics, type SettingsAccess } from '../src/lib/settings/sections';
import type { ModuleName } from '../src/lib/stores/capabilities';

const all: SettingsAccess = { admin: false, accountLoaded: true, moduleOn: () => true, modulesListed: true, sharing: true, donation: true };
const admin: SettingsAccess = { ...all, admin: true };
const without = (...off: ModuleName[]): SettingsAccess => ({ ...all, moduleOn: (name) => !off.includes(name) });
const ids = (access: SettingsAccess) => visibleTopics(access).map((topic) => topic.id);
const cardsOf = (access: SettingsAccess, id: string) => visibleTopics(access).find((topic) => topic.id === id)?.cards;
const opens = (anchor: string, access = all) => resolveSettingsAnchor(anchor, visibleTopics(access), access.admin);

describe('settings topics', () => {
  it('lists every card once when everything is on', () => {
    expect(ids(all)).toEqual([...SETTINGS_TOPICS]);
    const cards = visibleTopics(all).flatMap((topic) => topic.cards);
    expect(cards).toHaveLength(SETTINGS_CARDS.length);
    expect(new Set(cards)).toEqual(new Set(SETTINGS_CARDS));
    expect(cardsOf(all, 'data')).toEqual(['account-data', 'gdpr', 'hygiene', 'delete-account']);
  });

  it('leaves out a topic without a visible card', () => {
    expect(ids({ ...without('courses', 'seating_plans'), modulesListed: false })).toEqual(['grading', 'printing', 'storage', 'display', 'signIn', 'data']);
    expect(cardsOf({ ...all, moduleOn: () => false, sharing: false, donation: false }, 'grading')).toEqual(['pen-input']);
  });

  it('shows an admin only the display, the sign-in and the account itself', () => {
    expect(visibleTopics(admin)).toEqual([
      { id: 'display', cards: ['language', 'theme', 'pen-input'] },
      { id: 'signIn', cards: ['security'] },
      { id: 'data', cards: ['account-data', 'delete-account'] },
    ]);
  });
});

describe('settings addresses', () => {
  const sources = import.meta.glob(['../src/**/*.{ts,svelte}', '../e2e/**/*.ts'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
  const used = [...new Set(Object.values(sources).flatMap((text) => [...text.matchAll(/(?<!\.)\/settings#([\w-]+)/g)].map((m) => m[1])))];

  it('finds the links used in the app', () => {
    expect(used).toEqual(expect.arrayContaining(['features', 'omr', 'pen-input', 'latex', 'latex-packages', 'logo', 'examtimer', 'storage-policy', 'security']));
  });

  it.each(used)('#%s opens its own card', (anchor) => {
    const target = opens(anchor);
    expect(target.card).toBe(anchor);
    expect(cardsOf(all, target.topic)).toContain(anchor);
  });

  it('opens every topic, every card and the old groups', () => {
    for (const id of SETTINGS_TOPICS) expect(opens(topicAnchor(id))).toEqual({ topic: id, card: null });
    for (const card of SETTINGS_CARDS) expect(opens(card).card).toBe(card);
    expect(opens('group-workspace').topic).toBe('features');
    expect(opens('group-general').topic).toBe('display');
    expect(opens('group-account').topic).toBe('signIn');
  });

  it('resolves a card that appears later', () => {
    expect(opens('donation', { ...all, donation: false })).toEqual({ topic: 'grading', card: 'donation' });
  });

  it('opens the first visible topic for an unknown address or a topic that is not shown', () => {
    expect(opens('')).toEqual({ topic: 'features', card: null });
    expect(opens('nonsense')).toEqual({ topic: 'features', card: null });
    expect(opens('toString')).toEqual({ topic: 'features', card: null });
    expect(opens('rooms', without('courses', 'seating_plans'))).toEqual({ topic: 'features', card: null });
    expect(opens('omr', admin)).toEqual({ topic: 'display', card: null });
    expect(opens('pen-input', admin)).toEqual({ topic: 'display', card: 'pen-input' });
  });
});
