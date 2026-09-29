import React, { memo, useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import type { StyleProp, ViewStyle } from 'react-native';

import { DocumentNotice, PaperList, type ChipMode } from './DocumentDates';
import { s } from '@theme/metrics';
import {
  driverPapers,
  papersAlert,
  unapprovedLine,
  unapprovedPapers,
  vehiclePapers,
} from '@utils/fleetPapers';

/**
 * A driver's or a truck's key papers, straight off the record the API sent.
 *
 *   [DL]  Issued 12 Mar 2021 · Valid till 11 Mar 2041  ( ● Valid · 14 yrs left )
 *
 *   [RC]  Issued 04 Jan 2019 · Valid till 03 Jan 2034
 *   [INS] Issued 03 Oct 2025 · Valid till 02 Oct 2026  ( ● Expiring in 3 days )
 *   [FIT] Not on file
 *   …
 *   ⚠ INS expiring in 3 days · FIT not on file
 *
 * With `alerts`, two notices follow the rows: the papers in trouble (red once
 * any has expired), and the papers the office has not approved yet — red where
 * the server refuses this screen's action until they are (`reviewBlocks`),
 * amber where it is only worth knowing.
 */
export type FleetPapersProps = {
  /** Whose papers: a driver's licence, or a truck's RC / INS / FIT / PUC. */
  of: 'driver' | 'vehicle';
  /** The driver or vehicle as the API sends it, with its `documents`. */
  record: { documents?: unknown; licenceValid?: unknown } | null | undefined;
  chip?: ChipMode;
  /** Adds the expiry and not-approved notices under the rows. */
  alerts?: boolean;
  /**
   * Whether unapproved papers stop what this screen does. Approving a booking
   * (and so raising a trip) is refused by the server until every one of the
   * driver's and the truck's papers is approved.
   */
  reviewBlocks?: boolean;
  style?: StyleProp<ViewStyle>;
};

const FleetPapersComponent: React.FC<FleetPapersProps> = ({
  of,
  record,
  chip = 'always',
  alerts = false,
  reviewBlocks = false,
  style,
}) => {
  const view = useMemo(() => {
    const now = new Date();
    const papers =
      of === 'driver' ? driverPapers(record, now) : vehiclePapers(record, now);
    const counts = alerts ? unapprovedLine(unapprovedPapers(record?.documents)) : null;
    return {
      now,
      papers,
      alert: alerts ? papersAlert(papers) : null,
      review: counts
        ? reviewBlocks
          ? `Documents not approved yet (${counts}) — approve them on the ${of} record before assigning this trip.`
          : `Documents not approved yet (${counts}).`
        : null,
    };
  }, [alerts, of, record, reviewBlocks]);

  return (
    <View style={style}>
      <PaperList papers={view.papers} chip={chip} now={view.now} />
      {view.alert ? (
        <DocumentNotice
          tone={view.alert.tone}
          message={view.alert.message}
          style={styles.notice}
        />
      ) : null}
      {view.review ? (
        <DocumentNotice
          tone={reviewBlocks ? 'bad' : 'warn'}
          message={view.review}
          style={styles.notice}
        />
      ) : null}
    </View>
  );
};

export const FleetPapers = memo(FleetPapersComponent);
FleetPapers.displayName = 'FleetPapers';

const styles = StyleSheet.create({
  notice: { marginTop: s(6) },
});
