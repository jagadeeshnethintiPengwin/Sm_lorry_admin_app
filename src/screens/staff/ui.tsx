import React, { memo, useCallback, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { Avatar, FieldError, FieldLabel, Icon } from '@components/index';
import { gradients, palette } from '@theme/colors';
import { font, typography } from '@theme/fonts';
import { radius } from '@theme/radius';
import { s } from '@theme/metrics';

import {
  ADMIN_LABEL,
  initialsOf,
  passwordChecks,
  type MemberStatus,
} from './helpers';

/**
 * The pieces Admins & access, the admin form and Change password share: the
 * password box with its show/hide eye and Generate, the live rule checklist,
 * the Admin chip, the avatar and the status chip.
 */

// ------------------------------------------------------------ password box

export type PasswordFieldProps = {
  label: string;
  value: string;
  onChangeText: (next: string) => void;
  placeholder?: string;
  required?: boolean;
  error?: string;
  /**
   * Whose password this is, which decides what the keyboard offers.
   *
   *  - `current` / `new`: the signed-in admin's own, so iOS may fill it from
   *    the keychain or suggest a strong one and offer to save it.
   *  - `other`: somebody else's — one admin setting a starting password for
   *    another. The handset must not offer to save it as the signed-in
   *    admin's own credential, so autofill is switched off entirely.
   */
  purpose?: 'current' | 'new' | 'other';
  /**
   * Fills the box with a generated password. Offered only where an admin is
   * choosing one for somebody else; the password is revealed as it is filled,
   * because the whole point is that it is read out to them.
   */
  onGenerate?: () => void;
  autoFocus?: boolean;
  marginBottom?: number;
  onSubmitEditing?: () => void;
  /** Start revealed rather than masked (e.g. the current-password field). */
  defaultVisible?: boolean;
};

const PasswordFieldComponent: React.FC<PasswordFieldProps> = ({
  label,
  value,
  onChangeText,
  placeholder,
  required = false,
  error,
  purpose = 'new',
  onGenerate,
  autoFocus = false,
  marginBottom = 0,
  onSubmitEditing,
  defaultVisible = false,
}) => {
  const [visible, setVisible] = useState(defaultVisible);
  const [focused, setFocused] = useState(false);

  const toggle = useCallback(() => setVisible(current => !current), []);
  const generate = useCallback(() => {
    setVisible(true);
    onGenerate?.();
  }, [onGenerate]);

  const autofill =
    purpose === 'other'
      ? ({
          textContentType: 'none',
          autoComplete: 'off',
          importantForAutofill: 'no',
        } as const)
      : purpose === 'current'
      ? ({
          textContentType: 'password',
          autoComplete: 'current-password',
        } as const)
      : ({
          textContentType: 'newPassword',
          autoComplete: 'new-password',
        } as const);

  return (
    <View style={{ marginBottom: s(marginBottom) }}>
      <FieldLabel required={required}>{label}</FieldLabel>
      <View style={styles.passwordRow}>
        <View
          style={[
            styles.passwordBox,
            error ? styles.boxInvalid : focused ? styles.boxFocused : null,
          ]}
        >
          <View style={styles.passwordIcon}>
            <Icon name="lock" size={13} color={palette.navy} />
          </View>
          <TextInput
            value={value}
            onChangeText={onChangeText}
            placeholder={placeholder}
            placeholderTextColor={palette.slate400}
            secureTextEntry={!visible}
            autoCapitalize="none"
            autoCorrect={false}
            spellCheck={false}
            autoFocus={autoFocus}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            onSubmitEditing={onSubmitEditing}
            returnKeyType="done"
            maxLength={72}
            style={[
              styles.passwordInput,
              visible && value ? styles.revealed : null,
            ]}
            accessibilityLabel={error ? `${label}, ${error}` : label}
            {...autofill}
          />
          <Pressable
            onPress={toggle}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            accessibilityRole="button"
            accessibilityLabel={visible ? 'Hide password' : 'Show password'}
            style={({ pressed }) => [styles.eye, pressed && styles.pressed]}
          >
            <Icon
              name={visible ? 'eye-off' : 'eye'}
              size={15}
              color={palette.slate500}
            />
          </Pressable>
        </View>

        {onGenerate ? (
          <Pressable
            onPress={generate}
            accessibilityRole="button"
            accessibilityLabel="Generate a strong password"
            style={({ pressed }) => [
              styles.generate,
              pressed && styles.pressed,
            ]}
          >
            <Icon name="wand-sparkles" size={13} color={palette.goldText} />
            <Text style={styles.generateText}>Generate</Text>
          </Pressable>
        ) : null}
      </View>
      <FieldError>{error}</FieldError>
    </View>
  );
};

export const PasswordField = memo(PasswordFieldComponent);
PasswordField.displayName = 'PasswordField';

/**
 * The server's password rules as a checklist that ticks itself off.
 *
 * Unmet rules stay a quiet grey rather than turning red while somebody is
 * still typing — the box's own error says what is wrong once they press Save.
 */
export const PasswordRules: React.FC<{
  password: string;
  email?: string | null;
  marginTop?: number;
}> = memo(({ password, email, marginTop = 8 }) => (
  <View style={[styles.rules, { marginTop: s(marginTop) }]}>
    {passwordChecks(password, email).map((check, index) => (
      <View
        key={check.id}
        style={[styles.rule, index > 0 ? styles.ruleGap : null]}
        accessibilityLabel={`${check.label}: ${check.ok ? 'done' : 'not yet'}`}
      >
        <Icon
          name={check.ok ? 'check-circle-2' : 'circle'}
          size={11}
          color={check.ok ? palette.green : palette.slate400}
        />
        <Text style={[styles.ruleText, check.ok ? styles.ruleOk : null]}>
          {check.label}
        </Text>
      </View>
    ))}
  </View>
));
PasswordRules.displayName = 'PasswordRules';

// ------------------------------------------------------------------ people

/**
 * `ADMIN`, the same on every card. There are no roles to tell apart — every
 * admin has full access — so this says what the account is, not what it may do.
 */
export const AdminChip: React.FC = memo(() => (
  <View style={styles.adminChip}>
    <Icon name="shield-check" size={9} color={palette.navy} />
    <Text style={styles.adminText}>{ADMIN_LABEL.toUpperCase()}</Text>
  </View>
));
AdminChip.displayName = 'AdminChip';

const STATUS_SKIN: Record<
  MemberStatus,
  { bg: string; fg: string; dot: string }
> = {
  active: { bg: palette.greenTint, fg: '#15803d', dot: palette.green },
  'no-password': {
    bg: palette.goldTint,
    fg: palette.goldText,
    dot: palette.gold,
  },
  removed: { bg: palette.redTint, fg: palette.redDark, dot: palette.red },
};

/** `ACTIVE` / `NEEDS A PASSWORD` / `ACCESS REMOVED`, each in its own colour. */
export const MemberStatusChip: React.FC<{
  status: MemberStatus;
  label: string;
}> = memo(({ status, label }) => {
  const skin = STATUS_SKIN[status];
  return (
    <View style={[styles.statusChip, { backgroundColor: skin.bg }]}>
      <View style={[styles.statusDot, { backgroundColor: skin.dot }]} />
      <Text style={[styles.statusText, { color: skin.fg }]}>
        {label.toUpperCase()}
      </Text>
    </View>
  );
});
MemberStatusChip.displayName = 'MemberStatusChip';

/**
 * Initials on the navy gradient, with a status dot on the corner. A removed
 * account goes grey, so it reads as switched off before a word of the card is.
 */
export const StaffAvatar: React.FC<{
  name: string;
  status: MemberStatus;
  size?: number;
}> = memo(({ name, status, size = 42 }) => (
  <View style={styles.avatarWrap}>
    <Avatar
      initials={initialsOf(name)}
      size={size}
      gradient={
        status === 'removed'
          ? [palette.slate300, palette.slate400]
          : gradients.navyHero
      }
      color={palette.white}
      fontSize={Math.round(size / 3.2)}
    />
    <View
      style={[styles.avatarDot, { backgroundColor: STATUS_SKIN[status].dot }]}
    />
  </View>
));
StaffAvatar.displayName = 'StaffAvatar';

const styles = StyleSheet.create({
  pressed: { opacity: 0.75 },

  /* Password box — the same border, radius and type as `Input`. */
  passwordRow: { flexDirection: 'row', alignItems: 'stretch' },
  passwordBox: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: palette.white,
    borderWidth: s(1.5),
    borderColor: palette.gray200,
    borderRadius: radius.md,
    overflow: 'hidden',
  },
  boxFocused: { borderColor: palette.navy },
  boxInvalid: { borderColor: palette.red },
  passwordIcon: {
    alignSelf: 'stretch',
    justifyContent: 'center',
    paddingHorizontal: s(10),
    backgroundColor: palette.surfaceAlt,
    borderRightWidth: StyleSheet.hairlineWidth,
    borderRightColor: palette.gray200,
  },
  passwordInput: {
    flex: 1,
    minWidth: 0,
    paddingVertical: s(9),
    paddingHorizontal: s(10),
    ...typography.input,
    color: palette.navy,
  },
  /* A revealed password is read out letter by letter; give the letters room. */
  revealed: { ...font(11, '800', { color: palette.navy, letterSpacing: 1 }) },
  eye: {
    paddingHorizontal: s(10),
    alignSelf: 'stretch',
    justifyContent: 'center',
  },
  generate: {
    flexDirection: 'row',
    alignItems: 'center',
    marginLeft: s(6),
    paddingHorizontal: s(10),
    backgroundColor: palette.goldTint,
    borderWidth: s(1.5),
    borderColor: palette.goldSoft,
    borderRadius: radius.md,
  },
  // The Icon takes no style, so the space after it sits on the label.
  generateText: {
    ...font(10, '800', { color: palette.goldText }),
    marginLeft: s(4),
  },

  rules: {
    paddingVertical: s(8),
    paddingHorizontal: s(10),
    backgroundColor: palette.surfaceAlt,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.border,
  },
  rule: { flexDirection: 'row', alignItems: 'center' },
  ruleGap: { marginTop: s(4) },
  ruleText: {
    ...font(9, '600', { color: palette.slate500 }),
    marginLeft: s(6),
    flexShrink: 1,
  },
  ruleOk: { color: palette.slate700 },

  /* Admin chip */
  adminChip: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    paddingVertical: s(2),
    paddingHorizontal: s(6),
    borderRadius: radius.full,
    backgroundColor: palette.navyTint,
  },
  adminText: {
    ...font(7, '800', { color: palette.navy, letterSpacing: 0.6 }),
    marginLeft: s(3),
  },

  /* Status chip */
  statusChip: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    paddingVertical: s(2),
    paddingHorizontal: s(7),
    borderRadius: radius.full,
  },
  statusDot: { width: s(5), height: s(5), borderRadius: radius.full },
  statusText: {
    ...font(7, '800', { letterSpacing: 0.6 }),
    marginLeft: s(4),
  },

  /* Avatar */
  avatarWrap: { position: 'relative', flexShrink: 0 },
  avatarDot: {
    position: 'absolute',
    right: s(-1),
    bottom: s(-1),
    width: s(11),
    height: s(11),
    borderRadius: radius.full,
    borderWidth: s(2),
    borderColor: palette.white,
  },
});
