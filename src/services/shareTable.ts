import ReactNativeBlobUtil from 'react-native-blob-util';
import Share from 'react-native-share';
import * as XLSX from 'xlsx';

/**
 * A table handed to the phone's share sheet, as CSV or as a real `.xlsx`.
 *
 * The web panel downloads its exports; a phone has no downloads folder worth
 * the name, so the file is written where the share provider can serve it and
 * offered to email, WhatsApp, Drive or Files. Closing the sheet without
 * choosing is not a failure.
 */
export type ShareTable = {
  headers: string[];
  rows: Array<Array<string | number>>;
};

const XLSX_MIME =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

const cancelled = (failure: unknown): boolean =>
  /cancel|dismiss|did not share/i.test(
    failure instanceof Error ? failure.message : String(failure),
  );

/** One CSV cell — quoted when it carries a comma, a quote or a line break. */
export function csvCell(value: string | number): string {
  const text = String(value ?? '');
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function tableCsv(table: ShareTable): string {
  return [table.headers, ...table.rows]
    .map(row => row.map(csvCell).join(','))
    .join('\n');
}

/** The table as `<fileBase>.csv`, from the app's internal cache. */
export async function shareCsv(fileBase: string, table: ShareTable): Promise<void> {
  const name = `${fileBase.replace(/[^A-Za-z0-9._-]+/g, '-')}.csv`;
  const path = `${ReactNativeBlobUtil.fs.dirs.CacheDir}/${name}`;
  await ReactNativeBlobUtil.fs.writeFile(path, tableCsv(table), 'utf8');
  try {
    await Share.open({
      url: `file://${path}`,
      type: 'text/csv',
      filename: name,
      title: name,
      subject: name,
      failOnCancel: false,
    });
  } catch (failure) {
    if (!cancelled(failure)) {
      throw failure;
    }
  }
}

/**
 * The table as a one-sheet workbook, each column sized to its widest cell.
 *
 * `useInternalStorage` for the reason the trip report gives: the share
 * provider only serves the internal cache, and the default external path
 * crashes the share on Android.
 */
export async function shareXlsx(
  fileBase: string,
  sheetName: string,
  table: ShareTable,
): Promise<void> {
  const sheet = XLSX.utils.aoa_to_sheet([table.headers, ...table.rows]);
  sheet['!cols'] = table.headers.map((header, col) => ({
    wch: Math.min(
      60,
      Math.max(
        header.length,
        ...table.rows.map(row => String(row[col] ?? '').length),
      ) + 2,
    ),
  }));
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, sheet, sheetName.slice(0, 31) || 'Sheet1');
  const base64 = XLSX.write(book, { type: 'base64', bookType: 'xlsx' });
  try {
    await Share.open({
      url: `data:${XLSX_MIME};base64,${base64}`,
      // No extension — react-native-share adds one from the mime type.
      filename: fileBase.replace(/[^A-Za-z0-9._-]+/g, '-'),
      type: XLSX_MIME,
      failOnCancel: false,
      useInternalStorage: true,
    });
  } catch (failure) {
    if (!cancelled(failure)) {
      throw failure;
    }
  }
}
