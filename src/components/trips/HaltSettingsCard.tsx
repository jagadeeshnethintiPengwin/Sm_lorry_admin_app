import React, { memo, useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text } from 'react-native';

import { Button } from '@components/buttons/Button';
import { Card } from '@components/common/Card';
import {
  HaltAlertsPicker,
  type HaltChoice,
} from '@components/inputs/HaltAlertsPicker';
import { tripOpsService } from '@services/tripOps.service';
import { palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { s } from '@theme/metrics';
import { haltChange, haltStatus } from '@utils/tripAlerts';

/**
 * Idle-halt alerts on a trip already running — the web panel's switch in its
 * Change status dialog. Chosen at approval until now, and fixed from then on:
 * a planned overnight stop could not be kept from raising "stuck" alarms, and
 * a trip approved with them off could not have them turned back on.
 *
 * The same picker as approval, and Save sends only what changed: switching
 * off sends `{ enabled: false }`; a new figure goes as `minutes` (5–240), and
 * leaving the figure alone keeps whatever the trip follows — often the fleet
 * default, which a resend would have pinned.
 */
type Props = {
  tripId: string;
  trip: { haltEnabled?: unknown; haltMinutes?: unknown } | null;
  fleetMinutes: number;
  disabled?: boolean;
  /** Saved; the screen re-reads the trip and says so. */
  onSaved: (message: string) => void;
  onError: (message: string) => void;
};

const HaltSettingsCardComponent: React.FC<Props> = ({
  tripId,
  trip,
  fleetMinutes,
  disabled,
  onSaved,
  onError,
}) => {
  const current = haltStatus(trip, fleetMinutes);
  const [choice, setChoice] = useState<HaltChoice>({
    enabled: current.on,
    minutes: String(current.minutes),
  });
  const [saving, setSaving] = useState(false);

  // A fresh read of the trip resets the picker to what it now says.
  useEffect(() => {
    setChoice({ enabled: current.on, minutes: String(current.minutes) });
  }, [current.on, current.minutes]);

  const change = haltChange(choice, current);

  const save = useCallback(async () => {
    if (!change) {
      return;
    }
    setSaving(true);
    try {
      await tripOpsService.setHalt(tripId, change.enabled, change.minutes);
      onSaved(
        change.enabled
          ? `Idle-halt alerts on — a stop past ${change.minutes ?? current.minutes} min raises one.`
          : 'Idle-halt alerts off for this trip — no stop alerts, and the driver app hides its halt panel.',
      );
    } catch (error) {
      onError(
        error instanceof Error
          ? error.message
          : 'The change did not go through. Check your signal and try again.',
      );
    } finally {
      setSaving(false);
    }
  }, [change, tripId, current.minutes, onSaved, onError]);

  return (
    <Card padding={12}>
      <Text style={styles.title}>IDLE-HALT ALERTS</Text>
      <HaltAlertsPicker
        value={choice}
        onChange={setChoice}
        fleetMinutes={fleetMinutes}
        disabled={disabled || saving}
      />
      <Button
        label={saving ? 'Saving…' : 'Save halt alerts'}
        variant={change ? 'gold' : 'outline'}
        icon="bell-ring"
        iconSize={13}
        padding={9}
        fontSize={11}
        gap={6}
        borderColor={change ? undefined : palette.border}
        loading={saving}
        disabled={disabled || saving || !change}
        onPress={save}
        style={styles.save}
      />
    </Card>
  );
};

export const HaltSettingsCard = memo(HaltSettingsCardComponent);
HaltSettingsCard.displayName = 'HaltSettingsCard';

const styles = StyleSheet.create({
  title: {
    ...font(9, '800', { color: palette.red, letterSpacing: 1 }),
    marginBottom: s(8),
  },
  save: { marginTop: s(10) },
});
