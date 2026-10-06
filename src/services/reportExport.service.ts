import Share from 'react-native-share';
import * as XLSX from 'xlsx';

import { reportService } from './report.service';
import { VISIBLE_REPORT_DEFS } from '@screens/reportDefs';
import { sheetNames } from '@utils/exportAll';

const XLSX_MIME =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/**
 * Every report in one workbook — the web panel's "Export All".
 *
 * The panel writes one CSV with the five tables stacked under their titles,
 * which is what a browser download can do. A phone is handing the file to
 * someone — an accountant on WhatsApp, a mail — so this is a real `.xlsx` with
 * one sheet per report instead: same rows, same columns, each table on its own
 * tab rather than one long sheet to scroll and split.
 *
 * The five tables are read together; one that fails fails the export, because
 * a workbook quietly missing the invoices is worse than an error that says so.
 */
export async function exportAllReports(): Promise<void> {
  const tables = await Promise.all(
    VISIBLE_REPORT_DEFS.map(async def => {
      const rows = await reportService.table(def.kind);
      return {
        title: def.title,
        headers: def.headers,
        rows: rows.map(def.row),
      };
    }),
  );

  const book = XLSX.utils.book_new();
  const names = sheetNames(tables.map(table => table.title));
  tables.forEach((table, index) => {
    const sheet = XLSX.utils.aoa_to_sheet([table.headers, ...table.rows]);
    sheet['!cols'] = table.headers.map((header, col) => {
      const widest = Math.max(
        header.length,
        ...table.rows.map(row => String(row[col] ?? '').length),
      );
      return { wch: Math.min(Math.max(widest + 2, 10), 60) };
    });
    XLSX.utils.book_append_sheet(book, sheet, names[index]);
  });

  const base64 = XLSX.write(book, { type: 'base64', bookType: 'xlsx' });
  try {
    /*
     * `useInternalStorage` for the reason `tripReport.service` gives: the
     * share library's FileProvider only covers the internal cache, and the
     * default external path crashes the share on Android.
     */
    await Share.open({
      url: `data:${XLSX_MIME};base64,${base64}`,
      filename: 'SMT-all-reports.xlsx',
      type: XLSX_MIME,
      failOnCancel: false,
      useInternalStorage: true,
    });
  } catch (failure) {
    const message =
      failure instanceof Error ? failure.message : String(failure);
    /* Dismissing the sheet is not a failure. */
    if (!/cancel|dismiss|user did not share/i.test(message)) {
      throw failure;
    }
  }
}
