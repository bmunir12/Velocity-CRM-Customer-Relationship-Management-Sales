import { describe, it, expect } from 'vitest';
import { csvEscape, csvToObjects, matrixToObjects, parseCsv, parseDateLoose, parseNumberLoose, toCsv } from '@/lib/tabular';

describe('csvEscape', () => {
  it('handles empty values and plain text', () => {
    expect(csvEscape(null)).toBe('');
    expect(csvEscape(undefined)).toBe('');
    expect(csvEscape('')).toBe('');
    expect(csvEscape('Hello')).toBe('Hello');
    expect(csvEscape(42)).toBe('42');
    expect(csvEscape(true)).toBe('true');
  });

  it('quotes values containing commas, quotes or newlines', () => {
    expect(csvEscape('Acme, Inc.')).toBe('"Acme, Inc."');
    expect(csvEscape('He said "hi"')).toBe('"He said ""hi"""');
    expect(csvEscape('line 1\nline 2')).toBe('"line 1\nline 2"');
  });

  it('neutralises spreadsheet formula injection but keeps real numbers intact', () => {
    expect(csvEscape('=SUM(A1:A10)')).toBe("'=SUM(A1:A10)");
    expect(csvEscape('+1-555-0100')).toBe("'+1-555-0100");
    expect(csvEscape('@SUM(A1)')).toBe("'@SUM(A1)");
    expect(csvEscape('-2+3')).toBe("'-2+3");
    expect(csvEscape(-42.5)).toBe('-42.5');
    expect(csvEscape('-100')).toBe('-100');
    expect(csvEscape('=1+2,3')).toBe('"\'=1+2,3"');
  });
});

describe('toCsv', () => {
  it('writes a BOM, escaped header and CRLF line endings', () => {
    const csv = toCsv(
      [
        { key: 'name', label: 'Name' },
        { key: 'note', label: 'Note' },
      ],
      [
        { name: 'Acme, Inc.', note: 'Said "hi"' },
        { name: 'Globex', note: null },
      ],
    );
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv).toBe('\uFEFFName,Note\r\n"Acme, Inc.","Said ""hi"""\r\nGlobex,\r\n');
  });
});

describe('parseCsv', () => {
  it('parses a simple CSV with CRLF line endings and a BOM', () => {
    expect(parseCsv('\uFEFFname,email\r\nAda,ada@example.com\r\nLinus,linus@example.com\r\n')).toEqual([
      ['name', 'email'],
      ['Ada', 'ada@example.com'],
      ['Linus', 'linus@example.com'],
    ]);
  });

  it('handles quoted fields with commas, escaped quotes and embedded newlines', () => {
    const rows = parseCsv('name,note\n"Acme, Inc.","He said ""hi""\nthen left"\nGlobex,plain\n');
    expect(rows).toEqual([
      ['name', 'note'],
      ['Acme, Inc.', 'He said "hi"\nthen left'],
      ['Globex', 'plain'],
    ]);
  });

  it('skips blank lines and handles a final row without a trailing newline', () => {
    expect(parseCsv('a,b\n\n1,2\n   \n3,4')).toEqual([
      ['a', 'b'],
      ['1', '2'],
      ['3', '4'],
    ]);
  });

  it('returns an empty matrix for empty input', () => {
    expect(parseCsv('')).toEqual([]);
    expect(parseCsv('\n\n')).toEqual([]);
  });

  it('round-trips through toCsv', () => {
    const columns = [
      { key: 'name', label: 'Name' },
      { key: 'note', label: 'Note' },
    ];
    const rows = [
      { name: 'Acme, Inc.', note: 'Line 1\nLine 2' },
      { name: 'Formula', note: '=1+1' },
    ];
    const matrix = parseCsv(toCsv(columns, rows));
    expect(matrix[0]).toEqual(['Name', 'Note']);
    expect(matrix[1]).toEqual(['Acme, Inc.', 'Line 1\nLine 2']);
    expect(matrix[2]).toEqual(['Formula', "'=1+1"]);
  });
});

describe('csvToObjects', () => {
  it('maps rows to trimmed header keys and trims values', () => {
    const objects = csvToObjects([
      [' First Name ', 'Email', ''],
      [' Ada ', ' ada@example.com ', 'ignored'],
      ['Linus', '', ''],
    ]);
    expect(objects).toEqual([
      { 'First Name': 'Ada', Email: 'ada@example.com' },
      { 'First Name': 'Linus', Email: '' },
    ]);
  });

  it('fills missing cells with empty strings and handles header-only input', () => {
    expect(csvToObjects([['a', 'b'], ['only-a']])).toEqual([{ a: 'only-a', b: '' }]);
    expect(csvToObjects([['a', 'b']])).toEqual([]);
    expect(csvToObjects([])).toEqual([]);
  });
});

describe('matrixToObjects (XLSX cells)', () => {
  it('converts typed cell values to strings and skips blank rows', () => {
    const rows = matrixToObjects([
      ['Name', 'Seats', 'Renews', 'Active'],
      ['Acme', 25, new Date('2026-03-05T00:00:00.000Z'), true],
      [null, '', '  ', null],
      ['Globex', 0, null, false],
    ]);
    expect(rows).toEqual([
      { Name: 'Acme', Seats: '25', Renews: '2026-03-05', Active: 'true' },
      { Name: 'Globex', Seats: '0', Renews: '', Active: 'false' },
    ]);
  });

  it('ignores unnamed columns and empty sheets', () => {
    expect(matrixToObjects([['Name', '', null], ['Acme', 'x', 'y']])).toEqual([{ Name: 'Acme' }]);
    expect(matrixToObjects([])).toEqual([]);
  });
});

describe('loose parsers', () => {
  it('parseNumberLoose strips currency symbols and separators', () => {
    expect(parseNumberLoose('$1,234.50')).toBe(1234.5);
    expect(parseNumberLoose(' 42 ')).toBe(42);
    expect(parseNumberLoose('-17.5')).toBe(-17.5);
    expect(parseNumberLoose('')).toBeNull();
    expect(parseNumberLoose(null)).toBeNull();
    expect(parseNumberLoose('abc')).toBeNull();
    expect(parseNumberLoose('$')).toBeNull();
  });

  it('parseDateLoose handles ISO dates, Excel serials and invalid input', () => {
    expect(parseDateLoose('2026-04-01')?.toISOString().slice(0, 10)).toBe('2026-04-01');
    expect(parseDateLoose('2026-04-01T12:30:00.000Z')?.toISOString()).toBe('2026-04-01T12:30:00.000Z');
    // Excel serial 46082 = 2026-03-01
    expect(parseDateLoose('46082')?.toISOString().slice(0, 10)).toBe('2026-03-01');
    expect(parseDateLoose('not a date')).toBeNull();
    expect(parseDateLoose('')).toBeNull();
    expect(parseDateLoose(null)).toBeNull();
    expect(parseDateLoose(undefined)).toBeNull();
  });
});
