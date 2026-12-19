export type DetectedCsvFormat =
  | 'NASA_POWER'
  | 'GIOVANNI'
  | 'APPEEARS'
  | 'CUAHSI_HYDROCLIENT'
  | 'NOAA_PSL'
  | 'GENERIC_TSV'
  | 'GENERIC_CSV';

export interface ParsedColumnInfo {
  index: number;
  name: string;
  sampleValues: string[];
}

export interface ParsedCsvTable {
  detectedFormat: DetectedCsvFormat;
  delimiter: ',' | '\t' | 'whitespace';
  headers: string[];
  numericColumns: ParsedColumnInfo[];
  dateColumnDescription: string;
  dates: string[];
  rows: string[][];
}

export interface ParsedTimeSeries {
  dates: string[];
  values: (number | null)[];
  skippedMissing: number;
  detectedFormat: DetectedCsvFormat;
  selectedColumn: string;
  numericColumns: ParsedColumnInfo[];
}

const MISSING_TOKENS = new Set(['', 'na', 'n/a', 'nan', 'null', 'none', 'nodata', '--', '-']);
const MONTH_NAMES = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

function splitCsvLine(line: string, delimiter: ',' | '\t' | 'whitespace'): string[] {
  if (delimiter === 'whitespace') {
    return line.trim().split(/\s+/);
  }
  if (delimiter === '\t') {
    return line.split('\t').map((c) => c.trim().replace(/^"(.*)"$/, '$1'));
  }

  const cells: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      cells.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  cells.push(current.trim());
  return cells;
}

export function parseNumericCell(raw: string | undefined): number | null {
  if (raw === undefined) return null;
  const cleaned = raw.trim().replace(/^"(.*)"$/, '$1').trim();
  if (MISSING_TOKENS.has(cleaned.toLowerCase())) return null;
  const num = Number(cleaned);
  if (!Number.isFinite(num)) return null;
  if (
    num === -999 ||
    num === -9999 ||
    num === -999.9 ||
    num === -9999.0 ||
    num === -99.9 ||
    num === -99.99
  ) {
    return null;
  }
  return num;
}

export function normalizeDateToken(raw: string | undefined): string | null {
  if (!raw) return null;
  const s = raw.trim().replace(/^"(.*)"$/, '$1').trim();
  if (!s) return null;

  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T\s].*)?$/);
  if (m) {
    return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  }

  m = s.match(/^(\d{4})-(\d{1,2})$/);
  if (m) {
    return `${m[1]}-${m[2].padStart(2, '0')}`;
  }

  m = s.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (m) {
    return `${m[1]}-${m[2]}-${m[3]}`;
  }

  m = s.match(/^(\d{4})(\d{2})$/);
  if (m) {
    return `${m[1]}-${m[2]}`;
  }

  m = s.match(/^(\d{4})\/(\d{1,2})\/(\d{1,2})/);
  if (m) {
    return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  }

  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (m) {
    return `${m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`;
  }

  return null;
}

function detectDelimiter(sampleLine: string): ',' | '\t' | 'whitespace' {
  const tabCount = (sampleLine.match(/\t/g) || []).length;
  const commaCount = (sampleLine.match(/,/g) || []).length;
  if (tabCount > commaCount && tabCount >= 1) return '\t';
  if (commaCount >= 1) return ',';
  return 'whitespace';
}

function findColumnIndex(headers: string[], candidates: string[]): number {
  const lower = headers.map((h) => h.trim().toLowerCase());
  for (const cand of candidates) {
    const idx = lower.indexOf(cand);
    if (idx !== -1) return idx;
  }
  for (const cand of candidates) {
    const idx = lower.findIndex((h) => h.includes(cand));
    if (idx !== -1) return idx;
  }
  return -1;
}

function preprocessLines(text: string): {
  lines: string[];
  hasPowerHeader: boolean;
  hasGiovanniMeta: boolean;
} {
  const rawLines = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  const beginIdx = rawLines.findIndex((l) => l.includes('-BEGIN HEADER-'));
  const endIdx = rawLines.findIndex((l) => l.includes('-END HEADER-'));
  const hasPowerHeader = beginIdx !== -1 && endIdx > beginIdx;

  let startIdx = hasPowerHeader ? endIdx + 1 : 0;
  let hasGiovanniMeta = false;

  while (startIdx < rawLines.length) {
    const trimmed = rawLines[startIdx].trim();
    if (!trimmed) {
      startIdx++;
      continue;
    }
    if (trimmed.startsWith('#') || /^(Title|User|Subset|Data Set|Variable|Selected):/i.test(trimmed)) {
      if (/giovanni|time\s*series|nasa\s*ges\s*disc/i.test(trimmed)) {
        hasGiovanniMeta = true;
      }
      startIdx++;
      continue;
    }
    break;
  }

  const lines = rawLines
    .slice(startIdx)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith('#'));

  return { lines, hasPowerHeader, hasGiovanniMeta };
}

function detectFormat(
  headers: string[],
  delimiter: ',' | '\t' | 'whitespace',
  hasPowerHeader: boolean,
  hasGiovanniMeta: boolean
): DetectedCsvFormat {
  const joined = headers.join('|').toLowerCase();
  if (hasPowerHeader || (headers.includes('YEAR') && (headers.includes('MO') || headers.includes('JAN')))) {
    if (headers.includes('JAN') && headers.includes('DEC') && delimiter === 'whitespace') {
      return 'NOAA_PSL';
    }
    return 'NASA_POWER';
  }
  if (joined.includes('datetimeutc') || joined.includes('datavalue') || joined.includes('sitecode')) {
    return 'CUAHSI_HYDROCLIENT';
  }
  if (joined.includes('modis_') || joined.includes('appeears') || (joined.includes('date') && joined.includes('category'))) {
    return 'APPEEARS';
  }
  if (hasGiovanniMeta || (joined.includes('time') && joined.includes('mean_'))) {
    return 'GIOVANNI';
  }
  if (headers.some((h) => h.toUpperCase() === 'JAN') && headers.some((h) => h.toUpperCase() === 'DEC')) {
    return 'NOAA_PSL';
  }
  return delimiter === '\t' ? 'GENERIC_TSV' : 'GENERIC_CSV';
}

function unpivotMonthlyMatrix(
  headers: string[],
  rawRows: string[][],
  yearCol: number,
  detectedFormat: DetectedCsvFormat,
  delimiter: ',' | '\t' | 'whitespace'
): ParsedCsvTable {
  const monthCols = MONTH_NAMES.map((m) => headers.findIndex((h) => h.trim().toUpperCase() === m));
  const dates: string[] = [];
  const outRows: string[][] = [];

  for (const row of rawRows) {
    const yrStr = row[yearCol]?.trim();
    const yr = Number(yrStr);
    if (!Number.isInteger(yr) || yr < 1800 || yr > 2100) continue;

    for (let mIdx = 0; mIdx < 12; mIdx++) {
      const col = monthCols[mIdx];
      if (col < 0 || col >= row.length) continue;
      const dateStr = `${yr}-${String(mIdx + 1).padStart(2, '0')}`;
      dates.push(dateStr);
      outRows.push([dateStr, row[col]]);
    }
  }

  return {
    detectedFormat,
    delimiter,
    headers: ['DATE', 'VALUE'],
    numericColumns: [
      {
        index: 1,
        name: 'VALUE',
        sampleValues: outRows.slice(0, 3).map((r) => r[1] ?? ''),
      },
    ],
    dateColumnDescription: 'YEAR + JAN..DEC matrix',
    dates,
    rows: outRows,
  };
}

export function inspectCsvText(text: string): ParsedCsvTable {
  const { lines, hasPowerHeader, hasGiovanniMeta } = preprocessLines(text);
  if (lines.length < 2) {
    return {
      detectedFormat: 'GENERIC_CSV',
      delimiter: ',',
      headers: [],
      numericColumns: [],
      dateColumnDescription: 'none',
      dates: [],
      rows: [],
    };
  }

  const delimiter = detectDelimiter(lines[0]);
  const headers = splitCsvLine(lines[0], delimiter);
  const detectedFormat = detectFormat(headers, delimiter, hasPowerHeader, hasGiovanniMeta);
  const rawRows = lines.slice(1).map((line) => splitCsvLine(line, delimiter));

  const yearCol = findColumnIndex(headers, ['year', 'yr']);
  const hasMonthMatrix =
    yearCol !== -1 &&
    MONTH_NAMES.filter((m) => headers.some((h) => h.trim().toUpperCase() === m)).length >= 12;

  if (hasMonthMatrix) {
    return unpivotMonthlyMatrix(headers, rawRows, yearCol, detectedFormat, delimiter);
  }

  const moCol = findColumnIndex(headers, ['mo', 'month']);
  const dyCol = findColumnIndex(headers, ['dy', 'day']);
  const dateCol = findColumnIndex(headers, [
    'datetimeutc',
    'localdatetime',
    'date',
    'timestamp',
    'time',
    'yyyymm',
    'yyyymmdd',
  ]);

  const dateColsUsed = new Set<number>();
  let dateColumnDescription = 'auto-detected';
  const dates: string[] = [];
  const alignedRows: string[][] = [];

  if (yearCol !== -1 && moCol !== -1) {
    dateColsUsed.add(yearCol);
    dateColsUsed.add(moCol);
    if (dyCol !== -1) dateColsUsed.add(dyCol);
    dateColumnDescription = dyCol !== -1 ? `${headers[yearCol]}+${headers[moCol]}+${headers[dyCol]}` : `${headers[yearCol]}+${headers[moCol]}`;

    for (const row of rawRows) {
      const yr = parseInt(row[yearCol] ?? '', 10);
      const mo = parseInt(row[moCol] ?? '', 10);
      if (!Number.isInteger(yr) || !Number.isInteger(mo) || mo < 1 || mo > 12) continue;
      if (dyCol !== -1) {
        const dy = parseInt(row[dyCol] ?? '', 10);
        if (Number.isInteger(dy) && dy >= 1 && dy <= 31) {
          dates.push(`${yr}-${String(mo).padStart(2, '0')}-${String(dy).padStart(2, '0')}`);
          alignedRows.push(row);
          continue;
        }
      }
      dates.push(`${yr}-${String(mo).padStart(2, '0')}`);
      alignedRows.push(row);
    }
  } else {
    const resolvedDateCol =
      dateCol !== -1
        ? dateCol
        : headers.findIndex((_, colIdx) =>
            rawRows.slice(0, 5).some((r) => normalizeDateToken(r[colIdx]) !== null)
          );

    if (resolvedDateCol !== -1) {
      dateColsUsed.add(resolvedDateCol);
      dateColumnDescription = headers[resolvedDateCol] || `column ${resolvedDateCol + 1}`;
      for (const row of rawRows) {
        const norm = normalizeDateToken(row[resolvedDateCol]);
        if (!norm) continue;
        dates.push(norm);
        alignedRows.push(row);
      }
    }
  }

  const numericColumns: ParsedColumnInfo[] = [];
  for (let colIdx = 0; colIdx < headers.length; colIdx++) {
    if (dateColsUsed.has(colIdx)) continue;
    const sampleRaw = alignedRows.slice(0, 12).map((r) => r[colIdx] ?? '');
    const hasFinite = sampleRaw.some((cell) => parseNumericCell(cell) !== null);
    if (hasFinite) {
      numericColumns.push({
        index: colIdx,
        name: headers[colIdx] || `Column ${colIdx + 1}`,
        sampleValues: sampleRaw.slice(0, 3),
      });
    }
  }

  return {
    detectedFormat,
    delimiter,
    headers,
    numericColumns,
    dateColumnDescription,
    dates,
    rows: alignedRows,
  };
}

export function parseCsvTimeSeries(
  text: string,
  columnNameOrIndex?: string | number
): ParsedTimeSeries {
  const table = inspectCsvText(text);
  if (!table.numericColumns.length || !table.dates.length) {
    return {
      dates: [],
      values: [],
      skippedMissing: 0,
      detectedFormat: table.detectedFormat,
      selectedColumn: '',
      numericColumns: table.numericColumns,
    };
  }

  let selectedCol = table.numericColumns[0];
  if (typeof columnNameOrIndex === 'number') {
    const match = table.numericColumns.find((c) => c.index === columnNameOrIndex);
    if (match) selectedCol = match;
  } else if (typeof columnNameOrIndex === 'string' && columnNameOrIndex.trim()) {
    const target = columnNameOrIndex.trim().toLowerCase();
    const match = table.numericColumns.find((c) => c.name.toLowerCase() === target);
    if (match) selectedCol = match;
  }

  const values: (number | null)[] = [];
  let skippedMissing = 0;

  for (let i = 0; i < table.rows.length; i++) {
    const val = parseNumericCell(table.rows[i][selectedCol.index]);
    if (val === null) {
      skippedMissing++;
    }
    values.push(val);
  }

  return {
    dates: table.dates,
    values,
    skippedMissing,
    detectedFormat: table.detectedFormat,
    selectedColumn: selectedCol.name,
    numericColumns: table.numericColumns,
  };
}
