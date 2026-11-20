import React, { memo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
// The New-Architecture-safe wrapper — see Gradient.tsx for why not the raw lib.
import { Gradient as LinearGradient } from '@components/common/Gradient';

import { Button } from '@components/buttons/Button';
import { Icon } from '@components/common/Icon';
import { RadialGlow } from '@components/common/RadialGlow';
import { CenterModal } from '@components/modals/CenterModal';
import { gradients, palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { radius } from '@theme/radius';
import { s } from '@theme/metrics';
import { offDutyWarning } from '@utils/assignEligibility';

/**
 * The last look before a trip is raised — the web panel's "Approve & assign"
 * modal (`AssignPanel.tsx:717-802`).
 *
 * Approve & Assign used to post on the first tap. That one tap creates the
 * trip, moves the lorry and the driver and notifies the driver, and the only
 * check was that both pickers had something in them — so a lorry chosen by a
 * slipped thumb went out. This says what is about to happen, in the web's
 * words: the booking, the vehicle (plate and type) and the driver (name and
 * mobile), and — when the driver has signed off — that they are given the
 * trip but stay offline, and untracked, until they go online to start it
 * (the owner's rule: tracking only while online).
 *
 * The dashboard's one-tap Accept shows the same card for the pair it picked,
 * so a choice nobody made by hand is still one somebody confirmed.
 *
 * A refusal is shown inside the dialog, as the web does, so the operator
 * reads why without losing what they were looking at. So is the outcome
 * (`done`): the same card turns into the confirmation, rather than closing
 * and raising a second modal — one raised over a closing one is dropped on
 * iOS.
 */
export type ApproveAssignDialogProps = {
  visible: boolean;
  /** `SMB214` — the web names the booking in the subtitle. */
  reference: string;
  /** `Rajahmundry → Hyderabad`, when known. */
  route?: string | null;
  vehicle: { registration: string; type?: string | null } | null;
  driver: { name: string; mobile?: string | null; offDuty?: boolean } | null;
  /** Says the pair was picked for them, on the dashboard's Accept. */
  picked?: boolean;
  busy?: boolean;
  /** Why the last attempt was refused. */
  error?: string | null;
  /** Approved: what happened, in a sentence, with Done in place of the choice. */
  done?: string | null;
  onConfirm: () => void;
  onCancel: () => void;
  /** Done pressed on the outcome; Cancel's handler when omitted. */
  onDone?: () => void;
};

const ApproveAssignDialogComponent: React.FC<ApproveAssignDialogProps> = ({
  visible,
  reference,
  route,
  vehicle,
  driver,
  picked = false,
  busy = false,
  error = null,
  done = null,
  onConfirm,
  onCancel,
  onDone,
}) => {
  const ref = reference ? `#${reference.replace(/^#/, '')}` : 'This booking';
  if (done) {
    return (
      <CenterModal
        visible={visible}
        dismissOnBackdropPress={false}
        onClose={onDone ?? onCancel}
        padding={0}
      >
        <LinearGradient
          colors={gradients.navyHero as unknown as string[]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={styles.header}
        >
          <RadialGlow
            size={110}
            color={palette.green}
            opacity={0.26}
            top={-34}
            right={-24}
          />
          <View style={[styles.well, styles.wellDone]}>
            <Icon name="check-circle-2" size={20} color={palette.green} />
          </View>
          <Text style={styles.title}>Approved &amp; dispatched</Text>
          <Text style={styles.subtitle} numberOfLines={1}>
            {ref}
          </Text>
        </LinearGradient>
        <View style={styles.body}>
          <Text style={[styles.lead, styles.doneText]}>{done}</Text>
          <View style={styles.actions}>
            <Button
              label="Done"
              variant="gold"
              flex={1}
              padding={10}
              fontSize={11}
              onPress={onDone ?? onCancel}
            />
          </View>
        </View>
      </CenterModal>
    );
  }
  return (
    <CenterModal
      visible={visible}
      // A decision is not dismissed by tapping past it, nor mid-request.
      dismissOnBackdropPress={false}
      onClose={busy ? () => undefined : onCancel}
      padding={0}
    >
      <LinearGradient
        colors={gradients.navyHero as unknown as string[]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={styles.header}
      >
        <RadialGlow
          size={110}
          color={palette.gold}
          opacity={0.26}
          top={-34}
          right={-24}
        />
        <View style={styles.well}>
          <Icon name="check-circle-2" size={20} color={palette.gold} />
        </View>
        <Text style={styles.title}>Approve &amp; assign</Text>
        <Text style={styles.subtitle} numberOfLines={1}>
          {route ? `${ref} · ${route}` : ref}
        </Text>
      </LinearGradient>

      <View style={styles.body}>
        {error ? (
          <View style={styles.error} accessibilityRole="alert">
            <Icon name="alert-circle" size={13} color={palette.red} />
            <Text style={styles.errorText}>{error}</Text>
          </View>
        ) : null}

        <Text style={styles.lead}>
          {ref} will move to <Text style={styles.strong}>Approved</Text> and a
          trip will be raised with
          {picked ? ' the free lorry of the booked type and its own driver:' : ':'}
        </Text>

        <View style={styles.line}>
          <Icon name="truck" size={13} color={palette.navy} />
          <Text style={styles.lineText} numberOfLines={2}>
            Vehicle ·{' '}
            <Text style={styles.strong}>{vehicle?.registration || '—'}</Text>
            {vehicle?.type ? ` (${vehicle.type})` : ''}
          </Text>
        </View>
        <View style={[styles.line, styles.lineGap]}>
          <Icon name="user" size={13} color={palette.navy} />
          <Text style={styles.lineText} numberOfLines={2}>
            Driver · <Text style={styles.strong}>{driver?.name || '—'}</Text>
            {driver?.mobile ? ` (${driver.mobile})` : ''}
          </Text>
        </View>

        {driver?.offDuty ? (
          <View style={styles.warn}>
            <Icon name="alert-triangle" size={13} color={palette.goldText} />
            <Text style={styles.warnText}>{offDutyWarning(driver.name)}</Text>
          </View>
        ) : null}

        <View style={styles.actions}>
          <Button
            label="Cancel"
            variant="outline"
            flex={1}
            padding={10}
            fontSize={11}
            disabled={busy}
            onPress={onCancel}
            style={styles.cancel}
          />
          <Button
            label={busy ? 'Working…' : 'Approve & assign'}
            variant="gold"
            icon="check-circle-2"
            flex={1.4}
            padding={10}
            fontSize={11}
            gap={4}
            loading={busy}
            // Nothing to send without both — a refused approval re-reads the
            // lists, and the caller clears a pick that is no longer free.
            disabled={busy || !vehicle || !driver}
            onPress={onConfirm}
          />
        </View>
      </View>
    </CenterModal>
  );
};

const styles = StyleSheet.create({
  header: {
    alignItems: 'center',
    paddingTop: s(20),
    paddingBottom: s(16),
    paddingHorizontal: s(18),
    borderTopLeftRadius: radius.sheet,
    borderTopRightRadius: radius.sheet,
    overflow: 'hidden',
  },
  well: {
    width: s(42),
    height: s(42),
    borderRadius: radius.full,
    backgroundColor: 'rgba(245,166,35,0.18)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(245,166,35,0.4)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: s(10),
  },
  wellDone: {
    backgroundColor: 'rgba(22,163,74,0.16)',
    borderColor: 'rgba(22,163,74,0.38)',
  },
  doneText: { textAlign: 'center', marginBottom: 0 },
  title: {
    ...font(13, '800', { color: palette.white, letterSpacing: -0.2 }),
    textAlign: 'center',
  },
  subtitle: {
    ...font(9, '600', { color: palette.white, letterSpacing: 0.2 }),
    opacity: 0.75,
    marginTop: s(3),
  },

  body: { padding: s(14) },
  error: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginBottom: s(10),
    paddingVertical: s(8),
    paddingHorizontal: s(10),
    borderRadius: radius.lg,
    backgroundColor: palette.redTint,
  },
  errorText: {
    ...font(10, '700', { color: palette.red, lineHeight: 1.35 }),
    flex: 1,
    marginLeft: s(6),
  },
  lead: {
    ...font(10.5, '600', { color: palette.navy, lineHeight: 1.4 }),
    marginBottom: s(10),
  },
  strong: font(10.5, '800', { color: palette.navy }),
  line: { flexDirection: 'row', alignItems: 'center' },
  lineGap: { marginTop: s(6) },
  lineText: {
    ...font(10.5, '600', { color: palette.navy }),
    flex: 1,
    marginLeft: s(7),
  },
  warn: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginTop: s(12),
    paddingVertical: s(8),
    paddingHorizontal: s(10),
    borderRadius: radius.lg,
    backgroundColor: palette.goldTint,
  },
  warnText: {
    ...font(10, '700', { color: palette.goldText, lineHeight: 1.4 }),
    flex: 1,
    marginLeft: s(6),
  },
  actions: {
    flexDirection: 'row',
    marginTop: s(14),
    paddingTop: s(12),
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: palette.divider,
  },
  cancel: { marginRight: s(8) },
});

export const ApproveAssignDialog = memo(ApproveAssignDialogComponent);
ApproveAssignDialog.displayName = 'ApproveAssignDialog';
