import React, { memo, useCallback, useState } from 'react';
import {
  Linking,
  Pressable,
  StyleProp,
  StyleSheet,
  Text,
  View,
  ViewStyle,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';

import { Button } from '../buttons/Button';
import { Card } from '../common/Card';
import { Icon, type IconName } from '../common/Icon';
import { prettyMobile } from '../inputs/CustomerPicker';
import type { RootStackParamList } from '@navigation/types';
import { palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { radius } from '@theme/radius';
import { s } from '@theme/metrics';

/**
 * The "CUSTOMER" section — who the load belongs to and how to reach them, with
 * a "Full details" link on to the customer's own profile.
 *
 * The trip and booking screens named the company, the contact and a number
 * and nothing else, so checking a GSTIN for the invoice, emailing the shipper
 * or seeing whether their KYC was done meant leaving the trip. The card now
 * carries every column the payload already loads (`booking.customer`), the
 * same record the web admin's customer card shows on every trip screen.
 *
 * Self-contained so the Trip Details and Review Booking screens read the same.
 * Renders nothing until there is a customer to show.
 */

/** The customer as a trip or booking carries it (`booking.customer`). */
export type CustomerSummary = {
  id?: string | null;
  company?: string | null;
  contactName?: string | null;
  email?: string | null;
  gstin?: string | null;
  addressLine?: string | null;
  city?: string | null;
  state?: string | null;
  businessType?: string | null;
  verified?: boolean | null;
  since?: string | null;
  user?: { name?: string | null; mobile?: string | null } | null;
};

/**
 * The company a customer booked this load on behalf of — the booking's
 * `company*` columns, set only when `bookedFor` is `COMPANY`.
 */
export type BookedForCompany = {
  companyName?: unknown;
  gstin?: unknown;
  address?: unknown;
  lat?: unknown;
  lng?: unknown;
};

export type CustomerCardProps = {
  customer: CustomerSummary | null | undefined;
  /**
   * Who hands the load over, from the booking — often not the account holder
   * (a warehouse, a supplier). Leave it out where there is no booking.
   */
  sender?: { name?: unknown; phone?: unknown } | null;
  /**
   * The company this load was booked for, when the customer booked on a
   * company's behalf. Null (or left out) for a booking made for themselves.
   */
  bookedFor?: BookedForCompany | null;
  /** Spacing above the section — e.g. the screen's `sectionGap`. */
  style?: StyleProp<ViewStyle>;
};

const text = (v: unknown): string => (v == null ? '' : String(v).trim());

/**
 * The card's `bookedFor` from a booking payload — the company when the
 * customer booked on its behalf (`bookedFor: 'COMPANY'`), null for SELF or an
 * older booking that predates the field.
 */
export const bookedForOf = (
  booking: Record<string, unknown> | null | undefined,
): BookedForCompany | null =>
  booking && text(booking.bookedFor).toUpperCase() === 'COMPANY'
    ? {
        companyName: booking.companyName,
        gstin: booking.companyGstin,
        address: booking.companyAddress,
        lat: booking.companyLat,
        lng: booking.companyLng,
      }
    : null;

/** A pinned spot as `17.44821, 78.39107`, or blank without both halves. */
const coordsLabel = (lat: unknown, lng: unknown): string => {
  const la = lat == null || lat === '' ? NaN : Number(lat);
  const ln = lng == null || lng === '' ? NaN : Number(lng);
  return Number.isFinite(la) && Number.isFinite(ln)
    ? `${la.toFixed(5)}, ${ln.toFixed(5)}`
    : '';
};

/** `+91 98765 43210` → `919876543210`, the form WhatsApp's link takes. */
export const whatsappNumber = (mobile: string): string => {
  const digits = mobile.replace(/\D/g, '');
  return digits.length === 10 ? `91${digits}` : digits;
};

/** `2026-09-01T…` → `01 Sep 2026`, or blank when unreadable. */
const sinceLabel = (iso: unknown): string => {
  const at = typeof iso === 'string' && iso ? new Date(iso) : null;
  return at && !Number.isNaN(at.getTime())
    ? at.toLocaleDateString('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      })
    : '';
};

/** `SS` from `Sri Sai Traders`, for the avatar. */
const initialsOf = (name: string): string =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map(word => word[0] ?? '')
    .join('')
    .toUpperCase() || '?';

/** The account kind as the chip reads it; anything unrecognised is left out. */
const BUSINESS_LABEL: Record<string, string> = {
  COMPANY: 'COMPANY',
  INDIVIDUAL: 'INDIVIDUAL',
};

/**
 * One labelled value. Tappable where the value is something to act on — the
 * number rings, the email opens a draft — and "Not on file", muted, when the
 * account never supplied it, rather than a blank that reads as a glitch.
 */
const Field: React.FC<{
  icon: IconName;
  label: string;
  value: string;
  onPress?: () => void;
  style?: StyleProp<ViewStyle>;
}> = ({ icon, label, value, onPress, style }) => {
  const known = value.length > 0;
  const body = (
    <>
      <View style={styles.fieldIcon}>
        <Icon name={icon} size={12} color={palette.slate400} />
      </View>
      <View style={styles.fieldBody}>
        <Text style={styles.fieldLabel}>{label}</Text>
        <Text style={known ? styles.fieldValue : styles.fieldMissing}>
          {known ? value : 'Not on file'}
        </Text>
      </View>
    </>
  );

  if (known && onPress) {
    return (
      <Pressable
        onPress={onPress}
        accessibilityRole="link"
        accessibilityLabel={`${label}, ${value}`}
        style={({ pressed }) => [styles.field, style, pressed && styles.pressed]}
      >
        {body}
      </Pressable>
    );
  }
  return <View style={[styles.field, style]}>{body}</View>;
};

const CustomerCardComponent: React.FC<CustomerCardProps> = ({
  customer,
  sender,
  bookedFor,
  style,
}) => {
  const navigation =
    useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  // Why the last call, WhatsApp or email did not open — shown under the card.
  const [notice, setNotice] = useState('');

  const customerId = text(customer?.id);
  const contact = text(customer?.contactName) || text(customer?.user?.name);
  const name = text(customer?.company) || contact || 'Customer';
  const mobile = text(customer?.user?.mobile);
  const email = text(customer?.email);
  const gstin = text(customer?.gstin);
  const address = [customer?.addressLine, customer?.city, customer?.state]
    .map(text)
    .filter(Boolean)
    .join(', ');
  const since = sinceLabel(customer?.since);
  const business = BUSINESS_LABEL[text(customer?.businessType).toUpperCase()];
  const verified = customer?.verified;
  const shownMobile = mobile ? prettyMobile(mobile) : '';

  // The company the load is for, when the customer booked on its behalf.
  const forCompanyName = text(bookedFor?.companyName);
  const forCompanyGstin = text(bookedFor?.gstin);
  const forCompanyPlace =
    text(bookedFor?.address) || coordsLabel(bookedFor?.lat, bookedFor?.lng);

  /** The customer's own profile — bookings, KYC, edit — for this account. */
  const openDetails = useCallback(() => {
    if (customerId) {
      navigation.navigate('CustomerDetails', { customerId });
    }
  }, [navigation, customerId]);

  /*
   * Rings the shipper on this load.
   *
   * Every one of these screens once dialled a fixed seed number, or the
   * driver's handler by mistake, so the office rang the wrong person believing
   * it was the customer. It reads the number off the record, and does nothing
   * when there is none rather than dialling a placeholder.
   */
  const call = useCallback(() => {
    if (!mobile) {
      return;
    }
    Linking.openURL(`tel:${mobile}`).then(
      () => setNotice(''),
      () => setNotice(`This phone could not start a call — dial ${shownMobile}.`),
    );
  }, [mobile, shownMobile]);

  /*
   * WhatsApp, the way most shippers are actually reached.
   *
   * `wa.me` opens the app where it is installed and the web page where it is
   * not. A phone with no browser to take the link still has the app's own
   * scheme to try, and failing both the card says so instead of doing nothing.
   */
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

  const senderName = text(sender?.name);
  const senderPhone = text(sender?.phone);
  const callSender = useCallback(() => {
    if (!senderPhone) {
      return;
    }
    Linking.openURL(`tel:${senderPhone}`).then(
      () => setNotice(''),
      () => setNotice(`This phone could not start a call — dial ${senderPhone}.`),
    );
  }, [senderPhone]);

  const mail = useCallback(() => {
    if (!email) {
      return;
    }
    Linking.openURL(`mailto:${email}`).then(
      () => setNotice(''),
      () => setNotice('No mail app on this phone could open the email.'),
    );
  }, [email]);

  if (!customer) {
    return null;
  }

  return (
    <View style={style}>
      <View style={styles.head}>
        <Text style={styles.section}>CUSTOMER</Text>
        {customerId ? (
          <Pressable
            onPress={openDetails}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel={`Full details for ${name}`}
            style={({ pressed }) => [styles.fullLink, pressed && styles.pressed]}
          >
            <Text style={styles.fullLinkText}>Full details</Text>
            <Icon name="arrow-up-right" size={11} color={palette.navy} />
          </Pressable>
        ) : null}
      </View>

      <Card padding={11}>
        {/* Booked on a company's behalf — whom the load is for, above the
            account holder who booked it, so the office reads both. */}
        {bookedFor ? (
          <View
            style={styles.forCompany}
            accessible
            accessibilityLabel={[
              'Booked for a company',
              forCompanyName || 'company name not given',
              forCompanyGstin ? `GSTIN ${forCompanyGstin}` : 'GSTIN not given',
              forCompanyPlace || 'location not given',
            ].join(', ')}
          >
            <View style={styles.forCompanyIcon}>
              <Icon name="building-2" size={15} color={palette.goldText} />
            </View>
            <View style={styles.forCompanyBody}>
              <Text style={styles.forCompanyLabel}>BOOKED FOR A COMPANY</Text>
              <Text
                style={
                  forCompanyName
                    ? styles.forCompanyName
                    : styles.forCompanyMissing
                }
              >
                {forCompanyName || 'Company name not given'}
              </Text>
              <Text
                style={
                  forCompanyGstin
                    ? styles.forCompanyGstin
                    : styles.forCompanyMissing
                }
              >
                {forCompanyGstin
                  ? `GSTIN ${forCompanyGstin}`
                  : 'GSTIN not given'}
              </Text>
              <View style={styles.forCompanyPlaceRow}>
                <View style={styles.forCompanyPlaceIcon}>
                  <Icon
                    name="map-pin"
                    size={11}
                    color={
                      forCompanyPlace ? palette.goldText : palette.slate400
                    }
                  />
                </View>
                <Text
                  style={[
                    styles.forCompanyPlace,
                    !forCompanyPlace && styles.forCompanyPlaceMissing,
                  ]}
                >
                  {forCompanyPlace || 'Location not given'}
                </Text>
              </View>
            </View>
          </View>
        ) : null}
        {bookedFor ? <Text style={styles.bookedBy}>BOOKED BY</Text> : null}

        {/* Who they are — the account, its KYC state and its kind. */}
        <View style={styles.idRow}>
          <View style={styles.avatar}>
            <Text style={styles.avatarText}>{initialsOf(name)}</Text>
          </View>
          <View style={styles.idBody}>
            <Text style={styles.name} numberOfLines={2}>
              {name}
            </Text>
            {verified != null || business ? (
              <View style={styles.chips}>
                {verified === true ? (
                  <View style={[styles.chip, styles.chipVerified]}>
                    <Icon name="badge-check" size={10} color={palette.green} />
                    <Text style={[styles.chipText, styles.chipTextVerified]}>
                      VERIFIED
                    </Text>
                  </View>
                ) : verified === false ? (
                  <View style={[styles.chip, styles.chipPending]}>
                    <Icon
                      name="shield-alert"
                      size={10}
                      color={palette.goldText}
                    />
                    <Text style={[styles.chipText, styles.chipTextPending]}>
                      KYC PENDING
                    </Text>
                  </View>
                ) : null}
                {business ? (
                  <View style={[styles.chip, styles.chipKind]}>
                    <Text style={[styles.chipText, styles.chipTextKind]}>
                      {business}
                    </Text>
                  </View>
                ) : null}
              </View>
            ) : null}
            <Text style={styles.contactLine} numberOfLines={1}>
              {[contact, shownMobile].filter(Boolean).join(' · ') ||
                'No contact on file'}
            </Text>
          </View>
        </View>

        {/* Call and WhatsApp — only with a number to reach. */}
        {mobile ? (
          <View style={styles.actions}>
            <Button
              label="Call"
              variant="gold"
              icon="phone"
              iconSize={13}
              flex={1}
              padding={8}
              fontSize={11}
              gap={5}
              accessibilityLabel={`Call ${contact || name}`}
              onPress={call}
            />
            <Button
              label="WhatsApp"
              variant="outline"
              icon="message-circle"
              iconSize={13}
              flex={1}
              padding={8}
              fontSize={11}
              gap={5}
              borderColor={palette.border}
              accessibilityLabel={`WhatsApp ${contact || name}`}
              onPress={openWhatsApp}
              style={styles.actionGap}
            />
          </View>
        ) : null}
        {notice ? <Text style={styles.notice}>{notice}</Text> : null}

        {/* The record — pairs where the values are short, full width where
            they run long. Rows are spaced with margins, not `gap`. */}
        <View style={styles.fields}>
          <View style={styles.fieldRow}>
            <Field
              icon="user"
              label="CONTACT PERSON"
              value={contact}
              style={styles.half}
            />
            <Field
              icon="phone"
              label="MOBILE"
              value={shownMobile}
              onPress={call}
              style={[styles.half, styles.halfRight]}
            />
          </View>
          <Field
            icon="mail"
            label="EMAIL"
            value={email}
            onPress={mail}
            style={styles.fieldGap}
          />
          {sender !== undefined ? (
            <Field
              icon="send"
              label="SENDER"
              value={
                senderName
                  ? `${senderName}${senderPhone ? ` · ${senderPhone}` : ''}`
                  : 'Same as customer'
              }
              onPress={senderPhone ? callSender : undefined}
              style={styles.fieldGap}
            />
          ) : null}
          <View style={[styles.fieldRow, styles.fieldGap]}>
            <Field
              icon="receipt"
              label="GSTIN"
              value={gstin}
              style={styles.half}
            />
            <Field
              icon="calendar-days"
              label="CUSTOMER SINCE"
              value={since}
              style={[styles.half, styles.halfRight]}
            />
          </View>
          <Field
            icon="map-pin"
            label="ADDRESS"
            value={address}
            style={styles.fieldGap}
          />
        </View>
      </Card>
    </View>
  );
};

const styles = StyleSheet.create({
  head: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: s(8),
  },
  section: font(9, '800', { color: palette.red, letterSpacing: 1 }),
  fullLink: { flexDirection: 'row', alignItems: 'center' },
  fullLinkText: {
    ...font(9, '800', { color: palette.navy }),
    marginRight: s(2),
  },

  forCompany: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    padding: s(10),
    marginBottom: s(10),
    backgroundColor: palette.goldTint,
    borderWidth: 1,
    borderColor: palette.gold,
    borderRadius: radius.md,
  },
  forCompanyIcon: {
    width: s(30),
    height: s(30),
    borderRadius: radius.md,
    backgroundColor: palette.goldSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  forCompanyBody: { flex: 1, minWidth: 0, marginLeft: s(9) },
  forCompanyLabel: font(8, '800', {
    color: palette.goldText,
    letterSpacing: 0.8,
  }),
  forCompanyName: {
    ...font(12, '800', { color: palette.navy, lineHeight: 1.3 }),
    marginTop: s(2),
  },
  forCompanyGstin: {
    ...font(9, '700', { color: palette.slate700, letterSpacing: 0.3 }),
    marginTop: s(2),
  },
  forCompanyMissing: {
    ...font(9, '600', { color: palette.slate400, lineHeight: 1.35 }),
    marginTop: s(2),
  },
  forCompanyPlaceRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginTop: s(4),
  },
  forCompanyPlaceIcon: { marginTop: s(1) },
  forCompanyPlace: {
    ...font(9, '600', { color: palette.slate700, lineHeight: 1.4 }),
    flex: 1,
    minWidth: 0,
    marginLeft: s(4),
  },
  forCompanyPlaceMissing: { color: palette.slate400 },
  bookedBy: {
    ...font(8, '800', { color: palette.slate500, letterSpacing: 0.5 }),
    marginBottom: s(6),
  },

  idRow: { flexDirection: 'row', alignItems: 'center' },
  avatar: {
    width: s(40),
    height: s(40),
    borderRadius: radius.full,
    backgroundColor: palette.navy,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: font(13, '800', { color: palette.white }),
  idBody: { flex: 1, minWidth: 0, marginLeft: s(10) },
  name: font(12, '800', { color: palette.navy, lineHeight: 1.25 }),
  chips: { flexDirection: 'row', flexWrap: 'wrap', marginTop: s(3) },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    marginRight: s(4),
    paddingVertical: s(2),
    paddingHorizontal: s(6),
    borderRadius: radius.full,
  },
  chipText: font(8, '800', { letterSpacing: 0.4 }),
  chipVerified: { backgroundColor: palette.greenTint },
  chipTextVerified: { color: palette.green, marginLeft: s(3) },
  chipPending: { backgroundColor: palette.goldSoft },
  chipTextPending: { color: palette.goldText, marginLeft: s(3) },
  chipKind: { backgroundColor: palette.gray200 },
  chipTextKind: { color: palette.slate700 },
  contactLine: {
    ...font(9, '500', { color: palette.slate500 }),
    marginTop: s(3),
  },

  actions: { flexDirection: 'row', marginTop: s(10) },
  actionGap: { marginLeft: s(8) },
  notice: {
    ...font(9, '700', { color: palette.red, lineHeight: 1.4 }),
    marginTop: s(6),
  },

  fields: {
    marginTop: s(10),
    paddingTop: s(10),
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: palette.border,
  },
  fieldRow: { flexDirection: 'row', alignItems: 'flex-start' },
  fieldGap: { marginTop: s(9) },
  half: { flex: 1, minWidth: 0 },
  halfRight: { marginLeft: s(10) },
  field: { flexDirection: 'row', alignItems: 'flex-start' },
  fieldIcon: { marginTop: s(1) },
  fieldBody: { flex: 1, minWidth: 0, marginLeft: s(6) },
  fieldLabel: font(8, '800', { color: palette.slate500, letterSpacing: 0.5 }),
  fieldValue: {
    ...font(10, '800', { color: palette.navy, lineHeight: 1.35 }),
    marginTop: s(1),
  },
  fieldMissing: {
    ...font(10, '600', { color: palette.slate400, lineHeight: 1.35 }),
    marginTop: s(1),
  },

  pressed: { opacity: 0.8 },
});

export const CustomerCard = memo(CustomerCardComponent);
CustomerCard.displayName = 'CustomerCard';
