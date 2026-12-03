import { toast } from 'sonner';

/**
 * Neutralize spreadsheet formula injection (=, +, -, @, tab, CR) and apply
 * RFC 4180 CSV quoting.
 */
export function escapeCsvCell(value: unknown): string {
  let str = value === null || value === undefined ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  return `"${str.replace(/"/g, '""')}"`;
}

export function sanitizeCsvFilename(name: string): string {
  const cleaned = name
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned || 'export.csv';
}

/**
 * Build and download a UTF-8 BOM CSV file so Microsoft Excel and Google Sheets
 * preserve symbols like ₹ and Unicode names cleanly.
 */
export function downloadCsv(
  filename: string,
  headers: string[],
  rows: unknown[][],
  options?: { emptyMessage?: string },
): boolean {
  if (rows.length === 0) {
    toast.info(options?.emptyMessage ?? 'No rows to export');
    return false;
  }

  const lines = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((row) => row.map(escapeCsvCell).join(',')),
  ];
  const csv = `\uFEFF${lines.join('\r\n')}`;
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);

  const a = document.createElement('a');
  a.href = url;
  a.download = sanitizeCsvFilename(filename.endsWith('.csv') ? filename : `${filename}.csv`);
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  return true;
}
