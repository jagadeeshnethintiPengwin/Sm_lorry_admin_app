import React, { useCallback, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Share,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useNavigation, useRoute } from '@react-navigation/native';
import type { RouteProp } from '@react-navigation/native';

import {
  AppHeader,
  Button,
  Callout,
  Card,
  ConfirmDialog,
  Content,
  FieldError,
  FieldLabel,
  Footer,
  Icon,
  Input,
  Screen,
} from '@components/index';
import { staffService } from '@services/staff.service';
import type { RootStackParamList } from '@navigation/types';
import { validateMobile } from '@utils/validation';
import { handoverMessage } from '@utils/staffHandover';
import { palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { radius } from '@theme/radius';
import { s } from '@theme/metrics';

import {
  adminPatch,
  firstName,
  generatePassword,
  mobileInput,
  nationalOf,
  newAdminBody,
  passwordProblem,
} from './staff/helpers';
import { PasswordField, PasswordRules } from './staff/ui';

/**
 * Add admin / Edit admin — one form, like Add Customer and Add Driver.
 *
 *   DETAILS (name · email · +91 mobile) · STARTING PASSWORD with Generate,
 *   on create only · gold Add admin / Save changes footer
 *
 * No role: every admin has full access, so there is nothing to choose, and
 * none is sent — the server creates every admin the same way.
 *
 * Opened with a `member` it edits that admin and saves only what changed;
 * without one it creates an account that can sign in the same minute, with a
 * starting password handed over in person. The password is not on the edit
 * form — resetting it signs the admin out everywhere, which is a decision of
 * its own and lives on the roster's sheet with that warning.
 */
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

type FieldErrors = Partial<
  Record<'name' | 'email' | 'mobile' | 'password', string>
>;

/** One dialog for both endings — see `DeleteAccountScreen` on why not two. */
type Outcome =
  | { kind: 'failed'; message: string }
  | {
      kind: 'created';
      name: string;
      email: string | null;
      mobile: string;
      password: string;
    };

export const StaffFormScreen: React.FC = () => {
  const navigation = useNavigation();
  const route = useRoute<RouteProp<RootStackParamList, 'StaffForm'>>();
  const member = route.params?.member ?? null;
  const editing = member !== null;

  const [name, setName] = useState(member?.name ?? '');
  const [email, setEmail] = useState(member?.email ?? '');
  const [mobile, setMobile] = useState(nationalOf(member?.mobile));
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<FieldErrors>({});
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<Outcome | null>(null);

  /* Typing in a field clears its complaint; the others keep theirs. */
  const clear = useCallback(
    (field: keyof FieldErrors) =>
      setErrors(current =>
        current[field] ? { ...current, [field]: undefined } : current,
      ),
    [],
  );
  const changeName = useCallback(
    (next: string) => {
      setName(next);
      clear('name');
    },
    [clear],
  );
  const changeEmail = useCallback(
    (next: string) => {
      setEmail(next);
      clear('email');
    },
    [clear],
  );
  const changeMobile = useCallback(
    (next: string) => {
      setMobile(mobileInput(next));
      clear('mobile');
    },
    [clear],
  );
  const changePassword = useCallback(
    (next: string) => {
      setPassword(next);
      clear('password');
    },
    [clear],
  );
  const generate = useCallback(() => {
    setPassword(generatePassword({ email }));
    clear('password');
  }, [clear, email]);

  /**
   * The same checks the server makes, on the fields they belong to.
   *
   * An email is required for a new admin — it is what they sign in with. An
   * old account being edited may have none on file, and leaving it blank then
   * is allowed; clearing one that exists is not.
   */
  const validate = useCallback((): FieldErrors => {
    const found: FieldErrors = {};
    const trimmedName = name.trim();
    if (trimmedName.length < 2 || trimmedName.length > 120) {
      found.name = 'Enter the full name';
    }
    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      if (!editing || member?.email) {
        found.email = 'Enter the email they will sign in with';
      }
    } else if (!EMAIL.test(trimmedEmail)) {
      found.email = 'Enter a valid email address';
    }
    found.mobile = validateMobile(mobile);
    if (!editing) {
      found.password = passwordProblem(password, trimmedEmail) || undefined;
    }
    return found;
  }, [editing, email, member?.email, mobile, name, password]);

  const save = useCallback(async () => {
    if (busy) {
      return;
    }
    const found = validate();
    setErrors(found);
    if (Object.values(found).some(Boolean)) {
      return;
    }

    setBusy(true);
    try {
      if (member) {
        /* Only what changed; a "Save" with nothing changed just closes. */
        const patch = adminPatch(member, { name, email, mobile });
        if (Object.keys(patch).length > 0) {
          await staffService.update(member.id, patch);
        }
        navigation.goBack();
        return;
      }

      const created = await staffService.create(
        newAdminBody({ name, email, mobile, password }),
      );
      setOutcome({
        kind: 'created',
        name: created.name,
        email: created.email,
        mobile: created.mobile,
        password,
      });
    } catch (error) {
      setOutcome({
        kind: 'failed',
        message:
          (error as Error)?.message ||
          (editing
            ? 'Could not save the changes. Try again.'
            : 'Could not add the admin. Try again.'),
      });
    } finally {
      setBusy(false);
    }
  }, [
    busy,
    editing,
    email,
    member,
    mobile,
    name,
    navigation,
    password,
    validate,
  ]);

  const closeOutcome = useCallback(() => {
    const created = outcome?.kind === 'created';
    setOutcome(null);
    if (created) {
      navigation.goBack();
    }
  }, [navigation, outcome]);

  /*
   * The handover — the web panel's copyable name / email / password card.
   *
   * There is no clipboard module in this app, so the details go to the system
   * share sheet, which offers Copy beside WhatsApp and SMS. The dialog stays
   * up afterwards: a share sheet dismissed by mistake must not have taken the
   * only copy of the password with it.
   */
  const shareHandover = useCallback(() => {
    if (outcome?.kind !== 'created') {
      return;
    }
    Share.share({
      message: handoverMessage({
        name: outcome.name,
        email: outcome.email,
        mobile: outcome.mobile,
        password: outcome.password,
      }),
    }).catch(() => undefined);
  }, [outcome]);

  return (
    <Screen backgroundColor={palette.white}>
      <AppHeader
        title={editing ? 'Edit admin' : 'Add admin'}
        subtitle={
          editing ? member?.name : 'Access to the web panel and this app'
        }
        showBack
        backIcon="x"
        onBackPress={busy ? () => undefined : navigation.goBack}
      />

      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <Content>
          {editing ? null : (
            <Callout
              icon="shield-check"
              iconSize={15}
              marginBottom={12}
              title="Ready to sign in straight away"
              text="They sign in with this email and the starting password, then a 6-digit code — on the web panel and in this app. Every admin has full access, including adding other admins."
            />
          )}

          {/* DETAILS */}
          <Text style={styles.section}>
            DETAILS <Text style={styles.star}>*</Text>
          </Text>
          <Card padding={12} marginBottom={editing ? 0 : 10}>
            <Input
              label="Full name"
              required
              value={name}
              onChangeText={changeName}
              placeholder="e.g. Lakshmi Narayan"
              autoCapitalize="words"
              textContentType="name"
              error={errors.name}
              marginBottom={10}
            />
            <Input
              label="Email"
              required={!editing || Boolean(member?.email)}
              value={email}
              onChangeText={changeEmail}
              placeholder="name@simhadritransport.in"
              keyboardType="email-address"
              autoCapitalize="none"
              autoCorrect={false}
              textContentType="emailAddress"
              error={errors.email}
              marginBottom={10}
            />

            <FieldLabel required>Mobile number</FieldLabel>
            <View
              style={[styles.prefixWrap, errors.mobile ? styles.invalid : null]}
            >
              <Text style={styles.prefix}>+91</Text>
              <Input
                value={mobile}
                onChangeText={changeMobile}
                placeholder="10-digit mobile"
                keyboardType="phone-pad"
                textContentType="telephoneNumber"
                bare
                marginBottom={0}
                containerStyle={styles.prefixInputWrap}
                inputStyle={styles.prefixInput}
                accessibilityLabel="Mobile number"
              />
            </View>
            <FieldError>{errors.mobile}</FieldError>
            <Text style={styles.hint}>
              Its own number — one already on a customer or driver account is
              refused.
            </Text>
          </Card>

          {/* STARTING PASSWORD — create only */}
          {editing ? null : (
            <>
              <Text style={[styles.section, styles.sectionGap]}>
                STARTING PASSWORD <Text style={styles.star}>*</Text>
              </Text>
              <Card padding={12} marginBottom={0}>
                <PasswordField
                  label="Password"
                  required
                  value={password}
                  onChangeText={changePassword}
                  placeholder="At least 8 characters"
                  purpose="other"
                  onGenerate={generate}
                  error={errors.password}
                />
                <PasswordRules password={password} email={email} />
                <View style={styles.note}>
                  <Icon name="user-check" size={12} color={palette.slate500} />
                  <Text style={styles.noteText}>
                    Share it with them in person; they can change it from their
                    profile.
                  </Text>
                </View>
              </Card>
            </>
          )}
        </Content>

        <Footer>
          <Button
            label={
              busy
                ? editing
                  ? 'Saving…'
                  : 'Adding…'
                : editing
                ? 'Save changes'
                : 'Add admin'
            }
            variant="gold"
            icon={editing ? 'check' : 'user-plus'}
            padding={12}
            fontSize={13}
            loading={busy}
            disabled={busy}
            onPress={save}
          />
        </Footer>
      </KeyboardAvoidingView>

      <ConfirmDialog
        visible={outcome !== null}
        tone={outcome?.kind === 'created' ? 'success' : 'danger'}
        icon={outcome?.kind === 'created' ? 'user-check' : 'alert-circle'}
        title={
          outcome?.kind === 'created'
            ? `${firstName(outcome.name)} can sign in now`
            : editing
            ? 'Could not save changes'
            : 'Could not add admin'
        }
        message={
          outcome?.kind === 'created'
            ? `Their starting password is ${outcome.password}\n\nShare it with them in person; they can change it from their profile.`
            : outcome?.message ?? ''
        }
        confirmLabel={outcome?.kind === 'created' ? 'Copy / share' : 'Close'}
        cancelLabel={outcome?.kind === 'created' ? 'Done' : undefined}
        onConfirm={outcome?.kind === 'created' ? shareHandover : closeOutcome}
        onCancel={closeOutcome}
      />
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
  star: font(9, '800', { color: palette.red }),

  prefixWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: palette.white,
    borderWidth: s(1.5),
    borderColor: palette.gray200,
    borderRadius: radius.md,
    overflow: 'hidden',
  },
  invalid: { borderColor: palette.red },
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
  hint: {
    ...font(9, '500', { color: palette.slate500, lineHeight: 1.4 }),
    marginTop: s(5),
  },

  note: { flexDirection: 'row', alignItems: 'center', marginTop: s(10) },
  noteText: {
    ...font(9, '600', { color: palette.slate500, lineHeight: 1.4 }),
    flex: 1,
    marginLeft: s(6),
  },
});
