import React, { memo, useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  Share,
  StyleSheet,
  Text,
  View,
} from 'react-native';
// The New-Architecture-safe wrapper — see Gradient.tsx for why not the raw lib.
import { Gradient as LinearGradient } from '@components/common/Gradient';

import { BottomSheet, Button, Icon, IconWell } from '@components/index';
import type { IconName } from '@components/common/Icon';
import { staffService, type StaffRow } from '@services/staff.service';
import { handoverMessage } from '@utils/staffHandover';
import { gradients, palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { radius } from '@theme/radius';
import { shadows } from '@theme/shadows';
import { s } from '@theme/metrics';

import {
  firstName,
  formatMobile,
  generatePassword,
  memberStatus,
  passwordProblem,
} from './helpers';
import { AdminChip, PasswordField, PasswordRules, StaffAvatar } from './ui';

/**
 * Everything one admin can do to another, in one sheet — any admin, since
 * every admin has full access.
 *
 *   actions  · who it is, then Edit details / Set new password / Remove
 *              access (or Give access back)
 *   password · a new password, with Generate and the rule checklist, and the
 *              warning that it signs them out everywhere
 *   set      · the password that was just set, large, to read out once
 *   remove   · the red confirmation
 *
 * One sheet that changes its words rather than a sheet per step. Closing one
 * modal while opening the next is exactly the moment iOS drops the second, so
 * "Set new password" would close the actions and show nothing at all.
 *
 * Mounted with a `key` of the admin it is about, so choosing somebody else
 * always starts on the actions with an empty password box.
 */
type Mode = 'actions' | 'password' | 'set' | 'remove' | 'delete';

export type MemberSheetProps = {
  member: StaffRow | null;
  /**
   * The signed-in admin's own row — no removing yourself, and your own
   * password through Change password rather than a reset that would sign you
   * out of this phone.
   */
  isSelf: boolean;
  onClose: () => void;
  onEdit: (member: StaffRow) => void;
  /** Your own password goes through Change password, which proves the old one. */
  onOwnPassword: () => void;
  /** Something changed on the server; the roster should read again. */
  onChanged: () => void;
  /**
   * You deleted your own account — the session is already gone, so the screen
   * must sign out and leave for the login screen.
   */
  onSelfDeleted: () => void;
};

const messageOf = (error: unknown, fallback: string): string =>
  (error as Error)?.message || fallback;

const MemberSheetComponent: React.FC<MemberSheetProps> = ({
  member,
  isSelf,
  onClose,
  onEdit,
  onOwnPassword,
  onChanged,
  onSelfDeleted,
}) => {
  const [mode, setMode] = useState<Mode>('actions');
  const [password, setPassword] = useState('');
  const [passwordError, setPasswordError] = useState<string | undefined>();
  const [busy, setBusy] = useState<
    'password' | 'remove' | 'activate' | 'delete' | null
  >(null);
  /* The server's own sentence, shown as written. */
  const [failure, setFailure] = useState<string | null>(null);

  const go = useCallback((next: Mode) => {
    setFailure(null);
    setMode(next);
  }, []);

  /* A request in flight cannot be walked away from half-way. */
  const close = useCallback(() => {
    if (!busy) {
      onClose();
    }
  }, [busy, onClose]);

  const generate = useCallback(() => {
    setPassword(generatePassword({ email: member?.email }));
    setPasswordError(undefined);
  }, [member?.email]);

  const changePassword = useCallback((next: string) => {
    setPassword(next);
    setPasswordError(undefined);
  }, []);

  const submitPassword = useCallback(async () => {
    if (!member || busy) {
      return;
    }
    const problem = passwordProblem(password, member.email);
    if (problem) {
      setPasswordError(problem);
      return;
    }
    setBusy('password');
    setFailure(null);
    try {
      await staffService.setPassword(member.id, password);
      onChanged();
      setMode('set');
    } catch (error) {
      setFailure(messageOf(error, 'Could not set the password. Try again.'));
    } finally {
      setBusy(null);
    }
  }, [busy, member, onChanged, password]);

  const remove = useCallback(async () => {
    if (!member || busy) {
      return;
    }
    setBusy('remove');
    setFailure(null);
    try {
      await staffService.deactivate(member.id);
      onChanged();
      onClose();
    } catch (error) {
      setFailure(messageOf(error, 'Could not remove their access. Try again.'));
    } finally {
      setBusy(null);
    }
  }, [busy, member, onChanged, onClose]);

  /*
   * Straight from the actions, without a confirmation: giving access back is
   * what the admin just asked for, and undoing it is one more tap. The status
   * chip on the card flipping to Active is the confirmation.
   */
  const activate = useCallback(async () => {
    if (!member || busy) {
      return;
    }
    setBusy('activate');
    setFailure(null);
    try {
      await staffService.activate(member.id);
      onChanged();
      onClose();
    } catch (error) {
      setFailure(
        messageOf(error, 'Could not give their access back. Try again.'),
      );
    } finally {
      setBusy(null);
    }
  }, [busy, member, onChanged, onClose]);

  /* Permanent, unlike Remove access — the confirmation is its own step. */
  const destroy = useCallback(async () => {
    if (!member || busy) {
      return;
    }
    setBusy('delete');
    setFailure(null);
    try {
      await staffService.remove(member.id);
      // Deleting yourself ends the session server-side — sign out and leave,
      // rather than refreshing a roster this account can no longer read.
      if (isSelf) {
        onSelfDeleted();
        return;
      }
      onChanged();
      onClose();
    } catch (error) {
      setFailure(messageOf(error, 'Could not delete the account. Try again.'));
    } finally {
      setBusy(null);
    }
  }, [busy, member, isSelf, onChanged, onClose, onSelfDeleted]);

  if (!member) {
    return null;
  }

  const first = firstName(member.name);
  const status = memberStatus(member);
  const contact = [formatMobile(member.mobile), member.email]
    .filter(Boolean)
    .join(' · ');

  const header = (
    <View style={styles.who}>
      <StaffAvatar name={member.name} status={status.key} size={40} />
      <View style={styles.whoBody}>
        <View style={styles.whoTop}>
          <Text style={styles.whoName} numberOfLines={1}>
            {member.name}
          </Text>
          <View style={styles.whoChip}>
            <AdminChip />
          </View>
        </View>
        <Text style={styles.whoMeta} numberOfLines={1}>
          {contact}
        </Text>
      </View>
    </View>
  );

  const failureLine = failure ? (
    <View style={styles.failure} accessibilityLiveRegion="polite">
      <Icon name="alert-circle" size={12} color={palette.red} />
      <Text style={styles.failureText}>{failure}</Text>
    </View>
  ) : null;

  const renderActions = () => (
    <>
      {header}
      <Text style={styles.kicker}>MANAGE ACCESS</Text>

      <Option
        icon="user-pen"
        label="Edit details"
        hint={isSelf ? 'Your name, email and mobile' : 'Name, email and mobile'}
        onPress={() => onEdit(member)}
        disabled={busy !== null}
      />

      {isSelf ? (
        <Option
          icon="key-round"
          label="Change my password"
          hint="Proves your current one first"
          tone="gold"
          onPress={onOwnPassword}
          disabled={busy !== null}
        />
      ) : (
        <Option
          icon="key-round"
          label="Set new password"
          hint={
            member.canSignIn
              ? `Signs ${first} out on every device`
              : `${first} cannot sign in until they have one`
          }
          tone="gold"
          onPress={() => go('password')}
          disabled={busy !== null}
        />
      )}

      {isSelf ? null : member.active ? (
        <Option
          icon="user-x"
          label="Remove access"
          hint="Signs them out now — you can give it back later"
          tone="red"
          onPress={() => go('remove')}
          disabled={busy !== null}
        />
      ) : (
        <Option
          icon="user-check"
          label="Give access back"
          hint={
            member.canSignIn
              ? 'They can sign in again with their password'
              : 'They will also need a password to sign in'
          }
          tone="green"
          busy={busy === 'activate'}
          onPress={activate}
          disabled={busy !== null}
        />
      )}

      <Option
        icon="trash-2"
        label={isSelf ? 'Delete my account' : 'Delete permanently'}
        hint={
          isSelf
            ? 'Removes your account and signs you out — cannot be undone'
            : 'Removes the account for good — cannot be undone'
        }
        tone="red"
        onPress={() => go('delete')}
        disabled={busy !== null}
      />

      {failureLine}

      <Button
        label="Cancel"
        variant="outline"
        padding={10}
        fontSize={12}
        borderColor={palette.border}
        disabled={busy !== null}
        onPress={close}
        style={styles.cancel}
      />
    </>
  );

  const renderPassword = () => (
    <>
      <View style={styles.stepHead}>
        <Pressable
          onPress={() => go('actions')}
          disabled={busy !== null}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          accessibilityRole="button"
          accessibilityLabel="Back"
          style={({ pressed }) => [styles.stepBack, pressed && styles.pressed]}
        >
          <Icon name="chevron-left" size={15} color={palette.navy} />
        </Pressable>
        <View style={styles.stepTitleWrap}>
          <Text style={styles.stepTitle} numberOfLines={1}>
            New password for {first}
          </Text>
          <Text style={styles.stepSub} numberOfLines={1}>
            {member.email ?? formatMobile(member.mobile)}
          </Text>
        </View>
      </View>

      <View
        style={[
          styles.warning,
          member.canSignIn ? styles.warningRed : styles.warningGold,
        ]}
      >
        <Icon
          name={member.canSignIn ? 'log-out' : 'key-round'}
          size={14}
          color={member.canSignIn ? palette.red : palette.goldText}
        />
        <Text
          style={[
            styles.warningText,
            member.canSignIn ? styles.warningTextRed : styles.warningTextGold,
          ]}
        >
          {member.canSignIn
            ? `This signs ${first} out on every device at once. They will need the new password to sign in again.`
            : `${first} has no password yet — this is the one they will sign in with.`}
        </Text>
      </View>

      <PasswordField
        label="New password"
        required
        value={password}
        onChangeText={changePassword}
        placeholder="At least 8 characters"
        purpose="other"
        onGenerate={generate}
        error={passwordError}
        onSubmitEditing={submitPassword}
      />
      <PasswordRules password={password} email={member.email} />
      <View style={styles.note}>
        <Icon name="user-check" size={12} color={palette.slate500} />
        <Text style={styles.noteText}>
          Share it with them in person; they can change it from Admins &amp;
          access.
        </Text>
      </View>

      {failureLine}

      <Button
        label={busy === 'password' ? 'Setting password…' : 'Set password'}
        variant="gold"
        icon="key-round"
        iconSize={14}
        padding={12}
        fontSize={12}
        loading={busy === 'password'}
        disabled={busy !== null}
        onPress={submitPassword}
        style={styles.primary}
      />
    </>
  );

  const renderSet = () => (
    <>
      <View style={styles.hero}>
        <View style={[styles.halo, styles.haloGreen]}>
          <View style={[styles.emblem, styles.emblemGreen]}>
            <Icon
              name="check"
              size={24}
              strokeWidth={3}
              color={palette.white}
            />
          </View>
        </View>
        <Text style={styles.heroTitle}>Password set for {first}</Text>
        <Text style={styles.heroBody}>
          {member.canSignIn ? `${first} has been signed out everywhere. ` : ''}
          Share it with them in person; they can change it from Admins &amp;
          access.
        </Text>
      </View>

      <View style={styles.secret}>
        <Text style={styles.secretLabel}>NEW PASSWORD</Text>
        <Text style={styles.secretValue} selectable>
          {password}
        </Text>
      </View>

      {/* The web panel copies these; the share sheet offers Copy and the rest. */}
      <Button
        label="Copy / share"
        variant="outline"
        icon="share-2"
        iconSize={14}
        padding={11}
        fontSize={12}
        borderColor={palette.gray200}
        onPress={() =>
          Share.share({
            message: handoverMessage({
              name: member.name,
              email: member.email,
              mobile: member.mobile,
              password,
              reset: true,
            }),
          }).catch(() => undefined)
        }
        style={styles.primary}
      />

      <Button
        label="Done"
        variant="gold"
        icon="check"
        iconSize={14}
        padding={12}
        fontSize={12}
        onPress={onClose}
        style={styles.primary}
      />
    </>
  );

  const renderRemove = () => (
    <>
      <View style={styles.hero}>
        <View style={styles.halo}>
          <LinearGradient
            colors={gradients.red as unknown as string[]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={styles.emblem}
          >
            <Icon name="user-x" size={22} color={palette.white} />
          </LinearGradient>
        </View>
        <Text style={styles.heroTitle}>Remove {first}’s access?</Text>
        <Text style={styles.heroBody}>
          {first} is signed out on every device straight away and cannot sign in
          again until you give access back. Bookings, trips and documents keep
          their name.
        </Text>
      </View>

      <View style={styles.whoBox}>{header}</View>

      {failureLine}

      <Button
        label={busy === 'remove' ? 'Removing access…' : 'Remove access'}
        variant="red"
        icon="user-x"
        iconSize={14}
        padding={13}
        fontSize={12}
        loading={busy === 'remove'}
        disabled={busy !== null}
        onPress={remove}
        style={styles.primary}
      />
      <Button
        label="Keep access"
        variant="ghost"
        padding={11}
        fontSize={12}
        disabled={busy !== null}
        onPress={() => go('actions')}
      />
    </>
  );

  const renderDelete = () => (
    <>
      <View style={styles.hero}>
        <View style={styles.halo}>
          <LinearGradient
            colors={gradients.red as unknown as string[]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={styles.emblem}
          >
            <Icon name="trash-2" size={22} color={palette.white} />
          </LinearGradient>
        </View>
        <Text style={styles.heroTitle}>
          {isSelf ? 'Delete your account?' : `Delete ${first}’s account?`}
        </Text>
        <Text style={styles.heroBody}>
          {isSelf
            ? 'This permanently deletes your admin account and signs you out on every device. It cannot be undone. You can only do this while another admin can still sign in.'
            : `This permanently deletes ${first}’s admin account and cannot be undone. Bookings, trips and documents keep their name. To revoke access without deleting, use Remove access instead.`}
        </Text>
      </View>

      <View style={styles.whoBox}>{header}</View>

      {failureLine}

      <Button
        label={
          busy === 'delete'
            ? 'Deleting…'
            : isSelf
            ? 'Delete my account'
            : 'Delete permanently'
        }
        variant="red"
        icon="trash-2"
        iconSize={14}
        padding={13}
        fontSize={12}
        loading={busy === 'delete'}
        disabled={busy !== null}
        onPress={destroy}
        style={styles.primary}
      />
      <Button
        label="Cancel"
        variant="ghost"
        padding={11}
        fontSize={12}
        disabled={busy !== null}
        onPress={() => go('actions')}
      />
    </>
  );

  return (
    <BottomSheet
      visible
      onClose={close}
      dismissOnBackdropPress={busy === null}
      /* The password step carries a keyboard; the others are a few rows. */
      scrollable={mode === 'password'}
      paddingTop={12}
      paddingBottom={12}
    >
      {mode === 'actions'
        ? renderActions()
        : mode === 'password'
        ? renderPassword()
        : mode === 'set'
        ? renderSet()
        : mode === 'remove'
        ? renderRemove()
        : renderDelete()}
    </BottomSheet>
  );
};

type OptionTone = 'navy' | 'gold' | 'red' | 'green';

const OPTION_TONE: Record<OptionTone, { bg: string; fg: string }> = {
  navy: { bg: palette.navyTint, fg: palette.navy },
  gold: { bg: palette.goldTint, fg: palette.gold },
  red: { bg: palette.redTint, fg: palette.red },
  green: { bg: palette.greenTint, fg: palette.green },
};

/** One row of the actions: a tinted glyph, what it does, what it means. */
const Option: React.FC<{
  icon: IconName;
  label: string;
  hint: string;
  tone?: OptionTone;
  busy?: boolean;
  disabled?: boolean;
  onPress: () => void;
}> = ({
  icon,
  label,
  hint,
  tone = 'navy',
  busy = false,
  disabled,
  onPress,
}) => {
  const skin = OPTION_TONE[tone];
  return (
    <Pressable
      onPress={disabled ? undefined : onPress}
      accessibilityRole="button"
      accessibilityLabel={`${label}. ${hint}`}
      accessibilityState={{ disabled: Boolean(disabled), busy }}
      style={({ pressed }) => [
        styles.option,
        tone === 'red' ? styles.optionRed : null,
        disabled && !busy ? styles.disabled : null,
        pressed && !disabled ? styles.pressed : null,
      ]}
    >
      <IconWell
        icon={icon}
        size={34}
        iconSize={16}
        borderRadius={10}
        backgroundColor={skin.bg}
        color={skin.fg}
      />
      <View style={styles.optionBody}>
        <Text
          style={[
            styles.optionLabel,
            tone === 'red' ? styles.optionLabelRed : null,
          ]}
        >
          {label}
        </Text>
        <Text style={styles.optionHint}>{hint}</Text>
      </View>
      {busy ? (
        <ActivityIndicator size="small" color={skin.fg} />
      ) : (
        <Icon
          name="chevron-right"
          size={15}
          color={tone === 'red' ? palette.redSoft : palette.slate400}
        />
      )}
    </Pressable>
  );
};

const styles = StyleSheet.create({
  pressed: { opacity: 0.72 },
  disabled: { opacity: 0.5 },

  who: { flexDirection: 'row', alignItems: 'center' },
  whoBody: { flex: 1, minWidth: 0, marginLeft: s(10) },
  whoTop: { flexDirection: 'row', alignItems: 'center' },
  whoName: { ...font(13, '800', { color: palette.navy }), flexShrink: 1 },
  whoChip: { marginLeft: s(6) },
  whoMeta: {
    ...font(9, '500', { color: palette.slate500 }),
    marginTop: s(2),
  },
  whoBox: {
    marginTop: s(14),
    paddingVertical: s(10),
    paddingHorizontal: s(12),
    borderRadius: radius.lg,
    backgroundColor: palette.surfaceAlt,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.border,
  },

  kicker: {
    ...font(8, '800', { color: palette.slate500, letterSpacing: 1 }),
    marginTop: s(14),
    marginBottom: s(8),
  },

  // Every option is followed by another option, the failure line or Cancel.
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: s(8),
    padding: s(10),
    backgroundColor: palette.white,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.border,
    borderRadius: radius.xl,
    ...shadows.card,
  },
  optionRed: { borderColor: palette.redSoft },
  optionBody: { flex: 1, minWidth: 0, marginHorizontal: s(11) },
  optionLabel: font(11, '800', { color: palette.navy }),
  optionLabelRed: { color: palette.red },
  optionHint: {
    ...font(8, '600', { color: palette.slate500 }),
    marginTop: s(2),
  },
  cancel: { marginTop: s(4) },

  failure: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginTop: s(8),
    marginBottom: s(4),
    paddingVertical: s(8),
    paddingHorizontal: s(10),
    backgroundColor: palette.redTint,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.redSoft,
  },
  // The Icon takes no style, so the spacing after it sits on the text.
  failureText: {
    ...font(9, '700', { color: palette.redDark, lineHeight: 1.4 }),
    flex: 1,
    marginLeft: s(6),
  },

  /* Password step */
  stepHead: { flexDirection: 'row', alignItems: 'center', marginBottom: s(12) },
  stepBack: {
    width: s(28),
    height: s(28),
    borderRadius: radius.full,
    backgroundColor: palette.navyTint,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: s(10),
  },
  stepTitleWrap: { flex: 1, minWidth: 0 },
  stepTitle: font(14, '800', { color: palette.navy }),
  stepSub: {
    ...font(9, '500', { color: palette.slate500 }),
    marginTop: s(1),
  },
  warning: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginBottom: s(12),
    paddingVertical: s(9),
    paddingHorizontal: s(11),
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
  },
  warningRed: {
    backgroundColor: palette.redTint,
    borderColor: palette.redSoft,
  },
  warningGold: {
    backgroundColor: palette.goldTint,
    borderColor: palette.goldSoft,
  },
  warningText: {
    ...font(9, '700', { lineHeight: 1.45 }),
    flex: 1,
    marginLeft: s(8),
  },
  warningTextRed: { color: palette.redDark },
  warningTextGold: { color: palette.goldText },
  note: { flexDirection: 'row', alignItems: 'center', marginTop: s(10) },
  noteText: {
    ...font(9, '600', { color: palette.slate500, lineHeight: 1.4 }),
    flex: 1,
    marginLeft: s(6),
  },
  primary: { marginTop: s(14), marginBottom: s(4) },

  /* Result and confirmation */
  hero: { alignItems: 'center', marginTop: s(2) },
  halo: {
    width: s(74),
    height: s(74),
    borderRadius: radius.full,
    backgroundColor: palette.redTint,
    borderWidth: s(6),
    borderColor: '#fff5f5',
    alignItems: 'center',
    justifyContent: 'center',
    ...shadows.subtle,
  },
  haloGreen: { backgroundColor: palette.greenTint, borderColor: '#f0fdf4' },
  emblem: {
    width: s(50),
    height: s(50),
    borderRadius: radius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emblemGreen: { backgroundColor: palette.green },
  heroTitle: {
    ...font(16, '800', { color: palette.navy, letterSpacing: -0.2 }),
    marginTop: s(12),
    textAlign: 'center',
  },
  heroBody: {
    ...font(10, '500', { color: palette.slate500, lineHeight: 1.5 }),
    marginTop: s(5),
    paddingHorizontal: s(8),
    textAlign: 'center',
  },
  secret: {
    marginTop: s(14),
    paddingVertical: s(12),
    alignItems: 'center',
    borderRadius: radius.lg,
    backgroundColor: palette.goldTint,
    borderWidth: s(1.5),
    borderColor: palette.goldSoft,
    borderStyle: 'dashed',
  },
  secretLabel: font(8, '800', { color: palette.goldText, letterSpacing: 1.2 }),
  secretValue: {
    ...font(20, '800', { color: palette.navy, letterSpacing: 2 }),
    marginTop: s(4),
  },
});

export const MemberSheet = memo(MemberSheetComponent);
MemberSheet.displayName = 'MemberSheet';
