import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  KeyboardAvoidingView,
  Pressable,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';

import {
  AppHeader,
  Button,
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
import type { IconName } from '@components/common/Icon';
import { useApi } from '@hooks/useApi';
import { useAppSelector } from '@store/index';
import { authService } from '@services/auth.service';
import {
  settingsService,
  type IntegrationStatus,
} from '@services/settings.service';
import {
  DEFAULT_SESSION_TIMEOUT,
  DEFAULT_TWO_STEP_PHONE,
  MAX_TEST_NUMBERS,
  SESSION_TIMEOUTS,
  SIMPLE_CODE_NOTE,
  displayMobile,
  guessableCode,
  isReviewCode,
  nationalMobile,
  randomReviewCode,
  reviewState,
  reviewerNote,
  securityBody,
  testNumberProblem,
  testNumbersOf,
  testNumbersProblem,
  twoStepNote,
  type TestNumberRow,
  type TwoStepDelivery,
} from '@utils/reviewSignIn';
import { palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { radius } from '@theme/radius';
import { s } from '@theme/metrics';

/**
 * Settings → Security, on the phone — the web panel's section: two-step
 * sign-in and where its codes go, the app-review number, the test numbers,
 * the session timeout and the IP allowlist.
 *
 * The test numbers (`reviewAccounts`) are the office's own test logins: up to
 * ten customer or driver mobiles that sign in with a fixed code each and are
 * sent no SMS. A simple code is the office's choice — the screen says what it
 * means rather than refusing it, as the web card does.
 *
 * The fixed codes are keys to customers' and drivers' accounts. They are shown
 * here, to an owner, exactly as the web panel shows them in this same section
 * — and nowhere else in the app.
 */
const DELIVERY_OPTIONS: Array<{
  value: TwoStepDelivery;
  title: string;
  icon: IconName;
}> = [
  { value: 'phone', title: 'Security phone', icon: 'smartphone' },
  { value: 'own-mobile', title: 'Each admin’s mobile', icon: 'users' },
  { value: 'email', title: 'Each admin’s email', icon: 'mail' },
];

const TONE = {
  green: { bg: palette.greenTint, fg: '#166534' },
  amber: { bg: palette.goldTint, fg: palette.goldText },
  red: { bg: '#fee2e2', fg: palette.redDark },
  grey: { bg: palette.surfaceAlt, fg: palette.slate500 },
} as const;

export const SecuritySettingsScreen: React.FC = () => {
  const navigation = useNavigation();

  const stored = useApi(() => settingsService.all(), [], { cacheKey: 'settings' });
  const status = useApi<IntegrationStatus>(() => settingsService.status(), []);

  /*
   * The review number is the owner's. Every admin carries the owner role now,
   * so this is a formality today — but it is the same line the web panel
   * draws, and it keeps the code off any screen a restricted account could
   * open if roles ever return.
   */
  const cachedRole = useAppSelector(state => state.auth.profile?.role);
  const account = useApi(() => authService.getProfile(), [], { cacheKey: 'profile' });
  const isOwner = (cachedRole ?? account.data?.role) === 'OWNER';

  const [ready, setReady] = useState(false);
  const [twoFactor, setTwoFactor] = useState(true);
  const [delivery, setDelivery] = useState<TwoStepDelivery>('phone');
  const [phone, setPhone] = useState('');
  const [reviewPhone, setReviewPhone] = useState('');
  const [reviewCode, setReviewCode] = useState('');
  const [testNumbers, setTestNumbers] = useState<TestNumberRow[]>([]);
  const [sessionTimeout, setSessionTimeout] = useState(DEFAULT_SESSION_TIMEOUT);
  const [ipAllowlist, setIpAllowlist] = useState('');
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  /* Filled once from what is stored; a later refetch must not undo typing. */
  useEffect(() => {
    if (!stored.data || ready) {
      return;
    }
    const security = stored.data.security ?? {};
    setTwoFactor(security.twoFactor !== false);
    setDelivery(
      security.twoStepDelivery === 'own-mobile' ||
        security.twoStepDelivery === 'email'
        ? security.twoStepDelivery
        : 'phone',
    );
    setPhone(nationalMobile(security.twoStepPhone || DEFAULT_TWO_STEP_PHONE));
    setReviewPhone(nationalMobile(security.reviewPhone));
    setReviewCode(
      typeof security.reviewCode === 'string' ? security.reviewCode : '',
    );
    setTestNumbers(testNumbersOf(security.reviewAccounts));
    setSessionTimeout(
      typeof security.sessionTimeout === 'string' && security.sessionTimeout
        ? security.sessionTimeout
        : DEFAULT_SESSION_TIMEOUT,
    );
    setIpAllowlist(
      typeof security.ipAllowlist === 'string' ? security.ipAllowlist : '',
    );
    setReady(true);
  }, [stored.data, ready]);

  const touch = useCallback(() => {
    setDirty(true);
    setFailure(null);
  }, []);

  const note = twoStepNote(twoFactor, status.data);
  const review = reviewState(reviewPhone, reviewCode);
  const phoneValid = Boolean(nationalMobile(phone));
  const emailConfirmed = Boolean(status.data?.emailVerified);

  const problem = useMemo(() => {
    if (twoFactor && delivery !== 'own-mobile' && phone && !phoneValid) {
      return 'The security phone must be a 10-digit mobile number.';
    }
    if (isOwner && review.problem) {
      return review.problem;
    }
    if (isOwner) {
      return testNumbersProblem(testNumbers, reviewPhone);
    }
    return null;
  }, [delivery, isOwner, phone, phoneValid, review.problem, reviewPhone, testNumbers, twoFactor]);

  /* One test-number row changed; the rest untouched. */
  const setRow = useCallback(
    (index: number, next: Partial<TestNumberRow>) => {
      setTestNumbers(rows => rows.map((row, i) => (i === index ? { ...row, ...next } : row)));
      touch();
    },
    [touch],
  );
  // A new row arrives with a random code, as on the web card.
  const addTestNumber = useCallback(() => {
    setTestNumbers(rows =>
      rows.length >= MAX_TEST_NUMBERS ? rows : [...rows, { phone: '', code: randomReviewCode() }],
    );
    touch();
  }, [touch]);
  const removeTestNumber = useCallback(
    (index: number) => {
      setTestNumbers(rows => rows.filter((_, i) => i !== index));
      touch();
    },
    [touch],
  );
  const timeoutOptions = useMemo(
    () =>
      // A stored value off the list (an older panel's) still shows as itself.
      (SESSION_TIMEOUTS.includes(sessionTimeout)
        ? SESSION_TIMEOUTS
        : [...SESSION_TIMEOUTS, sessionTimeout]
      ).map(option => ({ label: option, value: option })),
    [sessionTimeout],
  );

  const save = useCallback(async () => {
    if (problem) {
      setFailure(problem);
      return;
    }
    setSaving(true);
    setFailure(null);
    try {
      await settingsService.saveSecurity(
        securityBody(
          {
            twoFactor,
            twoStepDelivery: delivery,
            twoStepPhone: phone,
            reviewPhone,
            reviewCode,
            testNumbers,
            sessionTimeout,
            ipAllowlist,
          },
          { review: isOwner },
        ),
      );
      setDirty(false);
      setToast('Security settings saved.');
      /* What sign-in does now may have changed with them. */
      status.refetch();
    } catch (error) {
      setFailure(
        error instanceof Error ? error.message : 'Could not save the settings.',
      );
    } finally {
      setSaving(false);
    }
  }, [
    delivery,
    ipAllowlist,
    isOwner,
    phone,
    problem,
    reviewCode,
    reviewPhone,
    sessionTimeout,
    status,
    testNumbers,
    twoFactor,
  ]);

  const shareWithReviewers = useCallback(() => {
    Share.share({
      message: reviewerNote(nationalMobile(reviewPhone), reviewCode),
    }).catch(() => undefined);
  }, [reviewCode, reviewPhone]);

  const hideToast = useCallback(() => setToast(null), []);
  const tone = TONE[note.tone];

  return (
    <Screen backgroundColor={palette.white}>
      <AppHeader
        title="Sign-in security"
        subtitle="Two-step sign-in & app review"
        showBack
        onBackPress={navigation.goBack}
      />

      {/*
        Content and footer rise together with the keyboard, as on Change
        password. The review number and its fixed code are the last fields on
        the page, and the keyboard covered both — and Save — with nothing to
        scroll to. Both platforms: see `FORM_KEYBOARD_BEHAVIOR`.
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

          {ready ? (
            <>
              <Text style={styles.section}>TWO-STEP SIGN-IN</Text>
              <Card padding={13}>
                <View style={styles.toggleRow}>
                  <View style={styles.toggleBody}>
                    <Text style={styles.rowTitle}>Two-step sign-in</Text>
                    <Text style={styles.rowDetail}>
                      Email and password, then a 6-digit code — on the panel and
                      in this app.
                    </Text>
                  </View>
                  <Toggle
                    value={twoFactor}
                    onValueChange={next => {
                      setTwoFactor(next);
                      touch();
                    }}
                    accessibilityLabel="Two-step sign-in"
                  />
                </View>

                <View style={[styles.note, { backgroundColor: tone.bg }]}>
                  <Text style={[styles.noteText, { color: tone.fg }]}>
                    {note.text}
                  </Text>
                </View>
              </Card>

              {twoFactor ? (
                <>
                  <Text style={[styles.section, styles.sectionGap]}>
                    SEND SIGN-IN CODES TO
                  </Text>
                  <Card padding={13}>
                    {DELIVERY_OPTIONS.map((option, index) => {
                      const on = delivery === option.value;
                      const detail =
                        option.value === 'phone'
                          ? 'Every admin’s code goes to one phone, so its holder approves each sign-in.'
                          : option.value === 'own-mobile'
                          ? 'The code goes to the mobile on that admin’s account.'
                          : emailConfirmed
                          ? 'The code goes to that admin’s inbox.'
                          : 'Needs email confirmed in Integrations → Email; until then codes go to the security phone.';
                      return (
                        <Pressable
                          key={option.value}
                          onPress={() => {
                            setDelivery(option.value);
                            touch();
                          }}
                          accessibilityRole="radio"
                          accessibilityState={{ checked: on }}
                          accessibilityLabel={option.title}
                          style={[
                            styles.option,
                            index > 0 && styles.optionGap,
                            on && styles.optionOn,
                          ]}
                        >
                          <View style={[styles.radio, on && styles.radioOn]}>
                            {on ? <View style={styles.radioDot} /> : null}
                          </View>
                          <View style={styles.optionBody}>
                            <View style={styles.optionHead}>
                              <Icon
                                name={option.icon}
                                size={12}
                                color={palette.navy}
                              />
                              <Text style={styles.optionTitle}>
                                {option.title}
                              </Text>
                            </View>
                            <Text style={styles.rowDetail}>{detail}</Text>
                          </View>
                        </Pressable>
                      );
                    })}

                    {delivery !== 'own-mobile' ? (
                      <View style={styles.phoneBlock}>
                        <Text style={styles.label}>Security phone</Text>
                        <View style={styles.prefixWrap}>
                          <Text style={styles.prefix}>+91</Text>
                          <TextInput
                            value={phone}
                            onChangeText={text => {
                              setPhone(text.replace(/\D/g, '').slice(0, 10));
                              touch();
                            }}
                            keyboardType="number-pad"
                            maxLength={10}
                            placeholder="97045 63679"
                            placeholderTextColor={palette.slate400}
                            style={styles.prefixInput}
                            accessibilityLabel="Security phone number"
                          />
                        </View>
                        <Text
                          style={[
                            styles.hint,
                            !phoneValid && phone ? styles.hintWarn : null,
                          ]}
                        >
                          {phoneValid
                            ? `Codes are texted to ${displayMobile(
                                nationalMobile(phone),
                              )}.`
                            : phone
                            ? 'Enter a 10-digit mobile number.'
                            : `Blank uses the default, ${displayMobile(
                                nationalMobile(DEFAULT_TWO_STEP_PHONE),
                              )}.`}
                        </Text>
                      </View>
                    ) : null}
                  </Card>
                </>
              ) : null}

              {isOwner ? (
                <>
                  <Text style={[styles.section, styles.sectionGap]}>
                    APP REVIEW SIGN-IN
                  </Text>
                  <Card padding={13}>
                    <View style={styles.toggleRow}>
                      <Text style={[styles.rowDetail, styles.toggleBody]}>
                        One customer or driver number that signs in with a fixed
                        code instead of an SMS — for Play Store / App Store
                        reviewers, or testing an account whose phone you don’t
                        hold.
                      </Text>
                      <View
                        style={[styles.chip, review.on ? styles.chipOn : null]}
                      >
                        <Text
                          style={review.on ? styles.chipTextOn : styles.chipText}
                        >
                          {review.on ? 'ON' : 'OFF'}
                        </Text>
                      </View>
                    </View>

                    <Text style={[styles.label, styles.labelGap]}>
                      Mobile number
                    </Text>
                    <View style={styles.prefixWrap}>
                      <Text style={styles.prefix}>+91</Text>
                      <TextInput
                        value={reviewPhone}
                        onChangeText={text => {
                          const typed = text.replace(/\D/g, '').slice(0, 10);
                          setReviewPhone(typed);
                          // A first number gets a code straight away.
                          if (typed && !reviewCode) {
                            setReviewCode(randomReviewCode());
                          }
                          touch();
                        }}
                        keyboardType="number-pad"
                        maxLength={10}
                        placeholder="99126 52752"
                        placeholderTextColor={palette.slate400}
                        style={styles.prefixInput}
                        accessibilityLabel="Review sign-in mobile number"
                      />
                    </View>

                    <Text style={[styles.label, styles.labelGap]}>Fixed OTP</Text>
                    <View style={styles.codeRow}>
                      <TextInput
                        value={reviewCode}
                        onChangeText={text => {
                          setReviewCode(text.replace(/\D/g, '').slice(0, 6));
                          touch();
                        }}
                        keyboardType="number-pad"
                        maxLength={6}
                        placeholder="6 digits"
                        placeholderTextColor={palette.slate400}
                        style={styles.codeInput}
                        accessibilityLabel="Review sign-in code"
                      />
                      <Button
                        label="Generate"
                        variant="outline"
                        icon="refresh-cw"
                        iconSize={12}
                        padding={9}
                        paddingHorizontal={12}
                        fontSize={10}
                        gap={5}
                        borderColor={palette.gray200}
                        onPress={() => {
                          setReviewCode(randomReviewCode());
                          touch();
                        }}
                        style={styles.generate}
                      />
                    </View>

                    {review.problem ? (
                      <Text style={[styles.hint, styles.hintWarn]}>
                        {review.problem}
                      </Text>
                    ) : null}
                    {review.on && guessableCode(reviewCode) ? (
                      <Text style={[styles.hint, styles.hintWarn]}>
                        {SIMPLE_CODE_NOTE}
                      </Text>
                    ) : null}

                    {review.on ? (
                      <View style={styles.reviewOn}>
                        <Text style={styles.reviewOnText}>
                          {displayMobile(nationalMobile(reviewPhone))} signs in
                          with <Text style={styles.mono}>{reviewCode}</Text> — the
                          sign-in screens are unchanged. No SMS is sent to this
                          number while it is set. Anyone with the number and this
                          code can open that account; share it only with
                          reviewers.
                        </Text>
                        <Button
                          label="Share with reviewers"
                          variant="outline"
                          icon="share-2"
                          iconSize={12}
                          padding={8}
                          fontSize={10}
                          gap={5}
                          borderColor={palette.goldSoft}
                          onPress={shareWithReviewers}
                          style={styles.shareBtn}
                        />
                      </View>
                    ) : null}

                    {reviewPhone ? (
                      <Pressable
                        onPress={() => {
                          setReviewPhone('');
                          setReviewCode('');
                          touch();
                        }}
                        accessibilityRole="button"
                        style={styles.turnOff}
                      >
                        <Text style={styles.turnOffText}>
                          Turn off review sign-in
                        </Text>
                      </Pressable>
                    ) : null}
                  </Card>

                  {/*
                    Test numbers — the web card's list: the office's own test
                    logins, each with its own fixed code, sent no SMS. Up to
                    ten; a blank row is dropped on save.
                  */}
                  <Text style={[styles.section, styles.sectionGap]}>
                    TEST NUMBERS
                  </Text>
                  <Card padding={13}>
                    <Text style={styles.rowDetail}>
                      More customer or driver numbers that sign in with their own
                      fixed code and get no SMS — for the office’s own testing.
                    </Text>

                    {testNumbers.length === 0 ? (
                      <Text style={[styles.hint, styles.labelGap]}>
                        No test numbers.
                      </Text>
                    ) : null}

                    {testNumbers.map((row, index) => {
                      const rowProblem = testNumberProblem(
                        testNumbers,
                        index,
                        reviewPhone,
                      );
                      const signsIn =
                        !rowProblem &&
                        Boolean(nationalMobile(row.phone)) &&
                        isReviewCode(row.code);
                      return (
                        <View key={index} style={styles.testRow}>
                          <View style={styles.testHead}>
                            <Text style={styles.label}>
                              Test number {index + 1}
                            </Text>
                            <Pressable
                              onPress={() => removeTestNumber(index)}
                              hitSlop={s(6)}
                              accessibilityRole="button"
                              accessibilityLabel={`Remove test number ${index + 1}`}
                            >
                              <Text style={styles.turnOffText}>Remove</Text>
                            </Pressable>
                          </View>
                          <View style={styles.prefixWrap}>
                            <Text style={styles.prefix}>+91</Text>
                            <TextInput
                              value={row.phone}
                              onChangeText={text =>
                                setRow(index, {
                                  phone: text.replace(/\D/g, '').slice(0, 10),
                                })
                              }
                              keyboardType="number-pad"
                              maxLength={10}
                              placeholder="98765 43211"
                              placeholderTextColor={palette.slate400}
                              style={styles.prefixInput}
                              accessibilityLabel={`Test number ${index + 1}`}
                            />
                          </View>
                          <View style={[styles.codeRow, styles.testCode]}>
                            <TextInput
                              value={row.code}
                              onChangeText={text =>
                                setRow(index, {
                                  code: text.replace(/\D/g, '').slice(0, 6),
                                })
                              }
                              keyboardType="number-pad"
                              maxLength={6}
                              placeholder="6 digits"
                              placeholderTextColor={palette.slate400}
                              style={styles.codeInput}
                              accessibilityLabel={`Code for test number ${index + 1}`}
                            />
                            <Button
                              label="Generate"
                              variant="outline"
                              icon="refresh-cw"
                              iconSize={12}
                              padding={9}
                              paddingHorizontal={12}
                              fontSize={10}
                              gap={5}
                              borderColor={palette.gray200}
                              onPress={() =>
                                setRow(index, { code: randomReviewCode() })
                              }
                              style={styles.generate}
                            />
                          </View>
                          {rowProblem ? (
                            <Text style={[styles.hint, styles.hintWarn]}>
                              {rowProblem}
                            </Text>
                          ) : signsIn ? (
                            <Text style={styles.hint}>
                              {displayMobile(nationalMobile(row.phone))} signs in
                              with <Text style={styles.mono}>{row.code}</Text>.
                            </Text>
                          ) : null}
                          {signsIn && guessableCode(row.code) ? (
                            <Text style={[styles.hint, styles.hintWarn]}>
                              {SIMPLE_CODE_NOTE}
                            </Text>
                          ) : null}
                        </View>
                      );
                    })}

                    <Button
                      label="Add test number"
                      variant="outline"
                      icon="plus"
                      iconSize={12}
                      padding={9}
                      fontSize={10}
                      gap={5}
                      borderColor={palette.gray200}
                      disabled={testNumbers.length >= MAX_TEST_NUMBERS}
                      onPress={addTestNumber}
                      style={styles.addTest}
                    />
                    {testNumbers.length >= MAX_TEST_NUMBERS ? (
                      <Text style={styles.hint}>
                        Up to {MAX_TEST_NUMBERS} test numbers.
                      </Text>
                    ) : null}
                  </Card>
                </>
              ) : null}

              {/* The web section's session rules, saved with the rest. */}
              <Text style={[styles.section, styles.sectionGap]}>SESSIONS</Text>
              <Card padding={13}>
                <Select
                  label="Session Timeout"
                  options={timeoutOptions}
                  value={sessionTimeout}
                  onChange={value => {
                    setSessionTimeout(value);
                    touch();
                  }}
                  marginBottom={12}
                />
                <Text style={styles.label}>IP Allowlist (optional)</Text>
                <TextInput
                  value={ipAllowlist}
                  onChangeText={text => {
                    setIpAllowlist(text);
                    touch();
                  }}
                  placeholder="e.g. 103.21.44.0/24"
                  placeholderTextColor={palette.slate400}
                  autoCapitalize="none"
                  autoCorrect={false}
                  style={styles.plainInput}
                  accessibilityLabel="IP allowlist"
                />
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
            label={saving ? 'Saving…' : 'Save changes'}
            variant="gold"
            icon="check"
            padding={12}
            fontSize={13}
            loading={saving}
            disabled={saving || !dirty || !ready}
            onPress={save}
          />
        </Footer>
      </KeyboardAvoidingView>

      <Toast message={toast} onHide={hideToast} />
    </Screen>
  );
};

const styles = StyleSheet.create({
  flex: { flex: 1 },

  section: {
    ...font(9, '800', { color: palette.red, letterSpacing: 1 }),
    marginBottom: s(8),
  },
  sectionGap: { marginTop: s(14) },

  toggleRow: { flexDirection: 'row', alignItems: 'center' },
  toggleBody: { flex: 1, minWidth: 0, marginRight: s(10) },
  rowTitle: font(12, '800', { color: palette.navy }),
  rowDetail: {
    ...font(9, '500', { color: palette.slate500, lineHeight: 1.4 }),
    marginTop: s(2),
  },
  note: {
    marginTop: s(10),
    paddingVertical: s(8),
    paddingHorizontal: s(10),
    borderRadius: radius.md,
  },
  noteText: font(9, '700', { lineHeight: 1.45 }),

  option: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    padding: s(10),
    borderRadius: radius.lg,
    borderWidth: s(1.5),
    borderColor: palette.gray200,
    backgroundColor: palette.white,
  },
  optionGap: { marginTop: s(8) },
  optionOn: { borderColor: palette.gold, backgroundColor: palette.goldTint },
  radio: {
    width: s(16),
    height: s(16),
    borderRadius: radius.full,
    borderWidth: s(1.5),
    borderColor: palette.slate300,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: s(1),
    marginRight: s(9),
  },
  radioOn: { borderColor: palette.gold },
  radioDot: {
    width: s(8),
    height: s(8),
    borderRadius: radius.full,
    backgroundColor: palette.gold,
  },
  optionBody: { flex: 1, minWidth: 0 },
  optionHead: { flexDirection: 'row', alignItems: 'center' },
  optionTitle: {
    ...font(11, '800', { color: palette.navy }),
    marginLeft: s(5),
  },

  phoneBlock: { marginTop: s(12) },
  label: {
    ...font(10, '700', { color: palette.navy }),
    marginBottom: s(5),
  },
  labelGap: { marginTop: s(12) },
  prefixWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: palette.white,
    borderWidth: s(1.5),
    borderColor: palette.gray200,
    borderRadius: radius.md,
    overflow: 'hidden',
  },
  prefix: {
    ...font(11, '800', { color: palette.navy }),
    paddingVertical: s(9),
    paddingHorizontal: s(10),
    backgroundColor: palette.surfaceAlt,
    borderRightWidth: StyleSheet.hairlineWidth,
    borderRightColor: palette.gray200,
  },
  prefixInput: {
    flex: 1,
    paddingVertical: s(9),
    paddingHorizontal: s(11),
    ...font(12, '700', { color: palette.navy }),
  },
  hint: {
    ...font(9, '600', { color: palette.slate500, lineHeight: 1.4 }),
    marginTop: s(6),
  },
  hintWarn: { color: '#b45309' },

  chip: {
    paddingVertical: s(3),
    paddingHorizontal: s(8),
    borderRadius: radius.pill,
    backgroundColor: palette.gray200,
  },
  chipOn: { backgroundColor: palette.greenTint },
  chipText: font(8, '800', { color: palette.slate500 }),
  chipTextOn: font(8, '800', { color: '#166534' }),

  codeRow: { flexDirection: 'row', alignItems: 'center' },
  codeInput: {
    flex: 1,
    paddingVertical: s(9),
    paddingHorizontal: s(11),
    borderWidth: s(1.5),
    borderColor: palette.gray200,
    borderRadius: radius.md,
    ...font(14, '800', { color: palette.navy, letterSpacing: 4 }),
  },
  generate: { marginLeft: s(8) },

  // One test number: its heading and Remove, the phone, then code + Generate.
  testRow: {
    marginTop: s(12),
    paddingTop: s(10),
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: palette.border,
  },
  testHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  testCode: { marginTop: s(8) },
  addTest: { marginTop: s(12), alignSelf: 'flex-start' },
  plainInput: {
    paddingVertical: s(9),
    paddingHorizontal: s(11),
    borderWidth: s(1.5),
    borderColor: palette.gray200,
    borderRadius: radius.md,
    ...font(12, '700', { color: palette.navy }),
  },

  reviewOn: {
    marginTop: s(12),
    padding: s(10),
    borderRadius: radius.md,
    backgroundColor: palette.goldTint,
  },
  reviewOnText: font(9, '600', { color: palette.goldText, lineHeight: 1.45 }),
  mono: font(10, '800', { color: palette.navy, letterSpacing: 2 }),
  shareBtn: { marginTop: s(8), alignSelf: 'flex-start' },
  turnOff: { marginTop: s(10), alignSelf: 'flex-start' },
  turnOffText: {
    ...font(9, '800', { color: palette.red }),
    textDecorationLine: 'underline',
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
});
