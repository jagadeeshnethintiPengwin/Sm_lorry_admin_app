import React, { useCallback, useState } from 'react';
import {
  Alert,
  KeyboardAvoidingView,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';

import {
  AppHeader,
  Button,
  Callout,
  Card,
  Content,
  FORM_KEYBOARD_BEHAVIOR,
  Icon,
  ListState,
  Screen,
} from '@components/index';
import type { IconName } from '@components/common/Icon';
import { useApi } from '@hooks/useApi';
import {
  settingsService,
  type IntegrationResult,
  type IntegrationStatus,
  type TestableIntegration,
} from '@services/settings.service';
import { smsWarning } from '@utils/integrationNotes';
import { palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { radius } from '@theme/radius';
import { s } from '@theme/metrics';
import type { RootStackParamList } from '@navigation/types';

/**
 * Settings → Integrations, read-only, with the live tests.
 *
 * The web panel is where keys are entered: pasting a Firebase service-account
 * JSON, a Maps key or SMTP credentials is desk work, and a secret has no
 * business being revealed on a phone. What the office needs away from the desk
 * is the other half — is each service working right now, and if a customer
 * says the OTP never came, run the test and see why. So: the status of each,
 * from `GET /settings/status` (which answers without any key leaving the
 * server), and the same tests the panel runs.
 */
type Row = {
  key: keyof IntegrationStatus;
  title: string;
  icon: IconName;
  /** What it is for, in a line. */
  purpose: string;
  test?: {
    integration: TestableIntegration;
    label: string;
    note: string;
    /** Asked first — for a test that spends money or messages someone. */
    confirm?: string;
    /** A "send to" box — the e-mail test. */
    withAddress?: boolean;
  };
};

const ROWS: Row[] = [
  {
    key: 'googleMaps',
    title: 'Google Maps',
    icon: 'map-pin',
    purpose: 'Addresses, road distances and the route maps in trip PDFs.',
    test: {
      integration: 'maps',
      label: 'Run test',
      note: 'Calls Geocoding, Directions, Places and Static Maps with the saved key.',
    },
  },
  {
    key: 'firebase',
    title: 'Firebase push',
    icon: 'bell-ring',
    purpose: 'Every push notification to the three apps.',
    test: {
      integration: 'firebase',
      label: 'Run test',
      note: 'Checks the key with Google, then sends a test notification to your own phone.',
    },
  },
  {
    key: 'sms',
    title: 'SMS',
    icon: 'message-square-text',
    purpose: 'Sign-in codes for customers, drivers and two-step sign-in.',
    test: {
      integration: 'sms',
      label: 'Send test SMS',
      note: 'Sends one message with a test code to your own number.',
      confirm: 'This sends a real SMS (one credit) to your own mobile number.',
    },
  },
  {
    key: 'email',
    title: 'Email',
    icon: 'mail',
    purpose: 'Invoices and reports by mail, and two-step codes by email.',
    test: {
      integration: 'email',
      label: 'Send test e-mail',
      note: 'Sends one e-mail with a code — type it back below to confirm e-mail works.',
      withAddress: true,
    },
  },
  {
    key: 'storage',
    title: 'File storage',
    icon: 'folder-archive',
    purpose: 'Where photos, scans and PDFs are kept.',
    test: {
      integration: 'storage',
      label: 'Test connection',
      note: 'Writes a small file to the bucket and removes it — the only way to know the credentials really work.',
    },
  },
  {
    key: 'payments',
    title: 'Payment gateway',
    icon: 'credit-card',
    purpose: 'Online payments from the customer app.',
  },
  {
    key: 'gps',
    title: 'GPS tracker feed',
    icon: 'navigation',
    purpose: 'Positions from the lorries’ GPS units.',
  },
];

export const IntegrationsScreen: React.FC = () => {
  const navigation =
    useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const status = useApi<IntegrationStatus>(() => settingsService.status(), []);
  /*
   * The stored SMS mode — `log` is not a secret, so `GET /settings` sends it
   * as it is. Only read for the SMS card's warning; no key is held here.
   */
  const stored = useApi(() => settingsService.all(), [], { cacheKey: 'settings' });
  const smsProvider = stored.data?.integrations?.smsProvider;
  const refresh = useCallback(() => {
    status.refetch();
    stored.refetch();
  }, [status, stored]);

  return (
    <Screen backgroundColor={palette.white}>
      <AppHeader
        title="Integrations"
        subtitle="Status & live tests"
        showBack
        onBackPress={navigation.goBack}
        rightIcon="refresh-cw"
        onRightPress={refresh}
        rightAccessibilityLabel="Check the status again"
      />

      {/*
        The e-mail test's address and the code it sends are typed into the
        fourth card down, and the keyboard covered both. The scroll view
        shrinks above it instead, on both platforms (`FORM_KEYBOARD_BEHAVIOR`).
      */}
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={FORM_KEYBOARD_BEHAVIOR}
      >
        <Content safeBottom>
          <Callout
            icon="shield-check"
            text="Keys are entered in the web panel's Settings → Integrations. The phone shows whether each one works and runs the tests — it never holds a key."
            marginBottom={12}
          />

          <ListState
            loading={status.loading && !status.data}
            error={status.data ? null : status.error}
            empty={false}
            what="integration status"
            onRetry={status.refetch}
          />

          {status.data
            ? ROWS.map(row => (
                <IntegrationCard
                  key={row.key}
                  row={row}
                  configured={Boolean(status.data?.[row.key])}
                  emailVerified={Boolean(status.data?.emailVerified)}
                  warning={
                    row.key === 'sms'
                      ? smsWarning(smsProvider, Boolean(status.data?.sms))
                      : null
                  }
                  onChanged={refresh}
                  onOpenSmsLog={() => navigation.navigate('SmsLog')}
                />
              ))
            : null}
        </Content>
      </KeyboardAvoidingView>
    </Screen>
  );
};

const IntegrationCard: React.FC<{
  row: Row;
  configured: boolean;
  emailVerified: boolean;
  /** Said under the card's head — the SMS card's log-mode warning. */
  warning?: { tone: 'danger' | 'warn'; text: string } | null;
  onChanged: () => void;
  onOpenSmsLog: () => void;
}> = ({ row, configured, emailVerified, warning, onChanged, onOpenSmsLog }) => {
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<IntegrationResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [to, setTo] = useState('');
  const [code, setCode] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [codeError, setCodeError] = useState<string | null>(null);
  const [confirmedTo, setConfirmedTo] = useState<string | null>(null);

  const test = row.test;
  const awaitingCode = Boolean(
    result?.checks.some(check => check.action === 'email-code'),
  );

  const run = useCallback(async () => {
    if (!test) {
      return;
    }
    setRunning(true);
    setError(null);
    setResult(null);
    setConfirmedTo(null);
    setCode('');
    setCodeError(null);
    try {
      setResult(
        await settingsService.test(
          test.integration,
          test.withAddress && to.trim() ? to.trim() : undefined,
        ),
      );
    } catch (failure) {
      setError(
        failure instanceof Error ? failure.message : 'Could not reach the API.',
      );
    } finally {
      setRunning(false);
    }
  }, [test, to]);

  const start = useCallback(() => {
    if (!test?.confirm) {
      run();
      return;
    }
    Alert.alert(test.label, `${test.confirm} Continue?`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Send', onPress: run },
    ]);
  }, [run, test]);

  const confirmCode = useCallback(async () => {
    setConfirming(true);
    setCodeError(null);
    try {
      const done = await settingsService.confirmEmail(code.trim());
      setConfirmedTo(done?.to ?? '');
      setCode('');
      onChanged();
    } catch (failure) {
      setCodeError(
        failure instanceof Error ? failure.message : 'Could not reach the API.',
      );
    } finally {
      setConfirming(false);
    }
  }, [code, onChanged]);

  // Log mode is "configured" to the server, but it is no provider at all.
  const logMode = warning?.tone === 'danger';
  const statusLabel = logMode
    ? 'Log mode'
    : row.key === 'email' && configured
      ? emailVerified
        ? 'Confirmed'
        : 'Not confirmed'
      : configured
        ? 'Configured'
        : 'Not set up';
  const good = configured && !logMode && (row.key !== 'email' || emailVerified);

  return (
    <Card padding={12}>
      <View style={styles.head}>
        <View style={styles.iconWell}>
          <Icon name={row.icon} size={15} color={palette.navy} />
        </View>
        <View style={styles.headBody}>
          <Text style={styles.title}>{row.title}</Text>
          <Text style={styles.purpose}>{row.purpose}</Text>
        </View>
        <View
          style={[
            styles.pill,
            good
              ? styles.pillGood
              : configured
              ? styles.pillWarn
              : styles.pillOff,
          ]}
        >
          <Text
            style={[
              styles.pillText,
              good
                ? styles.pillTextGood
                : configured
                ? styles.pillTextWarn
                : styles.pillTextOff,
            ]}
          >
            {statusLabel}
          </Text>
        </View>
      </View>

      {warning ? (
        <View
          style={[styles.warning, warning.tone === 'danger' ? styles.warningDanger : null]}
          accessibilityRole="alert"
        >
          <Icon
            name="alert-triangle"
            size={12}
            color={warning.tone === 'danger' ? palette.redDark : palette.goldText}
          />
          <Text
            style={[
              styles.warningText,
              warning.tone === 'danger' ? styles.warningTextDanger : null,
            ]}
          >
            {warning.text}
          </Text>
        </View>
      ) : null}

      {test ? (
        <View style={styles.testBlock}>
          {test.withAddress ? (
            <TextInput
              value={to}
              onChangeText={setTo}
              placeholder="Send test to (defaults to your e-mail)"
              placeholderTextColor={palette.slate400}
              keyboardType="email-address"
              autoCapitalize="none"
              autoCorrect={false}
              style={styles.input}
              accessibilityLabel="Send the test e-mail to"
            />
          ) : null}
          <View style={styles.testRow}>
            <Button
              label={running ? 'Testing…' : test.label}
              variant="outline"
              icon="activity"
              iconSize={12}
              padding={8}
              paddingHorizontal={12}
              fontSize={10}
              gap={5}
              borderColor={palette.gray200}
              loading={running}
              disabled={running}
              onPress={start}
            />
            {result ? (
              <Text
                style={[
                  styles.verdict,
                  { color: result.ok ? palette.green : palette.red },
                ]}
              >
                {result.ok ? 'Working' : 'Not working — see below'}
              </Text>
            ) : null}
          </View>
          <Text style={styles.note}>{test.note}</Text>

          {error ? <Text style={styles.error}>{error}</Text> : null}

          {result
            ? result.checks.map(check => {
                const icon: IconName = check.skipped
                  ? 'circle'
                  : check.ok
                  ? 'check-circle-2'
                  : 'alert-circle';
                const colour = check.skipped
                  ? palette.slate500
                  : check.ok
                  ? palette.green
                  : palette.red;
                return (
                  <View key={check.name} style={styles.check}>
                    <Icon name={icon} size={12} color={colour} />
                    <Text style={styles.checkText}>
                      <Text style={styles.checkName}>{check.name}</Text> —{' '}
                      {check.detail}
                    </Text>
                  </View>
                );
              })
            : null}

          {awaitingCode && confirmedTo === null ? (
            <View style={styles.codeRow}>
              <TextInput
                value={code}
                onChangeText={text =>
                  setCode(text.replace(/\D/g, '').slice(0, 6))
                }
                keyboardType="number-pad"
                maxLength={6}
                placeholder="6-digit code"
                placeholderTextColor={palette.slate400}
                style={[styles.input, styles.codeInput]}
                accessibilityLabel="Code from the test e-mail"
              />
              <Button
                label={confirming ? 'Confirming…' : 'Confirm code'}
                variant="primary"
                padding={9}
                paddingHorizontal={12}
                fontSize={10}
                loading={confirming}
                disabled={confirming || code.length !== 6}
                onPress={confirmCode}
                style={styles.codeBtn}
              />
            </View>
          ) : null}
          {codeError ? <Text style={styles.error}>{codeError}</Text> : null}
          {confirmedTo !== null ? (
            <Text style={styles.confirmed}>
              Confirmed — e-mail reaches {confirmedTo || 'that address'}.
            </Text>
          ) : null}

          {row.key === 'sms' ? (
            <Pressable
              onPress={onOpenSmsLog}
              accessibilityRole="button"
              style={({ pressed }) => [styles.link, pressed && styles.pressed]}
            >
              <Text style={styles.linkText}>
                Recent sign-in codes and failures
              </Text>
              <Icon name="chevron-right" size={13} color={palette.navy} />
            </Pressable>
          ) : null}
        </View>
      ) : null}
    </Card>
  );
};

const styles = StyleSheet.create({
  flex: { flex: 1 },
  head: { flexDirection: 'row', alignItems: 'center' },
  iconWell: {
    width: s(32),
    height: s(32),
    borderRadius: radius.md,
    backgroundColor: palette.navyTint,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: s(10),
  },
  headBody: { flex: 1, minWidth: 0, marginRight: s(8) },
  title: font(12, '800', { color: palette.navy }),
  purpose: {
    ...font(9, '500', { color: palette.slate500, lineHeight: 1.35 }),
    marginTop: s(1),
  },
  pill: {
    paddingVertical: s(3),
    paddingHorizontal: s(8),
    borderRadius: radius.pill,
  },
  pillGood: { backgroundColor: palette.greenTint },
  pillWarn: { backgroundColor: palette.goldTint },
  pillOff: { backgroundColor: palette.gray200 },
  pillText: font(8, '800'),
  pillTextGood: { color: '#166534' },
  pillTextWarn: { color: palette.goldText },
  pillTextOff: { color: palette.slate500 },

  warning: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginTop: s(10),
    padding: s(9),
    borderRadius: radius.md,
    backgroundColor: palette.goldTint,
  },
  warningDanger: { backgroundColor: palette.redTint },
  warningText: {
    ...font(9, '700', { color: palette.goldText, lineHeight: 1.4 }),
    flex: 1,
    marginLeft: s(6),
  },
  warningTextDanger: { color: palette.redDark },
  testBlock: {
    marginTop: s(10),
    paddingTop: s(10),
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: palette.border,
  },
  input: {
    paddingVertical: s(8),
    paddingHorizontal: s(10),
    borderWidth: s(1.5),
    borderColor: palette.gray200,
    borderRadius: radius.md,
    marginBottom: s(8),
    ...font(11, '600', { color: palette.navy }),
  },
  testRow: { flexDirection: 'row', alignItems: 'center' },
  verdict: { ...font(10, '800'), marginLeft: s(10), flexShrink: 1 },
  note: {
    ...font(9, '500', { color: palette.slate500, lineHeight: 1.35 }),
    marginTop: s(6),
  },
  error: {
    ...font(9, '700', { color: palette.red, lineHeight: 1.4 }),
    marginTop: s(6),
  },
  check: { flexDirection: 'row', alignItems: 'flex-start', marginTop: s(6) },
  checkText: {
    ...font(9, '500', { color: palette.slate500, lineHeight: 1.4 }),
    flex: 1,
    marginLeft: s(6),
  },
  checkName: font(9, '800', { color: palette.navy }),
  codeRow: { flexDirection: 'row', alignItems: 'center', marginTop: s(10) },
  codeInput: { flex: 1, marginBottom: 0, letterSpacing: s(3) },
  codeBtn: { marginLeft: s(8) },
  confirmed: {
    ...font(9, '700', { color: '#166534', lineHeight: 1.4 }),
    marginTop: s(8),
    padding: s(8),
    borderRadius: radius.md,
    backgroundColor: palette.greenTint,
  },
  link: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: s(10),
    alignSelf: 'flex-start',
  },
  linkText: {
    ...font(10, '800', { color: palette.navy }),
    marginRight: s(3),
  },
  pressed: { opacity: 0.7 },
});
