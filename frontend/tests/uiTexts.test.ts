import { describe, expect, it } from 'vitest';
import { de } from '../src/lib/i18n/de/index';
import { en } from '../src/lib/i18n/en/index';

function flatten(node: unknown, path = ''): [string, string][] {
  if (typeof node === 'string') return [[path, node]];
  if (typeof node !== 'object' || node === null) return [];
  return Object.entries(node).flatMap(([key, value]) => flatten(value, path ? `${path}.${key}` : key));
}

const PLURAL = /\{(\w+)\|([^{}|]*)\|([^{}|]*)\}/g;

/** LaTeX and code building blocks are content, not interface texts. */
const isCode = (key: string) => key.startsWith('editor.snippets.') || key.startsWith('snippets.');

const german = flatten(de);
const texts = [...german.map(([key, text]) => [`de.${key}`, text]), ...flatten(en).map(([key, text]) => [`en.${key}`, text])]
  .map(([id = '', text = '']) => ({ id, key: id.slice(3), text }))
  .filter(({ key }) => !isCode(key));

const offenders = (test: (entry: { key: string; text: string }) => boolean) => texts.filter(test).map(({ id }) => id);

describe('interface texts', () => {
  it('carry no emoji; icons come from ui/Icon', () => {
    expect(offenders(({ text }) => /\p{Emoji_Presentation}|\u{FE0F}|\u{2139}/u.test(text))).toEqual([]);
  });

  it('write singular and plural out instead of "(n)"', () => {
    expect(offenders(({ text }) => /\p{Ll}\((?:n|en|e|s|es|ies|nen)\)/u.test(text))).toEqual([]);
  });

  it('use no em dash outside the legal texts, except alone as "no value"', () => {
    expect(offenders(({ key, text }) => !key.startsWith('legal.') && text !== '—' && text.includes('—'))).toEqual([]);
  });

  it('address everyone as "du" outside the legal texts', () => {
    // A capital "Sie" or "Ihr" inside a sentence is the formal address; at its start it can mean "they".
    const formal = /[\p{L}\d,;)}“] (?:Sie|Ihnen|Ihr(?:e[mnrs]?)?)\b/u;
    expect(offenders(({ key, text }) => !key.startsWith('legal.') && formal.test(text))).toEqual([]);
  });

  it('have well-formed plural placeholders', () => {
    expect(offenders(({ text }) => /\{\w*\||\|\w*\}/.test(text.replace(PLURAL, '')))).toEqual([]);
  });

  it('decide a plural by a variable the other language knows too', () => {
    const english = new Map(flatten(en));
    const names = (text: string) => new Set([...text.matchAll(/\{(\w+)/g)].map((match) => match[1]));
    const wrong = german.filter(([key, text]) => {
      const other = english.get(key) ?? '';
      const plurals = [...`${text}${other}`.matchAll(PLURAL)].map((match) => match[1]);
      return plurals.some((name) => !names(text).has(name) || !names(other).has(name));
    });
    expect(wrong.map(([key]) => key)).toEqual([]);
  });
});
