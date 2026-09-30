import { useCallback, useRef, useState } from 'react';
import { Alert } from 'react-native';

import {
  exportReportTableExcel,
  exportReportTablePdf,
} from '@services/tripReport.service';
import type { ExportTable } from '@utils/fleetExport';

/**
 * Export a fleet list — every page of it under the filters on screen — as a
 * workbook or a PDF.
 *
 * The web panel's list Export writes a sheet of the rows with their paperwork
 * dates. The phone writes the same columns, through the same Excel / PDF
 * writers the Reports screen shares, after reading the whole filtered list
 * rather than only the pages scrolled through.
 *
 * The format is asked with the system alert rather than a sheet: the writers
 * finish by opening the share sheet, and iOS will not present that over one of
 * our own modals — the file would be written and never offered.
 */
export function useListExport(options: {
  title: string;
  fileBase: string;
  buildTable: () => Promise<ExportTable>;
}): { busy: boolean; start: () => void } {
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const latest = useRef(options);
  latest.current = options;

  const run = useCallback(async (format: 'excel' | 'pdf') => {
    if (running.current) {
      return;
    }
    running.current = true;
    setBusy(true);
    const { title, fileBase, buildTable } = latest.current;
    try {
      const table = await buildTable();
      if (table.rows.length === 0) {
        Alert.alert('Nothing to export', 'Nothing matches these filters.');
        return;
      }
      if (format === 'excel') {
        await exportReportTableExcel(fileBase, title, table);
      } else {
        await exportReportTablePdf(fileBase, title, table);
      }
    } catch (failure) {
      Alert.alert(
        'Could not create the file',
        failure instanceof Error && failure.message
          ? failure.message
          : 'The export could not be created. Try again.',
      );
    } finally {
      running.current = false;
      setBusy(false);
    }
  }, []);

  const start = useCallback(() => {
    if (running.current) {
      return;
    }
    Alert.alert(
      `Export ${latest.current.title.toLowerCase()}`,
      'Every row under these filters, with the same columns as the web panel — including each paper’s valid-till date.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'PDF',
          onPress: () => {
            run('pdf');
          },
        },
        {
          text: 'Excel',
          onPress: () => {
            run('excel');
          },
        },
      ],
    );
  }, [run]);

  return { busy, start };
}
