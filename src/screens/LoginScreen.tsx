import React, { useCallback, useEffect, useState } from 'react';
import {
  BackHandler,
  Image,
  KeyboardAvoidingView,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
// The New-Architecture-safe wrapper — see Gradient.tsx for why not the raw lib.
import { Gradient as LinearGradient } from '@components/common/Gradient';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';

import {
  Button,
  FORM_KEYBOARD_BEHAVIOR,
  Icon,
  OtpInput,
  Screen,
} from '@components/index';
import { useAppDispatch } from '@store/index';
import { login, verifyTwoStep } from '@store/slices/auth.slice';
import { authService } from '@services/auth.service';
import type { TwoStepChallenge } from '@services/auth.service';
import type { AuthStackParamList, RootStackParamList } from '@navigation/types';
import { takeResumeRoute, type ResumeRoute } from '@navigation/navigationRef';
import { useTopInset } from '@hooks/useTopInset';
import { SafeAreaView } from 'react-native-safe-area-context';
import { alpha, gradients, palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { radius } from '@theme/radius';
import { shadows } from '@theme/shadows';
import { s } from '@theme/metrics';

/** Six empty boxes — the second step before anything is typed. */
const EMPTY_CODE = ['', '', '', '', '', ''];

/**
 * The one refusal the second step cannot recover from on its own.
 *
 * A wrong code, an expired code and too many attempts are all answered here,
 * by typing again or asking for a new code. "This sign-in has expired — enter
 * your email and password again." means the challenge itself is gone, so no
 * code can succeed and the only way on is the password. The server sends only
 * the sentence, so it is recognised by its wording; should that ever change,
 * the message still shows — on the code step rather than the password one.
 */
const SIGN_IN_EXPIRED = /email and password again/i;

/**
 * The stack to land on after signing in.
 *
 * The dashboard, as always — unless the server ended the last session
 * mid-use, when the screen the operator was on goes on top of it (a tab is
 * opened on that tab instead). The web panel does the same with
 * `/login?next=<page>`, so the work they were doing is where they left it.
 */
export function landingState(resume: ResumeRoute | null) {
  if (resume?.tab) {
    return {
      index: 0,
      routes: [
        { name: 'Tabs', params: { screen: resume.tab, params: resume.params } },
      ],
    };
  }
  if (resume) {
    return {
      index: 1,
      routes: [{ name: 'Tabs' }, { name: resume.name, params: resume.params }],
    };
  }
  return { index: 0, routes: [{ name: 'Tabs' }] };
}

/**
 * Screen 2 — Admin Login.
 *
 * Email + password sign-in — the same credentials as the web panel. On success
 * the auth slice flips `isAuthenticated` and the screen steps onto the app by
 * hand (see `enterApp`). (The OTP / PIN endpoints are untouched on the server;
 * this is only a change of front door.)
 *
 * With two-step sign-in on, a right password answers a challenge instead of a
 * session, and the same card turns into the second step: the six-digit code
 * the server has just sent — by email, by SMS to the admin, or by SMS to the
 * office security phone, whose holder passes it on. No new route — "Use a
 * different account" is the way back, with the email still typed in.
 */
export const LoginScreen: React.FC = () => {
  const topInset = useTopInset();
  const dispatch = useAppDispatch();
  const navigation =
    useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  /*
   * Why they are here, when it was not their choice — the server ended the
   * session mid-use (`returnToSignIn`). Shown until they try to sign in, so a
   * refusal underneath is never read alongside a stale reason.
   */
  const route = useRoute<RouteProp<AuthStackParamList, 'Login'>>();
  const [notice, setNotice] = useState<string | null>(
    route.params?.notice ?? null,
  );
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  /* Reveal the typed password — the eye toggle on the right of the field. */
  const [showPassword, setShowPassword] = useState(false);

  const canSubmit = email.trim().length > 3 && password.length >= 4;

  /*
   * The second step, once the password has answered one. `null` is the email +
   * password form; a challenge swaps the card for the code boxes.
   */
  const [challenge, setChallenge] = useState<TwoStepChallenge | null>(null);
  const [code, setCode] = useState<string[]>(EMPTY_CODE);
  const [codeFailure, setCodeFailure] = useState<string | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [resending, setResending] = useState(false);
  /* Seconds until "Resend code" is offered — seeded from `resendIn`. */
  const [seconds, setSeconds] = useState(0);
  /* Bumped to put the cursor back in the first box once they are emptied. */
  const [focusSignal, setFocusSignal] = useState(0);

  useEffect(() => {
    if (seconds <= 0) {
      return;
    }
    const timer = setTimeout(() => setSeconds(current => current - 1), 1000);
    return () => clearTimeout(timer);
  }, [seconds]);

  /**
   * Move to the app.
   *
   * The root stack does not watch `isAuthenticated` — it is a plain stack
   * fixed on `Auth`, and nothing anywhere reads that flag to navigate — so
   * a successful sign-in has to leave the auth flow by hand, the same way
   * the OTP screen and Splash already do. `reset`, like Splash on resume,
   * so the login stack is not left behind the dashboard for the back
   * gesture to reach.
   *
   * Without this the sign-in *worked* — a 201, the token stored, push
   * registered — and the screen simply sat there, so it read as "unable to
   * log in" when the only thing missing was the step onto the dashboard.
   *
   * Shared by both doors: a one-step password sign-in, and the emailed code.
   */
  const enterApp = useCallback(() => {
    /*
     * The route names are checked where they were recorded (the live stack);
     * here they are replayed as React Navigation's own reset shape.
     */
    navigation.reset(
      landingState(takeResumeRoute()) as Parameters<typeof navigation.reset>[0],
    );
  }, [navigation]);

  const signIn = useCallback(async () => {
    if (busy || !canSubmit) {
      return;
    }
    setBusy(true);
    setFailure(null);
    setNotice(null);
    try {
      const result = await dispatch(
        login({ email: email.trim(), password }),
      ).unwrap();
      if ('twoFactorRequired' in result) {
        /* Right password, but two-step is on: a code is on its way (email or SMS). */
        setChallenge(result);
        setSeconds(result.resendIn);
        setCode(EMPTY_CODE);
        setCodeFailure(null);
        setBusy(false);
        return;
      }
      enterApp();
    } catch (error) {
      setFailure(
        (error as Error)?.message ||
          'Could not sign in. Check your connection and try again.',
      );
      setBusy(false);
    }
  }, [busy, canSubmit, dispatch, email, enterApp, password]);

  /**
   * Back to email + password, with the email kept.
   *
   * The password is cleared: this is "a different account", or a sign-in that
   * has to start over, and either way the old one should not sit in the field.
   */
  const backToPassword = useCallback(() => {
    setChallenge(null);
    setPassword('');
    setCode(EMPTY_CODE);
    setCodeFailure(null);
    setSeconds(0);
    setVerifying(false);
    setFailure(null);
  }, []);

  /*
   * Android's back button steps back to the password rather than leaving the
   * app — the second step is the same route, so without this there is nothing
   * for back to return to.
   */
  useEffect(() => {
    if (!challenge) {
      return;
    }
    const subscription = BackHandler.addEventListener(
      'hardwareBackPress',
      () => {
        backToPassword();
        return true;
      },
    );
    return () => subscription.remove();
  }, [backToPassword, challenge]);

  /**
   * Checks the emailed code, and only signs in if the API agrees.
   *
   * A refusal empties the boxes and puts the cursor back in the first one, with
   * the server's own sentence underneath — it already says which it was: not
   * correct, expired, or too many attempts.
   */
  const verify = useCallback(
    async (entered: string) => {
      if (!challenge || verifying || entered.length !== EMPTY_CODE.length) {
        return;
      }
      setVerifying(true);
      setCodeFailure(null);
      try {
        await dispatch(
          verifyTwoStep({ challengeId: challenge.challengeId, code: entered }),
        ).unwrap();
        enterApp();
      } catch (error) {
        const message =
          (error as Error)?.message ||
          'That code was not accepted. Check it and try again.';
        if (SIGN_IN_EXPIRED.test(message)) {
          backToPassword();
          setFailure(message);
          return;
        }
        setCodeFailure(message);
        setCode(EMPTY_CODE);
        setFocusSignal(current => current + 1);
        setVerifying(false);
      }
    },
    [backToPassword, challenge, dispatch, enterApp, verifying],
  );

  /* Submits on the sixth digit — there is nothing left to type. */
  const changeCode = useCallback(
    (next: string[]) => {
      setCode(next);
      if (next.every(digit => digit !== '')) {
        verify(next.join(''));
      }
    },
    [verify],
  );

  const complete = code.every(digit => digit !== '');
  const waiting = seconds > 0 || resending;

  /**
   * Sends a fresh code, the same way as the first — email, the admin's own
   * phone, or the office security phone.
   *
   * The answer is a new challenge, and the new code belongs to it — so it
   * replaces the one held here, and every verify from then on names it. The
   * countdown restarts only once the request succeeds, so a failed resend can
   * be retried straight away.
   */
  const resendCode = useCallback(async () => {
    if (!challenge || waiting || verifying) {
      return;
    }
    setResending(true);
    setCodeFailure(null);
    try {
      const next = await authService.resendTwoStep(challenge.challengeId);
      setChallenge(next);
      setSeconds(next.resendIn);
      setCode(EMPTY_CODE);
      setFocusSignal(current => current + 1);
    } catch (error) {
      const message =
        (error as Error)?.message ||
        'Could not send a new code. Check your connection and try again.';
      if (SIGN_IN_EXPIRED.test(message)) {
        backToPassword();
        setFailure(message);
        return;
      }
      setCodeFailure(message);
    } finally {
      setResending(false);
    }
  }, [backToPassword, challenge, verifying, waiting]);

  /* The server says 300 seconds; the sentence says it in minutes. */
  const minutes = challenge
    ? Math.max(1, Math.round((challenge.expiresIn || 300) / 60))
    : 0;

  /* The code went to the office security phone, not to this admin. */
  const onSecurityPhone = challenge?.sentTo === 'security-phone';

  /*
   * The code itself, when the API handed it back — only one running on a
   * developer's machine does (and then sends no SMS); the live API never
   * does. Taken only as six digits, as the web panel takes it: anything else
   * is not a code to show or to send.
   */
  const localCode =
    __DEV__ &&
    typeof challenge?.devCode === 'string' &&
    /^\d{6}$/.test(challenge.devCode)
      ? challenge.devCode
      : null;

  return (
    <Screen backgroundColor={palette.navy}>
      <LinearGradient
        colors={gradients.navyAuth as unknown as string[]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={styles.field}
      >
        {/*
          The safe area is applied inside the gradient, not around it.

          Wrapping the gradient would inset the *paint* too, leaving a band of
          plain navy above the notch and below the home indicator instead of
          the field running edge to edge — which is the one thing this screen's
          background is doing.

          `edges` names only the bottom. The top is handled by `useTopInset`,
          which floors against `StatusBar.currentHeight`: the context reports 0
          on Android when the activity is not edge-to-edge, and on the first
          frame before insets are dispatched, so the heading would jump under
          the status bar for a moment on every cold start.
        */}
        <SafeAreaView edges={['bottom']} style={styles.safe}>
        {/*
          The form scrolls, and rises with the keyboard.

          It was a fixed column: on a small phone, or with the system font
          turned up, the keyboard sat over the password box and Sign In — and
          over Verify on the code step — with nothing to scroll and nothing to
          tap outside to put it away. `flexGrow` keeps the trust badge pinned
          to the bottom (`marginTop: 'auto'`) whenever everything fits.
          Both platforms, as on every form: see `FORM_KEYBOARD_BEHAVIOR`.
        */}
        <KeyboardAvoidingView
          style={styles.safe}
          behavior={FORM_KEYBOARD_BEHAVIOR}
        >
        <ScrollView
          style={styles.safe}
          contentContainerStyle={styles.scroll}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          bounces={false}
        >
        {/* Logo + heading */}
        <View style={[styles.head, { paddingTop: topInset + s(16) }]}>
          <View style={styles.logoCard}>
            <Image
              source={require('@assets/images/admin-logo.png')}
              style={styles.logo}
              resizeMode="contain"
              accessibilityLabel="SMT Simhadri Transport — Admin"
            />
          </View>

          <View style={styles.crownChip}>
            {/* Every admin has full access — nobody signs in as "Owner". */}
            <Icon
              name={challenge ? 'shield-check' : 'shield-user'}
              size={10}
              color={palette.gold}
            />
            <Text style={styles.crownText}>
              {challenge ? 'TWO-STEP SIGN IN' : 'ADMIN SIGN IN'}
            </Text>
          </View>

          {challenge ? (
            /*
              The code is not always on this person's phone. With the office
              security phone switched on, an admin's code goes to that one
              number and whoever holds it passes it on — so "Check your phone"
              would send them to wait for a text that is never coming to them.
            */
            localCode ? (
              <Text style={styles.title}>
                Your sign-in <Text style={styles.titleGold}>code</Text>
              </Text>
            ) : onSecurityPhone ? (
              <Text style={styles.title}>
                Get the code from the{' '}
                <Text style={styles.titleGold}>office phone</Text>
              </Text>
            ) : (
              <Text style={styles.title}>
                Check your{' '}
                <Text style={styles.titleGold}>
                  {challenge.channel === 'sms' ? 'phone' : 'email'}
                </Text>
              </Text>
            )
          ) : (
            <Text style={styles.title}>
              Welcome back, <Text style={styles.titleGold}>Admin</Text>
            </Text>
          )}
        </View>

        {challenge ? (
          /* Second step — the code the server just sent */
          <View style={styles.card}>
            {localCode ? (
              <Text style={styles.lead}>
                This app is running against a local API, so no SMS was sent — the
                code is shown here instead. The live app always texts the office
                phone.
              </Text>
            ) : onSecurityPhone ? (
              <Text style={styles.lead}>
                We sent a 6-digit code by SMS to the office security phone{' '}
                <Text style={styles.leadStrong}>{challenge.destination}</Text>.
                Get it from whoever has that phone — it expires in {minutes}{' '}
                {minutes === 1 ? 'minute' : 'minutes'}.
              </Text>
            ) : (
              <Text style={styles.lead}>
                We sent a 6-digit code{challenge.channel === 'sms' ? ' by SMS' : ''} to{' '}
                <Text style={styles.leadStrong}>{challenge.destination}</Text>. It
                expires in {minutes} {minutes === 1 ? 'minute' : 'minutes'}.
              </Text>
            )}

            {/*
              A local test code — shown in its own box with one tap to use it,
              as on the web panel. Whatever the build, a code here means "local".
            */}
            {localCode ? (
              <View style={styles.localBox}>
                <View style={styles.localBody}>
                  <Text style={styles.localLabel}>LOCAL TEST CODE</Text>
                  <Text style={styles.localCode}>{localCode}</Text>
                </View>
                <Pressable
                  onPress={() => changeCode(localCode.split(''))}
                  disabled={verifying}
                  accessibilityRole="button"
                  accessibilityLabel={`Use this code, ${localCode}`}
                  style={({ pressed }) => [
                    styles.localUse,
                    (pressed || verifying) && styles.localUseDim,
                  ]}
                >
                  <Text style={styles.localUseText}>Use this code</Text>
                </Pressable>
              </View>
            ) : null}

            <OtpInput
              value={code}
              onChange={changeCode}
              autoFocus
              focusSignal={focusSignal}
              editable={!verifying}
            />

            {codeFailure ? (
              <View style={styles.failure} accessibilityLiveRegion="polite">
                <Icon name="alert-circle" size={12} color={palette.red} />
                <Text style={styles.failureText}>{codeFailure}</Text>
              </View>
            ) : (
              <View style={styles.failureSpacer} />
            )}

            <Button
              label={verifying ? 'Verifying…' : 'Verify & Sign In'}
              variant="gold"
              icon="check"
              loading={verifying}
              disabled={!complete || verifying}
              onPress={() => verify(code.join(''))}
            />

            {/*
              `Text` links, like the OTP screen's resend line. The waiting
              state is the same link in a muted tone rather than a different
              shape, so the row keeps its layout while the countdown runs.
              Neither acts while a code is being checked.
            */}
            <View style={styles.stepLinks}>
              <Text
                style={
                  waiting || verifying ? styles.linkWaiting : styles.linkActive
                }
                onPress={waiting || verifying ? undefined : resendCode}
                suppressHighlighting={waiting || verifying}
                accessibilityRole="button"
                accessibilityLabel="Resend code"
                accessibilityState={{
                  disabled: waiting || verifying,
                  busy: resending,
                }}
              >
                {resending
                  ? 'Sending…'
                  : seconds > 0
                    ? `Resend code in ${seconds}s`
                    : 'Resend code'}
              </Text>
              <Text
                style={verifying ? styles.linkWaiting : styles.linkNavy}
                onPress={verifying ? undefined : backToPassword}
                suppressHighlighting={verifying}
                accessibilityRole="button"
                accessibilityState={{ disabled: verifying }}
              >
                Use a different account
              </Text>
            </View>
          </View>
        ) : (
          /* Login card */
          <View style={styles.card}>
            {notice ? (
              <View
                style={styles.notice}
                accessibilityRole="alert"
                accessibilityLiveRegion="polite"
              >
                <Icon name="clock" size={13} color={palette.goldText} />
                <Text style={styles.noticeText}>{notice}</Text>
              </View>
            ) : null}
            <Text style={styles.label}>EMAIL</Text>
            <View style={styles.inputRow}>
              <View style={styles.fieldIcon}>
                <Icon name="mail" size={14} color={palette.navy} />
              </View>
              <TextInput
                value={email}
                onChangeText={setEmail}
                placeholder="you@simhadritransport.in"
                placeholderTextColor={palette.slate400}
                keyboardType="email-address"
                autoCapitalize="none"
                autoCorrect={false}
                textContentType="emailAddress"
                style={styles.input}
                accessibilityLabel="Email address"
              />
            </View>

            <Text style={styles.label}>PASSWORD</Text>
            <View style={styles.inputRow}>
              <View style={styles.fieldIcon}>
                <Icon name="lock" size={14} color={palette.navy} />
              </View>
              <TextInput
                value={password}
                onChangeText={setPassword}
                placeholder="Your password"
                placeholderTextColor={palette.slate400}
                secureTextEntry={!showPassword}
                autoCapitalize="none"
                autoCorrect={false}
                textContentType="password"
                onSubmitEditing={signIn}
                returnKeyType="go"
                style={styles.input}
                accessibilityLabel="Password"
              />
              {/*
               * Show / hide the password. Sits inside the field row, right of
               * the input, so it reads as part of the box. The icon shows the
               * action's result — an eye to reveal, eye-off to hide again.
               */}
              <Pressable
                onPress={() => setShowPassword(v => !v)}
                style={styles.eyeBtn}
                hitSlop={s(8)}
                accessibilityRole="button"
                accessibilityLabel={showPassword ? 'Hide password' : 'Show password'}
              >
                <Icon
                  name={showPassword ? 'eye-off' : 'eye'}
                  size={16}
                  color={palette.slate400}
                />
              </Pressable>
            </View>

            {failure ? (
              <View style={styles.failure} accessibilityLiveRegion="polite">
                <Icon name="alert-circle" size={12} color={palette.red} />
                <Text style={styles.failureText}>{failure}</Text>
              </View>
            ) : (
              <View style={styles.failureSpacer} />
            )}

            <Button
              label={busy ? 'Signing in…' : 'Sign In'}
              variant="gold"
              icon="arrow-right"
              loading={busy}
              disabled={busy || !canSubmit}
              onPress={signIn}
            />
          </View>
        )}

        {/* Trust badge */}
        <View style={styles.trustWrap}>
          <LinearGradient
            colors={gradients.goldSoftTile as unknown as string[]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={styles.trust}
          >
            <View style={styles.trustIcon}>
              <Icon name="shield-check" size={16} color={palette.navy} />
            </View>
            <View>
              <Text style={styles.trustTitle}>Encrypted sign-in</Text>
              <Text style={styles.trustMeta}>Admin access only</Text>
            </View>
          </LinearGradient>
        </View>
        </ScrollView>
        </KeyboardAvoidingView>
        </SafeAreaView>
      </LinearGradient>
    </Screen>
  );
};

const styles = StyleSheet.create({
  field: { flex: 1 },
  /* Fills the gradient; the inset comes from `SafeAreaView`'s own padding. */
  safe: { flex: 1 },
  /* At least the screen's height, so the trust badge still sits at the foot. */
  scroll: { flexGrow: 1 },
  /* Sits where the PIN field was, saying what happens next instead. */
  hint: {
    ...font(9, '600', { color: palette.slate500 }),
    marginBottom: s(12),
  },
  failure: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: s(10) },
  // The Icon takes no style, so the spacing after it sits on the text.
  failureText: {
    ...font(9, '700', { lineHeight: 1.3, color: palette.red }),
    flex: 1,
    marginLeft: s(6) },
  // paddingTop is applied inline from useTopInset — the navy field runs
  // under the translucent status bar, so the logo needs the inset plus a
  // little breathing room above it.
  head: { paddingHorizontal: s(24), alignItems: 'center' },
  // The size the sign-in logo has always had; the admin lockup is contained
  // within it rather than given a bigger box.
  logoCard: {
    backgroundColor: palette.white,
    borderRadius: radius.xl,
    paddingVertical: s(8),
    paddingHorizontal: s(14),
    borderWidth: s(3),
    borderColor: alpha.gold25,
    ...shadows.loginLogo,
  },
  logo: { height: s(34), width: s(90) },
  crownChip: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: s(10),
    paddingVertical: s(3),
    paddingHorizontal: s(9),
    backgroundColor: alpha.gold20,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: alpha.gold40,
    borderRadius: s(14),
  },
  crownText: {
    ...font(8, '800', { color: palette.gold, letterSpacing: 1.5 }),
    marginLeft: s(4),
  },
  /* Centred line by line: "Get the code from the office phone" can wrap. */
  title: {
    ...font(17, '800', { color: palette.white, letterSpacing: -0.4 }),
    marginTop: s(6),
    textAlign: 'center',
  },
  titleGold: font(17, '800', { color: palette.gold }),

  /* Second step */
  lead: {
    ...font(10, '600', { lineHeight: 1.45, color: palette.slate500 }),
    textAlign: 'center',
    marginBottom: s(12),
  },
  leadStrong: font(10, '800', { color: palette.navy }),
  /* The local test code's box — the web panel's amber card. */
  localBox: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: s(12),
    paddingVertical: s(10),
    paddingHorizontal: s(12),
    backgroundColor: palette.goldTint,
    borderWidth: 1,
    borderColor: palette.goldSoft,
    borderRadius: radius.lg,
  },
  localBody: { flex: 1, minWidth: 0 },
  localLabel: font(8, '800', { color: palette.slate500, letterSpacing: 0.8 }),
  localCode: {
    ...font(20, '800', { color: palette.navy, letterSpacing: 5 }),
    marginTop: s(2),
  },
  localUse: {
    marginLeft: s(10),
    paddingVertical: s(8),
    paddingHorizontal: s(12),
    borderRadius: radius.md,
    backgroundColor: palette.gold,
  },
  localUseDim: { opacity: 0.6 },
  localUseText: font(10.5, '800', { color: palette.navy }),
  stepLinks: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: s(12),
  },
  linkActive: font(10, '800', { color: palette.red }),
  linkWaiting: font(10, '800', { color: palette.slate400 }),
  linkNavy: font(10, '800', { color: palette.navy }),

  card: {
    marginTop: s(16),
    marginHorizontal: s(16),
    backgroundColor: palette.white,
    borderRadius: radius.xxxl,
    padding: s(16),
    ...shadows.authPane,
  },
  label: {
    ...font(9, '800', { color: palette.slate500, letterSpacing: 0.5 }),
    textTransform: 'uppercase',
    marginBottom: s(4),
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: palette.surfaceAlt,
    borderWidth: s(1.5),
    borderColor: palette.navyTint,
    borderRadius: radius.lg,
    overflow: 'hidden',
    marginBottom: s(10),
  },
  prefix: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: s(10),
    paddingHorizontal: s(11),
    backgroundColor: palette.navyTint,
  },
  prefixText: { ...font(11, '800', { color: palette.navy }), marginLeft: s(4) },
  /* The glyph tile on the left of each field — same navy chip as the +91 prefix. */
  fieldIcon: {
    paddingVertical: s(10),
    paddingHorizontal: s(11),
    backgroundColor: palette.navyTint,
    alignItems: 'center',
    justifyContent: 'center',
  },
  /* "Your session ended — sign in again": the local test code's amber box. */
  notice: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: s(12),
    paddingVertical: s(8),
    paddingHorizontal: s(10),
    backgroundColor: palette.goldTint,
    borderWidth: 1,
    borderColor: palette.goldSoft,
    borderRadius: radius.lg,
  },
  noticeText: {
    ...font(10, '700', { lineHeight: 1.35, color: palette.goldText }),
    flex: 1,
    marginLeft: s(7),
  },
  /* Holds the button in place whether or not the error line is showing. */
  failureSpacer: { marginBottom: s(4) },
  input: {
    flex: 1,
    paddingVertical: s(10),
    paddingHorizontal: s(12),
    ...font(12, '700', { color: palette.navy }),
  },
  /* The show/hide eye, tucked against the right edge of the password field. */
  eyeBtn: {
    paddingVertical: s(10),
    paddingHorizontal: s(12),
    alignItems: 'center',
    justifyContent: 'center',
  },
  pinRow: { paddingHorizontal: s(11), marginBottom: s(14) },
  pinInput: {
    flex: 1,
    paddingVertical: s(10),
    paddingHorizontal: s(12),
    ...font(14, '800', { color: palette.navy, letterSpacing: 8 }),
  },
  resetWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: s(10),
  },
  reset: font(10, '800', { color: palette.red }),
  resetDivider: {
    ...font(10, '800', { color: palette.slate400 }),
    marginHorizontal: s(8),
  },

  /*
   * `marginBottom` is breathing room, not clearance. The home indicator and
   * Android's gesture bar are handled by the safe area above, so this no longer
   * has to double as both — it was 16 against a 34pt indicator, which put the
   * card under it.
   */
  trustWrap: { marginTop: 'auto', marginHorizontal: s(16), marginBottom: s(10) },
  trust: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.goldSoft,
    borderRadius: radius.card,
    paddingVertical: s(10),
    paddingHorizontal: s(12),
  },
  trustIcon: {
    width: s(30),
    height: s(30),
    marginRight: s(9),
    backgroundColor: palette.gold,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  trustTitle: font(10, '800', { color: palette.goldText }),
  trustMeta: { ...font(8, '400', { color: palette.goldText }), opacity: 0.8 },
});
