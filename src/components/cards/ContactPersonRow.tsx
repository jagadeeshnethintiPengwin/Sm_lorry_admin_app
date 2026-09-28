import React, { memo, useCallback, useState } from 'react';
import {
  Linking,
  StyleProp,
  StyleSheet,
  Text,
  View,
  ViewStyle,
} from 'react-native';

import { Button } from '../buttons/Button';
import { Icon, type IconName } from '../common/Icon';
import { prettyMobile } from '../inputs/CustomerPicker';
import { whatsappNumber } from './CustomerCard';
import { palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { radius } from '@theme/radius';
import { s } from '@theme/metrics';

/**
 * One person at one end of the run — the receiver at the drop, mostly — as a
 * small labelled panel: who they are, their number, and Call / WhatsApp.
 *
 * The receiver was nowhere on the trip and booking screens, or only as a bare
 * name inside the completion checklist, so an office phoning ahead to the drop
 * had to open the booking on the web to learn whom to ask for — and could not
 * see at a glance whether the person who signed was the one the customer named.
 *
 * Modelled on CustomerCard: the same number formatting, the same WhatsApp link
 * and the same "say why it did not open" notice under the actions.
 */

/** A contact as a booking or trip carries it — either half may be missing. */
export type ContactPerson = { name?: unknown; phone?: unknown };

export type ContactPersonRowProps = ContactPerson & {
  /** The caption above — e.g. `RECEIVER AT THE DROP`. */
  label: string;
  /** Muted line shown when neither a name nor a number is known. */
  emptyText?: string;
  /** A line under the contact — how this person relates to someone else. */
  note?: string | null;
  /** `warn` draws the note in amber, `ok` in green; plain otherwise. */
  noteTone?: 'plain' | 'ok' | 'warn';
  icon?: IconName;
  /** Spacing above the panel. */
  style?: StyleProp<ViewStyle>;
};

const text = (v: unknown): string => (v == null ? '' : String(v).trim());

/** `Ravi  KUMAR` and `ravi kumar` are one name. */
const nameKey = (v: unknown): string =>
  text(v).replace(/\s+/g, ' ').toLowerCase();

/** The last ten digits — `+91 98765 43210` and `9876543210` are one number. */
const phoneKey = (v: unknown): string => text(v).replace(/\D/g, '').slice(-10);

/**
 * Whether two sightings of a contact are the same person.
 *
 * `true` when the names agree (ignoring case) or the numbers do (on their last
 * ten digits); `false` when there was something to compare and nothing agreed;
 * `null` when there was nothing to compare — one side unknown, or only a name
 * on one and only a number on the other — so the screen claims neither.
 */
export const samePerson = (
  a: ContactPerson,
  b: ContactPerson,
): boolean | null => {
  const [aName, bName] = [nameKey(a.name), nameKey(b.name)];
  const [aPhone, bPhone] = [phoneKey(a.phone), phoneKey(b.phone)];
  const names = Boolean(aName && bName);
  const phones = Boolean(aPhone && bPhone);
  if (!names && !phones) {
    return null;
  }
  return (names && aName === bName) || (phones && aPhone === bPhone);
};

const ContactPersonRowComponent: React.FC<ContactPersonRowProps> = ({
  label,
  name,
  phone,
  emptyText = 'Not on file',
  note,
  noteTone = 'plain',
  icon = 'user',
  style,
}) => {
  // Why the last call or WhatsApp did not open — shown under the panel.
  const [notice, setNotice] = useState('');

  const who = text(name);
  const mobile = text(phone);
  const shownMobile = mobile ? prettyMobile(mobile) : '';
  const reachAs = who || shownMobile;

  const call = useCallback(() => {
    if (!mobile) {
      return;
    }
    Linking.openURL(`tel:${mobile}`).then(
      () => setNotice(''),
      () => setNotice(`This phone could not start a call — dial ${shownMobile}.`),
    );
  }, [mobile, shownMobile]);

  // `wa.me` first, the app's own scheme second, and a notice failing both.
  const openWhatsApp = useCallback(async () => {
    const number = whatsappNumber(mobile);
    if (!number) {
      return;
    }
    try {
      await Linking.openURL(`https://wa.me/${number}`);
      setNotice('');
    } catch {
      try {
        await Linking.openURL(`whatsapp://send?phone=${number}`);
        setNotice('');
      } catch {
        setNotice('WhatsApp could not be opened on this phone — call instead.');
      }
    }
  }, [mobile]);

  return (
    <View style={[styles.panel, style]}>
      <View style={styles.head}>
        <Icon name={icon} size={10} color={palette.slate400} />
        <Text style={styles.label}>{label}</Text>
      </View>

      {who || mobile ? (
        <>
          <Text style={who ? styles.name : styles.missing} numberOfLines={1}>
            {who || 'Name not given'}
          </Text>
          {/* The number, with Call / WhatsApp beside it — or wrapped under
              it when the row runs out of room. Spaced with margins. */}
          {mobile ? (
            <View style={styles.reach}>
              <Text style={styles.phone}>{shownMobile}</Text>
              <View style={styles.actions}>
                <Button
                  label="Call"
                  variant="gold"
                  icon="phone"
                  iconSize={11}
                  padding={5}
                  paddingHorizontal={10}
                  fontSize={9}
                  gap={4}
                  accessibilityLabel={`Call ${reachAs}`}
                  onPress={call}
                  style={styles.pill}
                />
                <Button
                  label="WhatsApp"
                  variant="outline"
                  icon="message-circle"
                  iconSize={11}
                  padding={5}
                  paddingHorizontal={10}
                  fontSize={9}
                  gap={4}
                  borderColor={palette.gray200}
                  accessibilityLabel={`WhatsApp ${reachAs}`}
                  onPress={openWhatsApp}
                  style={[styles.pill, styles.pillGap]}
                />
              </View>
            </View>
          ) : (
            <Text style={[styles.missing, styles.phoneGap]}>
              No mobile given
            </Text>
          )}
        </>
      ) : (
        <Text style={styles.missing}>{emptyText}</Text>
      )}

      {note ? (
        <View style={[styles.note, noteTone === 'warn' && styles.noteWarn]}>
          {noteTone === 'warn' ? (
            <Icon name="alert-triangle" size={10} color={palette.goldDark} />
          ) : null}
          <Text
            style={[
              styles.noteText,
              noteTone === 'ok' && styles.noteTextOk,
              noteTone === 'warn' && styles.noteTextWarn,
            ]}
          >
            {note}
          </Text>
        </View>
      ) : null}
      {notice ? <Text style={styles.notice}>{notice}</Text> : null}
    </View>
  );
};

const styles = StyleSheet.create({
  panel: {
    padding: s(8),
    backgroundColor: palette.surfaceAlt,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.border,
  },
  head: { flexDirection: 'row', alignItems: 'center' },
  label: {
    ...font(8, '800', { color: palette.slate500, letterSpacing: 0.5 }),
    flexShrink: 1,
    marginLeft: s(4),
  },
  name: {
    ...font(11, '800', { color: palette.navy, lineHeight: 1.3 }),
    marginTop: s(3),
  },
  missing: {
    ...font(10, '600', { color: palette.slate400, lineHeight: 1.35 }),
    marginTop: s(3),
  },
  phoneGap: { marginTop: s(1) },

  reach: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center' },
  phone: {
    ...font(10, '700', { color: palette.slate700 }),
    flexShrink: 1,
    marginTop: s(4),
    marginRight: s(8),
  },
  actions: { flexDirection: 'row', marginTop: s(4) },
  pill: { width: 'auto', borderRadius: radius.full },
  pillGap: { marginLeft: s(5) },

  note: { flexDirection: 'row', alignItems: 'center', marginTop: s(6) },
  noteWarn: {
    alignSelf: 'flex-start',
    paddingVertical: s(3),
    paddingHorizontal: s(6),
    backgroundColor: palette.goldTint,
    borderRadius: radius.sm,
  },
  noteText: {
    ...font(9, '700', { color: palette.slate700, lineHeight: 1.4 }),
    flexShrink: 1,
  },
  noteTextOk: { color: palette.green },
  noteTextWarn: { color: palette.goldText, marginLeft: s(4) },
  notice: {
    ...font(9, '700', { color: palette.red, lineHeight: 1.4 }),
    marginTop: s(6),
  },
});

export const ContactPersonRow = memo(ContactPersonRowComponent);
ContactPersonRow.displayName = 'ContactPersonRow';
