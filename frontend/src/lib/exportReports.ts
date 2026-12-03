import * as XLSX from 'xlsx';

export interface ExcelColumn<T> {
  header: string;
  value: (row: T, index: number) => string | number | null | undefined;
  width?: number;
}

export interface ExportExcelOptions<T> {
  filename: string;
  sheetName: string;
  title?: string;
  metaLines?: string[];
  rows: T[];
  columns: ExcelColumn<T>[];
}

/**
 * Exports rows to a true RTL UTF-8/UTF-16 Excel (.xlsx) workbook so Arabic text renders properly in Excel & LibreOffice.
 */
export function exportToExcelXlsx<T>({
  filename,
  sheetName,
  title,
  metaLines = [],
  rows,
  columns,
}: ExportExcelOptions<T>): void {
  const aoa: Array<Array<string | number>> = [];

  if (title) {
    aoa.push([title]);
  }
  for (const line of metaLines) {
    if (line.trim()) {
      aoa.push([line]);
    }
  }
  if (title || metaLines.length > 0) {
    aoa.push([]);
  }

  aoa.push(columns.map((c) => c.header));

  rows.forEach((row, index) => {
    aoa.push(
      columns.map((col) => {
        const raw = col.value(row, index);
        if (raw === null || raw === undefined) return '';
        return raw;
      }),
    );
  });

  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!views'] = [{ rightToLeft: true }];

  const headerRowIndex = (title ? 1 : 0) + metaLines.filter((l) => l.trim()).length + (title || metaLines.length > 0 ? 1 : 0);
  ws['!cols'] = columns.map((col, colIdx) => {
    if (col.width) return { wch: col.width };
    let maxLen = col.header.length;
    for (let r = headerRowIndex + 1; r < aoa.length; r++) {
      const cellStr = String(aoa[r]?.[colIdx] ?? '');
      if (cellStr.length > maxLen) maxLen = cellStr.length;
    }
    return { wch: Math.min(48, Math.max(12, maxLen + 4)) };
  });

  const safeSheetName = sheetName.replace(/[\\/?*[\]:]/g, ' ').trim().slice(0, 31) || 'التقرير';
  const wb = XLSX.utils.book_new();
  wb.Workbook = { Views: [{ RTL: true }] };
  XLSX.utils.book_append_sheet(wb, ws, safeSheetName);

  const safeFile = filename.endsWith('.xlsx') ? filename : `${filename}.xlsx`;
  XLSX.writeFile(wb, safeFile, { bookType: 'xlsx' });
}
