import { describe, expect, it } from 'vitest';
import { printFilesState, printFileState } from '../src/lib/exam/printFileState';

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
