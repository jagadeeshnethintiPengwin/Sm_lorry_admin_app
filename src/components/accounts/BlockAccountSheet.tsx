import React, { memo, useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { BottomSheet } from '@components/modals/BottomSheet';
import { Button } from '@components/buttons/Button';
import { Icon } from '@components/common/Icon';
import { IconWell } from '@components/common/IconWell';
import {
  customerAccessService,
  driverAccessService,
} from '@services/accountAccess.service';
import { palette } from '@theme/colors';
import { font, fontFamily } from '@theme/fonts';
import { radius } from '@theme/radius';
import { s } from '@theme/metrics';
import { blockCopy, type AccountOwner } from '@utils/accountAccess';

/**
 * Block or unblock a customer or a driver — asked first, saying exactly what
 * happens, the web panel's dialog on the phone.
 *
 *   Block:   signed out of their app at once and kept out (a customer cannot
 *            book; a driver is set off duty and given no trip). Nothing is
 *            deleted.
 *   Unblock: back in, everything as it was.
 *
 * The sheet sends it itself (`POST customers|drivers/:id/block|unblock`). A
 * refusal — a driver on a trip is a 409 — stays on the sheet in the server's
 * words, with the sheet open to try again or keep things as they are.
 */
export type BlockAccountSheetProps = {
  visible: boolean;
  owner: AccountOwner;
  accountId: string;
  /** The company or the driver's name — named in the sheet. */
  name: string;
  /** Whether the account is blocked now — the sheet offers the opposite. */
  blocked: boolean;
  onClose: () => void;
  /** It went through: the account as the server now has it, and the new state. */
  onDone: (updated: Record<string, unknown> | null, nowBlocked: boolean) => void;
};

const BlockAccountSheetComponent: React.FC<BlockAccountSheetProps> = ({
  visible,
  owner,
  accountId,
  name,
  blocked,
  onClose,
  onDone,
}) => {
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  // Every opening starts clean — no refusal left over from the last try.
  useEffect(() => {
    if (visible) {
      setFailure(null);
    }
  }, [visible]);

  const copy = blockCopy(owner, name, blocked);

  const close = useCallback(() => {
    if (!busy) {
      onClose();
    }
  }, [busy, onClose]);

  const confirm = useCallback(async () => {
    if (busy) {
      return;
    }
    setBusy(true);
    setFailure(null);
    try {
      const service = owner === 'customer' ? customerAccessService : driverAccessService;
      const updated = await (blocked
        ? service.unblock(accountId)
        : service.block(accountId));
      onDone(
        updated && typeof updated === 'object'
          ? (updated as Record<string, unknown>)
          : null,
        !blocked,
      );
    } catch (error) {
      setFailure(
        error instanceof Error && error.message
          ? error.message
          : blocked
            ? `Could not unblock this ${owner}. Try again.`
            : `Could not block this ${owner}. Try again.`,
      );
    } finally {
      setBusy(false);
    }
  }, [accountId, blocked, busy, onDone, owner]);

  return (
    <BottomSheet
      visible={visible}
      onClose={close}
      dismissOnBackdropPress={!busy}
      paddingTop={12}
      paddingBottom={12}
    >
      <View style={styles.head}>
        <IconWell
          icon={blocked ? 'shield-check' : 'ban'}
          size={36}
          iconSize={17}
          backgroundColor={blocked ? palette.greenTint : palette.redTint}
          color={blocked ? palette.green : palette.red}
          borderRadius={radius.lg}
        />
        <Text style={styles.title} numberOfLines={1}>
          {copy.title}
        </Text>
      </View>

      {/* The name first and in bold, as the web's dialog has it. */}
      <Text style={styles.lead}>
        <Text style={styles.leadName}>{copy.name}</Text> {copy.lead}
      </Text>
      {copy.note ? <Text style={styles.note}>{copy.note}</Text> : null}

      {failure ? (
        <View style={styles.failure} accessibilityLiveRegion="polite">
          <Icon name="alert-circle" size={12} color={palette.red} />
          <Text style={styles.failureText}>{failure}</Text>
        </View>
      ) : null}

      <View style={styles.actions}>
        <Button
          label={copy.keepLabel}
          variant="outline"
          flex={1}
          padding={10}
          fontSize={12}
          borderColor={palette.border}
          disabled={busy}
          onPress={close}
          style={styles.btnGap}
        />
        <Button
          label={busy ? copy.busyLabel : copy.confirmLabel}
          variant={blocked ? 'primary' : 'red'}
          icon={blocked ? 'shield-check' : 'ban'}
          iconSize={14}
          flex={1.4}
          padding={10}
          fontSize={12}
          gap={5}
          loading={busy}
          disabled={busy}
          accessibilityLabel={`${copy.confirmLabel} ${name || `this ${owner}`}`}
          onPress={confirm}
        />
      </View>
    </BottomSheet>
  );
};

export const BlockAccountSheet = memo(BlockAccountSheetComponent);
BlockAccountSheet.displayName = 'BlockAccountSheet';

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', marginBottom: s(10) },
  title: {
    ...font(14, '800', { color: palette.navy }),
    flex: 1,
    minWidth: 0,
    marginLeft: s(10),
  },
  lead: font(11, '600', { color: palette.navy, lineHeight: 1.45 }),
  // The web's `<strong className="font-black">` — the heaviest face bundled.
  leadName: { fontFamily: fontFamily.extraBold },
  note: {
    ...font(10, '500', { color: palette.slate500, lineHeight: 1.45 }),
    marginTop: s(6),
  },
  failure: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginTop: s(10),
    paddingVertical: s(8),
    paddingHorizontal: s(10),
    backgroundColor: palette.redTint,
    borderRadius: radius.md,
  },
  failureText: {
    ...font(9.5, '700', { color: palette.redDark, lineHeight: 1.4 }),
    flex: 1,
    marginLeft: s(6),
  },
  actions: { flexDirection: 'row', marginTop: s(14) },
  btnGap: { marginRight: s(8) },
});
