import { describe, expect, it } from 'vitest';
import { madeWithOtherSettings, printFilesState, printFileState } from '../src/lib/exam/printFileState';

const facts = { inHand: false, outdated: false, marked: false, hadOlder: false };

describe('state of a print file', () => {
  it('counts a file of an earlier visit as current until this page knows better', () => {
    expect(printFileState({ ...facts, marked: true })).toBe('current');
    expect(printFileState({ ...facts, marked: true, outdated: true })).toBe('stale');
  });

  it('tells an outdated file from one that was never made', () => {
    expect(printFileState({ ...facts, hadOlder: true })).toBe('stale');
    expect(printFileState(facts)).toBe('missing');
  });

  it('calls the files current only when every job has one', () => {
    expect(printFilesState(['current', 'current'])).toBe('current');
    expect(printFilesState(['current', 'missing'])).toBe('partly');
    expect(printFilesState(['current', 'stale', 'missing'])).toBe('stale');
    expect(printFilesState(['missing', 'missing'])).toBe('missing');
  });
});

describe('madeWithOtherSettings', () => {
  it('compares only the print settings of an imposed sheet, not its compile', () => {
    const by = { settings: 'exam:impose:0' };
    expect(madeWithOtherSettings('exam:impose:0:1:', 'exam:impose:0:2:', by)).toBe(false);
    expect(madeWithOtherSettings('exam:impose:0:1:', 'exam:impose:2:1:', { settings: 'exam:impose:2' })).toBe(true);
  });

  it('counts another sticker choice, but not another content', () => {
    expect(madeWithOtherSettings('qr:1:s1:keys', 'qr:1:s1:plain', { stamp: 's1' })).toBe(true);
    expect(madeWithOtherSettings('qr:1:s1:keys', 'qr:1:s2:keys', { stamp: 's2' })).toBe(false);
  });
});
