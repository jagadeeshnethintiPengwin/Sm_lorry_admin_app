import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';

import {
  AppHeader,
  Callout,
  Content,
  Icon,
  ListState,
  Screen,
} from '@components/index';
import { useApi } from '@hooks/useApi';
import { useFocusedInterval } from '@hooks/useFocusedInterval';
import { settingsService, type SmsDelivery } from '@services/settings.service';
import { formatMobile } from '@screens/staff/helpers';
import { palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { radius } from '@theme/radius';
import { s } from '@theme/metrics';

/**
 * Recent sign-in codes — the web panel's Integrations → SMS → "Recent codes".
 *
 * The call it answers is "the customer says the OTP never came": each request
 * for a code is listed with what the SMS provider said about it, so a DLT
 * template refusal or a dead number is on screen rather than in a server log.
 * The codes themselves are shown only while SMS is in `log` mode, where a fixed
 * code signs anyone in anyway; with a real provider the server withholds them,
 * because anyone who can open this screen could otherwise sign in as any
 * customer.
 *
 * Held in the API's memory, so a restart clears it. Refreshed every ten
 * seconds while open, which is how a code requested during the call appears.
 */
const OUTCOME: Record<
  SmsDelivery['outcome'],
  { label: string; color: string; bg: string }
> = {
  sent: { label: 'Sent', color: '#166534', bg: palette.greenTint },
  logged: { label: 'Logged', color: palette.goldText, bg: palette.goldTint },
  failed: { label: 'Failed', color: palette.redDark, bg: palette.redTint },
};

const clock = (iso: string) => {
  const when = new Date(iso);
  return Number.isNaN(when.getTime())
    ? ''
    : when.toLocaleTimeString('en-IN', {
        hour: 'numeric',
        minute: '2-digit',
        second: '2-digit',
      });
};

export const SmsLogScreen: React.FC = () => {
  const navigation = useNavigation();
  const log = useApi(() => settingsService.smsLog(), []);
  useFocusedInterval(log.refetch, 10_000);

  const deliveries = log.data?.deliveries ?? [];
  const provider = log.data?.provider;

  return (
    <Screen backgroundColor={palette.white}>
      <AppHeader
        title="SMS delivery log"
        subtitle={
          provider
            ? `SMS provider: ${
                provider === 'log'
                  ? 'log mode (nothing sent)'
                  : provider.toUpperCase()
              }`
            : 'SMS delivery log'
        }
        showBack
        onBackPress={navigation.goBack}
        rightIcon="refresh-cw"
        onRightPress={log.refetch}
        rightAccessibilityLabel="Refresh the log"
      />

      <Content safeBottom>
        {provider === 'log' ? (
          <Callout
            icon="alert-triangle"
            text="SMS is in log mode: nothing is sent, and one fixed code signs in any number. Switch to a real provider in the web panel before launch."
            marginBottom={12}
          />
        ) : null}

        <ListState
          loading={log.loading && !log.data}
          error={log.data ? null : log.error}
          empty={Boolean(log.data) && deliveries.length === 0}
          what="codes"
          emptyIcon="message-square-text"
          emptyHint="Nothing yet — codes appear here as they are requested. A restart of the API clears the list."
          onRetry={log.refetch}
        />

        {deliveries.map((entry, index) => {
          const outcome = OUTCOME[entry.outcome] ?? OUTCOME.failed;
          return (
            <View
              key={`${entry.at}-${index}`}
              style={[styles.row, index > 0 && styles.rowGap]}
            >
              <View style={styles.rowHead}>
                <Icon name="smartphone" size={12} color={palette.navy} />
                <Text style={styles.mobile}>{formatMobile(entry.mobile)}</Text>
                <Text style={styles.time}>{clock(entry.at)}</Text>
              </View>
              <View style={styles.rowFoot}>
                <View style={[styles.pill, { backgroundColor: outcome.bg }]}>
                  <Text style={[styles.pillText, { color: outcome.color }]}>
                    {outcome.label}
                  </Text>
                </View>
                {entry.code ? (
                  <Text style={styles.code}>{entry.code}</Text>
                ) : null}
                <Text style={styles.provider}>{entry.provider}</Text>
              </View>
              {/* The provider's own words are the useful part of a failure. */}
              {entry.detail ? (
                <Text style={styles.detail}>{entry.detail}</Text>
              ) : null}
            </View>
          );
        })}

        {log.data && !log.data.showsCodes && deliveries.length > 0 ? (
          <Text style={styles.foot}>
            Codes are not shown while a real provider is sending them. Delivery
            failures are still listed above.
          </Text>
        ) : null}
      </Content>
    </Screen>
  );
};

const styles = StyleSheet.create({
  row: {
    padding: s(11),
    borderRadius: radius.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.border,
    backgroundColor: palette.white,
  },
  rowGap: { marginTop: s(8) },
  rowHead: { flexDirection: 'row', alignItems: 'center' },
  mobile: {
    ...font(11, '800', { color: palette.navy }),
    flex: 1,
    marginLeft: s(6),
  },
  time: font(9, '700', { color: palette.slate500 }),
  rowFoot: { flexDirection: 'row', alignItems: 'center', marginTop: s(7) },
  pill: {
    paddingVertical: s(2),
    paddingHorizontal: s(8),
    borderRadius: radius.pill,
  },
  pillText: font(8, '800'),
  code: {
    ...font(12, '800', { color: palette.navy, letterSpacing: 3 }),
    marginLeft: s(10),
  },
  provider: {
    ...font(9, '600', { color: palette.slate400 }),
    marginLeft: 'auto',
  },
  detail: {
    ...font(9, '500', { color: palette.slate500, lineHeight: 1.4 }),
    marginTop: s(6),
  },
  foot: {
    ...font(9, '500', { color: palette.slate500, lineHeight: 1.4 }),
    marginTop: s(12),
    textAlign: 'center',
  },
});
