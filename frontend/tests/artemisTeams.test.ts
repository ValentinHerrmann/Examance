import { describe, expect, it } from 'vitest';
import { ArtemisTeamsError, artemisTeamsJson, matchArtemisTeams, parseArtemisTeams, splitName } from '../src/lib/gradebook/artemisTeams';

const FILE = JSON.stringify([
  { teamName: 'T7 EmilianK Emir Jan', username: 'mtg_e.kellner', firstName: 'Emilian', lastName: 'Kellner' },
  { teamName: 'T7 EmilianK Emir Jan', username: 'mtg_jan.schoepke', firstName: 'Jan', lastName: 'Schöpke' },
  { teamName: 'T8 Mila Malu', username: 'mtg_maria.portelaarantes', firstName: 'Maria Luisa', lastName: 'Portela Arantes' },
  { teamName: 'T8 Mila Malu', username: 'mtg_x', firstName: 'Nobody', lastName: 'Here' },
]);

const students = [
  { id: 'a', name: 'Kellner, Emilian', login: 'mtg_e.kellner' },
  { id: 'b', name: 'Schöpke, Jan' },
  { id: 'c', name: 'Portela Arantes, Maria Luisa' },
  { id: 'd', name: 'Lau, Marla' },
];

describe('parseArtemisTeams', () => {
  it('reads the rows of a team file', () => {
    expect(parseArtemisTeams(FILE)).toHaveLength(4);
  });
  it('refuses broken files with a code', () => {
    for (const [raw, code] of [['{', 'json'], ['{}', 'shape'], ['[{"username":"x"}]', 'shape'], ['[]', 'empty']] as const) {
      expect(() => parseArtemisTeams(raw)).toThrow(ArtemisTeamsError);
      try {
        parseArtemisTeams(raw);
      } catch (err) {
        expect((err as ArtemisTeamsError).code).toBe(code);
      }
    }
  });
});

describe('matchArtemisTeams', () => {
  it('matches by login, then by name, and reports the rest', () => {
    const m = matchArtemisTeams(parseArtemisTeams(FILE), students, [{ id: 'keep', name: 'T8 Mila Malu', memberIds: [] }]);
    expect(m.teams.map((t) => [t.name, t.memberIds])).toEqual([
      ['T7 EmilianK Emir Jan', ['a', 'b']],
      ['T8 Mila Malu', ['c']],
    ]);
    expect(m.teams[1].id).toBe('keep');
    expect([...m.logins]).toEqual([
      ['b', 'mtg_jan.schoepke'],
      ['c', 'mtg_maria.portelaarantes'],
    ]);
    expect(m.unmatched.map((r) => r.lastName)).toEqual(['Here']);
    expect(m.ungrouped.map((s) => s.id)).toEqual(['d']);
  });
  it('leaves a name shared by two students to the teacher', () => {
    const m = matchArtemisTeams(parseArtemisTeams(FILE), [...students, { id: 'e', name: 'Jan Schöpke' }]);
    expect(m.ambiguous.map((r) => r.username)).toEqual(['mtg_jan.schoepke']);
  });
});

describe('artemisTeamsJson', () => {
  it('writes the file format and counts missing logins', () => {
    const { json, missingLogins } = artemisTeamsJson([{ id: 't', name: 'T1', memberIds: ['a', 'c'] }], students);
    expect(JSON.parse(json)).toEqual([
      { teamName: 'T1', username: 'mtg_e.kellner', firstName: 'Emilian', lastName: 'Kellner' },
      { teamName: 'T1', username: '', firstName: 'Maria Luisa', lastName: 'Portela Arantes' },
    ]);
    expect(missingLogins).toBe(1);
  });
  it('splits both name orders', () => {
    expect(splitName('Lau, Marla')).toEqual({ firstName: 'Marla', lastName: 'Lau' });
    expect(splitName('Marla Lau')).toEqual({ firstName: 'Marla', lastName: 'Lau' });
  });
});
