import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { parseContactFile } from './parse-contact-file';

function makeFile(bytes: Uint8Array | string, name: string, type: string): File {
  const blob = new Blob([bytes as BlobPart], { type });
  return new File([blob], name, { type });
}

describe('parseContactFile', () => {
  it('parses an Excel (.xlsx) file with 1000 rows and deduplicates phones', async () => {
    const rows: unknown[][] = [['Phone', 'Name', 'Email']];
    for (let i = 0; i < 1000; i++) {
      const num = String(9800000000 + i);
      rows.push([num, `Lead ${i}`, `lead${i}@example.com`]);
    }
    // Add 2 duplicates
    rows.push(['+919800000000', 'Lead 0 Dup', '']);
    rows.push(['9800000001', 'Lead 1 Dup', '']);

    const ws = XLSX.utils.aoa_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Leads');
    const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;

    const file = makeFile(
      new Uint8Array(buf),
      'leads.xlsx',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    const res = await parseContactFile(file);

    expect(res.fileType).toBe('excel');
    expect(res.sheetName).toBe('Leads');
    expect(res.uniqueRows).toHaveLength(1000);
    expect(res.duplicates).toBe(2);
    expect(res.uniqueRows[0].phone).toBe('+919800000000');
  });

  it('parses plain text (.txt) phone-per-line files', async () => {
    const txt = '9811112222\n+919811113333,Rahul\n9811112222\n';
    const file = makeFile(txt, 'numbers.txt', 'text/plain');
    const res = await parseContactFile(file);

    expect(res.fileType).toBe('text');
    expect(res.uniqueRows).toHaveLength(2);
    expect(res.duplicates).toBe(1);
    expect(res.uniqueRows[1]).toMatchObject({ phone: '+919811113333', name: 'Rahul' });
  });
});
