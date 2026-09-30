import ReactNativeBlobUtil from 'react-native-blob-util';
import Share from 'react-native-share';

import { shareXlsx } from '@services/shareTable';

import { replayFileBase, replayTable, toCsv } from './helpers';
import type { VehicleTrail } from './types';

/**
 * The replay window's readings as a CSV, handed to the share sheet.
 *
 * The web panel downloads the same table (one row per vehicle per reading,
 * about one a minute, with the place) under the same file name. A phone has no
 * downloads folder to drop it in, so the file is written to the app's cache —
 * the internal cache is a root react-native-share's file provider serves on
 * Android — and shared from there: to email, WhatsApp, Drive or Files.
 */
export async function shareReplayCsv(
  vehicles: readonly VehicleTrail[],
  /** A rolling window's minutes, or `replayFileTag(...)` for any window. */
  window: number | string,
): Promise<void> {
  const { headers, rows } = replayTable(vehicles);
  const name = `${replayFileBase(window)}.csv`;
  const path = `${ReactNativeBlobUtil.fs.dirs.CacheDir}/${name}`;
  await ReactNativeBlobUtil.fs.writeFile(path, toCsv(headers, rows), 'utf8');

  try {
    await Share.open({
      url: `file://${path}`,
      type: 'text/csv',
      filename: name,
      title: 'Vehicle tracking',
      subject: name,
      failOnCancel: false,
    });
  } catch (failure) {
    const message = failure instanceof Error ? failure.message : String(failure);
    // Closing the share sheet is not a failure.
    if (!/cancel|dismiss|did not share/i.test(message)) {
      throw failure;
    }
  }
}

/**
 * The same readings as an Excel workbook — the web panel's "Download Excel"
 * beside its CSV. One sheet, the CSV's columns, speeds and coordinates kept
 * as numbers so a clerk can total or filter them.
 */
export async function shareReplayExcel(
  vehicles: readonly VehicleTrail[],
  window: number | string,
): Promise<void> {
  await shareXlsx(replayFileBase(window), 'Vehicle tracking', replayTable(vehicles));
}
