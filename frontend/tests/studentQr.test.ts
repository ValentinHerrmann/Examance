import { describe, it, expect } from 'vitest';
import { abbreviateGivenNames, formatStudentName, formatStudentQr, parseStudentQr, seatLabel, seatLabels, stickerRawOf } from '#lib/utils/studentQr';

describe('parseStudentQr', () => {
  describe('standard format: "Lastname, Firstname_NumericID"', () => {
    it('parses full name and student number correctly', () => {
      const result = parseStudentQr('Mustermann, Erika_123456');
      expect(result).not.toBeNull();
      expect(result!.lastname).toBe('Mustermann');
      expect(result!.firstname).toBe('Erika');
      expect(result!.studentNumber).toBe('123456');
      expect(result!.displayName).toBe('Mustermann, Erika');
    });

    it('handles names with extra whitespace', () => {
      const result = parseStudentQr('  Mustermann ,  Erika  _  123456  ');
      expect(result).not.toBeNull();
      expect(result!.lastname).toBe('Mustermann');
      expect(result!.firstname).toBe('Erika');
      expect(result!.studentNumber).toBe('123456');
      expect(result!.displayName).toBe('Mustermann, Erika');
    });

    it('parses multi-part last names', () => {
      const result = parseStudentQr('Van Der Berg, Hans_998877');
      expect(result).not.toBeNull();
      expect(result!.lastname).toBe('Van Der Berg');
      expect(result!.firstname).toBe('Hans');
      expect(result!.studentNumber).toBe('998877');
      expect(result!.displayName).toBe('Van Der Berg, Hans');
    });
  });

  describe('BlindGrade format: "BG:Lastname, Firstname_NumericID:version:fallbackCode"', () => {
    it('parses BG-prefixed QR string correctly', () => {
      const result = parseStudentQr('BG:Smith, John_987654:A:F-123');
      expect(result).not.toBeNull();
      expect(result!.lastname).toBe('Smith');
      expect(result!.firstname).toBe('John');
      expect(result!.studentNumber).toBe('987654');
      expect(result!.displayName).toBe('Smith, John');
    });

    it('handles BG format with underscores in fallback code', () => {
      const result = parseStudentQr('BG:Müller, Anna_112233:B:FB_456');
      expect(result).not.toBeNull();
      expect(result!.lastname).toBe('Müller');
      expect(result!.firstname).toBe('Anna');
      expect(result!.studentNumber).toBe('112233');
      expect(result!.displayName).toBe('Müller, Anna');
    });
  });

  describe('format without comma: "Lastname_NumericID"', () => {
    it('parses name without first name', () => {
      const result = parseStudentQr('Mustermann_123');
      expect(result).not.toBeNull();
      expect(result!.lastname).toBe('Mustermann');
      expect(result!.firstname).toBe('');
      expect(result!.studentNumber).toBe('123');
      expect(result!.displayName).toBe('Mustermann');
    });
  });

  describe('empty last name: ", Firstname_NumericID"', () => {
    it('shows the first name without a leading comma', () => {
      const result = parseStudentQr(', ERIKA MUSTERMANN_4711');
      expect(result).not.toBeNull();
      expect(result!.lastname).toBe('');
      expect(result!.firstname).toBe('ERIKA MUSTERMANN');
      expect(result!.displayName).toBe('ERIKA MUSTERMANN');
    });
  });

  describe('invalid inputs', () => {
    it('returns null for null input', () => {
      expect(parseStudentQr(null)).toBeNull();
    });

    it('returns null for undefined input', () => {
      expect(parseStudentQr(undefined)).toBeNull();
    });

    it('returns null for empty string', () => {
      expect(parseStudentQr('')).toBeNull();
    });

    it('returns null for raw UUID (no underscore)', () => {
      expect(parseStudentQr('550e8400-e29b-41d4-a716-446655440000')).toBeNull();
    });

    it('returns null for string with only spaces', () => {
      expect(parseStudentQr('   ')).toBeNull();
    });
  });
});

describe('formatStudentName', () => {
  it('keeps a complete "Lastname, Firstname"', () => {
    expect(formatStudentName('Mustermann, Erika')).toBe('Mustermann, Erika');
  });

  it('drops empty parts and stray whitespace', () => {
    expect(formatStudentName(', ERIKA MUSTERMANN')).toBe('ERIKA MUSTERMANN');
    expect(formatStudentName('Mustermann, ')).toBe('Mustermann');
    expect(formatStudentName('  Mustermann ,  Erika ')).toBe('Mustermann, Erika');
  });

  it('gives an empty string for missing names', () => {
    expect(formatStudentName(undefined)).toBe('');
    expect(formatStudentName(null)).toBe('');
    expect(formatStudentName(' , ')).toBe('');
  });
});

describe('sticker payloads (issue #207)', () => {
  it('writes what parseStudentQr reads back', () => {
    const payload = formatStudentQr(' Doe ,  Jane ', 'AB_12');
    expect(payload).toBe('Doe, Jane_AB12');
    expect(parseStudentQr(payload)).toMatchObject({ lastname: 'Doe', firstname: 'Jane', studentNumber: 'AB12' });
  });

  it('treats minted UUIDs as "no sticker"', () => {
    expect(stickerRawOf({ pseudonymRaw: crypto.randomUUID() })).toBeNull();
    expect(stickerRawOf({})).toBeNull();
    expect(stickerRawOf({ pseudonymRaw: ' Doe, Jane_42 ' })).toBe('Doe, Jane_42');
  });
});

describe('abbreviateGivenNames', () => {
  it('cuts given names to initials and keeps the surname whole', () => {
    expect(abbreviateGivenNames('Maximilian Mustermann-Müller')).toBe('M. Mustermann-Müller');
    expect(abbreviateGivenNames('Anna-Lena Sophie Maier')).toBe('A.-L. S. Maier');
    expect(abbreviateGivenNames('Mustermann-Müller, Maximilian')).toBe('Mustermann-Müller, M.');
  });
  it('leaves names without given names unchanged', () => {
    expect(abbreviateGivenNames('Mustermann')).toBe('Mustermann');
    expect(abbreviateGivenNames('Mustermann,')).toBe('Mustermann');
  });
});

describe('seatLabels', () => {
  it('tries the full name given name first, then the short label; a nickname alone', () => {
    expect(seatLabels('Maier, Anna', ['Maier, Anna', 'Berg, Anna'])).toEqual(['Anna Maier', 'Anna M.']);
    expect(seatLabels('Kim', ['Kim'])).toEqual(['Kim']);
    expect(seatLabels('Maier, Anna', [], ' Ani ')).toEqual(['Ani']);
  });
});

describe('seatLabel (issue #389)', () => {
  const classmates = ['Maier, Anna', 'Berg, Anna', 'Kim Lee', 'Huber, Ben'];

  it('shows the given name, with the surname initial only when a classmate shares it', () => {
    expect(seatLabel('Maier, Anna', classmates)).toBe('Anna M.');
    expect(seatLabel('Berg, Anna', classmates)).toBe('Anna B.');
    expect(seatLabel('Huber, Ben', classmates)).toBe('Ben');
    expect(seatLabel('Kim Lee', classmates)).toBe('Kim');
  });

  it('lengthens the surname part until two classmates with the same given name differ', () => {
    const list = ['Maier, Anna', 'Mayer, Anna', 'Meier, Anna'];
    expect(seatLabel('Maier, Anna', list)).toBe('Anna Mai.');
    expect(seatLabel('Mayer, Anna', list)).toBe('Anna May.');
    expect(seatLabel('Meier, Anna', list)).toBe('Anna Me.');
    expect(seatLabel('Max, Jo', ['Max, Jo', 'Maxim, Jo'])).toBe('Jo Max');
  });

  it('works when the list leaves the student out and for single names', () => {
    expect(seatLabel('Anna Zorn', ['Maier, Anna'])).toBe('Anna Z.');
    expect(seatLabel('Anna', ['Maier, Anna'])).toBe('Anna');
  });
});
