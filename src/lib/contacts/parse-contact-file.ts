/**
 * Universal contact file parser (.xlsx, .xls, .csv, .tsv, .txt).
 * Uses SheetJS (`xlsx`) for spreadsheets and smart text/CSV parsing for
 * delimited or plain-number-per-line text files.
 */

import * as XLSX from 'xlsx';
import { dedupeByPhone } from '@/lib/contacts/dedupe';
import {
  parseContactCsv,
  parseTagCell,
  type ParsedContactRow,
} from '@/lib/contacts/parse-contact-csv';

export interface ParseContactFileResult {
  rows: ParsedContactRow[];
  uniqueRows: ParsedContactRow[];
  duplicates: number;
  invalid: number;
  fileType: 'excel' | 'csv' | 'text';
  sheetName?: string;
}

const PHONE_HEADERS = new Set([
  'phone',
  'mobile',
  'number',
  'whatsapp',
  'contact',
  'phone_number',
  'mobile_number',
  'tel',
  'telephone',
]);

const NAME_HEADERS = new Set(['name', 'full_name', 'fullname', 'contact_name', 'customer']);
const EMAIL_HEADERS = new Set(['email', 'e-mail', 'mail']);
const COMPANY_HEADERS = new Set(['company', 'organization', 'org', 'business']);
const TAGS_HEADERS = new Set(['tags', 'tag', 'group', 'groups', 'label', 'labels']);

function normalizePhoneCandidate(raw: string): string {
  const cleaned = raw.replace(/[\s\-().]/g, '').trim();
  if (!cleaned) return '';
  if (cleaned.startsWith('+')) return cleaned;
  // 10-digit Indian mobile number -> +91
  if (/^[6-9]\d{9}$/.test(cleaned)) return `+91${cleaned}`;
  // 11+ digits without + -> +digits
  if (/^\d{10,15}$/.test(cleaned)) return `+${cleaned}`;
  return cleaned;
}

function rowsFromMatrix(matrix: unknown[][]): ParsedContactRow[] {
  if (matrix.length === 0) return [];

  const firstRow = matrix[0].map((c) => String(c ?? '').trim().toLowerCase());
  const phoneIdx = firstRow.findIndex((h) => PHONE_HEADERS.has(h));
  const nameIdx = firstRow.findIndex((h) => NAME_HEADERS.has(h));
  const emailIdx = firstRow.findIndex((h) => EMAIL_HEADERS.has(h));
  const companyIdx = firstRow.findIndex((h) => COMPANY_HEADERS.has(h));
  const tagsIdx = firstRow.findIndex((h) => TAGS_HEADERS.has(h));

  const hasHeader = phoneIdx >= 0 || nameIdx >= 0 || emailIdx >= 0;
  const startRow = hasHeader ? 1 : 0;
  const resolvedPhoneIdx = phoneIdx >= 0 ? phoneIdx : 0;

  const out: ParsedContactRow[] = [];
  for (let i = startRow; i < matrix.length; i++) {
    const row = matrix[i];
    if (!row || row.length === 0) continue;
    const rawPhone = String(row[resolvedPhoneIdx] ?? '').trim();
    const phone = normalizePhoneCandidate(rawPhone);
    if (!phone) continue;

    out.push({
      phone,
      name: nameIdx >= 0 ? String(row[nameIdx] ?? '').trim() || undefined : undefined,
      email: emailIdx >= 0 ? String(row[emailIdx] ?? '').trim() || undefined : undefined,
      company: companyIdx >= 0 ? String(row[companyIdx] ?? '').trim() || undefined : undefined,
      tagNames: tagsIdx >= 0 ? parseTagCell(String(row[tagsIdx] ?? '')) : [],
    });
  }
  return out;
}

function parsePlainTextLines(text: string): ParsedContactRow[] {
  const lines = text.split(/\r?\n/);
  const out: ParsedContactRow[] = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    // Support "phone,name" or "phone\tname" or just "phone"
    const parts = trimmed.split(/[,;\t]/);
    const phone = normalizePhoneCandidate(parts[0] ?? '');
    if (!phone || !/^\+\d{8,15}$/.test(phone)) continue;
    const name = parts[1]?.trim() || undefined;
    out.push({ phone, name, tagNames: [] });
  }
  return out;
}

export async function parseContactFile(file: File): Promise<ParseContactFileResult> {
  const lowerName = file.name.toLowerCase();
  const isExcel = lowerName.endsWith('.xlsx') || lowerName.endsWith('.xls');

  if (isExcel) {
    const buffer = await file.arrayBuffer();
    const workbook = XLSX.read(buffer, { type: 'array' });
    const sheetName = workbook.SheetNames[0];
    const sheet = sheetName ? workbook.Sheets[sheetName] : undefined;
    const matrix = sheet
      ? (XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' }) as unknown[][])
      : [];
    const rows = rowsFromMatrix(matrix);
    const { unique, duplicates, invalid } = dedupeByPhone(rows);
    return {
      rows,
      uniqueRows: unique,
      duplicates,
      invalid,
      fileType: 'excel',
      sheetName,
    };
  }

  const text = await file.text();
  const csvResult = parseContactCsv(text);
  let rows: ParsedContactRow[] = [];
  let fileType: 'csv' | 'text' = 'csv';

  if (csvResult.hasPhoneColumn && csvResult.rows.length > 0) {
    rows = csvResult.rows.map((r) => ({
      ...r,
      phone: normalizePhoneCandidate(r.phone),
    }));
  } else {
    rows = parsePlainTextLines(text);
    fileType = 'text';
  }

  const { unique, duplicates, invalid } = dedupeByPhone(rows);
  return {
    rows,
    uniqueRows: unique,
    duplicates,
    invalid,
    fileType,
  };
}
