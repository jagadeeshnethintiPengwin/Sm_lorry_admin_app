import React, { useCallback, useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';

import {
  AppHeader,
  Button,
  Callout,
  Card,
  Content,
  Footer,
  Icon,
  ListState,
  Screen,
  Toast,
} from '@components/index';
import { useApi } from '@hooks/useApi';
import { settingsService } from '@services/settings.service';
import {
  HALT_MAX,
  HALT_MIN,
  HALT_STEP,
  haltLabel,
  haltProblem,
  stepHalt,
  storedHaltMinutes,
} from '@utils/haltMinutes';
import { palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { radius } from '@theme/radius';
import { s } from '@theme/metrics';

/**
 * Settings → Operations, on the phone.
 *
 * Only the idle-halt threshold. It is the one Operations value the server acts
 * on — the GPS poller reads it every cycle — and the one an office tunes from
 * the road: a monsoon week of slow ghats, a route with a long mandatory stop.
 * The panel's other Operations fields (default vehicle, auto-assign, workday
 * hours, document warning, e-way bill and POD rules) are stored but nothing on
 * the server reads them yet, so offering them here would be offering switches
 * that do nothing.
 */
export const OperationsSettingsScreen: React.FC = () => {
  const navigation = useNavigation();

  const stored = useApi(() => settingsService.all(), []);
  const [typed, setTyped] = useState('');
  const [loaded, setLoaded] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);

  /* Filled once from what is stored; a later refetch must not undo typing. */
  useEffect(() => {
    if (stored.data && loaded === null) {
      const minutes = storedHaltMinutes(stored.data.operations?.haltMinutes);
      setLoaded(minutes);
      setTyped(String(minutes));
    }
  }, [stored.data, loaded]);

  const problem = typed ? haltProblem(typed) : null;
  const current = Number(typed);
  const dirty = loaded !== null && !problem && current !== loaded;

  const step = useCallback(
    (direction: 1 | -1) => {
      const base = haltProblem(typed) ? loaded ?? 30 : Number(typed);
      setTyped(String(stepHalt(base, direction)));
      setFailure(null);
    },
    [loaded, typed],
  );

  const save = useCallback(async () => {
    const why = haltProblem(typed);
    if (why) {
      setFailure(why);
      return;
    }
    setSaving(true);
    setFailure(null);
    try {
      await settingsService.saveHaltMinutes(Number(typed));
      setLoaded(Number(typed));
      setToast(
        `Saved — a lorry still for ${haltLabel(
          Number(typed),
        )} raises an alert.`,
      );
    } catch (error) {
      setFailure(
        error instanceof Error ? error.message : 'Could not save the setting.',
      );
    } finally {
      setSaving(false);
    }
  }, [typed]);

  const hideToast = useCallback(() => setToast(null), []);

  return (
    <Screen backgroundColor={palette.white}>
      <AppHeader
        title="Operations"
        subtitle="Trip alerts"
        showBack
        onBackPress={navigation.goBack}
      />

      <Content>
        <ListState
          loading={stored.loading && !stored.data}
          error={stored.data ? null : stored.error}
          empty={false}
          what="settings"
          onRetry={stored.refetch}
        />

        {loaded !== null ? (
          <>
            <Text style={styles.section}>IDLE HALT ALERT</Text>
            <Card padding={14}>
              <Text style={styles.lead}>
                A lorry standing still this long on a live trip raises an
                idle-halt alert to the office, the driver and the customer, and
                pins the spot on every map.
              </Text>

              <View style={styles.stepper}>
                <Pressable
                  onPress={() => step(-1)}
                  disabled={current <= HALT_MIN}
                  accessibilityRole="button"
                  accessibilityLabel={`Decrease by ${HALT_STEP} minutes`}
                  style={({ pressed }) => [
                    styles.stepBtn,
                    current <= HALT_MIN && styles.stepOff,
                    pressed && styles.pressed,
                  ]}
                >
                  <Icon name="minus" size={16} color={palette.navy} />
                </Pressable>

                <View style={styles.valueBox}>
                  <TextInput
                    value={typed}
                    onChangeText={text => {
                      setTyped(text.replace(/\D/g, '').slice(0, 3));
                      setFailure(null);
                    }}
                    keyboardType="number-pad"
                    maxLength={3}
                    style={styles.valueInput}
                    accessibilityLabel="Idle halt alert, in minutes"
                  />
                  <Text style={styles.valueUnit}>minutes</Text>
                </View>

                <Pressable
                  onPress={() => step(1)}
                  disabled={current >= HALT_MAX}
                  accessibilityRole="button"
                  accessibilityLabel={`Increase by ${HALT_STEP} minutes`}
                  style={({ pressed }) => [
                    styles.stepBtn,
                    current >= HALT_MAX && styles.stepOff,
                    pressed && styles.pressed,
                  ]}
                >
                  <Icon name="plus" size={16} color={palette.navy} />
                </Pressable>
              </View>

              <Text style={styles.range}>
                {problem ??
                  `${haltLabel(
                    current,
                  )} · ${HALT_MIN}–${HALT_MAX} min, in steps of ${HALT_STEP}`}
              </Text>
            </Card>

            <Callout
              icon="clock"
              text="This is the fleet default. The GPS watch picks up a change within about two minutes. A trip approved with its own halt time — or with halt alerts off, for a planned stop — keeps that."
              marginBottom={0}
            />

            {failure ? (
              <View style={styles.errorBox}>
                <Icon name="alert-circle" size={13} color={palette.red} />
                <Text style={styles.errorText}>{failure}</Text>
              </View>
            ) : null}
          </>
        ) : null}
      </Content>

      <Footer>
        <Button
          label={saving ? 'Saving…' : 'Save'}
          variant="gold"
          icon="check"
          padding={12}
          fontSize={13}
          loading={saving}
          disabled={saving || !dirty}
          onPress={save}
        />
      </Footer>

      <Toast message={toast} onHide={hideToast} />
    </Screen>
  );
};

const styles = StyleSheet.create({
  section: {
    ...font(9, '800', { color: palette.red, letterSpacing: 1 }),
    marginBottom: s(8),
  },
  lead: font(10, '500', { color: palette.slate500, lineHeight: 1.45 }),

  stepper: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: s(14),
  },
  stepBtn: {
    width: s(44),
    height: s(44),
    borderRadius: radius.lg,
    borderWidth: s(1.5),
    borderColor: palette.gray200,
    backgroundColor: palette.surfaceAlt,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepOff: { opacity: 0.4 },
  valueBox: {
    flex: 1,
    alignItems: 'center',
    marginHorizontal: s(10),
    paddingVertical: s(6),
    borderRadius: radius.lg,
    backgroundColor: palette.navyTint,
  },
  valueInput: {
    ...font(24, '800', { color: palette.navy }),
    textAlign: 'center',
    padding: 0,
    minWidth: s(60),
  },
  valueUnit: font(9, '700', { color: palette.slate500 }),
  range: {
    ...font(9, '700', { color: palette.slate500 }),
    textAlign: 'center',
    marginTop: s(10),
  },

  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: s(12),
    padding: s(10),
    borderRadius: radius.md,
    backgroundColor: palette.redTint,
  },
  errorText: {
    ...font(10, '700', { color: palette.redDark }),
    flex: 1,
    marginLeft: s(6),
  },
  pressed: { opacity: 0.75 },
});
