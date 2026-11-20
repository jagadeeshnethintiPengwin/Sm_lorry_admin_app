import React, { useCallback, useState } from 'react';
import { KeyboardAvoidingView, StyleSheet, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';

import {
  AppHeader,
  Button,
  Card,
  ConfirmDialog,
  Content,
  Footer,
  FORM_KEYBOARD_BEHAVIOR,
  HeroCard,
  Icon,
  Screen,
} from '@components/index';
import { useApi } from '@hooks/useApi';
import { useAppSelector } from '@store/index';
import { authService } from '@services/auth.service';
import { staffService } from '@services/staff.service';
import { alpha, palette } from '@theme/colors';
import { font, typography } from '@theme/fonts';
import { radius } from '@theme/radius';
import { s } from '@theme/metrics';

import { passwordProblem } from './staff/helpers';
import { PasswordField, PasswordRules } from './staff/ui';

/**
 * Change password — the signed-in admin's own.
 *
 *   navy hero (what the password is for) · CURRENT PASSWORD ·
 *   NEW PASSWORD + confirm, with the live rule checklist · gold footer
 *
 * `POST /staff/me/password`, proved by the current password rather than a
 * code. It is the same password the web panel takes, so it changes there too.
 * Other sessions are left signed in — this is the person who knows the new
 * one; ending sessions is what a reset by another admin is for.
 */
type FieldErrors = Partial<Record<'current' | 'next' | 'confirm', string>>;

export const ChangePasswordScreen: React.FC = () => {
  const navigation = useNavigation();

  /*
   * The email, for the "not your email name" rule — from redux when this
   * session signed in here, from the server otherwise (redux is empty after
   * a relaunch; see Notifications).
   */
  const cached = useAppSelector(state => state.auth.profile);
  const account = useApi(() => authService.getProfile(), []);
  const email = account.data?.email ?? cached?.email ?? null;

  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [errors, setErrors] = useState<FieldErrors>({});
  const [busy, setBusy] = useState(false);
  /* The server's own sentence — "Your current password is not correct". */
  const [failure, setFailure] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const clear = useCallback((field: keyof FieldErrors) => {
    setFailure(null);
    setErrors(existing =>
      existing[field] ? { ...existing, [field]: undefined } : existing,
    );
  }, []);
  const changeCurrent = useCallback(
    (value: string) => {
      setCurrent(value);
      clear('current');
    },
    [clear],
  );
  const changeNext = useCallback(
    (value: string) => {
      setNext(value);
      clear('next');
    },
    [clear],
  );
  const changeConfirm = useCallback(
    (value: string) => {
      setConfirm(value);
      clear('confirm');
    },
    [clear],
  );

  const submit = useCallback(async () => {
    if (busy) {
      return;
    }
    const found: FieldErrors = {
      current: current ? undefined : 'Enter your current password',
      next:
        passwordProblem(next, email) ||
        (next === current
          ? 'Choose a new password, not the one you have now'
          : undefined),
      confirm:
        confirm === next ? undefined : 'The two new passwords do not match',
    };
    setErrors(found);
    if (Object.values(found).some(Boolean)) {
      return;
    }

    setBusy(true);
    setFailure(null);
    try {
      await staffService.changeOwnPassword(current, next);
      setDone(true);
    } catch (error) {
      setFailure(
        (error as Error)?.message ||
          'Could not change your password. Try again.',
      );
    } finally {
      setBusy(false);
    }
  }, [busy, confirm, current, email, next]);

  const finish = useCallback(() => {
    setDone(false);
    navigation.goBack();
  }, [navigation]);

  return (
    <Screen backgroundColor={palette.white}>
      <AppHeader
        title="Change password"
        subtitle={email ?? 'Your sign-in password'}
        showBack
        onBackPress={busy ? () => undefined : navigation.goBack}
      />

      <KeyboardAvoidingView
        style={styles.flex}
        behavior={FORM_KEYBOARD_BEHAVIOR}
      >
        <Content>
          <HeroCard padding={14}>
            <View style={styles.heroRow}>
              <View style={styles.heroIcon}>
                <Icon name="key-round" size={20} color={palette.gold} />
              </View>
              <View style={styles.heroBody}>
                <Text style={styles.heroEyebrow}>YOUR PASSWORD</Text>
                <Text style={styles.heroTitle}>Choose a new password</Text>
                <Text style={styles.heroText}>
                  The one you use on the web panel and in this app. Signing in
                  still asks for the 6-digit code as well.
                </Text>
              </View>
            </View>
          </HeroCard>

          <Text style={styles.section}>CURRENT PASSWORD</Text>
          <Card padding={12}>
            <PasswordField
              label="Current password"
              required
              value={current}
              onChangeText={changeCurrent}
              placeholder="The one you sign in with now"
              purpose="current"
              error={errors.current}
              defaultVisible
            />
          </Card>

          <Text style={[styles.section, styles.sectionGap]}>NEW PASSWORD</Text>
          <Card padding={12} marginBottom={0}>
            <PasswordField
              label="New password"
              required
              value={next}
              onChangeText={changeNext}
              placeholder="At least 8 characters"
              purpose="new"
              error={errors.next}
              marginBottom={10}
            />
            <PasswordField
              label="Confirm new password"
              required
              value={confirm}
              onChangeText={changeConfirm}
              placeholder="Type it again"
              purpose="new"
              error={errors.confirm}
              onSubmitEditing={submit}
            />
            <PasswordRules password={next} email={email} marginTop={10} />
          </Card>

          {failure ? (
            <View style={styles.failure} accessibilityLiveRegion="polite">
              <Icon name="alert-circle" size={13} color={palette.red} />
              <Text style={styles.failureText}>{failure}</Text>
            </View>
          ) : null}

          <Text style={styles.forgot}>
            Forgotten it? Another admin can set a new one for you from Admins
            &amp; access.
          </Text>
        </Content>

        <Footer>
          <Button
            label={busy ? 'Changing…' : 'Change password'}
            variant="gold"
            icon="check"
            padding={12}
            fontSize={13}
            loading={busy}
            disabled={busy}
            onPress={submit}
          />
        </Footer>
      </KeyboardAvoidingView>

      <ConfirmDialog
        visible={done}
        tone="success"
        icon="shield-check"
        title="Password changed"
        message="Use the new password the next time you sign in — here and on the web panel."
        confirmLabel="Done"
        onConfirm={finish}
        onCancel={finish}
      />
    </Screen>
  );
};

const styles = StyleSheet.create({
  flex: { flex: 1 },

  heroRow: { flexDirection: 'row', alignItems: 'flex-start' },
  heroIcon: {
    width: s(42),
    height: s(42),
    borderRadius: radius.lg,
    backgroundColor: alpha.gold18,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: alpha.gold40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroBody: { flex: 1, minWidth: 0, marginLeft: s(12) },
  heroEyebrow: { ...typography.heroEyebrow, color: palette.gold },
  heroTitle: {
    ...font(14, '800', { color: palette.white, letterSpacing: -0.2 }),
    marginTop: s(2),
  },
  heroText: {
    ...font(9, '500', { color: palette.white, lineHeight: 1.45 }),
    opacity: 0.75,
    marginTop: s(3),
  },

  section: {
    ...font(9, '800', { color: palette.red, letterSpacing: 1 }),
    marginBottom: s(8),
  },
  sectionGap: { marginTop: s(4) },

  failure: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginTop: s(12),
    paddingVertical: s(9),
    paddingHorizontal: s(11),
    backgroundColor: palette.redTint,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.redSoft,
  },
  // The Icon takes no style, so the spacing after it sits on the text.
  failureText: {
    ...font(10, '700', { color: palette.redDark, lineHeight: 1.4 }),
    flex: 1,
    marginLeft: s(7),
  },

  forgot: {
    ...font(9, '600', { color: palette.slate500, lineHeight: 1.4 }),
    textAlign: 'center',
    marginTop: s(14),
    paddingHorizontal: s(12),
  },
});
