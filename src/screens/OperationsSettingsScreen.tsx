import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  KeyboardAvoidingView,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';

import {
  AppHeader,
  Button,
  Callout,
  Card,
  Content,
  Footer,
  FORM_KEYBOARD_BEHAVIOR,
  Icon,
  ListState,
  Screen,
  Select,
  Toast,
  Toggle,
} from '@components/index';
import { TimeField } from '@components/inputs/TimeField';
import type { IconName } from '@components/common/Icon';
import { useApi } from '@hooks/useApi';
import { settingsService } from '@services/settings.service';
import { vehicleService } from '@services/fleet.service';
import {
  HALT_MAX,
  HALT_MIN,
  HALT_STEP,
  haltLabel,
  haltProblem,
  stepHalt,
  storedHaltMinutes,
} from '@utils/haltMinutes';
import {
  alertsChanged,
  alertsOf,
  operationsChanges,
  operationsFormOf,
  operationsProblem,
  setAlertChannel,
  type AlertChannel,
  type AlertPrefs,
  type OperationsForm,
} from '@utils/operationsSettings';
import { palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { radius } from '@theme/radius';
import { s } from '@theme/metrics';

/**
 * Settings → Operations, on the phone — the web panel's Operations section
 * and its Alerts section (`settings/SettingsPanel.tsx`).
 *
 *   BOOKING DEFAULTS (default vehicle type, auto-assign radius, workday start
 *   and end, document warning) · IDLE HALT ALERT stepper · TRIP RULES
 *   (auto-assign nearest driver, require e-way bill, require POD photos) ·
 *   ALERT CHANNELS (in-app / email / SMS per event) · gold Save footer
 *
 * The phone used to carry the idle-halt threshold alone, so the rest of the
 * section the panel edits could not be seen or changed away from the desk.
 * Same fields, same defaults, same limits and wording as the panel; a save
 * sends only what changed (the server merges the section), and the alert list
 * — which the server replaces whole — only when a switch moved.
 */
const CHANNELS: Array<{ key: AlertChannel; label: string; icon: IconName }> = [
  { key: 'inApp', label: 'In-app', icon: 'bell' },
  { key: 'email', label: 'Email', icon: 'mail' },
  { key: 'sms', label: 'SMS', icon: 'message-square-text' },
];

export const OperationsSettingsScreen: React.FC = () => {
  const navigation = useNavigation();

  const stored = useApi(() => settingsService.all(), [], { cacheKey: 'settings' });
  // The catalogue the default-vehicle picker offers — the web's list.
  const types = useApi(() => vehicleService.types(), [], { cacheKey: 'vehicle-types' });

  const [loaded, setLoaded] = useState<OperationsForm | null>(null);
  const [form, setForm] = useState<OperationsForm | null>(null);
  const [loadedAlerts, setLoadedAlerts] = useState<AlertPrefs[]>([]);
  const [alerts, setAlerts] = useState<AlertPrefs[]>([]);
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);

  /* Filled once from what is stored; a later refetch must not undo typing. */
  useEffect(() => {
    if (stored.data && loaded === null) {
      const next = operationsFormOf(stored.data.operations);
      // The stepper's starting point is held inside the poller's range.
      next.haltMinutes = String(storedHaltMinutes(stored.data.operations?.haltMinutes));
      setLoaded(next);
      setForm(next);
      const rows = alertsOf(stored.data.alerts);
      setLoadedAlerts(rows);
      setAlerts(rows);
    }
  }, [stored.data, loaded]);

  const set = useCallback(<K extends keyof OperationsForm>(key: K, value: OperationsForm[K]) => {
    setForm(current => (current ? { ...current, [key]: value } : current));
    setFailure(null);
  }, []);

  /*
   * An emptied halt box is not a change to save. It reads as `0`, which is not
   * the stored value — so Save lit up the moment the field was cleared, and
   * the line under it claimed "0 min". Diffed and saved as the stored value.
   */
  const effective = useMemo<OperationsForm | null>(
    () =>
      form && loaded
        ? { ...form, haltMinutes: form.haltMinutes.trim() ? form.haltMinutes : loaded.haltMinutes }
        : null,
    [form, loaded],
  );
  const changes = useMemo(
    () => (effective && loaded ? operationsChanges(loaded, effective) : {}),
    [effective, loaded],
  );
  const alertsDirty = alertsChanged(loadedAlerts, alerts);
  const typed = form?.haltMinutes ?? '';
  const haltWhy = typed ? haltProblem(typed) : null;
  const dirty =
    (Object.keys(changes).length > 0 && !(typed && haltWhy)) || alertsDirty;

  const current = Number(typed);
  const range = `${HALT_MIN}–${HALT_MAX} min, in steps of ${HALT_STEP}`;
  /* Minus steps down from the stored value while the box is empty. */
  const atMin = typed !== '' && current <= HALT_MIN;

  const step = useCallback(
    (direction: 1 | -1) => {
      const base = haltProblem(typed) ? Number(loaded?.haltMinutes ?? 30) : Number(typed);
      set('haltMinutes', String(stepHalt(base, direction)));
    },
    [loaded, set, typed],
  );

  const vehicleOptions = useMemo(() => {
    const names = (types.data ?? []).map(t => t.name);
    const chosen = form?.defaultVehicle ?? '';
    // The stored type stays offered even when the catalogue no longer lists it.
    return (chosen && !names.includes(chosen) ? [chosen, ...names] : names).map(name => ({
      label: name,
      value: name,
    }));
  }, [form?.defaultVehicle, types.data]);

  const save = useCallback(async () => {
    if (!effective) {
      return;
    }
    const why = operationsProblem(effective);
    if (why) {
      setFailure(why);
      return;
    }
    setSaving(true);
    setFailure(null);
    try {
      if (Object.keys(changes).length > 0) {
        await settingsService.saveOperations(changes);
      }
      if (alertsDirty) {
        await settingsService.saveAlerts(alerts);
      }
      setLoaded(effective);
      setForm(effective);
      setLoadedAlerts(alerts);
      setToast(
        'haltMinutes' in changes
          ? `Saved — a lorry still for ${haltLabel(Number(effective.haltMinutes))} raises an alert.`
          : 'Operations settings saved.',
      );
    } catch (error) {
      setFailure(
        error instanceof Error ? error.message : 'Could not save the settings.',
      );
    } finally {
      setSaving(false);
    }
  }, [alerts, alertsDirty, changes, effective]);

  const hideToast = useCallback(() => setToast(null), []);

  return (
    <Screen backgroundColor={palette.white}>
      <AppHeader
        title="Operations"
        subtitle="Booking defaults, trip rules & alerts"
        showBack
        onBackPress={navigation.goBack}
      />

      {/*
        Content and footer rise together with the keyboard, as on Change
        password — the number pad has no return key, and it sat over Save.
        Both platforms: see `FORM_KEYBOARD_BEHAVIOR`.
      */}
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={FORM_KEYBOARD_BEHAVIOR}
      >
        <Content>
          <ListState
            loading={stored.loading && !stored.data}
            error={stored.data ? null : stored.error}
            empty={false}
            what="settings"
            onRetry={stored.refetch}
          />

          {form ? (
            <>
              <Text style={styles.section}>BOOKING DEFAULTS</Text>
              <Card padding={13}>
                <Select
                  label="Default Vehicle Type"
                  options={vehicleOptions}
                  value={form.defaultVehicle}
                  onChange={value => set('defaultVehicle', value)}
                  placeholder="Choose a vehicle type"
                  marginBottom={12}
                />

                <View style={styles.pair}>
                  <View style={[styles.col, styles.colGap]}>
                    <TimeField
                      label="Workday Start"
                      value={form.workdayStart}
                      onChange={value => set('workdayStart', value)}
                    />
                  </View>
                  <View style={styles.col}>
                    <TimeField
                      label="Workday End"
                      value={form.workdayEnd}
                      onChange={value => set('workdayEnd', value)}
                    />
                  </View>
                </View>

                <View style={[styles.pair, styles.pairGap]}>
                  <View style={[styles.col, styles.colGap]}>
                    <Text style={styles.label}>Auto-assign Radius (km)</Text>
                    <TextInput
                      value={form.autoAssignRadius}
                      onChangeText={text => set('autoAssignRadius', text.replace(/\D/g, '').slice(0, 3))}
                      editable={form.autoAssign}
                      keyboardType="number-pad"
                      maxLength={3}
                      style={[styles.input, !form.autoAssign && styles.inputOff]}
                      accessibilityLabel="Auto-assign radius, in kilometres"
                    />
                  </View>
                  <View style={styles.col}>
                    <Text style={styles.label}>Document Warning (days)</Text>
                    <TextInput
                      value={form.docWarningDays}
                      onChangeText={text => set('docWarningDays', text.replace(/\D/g, '').slice(0, 3))}
                      keyboardType="number-pad"
                      maxLength={3}
                      style={styles.input}
                      accessibilityLabel="Document warning, in days"
                    />
                  </View>
                </View>
              </Card>

              <Text style={[styles.section, styles.sectionGap]}>IDLE HALT ALERT</Text>
              <Card padding={14}>
                <Text style={styles.lead}>
                  A lorry standing still this long on a live trip raises an
                  idle-halt alert to the office, the driver and the customer, and
                  pins the spot on every map.
                </Text>

                <View style={styles.stepper}>
                  <Pressable
                    onPress={() => step(-1)}
                    disabled={atMin}
                    accessibilityRole="button"
                    accessibilityLabel={`Decrease by ${HALT_STEP} minutes`}
                    style={({ pressed }) => [
                      styles.stepBtn,
                      atMin && styles.stepOff,
                      pressed && styles.pressed,
                    ]}
                  >
                    <Icon name="minus" size={16} color={palette.navy} />
                  </Pressable>

                  <View style={styles.valueBox}>
                    <TextInput
                      value={typed}
                      onChangeText={text => set('haltMinutes', text.replace(/\D/g, '').slice(0, 3))}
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
                  {haltWhy ?? (typed ? `${haltLabel(current)} · ${range}` : range)}
                </Text>
              </Card>

              <Callout
                icon="clock"
                text="This is the fleet default. The GPS watch picks up a change within about two minutes. A trip approved with its own halt time — or with halt alerts off, for a planned stop — keeps that."
                marginBottom={0}
              />

              {/* The web section's trip rules, in its words. */}
              <Text style={[styles.section, styles.sectionGap]}>TRIP RULES</Text>
              <Card padding={13}>
                <RuleRow
                  title="Auto-assign nearest driver"
                  detail="Suggest the closest available driver when a booking is approved"
                  value={form.autoAssign}
                  onChange={next => set('autoAssign', next)}
                />
                <RuleRow
                  title="Require E-way bill"
                  detail="Block trip start until the E-way bill is attached"
                  value={form.requireEwayBill}
                  onChange={next => set('requireEwayBill', next)}
                  divided
                />
                <RuleRow
                  title="Require POD photos"
                  detail="Driver must upload delivery photos before closing a trip"
                  value={form.requirePodPhotos}
                  onChange={next => set('requirePodPhotos', next)}
                  divided
                />
              </Card>

              {/*
                Settings → Alerts: which events go out by which channel. The
                web panel's table, as one card per event with its three
                switches — a five-column table does not fit a phone.
              */}
              <Text style={[styles.section, styles.sectionGap]}>ALERT CHANNELS</Text>
              <Card padding={13}>
                {alerts.map((alert, index) => (
                  <View key={alert.key} style={index > 0 ? styles.alertDivided : null}>
                    <Text style={styles.ruleTitle}>{alert.label}</Text>
                    {alert.detail ? <Text style={styles.ruleDetail}>{alert.detail}</Text> : null}
                    <View style={styles.channels}>
                      {CHANNELS.map((channel, i) => (
                        <View key={channel.key} style={[styles.channel, i > 0 && styles.channelGap]}>
                          <Icon name={channel.icon} size={11} color={palette.slate500} />
                          <Text style={styles.channelLabel}>{channel.label}</Text>
                          <Toggle
                            value={alert[channel.key]}
                            onValueChange={next => {
                              setAlerts(rows => setAlertChannel(rows, alert.key, channel.key, next));
                              setFailure(null);
                            }}
                            accessibilityLabel={`${alert.label} — ${channel.label}`}
                          />
                        </View>
                      ))}
                    </View>
                  </View>
                ))}
              </Card>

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
      </KeyboardAvoidingView>

      <Toast message={toast} onHide={hideToast} />
    </Screen>
  );
};

/** One switch of the TRIP RULES card — title, the web's detail line, the toggle. */
const RuleRow: React.FC<{
  title: string;
  detail: string;
  value: boolean;
  onChange: (next: boolean) => void;
  divided?: boolean;
}> = ({ title, detail, value, onChange, divided }) => (
  <View style={[styles.ruleRow, divided && styles.ruleDivided]}>
    <View style={styles.ruleBody}>
      <Text style={styles.ruleTitle}>{title}</Text>
      <Text style={styles.ruleDetail}>{detail}</Text>
    </View>
    <Toggle value={value} onValueChange={onChange} accessibilityLabel={title} />
  </View>
);

const styles = StyleSheet.create({
  flex: { flex: 1 },

  section: {
    ...font(9, '800', { color: palette.red, letterSpacing: 1 }),
    marginBottom: s(8),
  },
  sectionGap: { marginTop: s(14) },
  lead: font(10, '500', { color: palette.slate500, lineHeight: 1.45 }),

  pair: { flexDirection: 'row', alignItems: 'flex-start' },
  pairGap: { marginTop: s(12) },
  col: { flex: 1, minWidth: 0 },
  colGap: { marginRight: s(10) },
  label: {
    ...font(10, '700', { color: palette.navy }),
    marginBottom: s(5),
  },
  input: {
    paddingVertical: s(9),
    paddingHorizontal: s(11),
    borderWidth: s(1.5),
    borderColor: palette.gray200,
    borderRadius: radius.md,
    ...font(12, '700', { color: palette.navy }),
  },
  inputOff: { backgroundColor: palette.surfaceAlt, color: palette.slate400 },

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

  ruleRow: { flexDirection: 'row', alignItems: 'center' },
  ruleDivided: {
    marginTop: s(10),
    paddingTop: s(10),
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: palette.border,
  },
  ruleBody: { flex: 1, minWidth: 0, marginRight: s(10) },
  ruleTitle: font(11, '800', { color: palette.navy }),
  ruleDetail: {
    ...font(9, '500', { color: palette.slate500, lineHeight: 1.4 }),
    marginTop: s(2),
  },

  alertDivided: {
    marginTop: s(12),
    paddingTop: s(12),
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: palette.border,
  },
  channels: { flexDirection: 'row', marginTop: s(8) },
  channel: { flex: 1, flexDirection: 'row', alignItems: 'center' },
  channelGap: { marginLeft: s(6) },
  channelLabel: {
    ...font(9, '700', { color: palette.slate500 }),
    marginLeft: s(3),
    marginRight: s(4),
    flexShrink: 1,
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
