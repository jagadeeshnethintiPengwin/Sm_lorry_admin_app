import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useNavigation, useRoute } from '@react-navigation/native';
import type { RouteProp } from '@react-navigation/native';

import {
  AppHeader,
  Button,
  Card,
  Content,
  Footer,
  FORM_KEYBOARD_BEHAVIOR,
  Icon,
  Input,
  PlaceInput,
  Screen,
  Select,
} from '@components/index';
import { customerService } from '@services/fleet.service';
import type { RootStackParamList } from '@navigation/types';
import { palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { radius } from '@theme/radius';
import { s } from '@theme/metrics';
import { packMobile } from '@utils/validation';
import { CUSTOMER_STATES } from '@utils/fleetLists';
import type { PlaceDetail } from '@services/places.service';
import {
  CUSTOMER_REQUIRED_MESSAGE,
  addressFromPlace,
  addressWithPin,
  customerDraftOf,
  customerEditChanges,
  editEmailProblem,
  newCustomerProblem,
  pinProblem,
  type BusinessType,
  type CustomerDraft,
} from '@utils/customerForm';

/**
 * Screen 15 — Add Customer.
 *
 *   BUSINESS INFO (company, Individual / Company segmented, GSTIN) ·
 *   CONTACT PERSON (name, mobile, email) · ADDRESS (address lookup, city +
 *   PIN, state) · gold Save Customer footer
 *
 * The web form's fields and rules (`customers/new/NewCustomerForm.tsx`): the
 * email is required, because it becomes the customer's sign-in; the address
 * suggests as it is typed and fills the State; the state list is the panel's.
 *
 * The PAN, Designation and "Send Welcome SMS" switch the mock carried are
 * gone. The account has nowhere to keep a PAN or a designation, no welcome SMS
 * exists to send, and the API refuses any field it does not know — so the
 * office was filling in boxes that went nowhere. The PIN code stays, written
 * onto the end of the address line (`addressWithPin`), which is where the
 * invoice prints it.
 */
const STATES = CUSTOMER_STATES.map(state => ({ label: state, value: state }));

export const AddCustomerScreen: React.FC = () => {
  const navigation = useNavigation();
  const route = useRoute<RouteProp<RootStackParamList, 'AddCustomer'>>();
  /*
   * The account being edited, or null for a fresh one. Everything the edit form
   * does differently — prefilling the fields, saving as a PATCH, the header and
   * button wording — keys off this, so the one screen serves both flows just as
   * Add Vehicle and Add Driver do.
   */
  const editingId = route.params?.customerId ?? null;

  const [company, setCompany] = useState('');
  const [type, setType] = useState<BusinessType>('COMPANY');
  const [gstin, setGstin] = useState('');
  const [name, setName] = useState('');
  const [mobile, setMobile] = useState('');
  const [email, setEmail] = useState('');
  const [address, setAddress] = useState('');
  const [city, setCity] = useState('');
  const [pin, setPin] = useState('');
  // A new account opens on the panel's first state, as the web form does.
  const [state, setState] = useState(STATES[0].value);
  /*
   * The account as it was read, for the edit form — a save sends only what
   * differs from this (`customerEditChanges`), as the web profile does.
   */
  const loaded = useRef<CustomerDraft | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  /*
   * A state on file that the picker does not list — an account from Odisha,
   * say, signed up in the app. Offered as an option of its own so the edit
   * form shows it and saves it back unchanged; it used to fall back to the
   * default, and Save quietly moved the customer to Telangana.
   */
  const [storedState, setStoredState] = useState<string | null>(null);
  const stateOptions = useMemo(
    () =>
      storedState
        ? [...STATES, { label: storedState, value: storedState }]
        : STATES,
    [storedState],
  );
  const [busy, setBusy] = useState(false);

  const selectIndividual = useCallback(() => setType('INDIVIDUAL'), []);
  const selectCompany = useCallback(() => setType('COMPANY'), []);

  /*
   * Fills the form from the customer being edited — once, in edit mode only.
   * The stored state is a full name ("Telangana"), which is also the picker's
   * value; one off the list is offered as an option of its own.
   */
  const seeded = useRef(false);
  /*
   * Where the edit form's read stands. An account that would not load used
   * to leave the form silently blank, as if it had no details at all.
   */
  const [loadState, setLoadState] = useState<'loading' | 'failed' | null>(
    editingId ? 'loading' : null,
  );
  const [loadAttempt, setLoadAttempt] = useState(0);
  const retryLoad = useCallback(() => setLoadAttempt(n => n + 1), []);
  useEffect(() => {
    if (!editingId || seeded.current) {
      return;
    }
    let cancelled = false;
    setLoadState('loading');
    customerService
      .get(editingId)
      .then(c => {
        if (cancelled) {
          return;
        }
        if (!c) {
          setLoadState('failed');
          return;
        }
        seeded.current = true;
        setLoadState(null);
        const draft = customerDraftOf(c as Record<string, unknown>);
        loaded.current = draft;
        setCompany(draft.company);
        setName(draft.contactName);
        setGstin(draft.gstin);
        setEmail(draft.email);
        setAddress(draft.addressLine);
        setCity(draft.city);
        setType(draft.businessType);
        // `+91 98765 43210` → the ten digits the +91 field holds. Stripping
        // only a leading `+91` left the spaces in, past the field's maxLength.
        setMobile(draft.mobile);
        const stored = draft.state;
        if (stored && !STATES.some(o => o.value === stored)) {
          setStoredState(stored);
        }
        // None on file: none is sent, rather than Telangana by default.
        setState(stored);
      })
      .catch(() => {
        if (!cancelled) {
          setLoadState('failed');
        }
      });
    return () => {
      cancelled = true;
    };
  }, [editingId, loadAttempt]);

  /**
   * Saves the account — a create, or on the edit form only what changed.
   *
   * Problems are shown on the form, in the web form's words, rather than in an
   * alert that is gone the moment it is dismissed.
   */
  const save = useCallback(async () => {
    const pinWhy = pinProblem(pin);
    if (pinWhy) {
      setFailure(pinWhy);
      return;
    }
    const addressLine = addressWithPin(address, pin);

    if (editingId) {
      const before = loaded.current;
      if (!before) {
        setFailure('The customer’s details have not loaded yet — try again.');
        return;
      }
      const changes = customerEditChanges(before, {
        company,
        contactName: name,
        mobile,
        email,
        addressLine,
        city,
        state,
        gstin,
        businessType: type,
      });
      /*
       * The three an account cannot lack, checked only when touched: an older
       * account stored before today's rules must still be editable in its
       * other fields without first retyping these.
       */
      if (
        ('company' in changes && !changes.company) ||
        ('contactName' in changes && !changes.contactName) ||
        ('mobile' in changes && packMobile(mobile).length !== 10)
      ) {
        setFailure(CUSTOMER_REQUIRED_MESSAGE);
        return;
      }
      const emailWhy = editEmailProblem(email);
      if ('email' in changes && emailWhy) {
        setFailure(emailWhy);
        return;
      }
      // Nothing changed: close, as the web form does, without a write.
      if (Object.keys(changes).length === 0) {
        navigation.goBack();
        return;
      }
      setBusy(true);
      setFailure(null);
      try {
        await customerService.update(editingId, changes);
        navigation.goBack();
      } catch (e) {
        setFailure(e instanceof Error ? e.message : 'Could not save the changes.');
      } finally {
        setBusy(false);
      }
      return;
    }

    const problem = newCustomerProblem({
      company,
      contactName: name,
      mobile,
      email,
      gstin,
    });
    if (problem) {
      setFailure(problem);
      return;
    }
    setBusy(true);
    setFailure(null);
    try {
      /*
       * Exactly the create DTO's fields — the web form's body. The optional
       * ones only when filled: the API's `@IsOptional()` lets an absent field
       * through, not an empty string.
       */
      const created = await customerService.create({
        company: company.trim(),
        contactName: name.trim(),
        mobile: packMobile(mobile),
        email: email.trim(),
        ...(state ? { state } : {}),
        ...(gstin.trim() ? { gstin: gstin.trim().toUpperCase() } : {}),
        ...(addressLine ? { addressLine } : {}),
        ...(city.trim() ? { city: city.trim() } : {}),
      });
      /*
       * The business type rides on an update straight after: the create takes
       * no such field (an account starts as a COMPANY), the update does. The
       * account already exists by now, so a refusal here is said, not thrown —
       * adding them again would clash on the mobile number.
       */
      if (type === 'INDIVIDUAL' && created?.id) {
        try {
          await customerService.update(created.id, { businessType: 'INDIVIDUAL' });
        } catch (e) {
          setFailure(
            `The customer was added, but not marked as an individual: ${
              e instanceof Error ? e.message : 'try again from Edit Customer.'
            }`,
          );
          return;
        }
      }
      navigation.goBack();
    } catch (e) {
      // `A customer with this mobile number already exists — search for them instead.`
      setFailure(e instanceof Error ? e.message : 'Could not create the account.');
    } finally {
      setBusy(false);
    }
  }, [
    address,
    city,
    company,
    editingId,
    email,
    gstin,
    mobile,
    name,
    navigation,
    pin,
    state,
    type,
  ]);

  /*
   * A picked address fills the line and lifts the State from it when it is
   * one of the listed states — the web form's lookup. The operator can still
   * change either.
   */
  const pickAddress = useCallback(
    (detail: PlaceDetail) => {
      // The line, City, State and PIN each from the address's own parts — the
      // City used to stay empty with the full address crammed into the line.
      const parts = addressFromPlace(detail);
      setAddress(parts.line || detail.address);
      if (parts.city) {
        setCity(parts.city);
      }
      if (parts.state) {
        setState(parts.state);
      }
      if (parts.pin) {
        setPin(parts.pin);
      }
    },
    [],
  );

  return (
    <Screen backgroundColor={palette.white}>
      <AppHeader
        title={editingId ? 'Edit Customer' : 'Add Customer'}
        subtitle={editingId ? 'Update client account' : 'New client account'}
        showBack
        backIcon="x"
        onBackPress={navigation.goBack}
      />

      {/*
        Keeps the field being typed in, and Save, above the keyboard — a
        ScrollView does not move for it, so the address, city and PIN were
        typed in blind. Both platforms: see `FORM_KEYBOARD_BEHAVIOR`.
      */}
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={FORM_KEYBOARD_BEHAVIOR}
      >
        <Content>
          {loadState ? (
            <Card
              padding={11}
              style={[
                styles.loadCard,
                loadState === 'failed' ? styles.loadCardFailed : null,
              ]}
            >
              {loadState === 'loading' ? (
                <ActivityIndicator size="small" color={palette.navy} />
              ) : (
                <Icon name="alert-circle" size={14} color={palette.red} />
              )}
              <Text
                style={[
                  styles.loadText,
                  loadState === 'failed' ? styles.loadTextFailed : null,
                ]}
              >
                {loadState === 'loading'
                  ? 'Loading the customer’s details…'
                  : 'Could not load this customer’s details, so the form is blank.'}
              </Text>
              {loadState === 'failed' ? (
                <Pressable
                  onPress={retryLoad}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel="Try loading the customer again"
                  style={({ pressed }) => [styles.loadRetry, pressed && styles.pressed]}
                >
                  <Text style={styles.loadRetryText}>TRY AGAIN</Text>
                </Pressable>
              ) : null}
            </Card>
          ) : null}

          {/* BUSINESS INFO */}
          <Text style={styles.section}>
            BUSINESS INFO <Text style={styles.star}>*</Text>
          </Text>
          <Card padding={12}>
            <Input
              label="Company Name"
              required
              value={company}
              onChangeText={setCompany}
              placeholder="e.g. Sri Sai Traders Pvt Ltd"
              marginBottom={10}
            />

            <Text style={styles.fieldLabel}>BUSINESS TYPE</Text>
            <View style={styles.segmented}>
              <Pressable
                onPress={selectIndividual}
                accessibilityRole="radio"
                accessibilityState={{ selected: type === 'INDIVIDUAL' }}
                accessibilityLabel="Individual"
                style={[
                  styles.segment,
                  styles.segmentGap,
                  type === 'INDIVIDUAL' ? styles.segmentOn : styles.segmentOff,
                ]}
              >
                <Text
                  style={
                    type === 'INDIVIDUAL'
                      ? styles.segmentTextOn
                      : styles.segmentText
                  }
                >
                  Individual
                </Text>
              </Pressable>
              <Pressable
                onPress={selectCompany}
                accessibilityRole="radio"
                accessibilityState={{ selected: type === 'COMPANY' }}
                accessibilityLabel="Company"
                style={[
                  styles.segment,
                  type === 'COMPANY' ? styles.segmentOn : styles.segmentOff,
                ]}
              >
                <Text
                  style={
                    type === 'COMPANY' ? styles.segmentTextOn : styles.segmentText
                  }
                >
                  Company
                </Text>
              </Pressable>
            </View>

            {/* 15 characters, uppercased as typed — the web form's field. */}
            <Input
              label="GSTIN"
              labelNote="(optional)"
              labelNoteColor={palette.slate400}
              value={gstin}
              onChangeText={text => setGstin(text.toUpperCase())}
              placeholder="15-character GSTIN"
              autoCapitalize="characters"
              maxLength={15}
              marginBottom={0}
              inputStyle={styles.gstin}
            />
          </Card>

          {/* CONTACT PERSON */}
          <Text style={[styles.section, styles.sectionGap]}>
            CONTACT PERSON <Text style={styles.star}>*</Text>
          </Text>
          <Card padding={12}>
            <Input
              label="Full Name"
              required
              value={name}
              onChangeText={setName}
              placeholder="Contact person name"
              marginBottom={10}
            />

            <Text style={styles.fieldLabel}>
              MOBILE NUMBER <Text style={styles.star}>*</Text>
            </Text>
            <View style={styles.prefixWrap}>
              <Text style={styles.prefix}>+91</Text>
              <Input
                value={mobile}
                onChangeText={setMobile}
                placeholder="10-digit mobile"
                keyboardType="phone-pad"
                maxLength={10}
                bare
                marginBottom={0}
                containerStyle={styles.prefixInputWrap}
                inputStyle={styles.prefixInput}
                // A bare field has no label of its own for the screen reader.
                accessibilityLabel="Mobile number"
              />
            </View>

            {/*
              Required for a new account — it becomes their sign-in, as the web
              form says. On an existing one it may be missing (a walk-in added
              by phone), and a blank is left as it is rather than sent.
            */}
            <Input
              label="Email"
              required={!editingId}
              value={email}
              onChangeText={setEmail}
              placeholder="name@company.com"
              keyboardType="email-address"
              autoCapitalize="none"
              autoCorrect={false}
              marginBottom={0}
            />
          </Card>

          {/* ADDRESS */}
          <Text style={[styles.section, styles.sectionGap]}>
            ADDRESS <Text style={styles.star}>*</Text>
          </Text>
          <Card padding={12}>
            {/* Suggests as it is typed; a pick fills the line and the State. */}
            <PlaceInput
              label="Full Address"
              value={address}
              onChangeText={setAddress}
              onSelect={pickAddress}
              placeholder="Start typing — street, area, city…"
              marginBottom={10}
            />

            <View style={styles.row}>
              <View style={[styles.col, styles.colGap]}>
                <Input
                  label="City"
                  value={city}
                  onChangeText={setCity}
                  placeholder="e.g. Hyderabad"
                  marginBottom={10}
                />
              </View>
              <View style={styles.col}>
                {/* Kept on the end of the address line — see `addressWithPin`. */}
                <Input
                  label="PIN Code"
                  value={pin}
                  onChangeText={text => setPin(text.replace(/\D/g, ''))}
                  placeholder="500032"
                  keyboardType="number-pad"
                  maxLength={6}
                  marginBottom={10}
                />
              </View>
            </View>

            <Select
              label="State"
              options={stateOptions}
              value={state}
              onChange={setState}
              placeholder="Select a state"
              marginBottom={0}
            />
          </Card>

          {failure ? (
            <Card padding={11} marginBottom={0} style={styles.errorCard}>
              <Icon name="alert-circle" size={14} color={palette.red} />
              <Text style={styles.errorText}>{failure}</Text>
            </Card>
          ) : null}
        </Content>

        <Footer>
          <Button
            label={
              busy ? 'Saving…' : editingId ? 'Save Changes' : 'Save Customer'
            }
            variant="gold"
            icon="check-circle-2"
            padding={12}
            fontSize={13}
            loading={busy}
            disabled={busy}
            onPress={save}
          />
        </Footer>
      </KeyboardAvoidingView>
    </Screen>
  );
};

const styles = StyleSheet.create({
  flex: { flex: 1 },
  // The edit form's read — loading, or failed with a retry.
  loadCard: { flexDirection: 'row', alignItems: 'center' },
  loadCardFailed: { backgroundColor: palette.redTint },
  loadText: {
    ...font(10, '700', { color: palette.slate500 }),
    flex: 1,
    marginLeft: s(8),
  },
  loadTextFailed: { color: palette.red },
  loadRetry: { marginLeft: s(8) },
  loadRetryText: font(9, '800', { color: palette.navy, letterSpacing: 1 }),
  pressed: { opacity: 0.8 },

  section: {
    ...font(9, '800', { color: palette.red, letterSpacing: 1 }),
    marginBottom: s(8),
  },
  sectionGap: { marginTop: s(14) },
  star: font(9, '800', { color: palette.red }),
  fieldLabel: {
    ...font(9, '800', { color: palette.slate500 }),
    textTransform: 'uppercase',
    marginBottom: s(4),
  },

  segmented: { flexDirection: 'row', marginBottom: s(10) },
  segment: {
    flex: 1,
    padding: s(9),
    borderRadius: radius.lg,
    alignItems: 'center',
  },
  segmentGap: { marginRight: s(6) },
  segmentOn: { backgroundColor: palette.navy },
  segmentOff: {
    backgroundColor: palette.white,
    borderWidth: s(1.5),
    borderColor: palette.gray200,
  },
  segmentText: font(11, '700', { color: palette.slate500 }),
  segmentTextOn: font(11, '800', { color: palette.white }),

  gstin: { letterSpacing: s(0.5) },

  row: { flexDirection: 'row' },
  col: { flex: 1, minWidth: 0 },
  colGap: { marginRight: s(8) },

  prefixWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: palette.white,
    borderWidth: s(1.5),
    borderColor: palette.gray200,
    borderRadius: radius.md,
    overflow: 'hidden',
    marginBottom: s(10),
  },
  prefix: {
    ...font(11, '800', { color: palette.navy }),
    paddingVertical: s(9),
    paddingHorizontal: s(10),
    backgroundColor: palette.surfaceAlt,
    borderRightWidth: StyleSheet.hairlineWidth,
    borderRightColor: palette.gray200,
  },
  prefixInputWrap: { flex: 1, minWidth: 0 },
  prefixInput: { paddingVertical: s(9), paddingHorizontal: s(11) },

  // The last refusal, in the web form's words, above the footer.
  errorCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginTop: s(12),
    backgroundColor: palette.redTint,
  },
  errorText: {
    ...font(10, '700', { color: palette.redDark, lineHeight: 1.4 }),
    flex: 1,
    marginLeft: s(8),
  },
});
