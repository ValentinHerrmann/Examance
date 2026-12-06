import { describe, expect, it } from 'vitest';
import { buildGradesCsv, csvBytes, type CsvExportRow } from '#lib/analytics/csvExport';

const row = (studentName: string, totalScore: number | string = 12): CsvExportRow => ({
  studentPseudonymId: 'p1',
  fallbackCode: 'F1',
  studentName,
  totalScore,
  maxPoints: 20,
  percentage: -1.5,
  grade: '2',
  status: '',
});

const dataLine = (csv: Uint8Array) => new TextDecoder().decode(csv.slice(3)).split('\r\n')[1];

describe('buildGradesCsv', () => {
  it('turns text that could start a formula into plain text', () => {
    for (const name of ['=HYPERLINK("x")', '+1', '-Anna', '@SUM(A1)', '\tTab']) {
      const cells = dataLine(buildGradesCsv([row(name)])).split(',');
      expect(cells[2].startsWith(`"'`)).toBe(true);
    }
    expect(dataLine(buildGradesCsv([row('=HYPERLINK("x")')]))).toContain('"\'=HYPERLINK(""x"")"');
  });

  it('keeps numbers and ordinary names unchanged', () => {
    expect(dataLine(buildGradesCsv([row('Anna Müller')]))).toBe('"p1","F1","Anna Müller","12","20","-1.5","2",""');
  });

  it('adds a version column only when rows carry a version (issues #339, #348)', () => {
    const header = (csv: Uint8Array) => new TextDecoder().decode(csv.slice(3)).split('\r\n')[0];
    expect(header(buildGradesCsv([row('Anna')]))).not.toContain('Version');
    const csv = buildGradesCsv([{ ...row('Anna'), version: 'B' }]);
    expect(header(csv)).toBe('Pseudonym ID,Fallback Code,Student Name,Version,Total Score,Max Points,Percentage,Grade,Status');
    expect(dataLine(csv)).toBe('"p1","F1","Anna","B","12","20","-1.5","2",""');
  });
});

describe('csvBytes', () => {
  it('writes any table with a BOM, CRLF lines and every cell quoted, the header included', () => {
    const bytes = csvBytes(['Name', 'Note, kurz'], [['Anna "A."', 2], ['Ben', '']]);
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    expect(new TextDecoder().decode(bytes.slice(3))).toBe('"Name","Note, kurz"\r\n"Anna ""A.""","2"\r\n"Ben",""\r\n');
  });

  it('guards cells that could start a formula, in the header too', () => {
    const text = new TextDecoder().decode(csvBytes(['=Header'], [['@cmd'], ['-1']]).slice(3));
    expect(text).toBe(`"'=Header"\r\n"'@cmd"\r\n"'-1"\r\n`);
  });
});
