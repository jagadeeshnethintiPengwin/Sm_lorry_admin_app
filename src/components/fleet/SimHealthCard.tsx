import React, { useCallback, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Button } from '@components/buttons/Button';
import {
  tripService,
  SIM_FRESHNESS_LABEL,
  type SimStatus,
} from '@services/fleet.service';
import { palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { s } from '@theme/metrics';
import { radius } from '@theme/radius';
import { ageText } from '@utils/gpsSignals';

/**
 * Whether a trip's SIM tracking is actually working, and the repairs the office
 * can make when it is not — the mobile twin of the web admin's `SimHealth`
 * (`sm-lorry-admin-web/src/components/TrackingSource.tsx`). Four questions that
 * fail independently: consent, the journey opening, the feed staying fresh, and
 * a finished trip's journey closing. Renders nothing unless the trip is on SIM.
 */

type Action = 'recheck' | 'resend' | 'close';
type LineState = 'good' | 'warn' | 'bad' | 'idle';

const LINE_COLOURS: Record<LineState, { bg: string; fg: string }> = {
  good: { bg: '#e7f6ec', fg: '#136c34' },
  warn: { bg: '#fff4e0', fg: '#8a5200' },
  bad: { bg: '#fdeaea', fg: '#9b1c1c' },
  idle: { bg: '#eef1f5', fg: '#5a6a7d' },
};

function SimLine({
  label,
  value,
  state,
}: {
  label: string;
  value: string;
  state: LineState;
}) {
  const c = LINE_COLOURS[state];
  return (
    <View style={styles.line}>
      <Text style={styles.lineLabel}>{label}</Text>
      <Text style={[styles.lineValue, { backgroundColor: c.bg, color: c.fg }]}>
        {value}
      </Text>
    </View>
  );
}

export function SimHealthCard({
  tripId,
  sim,
  onChanged,
}: {
  tripId: string;
  sim: SimStatus | null | undefined;
  /** Re-read the trip after an action changes its SIM state. */
  onChanged: () => void;
}) {
  const [busy, setBusy] = useState<Action | null>(null);
  const [sent, setSent] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Read once: the ages only need to be right when the card is opened.
  const [now] = useState(() => Date.now());

  const run = useCallback(
    async (what: Action) => {
      setBusy(what);
      setError(null);
      try {
        if (what === 'resend') {
          const r = await tripService.resendSimConsent(tripId);
          setSent(
            r?.sent
              ? 'Asked again — the steps went to the driver’s phone.'
              : 'Nothing to send: the carrier reports consent is already in.',
          );
        } else if (what === 'recheck') {
          await tripService.recheckSimConsent(tripId);
        } else {
          await tripService.closeSimJourney(tripId);
        }
        onChanged();
      } catch (e) {
        setError(e instanceof Error ? e.message : 'That did not work');
      } finally {
        setBusy(null);
      }
    },
    [tripId, onChanged],
  );

  if (!sim) {
    return null;
  }

  const consentValue = sim.consentAccepted
    ? 'Accepted'
    : (sim.consentStatus ?? 'Not checked yet');
  const stillOpenAfterEnd = sim.endedCleanly === false;
  const showActions = stillOpenAfterEnd || !sim.consentAccepted;

  return (
    <View style={styles.card}>
      <SimLine
        label="Driver consent"
        value={
          consentValue +
          (sim.consentCheckedAt ? ` · ${ageText(sim.consentCheckedAt, now)}` : '')
        }
        state={sim.consentAccepted ? 'good' : sim.consentStatus ? 'warn' : 'idle'}
      />
      <SimLine
        label="SIM tracking"
        value={
          sim.active ? 'Active' : sim.journeyOpen ? 'Journey open' : 'Not started'
        }
        state={sim.active ? 'good' : sim.journeyOpen ? 'warn' : 'idle'}
      />
      <SimLine
        label="Position saved"
        value={
          SIM_FRESHNESS_LABEL[sim.freshness] +
          (sim.lastFixAt ? ` · ${ageText(sim.lastFixAt, now)}` : '')
        }
        state={
          sim.freshness === 'live'
            ? 'good'
            : sim.freshness === 'late'
              ? 'warn'
              : sim.active
                ? 'bad'
                : 'idle'
        }
      />
      {sim.endedCleanly !== null ? (
        <SimLine
          label="After the trip"
          value={sim.endedCleanly ? 'Tracking ended' : 'Still being tracked'}
          state={sim.endedCleanly ? 'good' : 'bad'}
        />
      ) : null}

      {showActions ? (
        <View style={styles.actions}>
          {stillOpenAfterEnd ? (
            <Button
              label="Stop SIM tracking"
              variant="outline"
              fontSize={11}
              padding={8}
              style={styles.action}
              loading={busy === 'close'}
              disabled={busy !== null}
              onPress={() => void run('close')}
            />
          ) : null}
          {!sim.consentAccepted ? (
            <Button
              label="Re-check consent"
              variant="outline"
              fontSize={11}
              padding={8}
              style={styles.action}
              loading={busy === 'recheck'}
              disabled={busy !== null}
              onPress={() => void run('recheck')}
            />
          ) : null}
          {!sim.consentAccepted ? (
            <Button
              label="Resend consent"
              variant="outline"
              fontSize={11}
              padding={8}
              style={styles.action}
              loading={busy === 'resend'}
              disabled={busy !== null}
              onPress={() => void run('resend')}
            />
          ) : null}
        </View>
      ) : null}

      {!sim.consentAccepted && sim.consentSteps ? (
        <Text style={styles.steps}>Driver must: {sim.consentSteps}</Text>
      ) : null}
      {sent ? <Text style={styles.sent}>{sent}</Text> : null}
      {error ? <Text style={styles.error}>{error}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    marginTop: s(8),
    padding: s(12),
    borderRadius: radius.lg,
    backgroundColor: '#f4f7fb',
    borderWidth: 1,
    borderColor: '#c7d5e6',
  },
  line: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: s(6),
  },
  lineLabel: { ...font(10, '600', { color: palette.slate500 }), flexShrink: 1 },
  lineValue: {
    ...font(10, '800'),
    overflow: 'hidden',
    borderRadius: radius.sm,
    paddingHorizontal: s(6),
    paddingVertical: s(2),
    marginLeft: s(8),
  },
  // Row of repairs; margins (not `gap`) per the New-Arch column-gap rule.
  actions: { flexDirection: 'row', flexWrap: 'wrap', marginTop: s(2) },
  action: { marginRight: s(8), marginTop: s(6) },
  steps: { ...font(10, '600', { color: '#2b4a6f' }), marginTop: s(6) },
  sent: { ...font(10, '700', { color: '#136c34' }), marginTop: s(6) },
  error: { ...font(10, '700', { color: '#9b1c1c' }), marginTop: s(6) },
});
