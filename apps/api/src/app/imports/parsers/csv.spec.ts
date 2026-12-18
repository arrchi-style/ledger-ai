import { parseCsv } from './csv';

describe('parseCsv', () => {
  it('splits plain fields and records', () => {
    expect(parseCsv('a,b\n1,2\n')).toEqual([
      { line: 1, fields: ['a', 'b'] },
      { line: 2, fields: ['1', '2'] },
    ]);
  });

  it('keeps commas, doubled quotes and line breaks inside quoted fields', () => {
    const records = parseCsv(
      '"Shop, Ubud","say ""hi""","two\nlines"\nnext,x,y',
    );
    expect(records[0].fields).toEqual(['Shop, Ubud', 'say "hi"', 'two\nlines']);
    // The second record starts on line 3: the quoted line break counts as a line.
    expect(records[1]).toEqual({ line: 3, fields: ['next', 'x', 'y'] });
  });

  it('handles CRLF, a BOM and blank lines, keeping real line numbers', () => {
    expect(parseCsv('﻿a,b\r\n\r\n1,2\r\n')).toEqual([
      { line: 1, fields: ['a', 'b'] },
      { line: 3, fields: ['1', '2'] },
    ]);
  });

  it('keeps empty fields', () => {
    expect(parseCsv('a,,c')[0].fields).toEqual(['a', '', 'c']);
  });

  it('supports another delimiter', () => {
    expect(parseCsv('a;b,c', ';')[0].fields).toEqual(['a', 'b,c']);
  });
});
