import React, { memo, useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { Card } from '@components/common/Card';
import { Icon } from '@components/common/Icon';
import { ImageSourceSheet } from '@components/modals/ImageSourceSheet';
import { useApi } from '@hooks/useApi';
import {
  useDocumentPicker,
  useImagePicker,
  type PickedImage,
} from '@hooks/useImagePicker';
import {
  tripOpsService,
  type OfficeDocumentRequest,
} from '@services/tripOps.service';
import { uploadService } from '@services/upload.service';
import { palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { radius } from '@theme/radius';
import { s } from '@theme/metrics';

/**
 * The papers the *driver* is waiting on the office for — a permit copy at a
 * checkpost, a fresh e-way bill — each with Send document.
 *
 * The app listed them in the request history ("Asked by driver · for the
 * office") and stopped there: the office could see the driver was stuck and
 * had no way to hand anything over from a phone. A photo, a gallery pick or a
 * PDF is uploaded, filed on the trip against the request, and the driver is
 * told — the web panel's "The driver needs N documents from the office".
 *
 * Reads its own list and hides itself when nothing is outstanding.
 */
type Props = {
  tripId: string;
  /** Re-read whenever this changes — the screen's own refresh. */
  refreshKey?: number;
  /** Sent and filed; the screen re-reads its documents and says so. */
  onAnswered: (message: string) => void;
};

const OfficeRequestsCardComponent: React.FC<Props> = ({
  tripId,
  refreshKey,
  onAnswered,
}) => {
  const requests = useApi(
    () => tripOpsService.officeRequests(tripId),
    [tripId, refreshKey],
  );
  const [target, setTarget] = useState<OfficeDocumentRequest | null>(null);
  const [sending, setSending] = useState<string | null>(null);
  const [failure, setFailure] = useState<{ id: string; text: string } | null>(null);
  const { fromCamera, fromGallery } = useImagePicker();
  const { pickDocument } = useDocumentPicker();
  const refetch = requests.refetch;

  const send = useCallback(
    async (pickFn: () => Promise<PickedImage[]>) => {
      const request = target;
      setTarget(null);
      if (!request) {
        return;
      }
      /*
       * The pick is inside the try too: a camera permission prompt or picker
       * that throws (no activity to show it over) was an unhandled rejection
       * that left the row saying nothing at all.
       */
      try {
        const [file] = await pickFn();
        if (!file) {
          return;
        }
        setSending(request.id);
        setFailure(null);
        // Named, so the customer's paper stays off the public file domain —
        // an office upload with no kind is stored as public.
        const stored = await uploadService.upload(file, { kind: 'TRIP_DOCUMENT' });
        await tripOpsService.answerRequest(tripId, {
          requestId: request.id,
          name: file.fileName || `${request.documentType}.jpg`,
          fileUrl: stored.url,
          sizeBytes: stored.size,
        });
        refetch();
        onAnswered(`${request.documentType} sent — the driver has been told.`);
      } catch (error) {
        setFailure({
          id: request.id,
          text:
            error instanceof Error
              ? error.message
              : 'It did not go through. Check your signal and try again.',
        });
      } finally {
        setSending(null);
      }
    },
    [target, tripId, refetch, onAnswered],
  );

  const rows = requests.data ?? [];
  if (!rows.length) {
    return null;
  }

  return (
    <>
      <Card padding={12} style={styles.card}>
        <View style={styles.head}>
          <Icon name="file-text" size={14} color={palette.goldText} />
          <Text style={styles.headText}>
            The driver needs {rows.length}{' '}
            {rows.length === 1 ? 'document' : 'documents'} from the office
          </Text>
        </View>
        {rows.map((request, index) => (
          <View
            key={request.id}
            style={[styles.row, index > 0 ? styles.rowDivided : null]}
          >
            <View style={styles.body}>
              <Text style={styles.type}>{request.documentType}</Text>
              {request.note ? <Text style={styles.note}>{request.note}</Text> : null}
              {failure?.id === request.id ? (
                <Text style={styles.error}>{failure.text}</Text>
              ) : null}
            </View>
            <Pressable
              onPress={() => setTarget(request)}
              disabled={sending !== null}
              accessibilityRole="button"
              accessibilityLabel={`Send the ${request.documentType} to the driver`}
              accessibilityState={{ busy: sending === request.id }}
              style={({ pressed }) => [
                styles.send,
                (pressed || (sending !== null && sending !== request.id)) &&
                  styles.pressed,
              ]}
            >
              {sending === request.id ? (
                <ActivityIndicator size="small" color={palette.navy} />
              ) : (
                <Icon name="upload" size={12} color={palette.navy} />
              )}
              <Text style={styles.sendText}>
                {sending === request.id ? 'Sending…' : 'Send document'}
              </Text>
            </Pressable>
          </View>
        ))}
      </Card>

      <ImageSourceSheet
        visible={target !== null}
        onClose={() => setTarget(null)}
        onCamera={() => send(fromCamera)}
        onGallery={() => send(() => fromGallery(1))}
        onDocument={() => send(pickDocument)}
        title={target ? `Send ${target.documentType}` : 'Send document'}
        subtitle="Photo or PDF — filed on the trip and sent to the driver"
      />
    </>
  );
};

export const OfficeRequestsCard = memo(OfficeRequestsCardComponent);
OfficeRequestsCard.displayName = 'OfficeRequestsCard';

const styles = StyleSheet.create({
  card: {
    backgroundColor: palette.goldTint,
    borderColor: palette.goldSoft,
    borderWidth: 1,
  },
  head: { flexDirection: 'row', alignItems: 'center', marginBottom: s(6) },
  headText: {
    ...font(10.5, '800', { color: palette.goldText }),
    marginLeft: s(6),
    flex: 1,
  },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: s(8) },
  rowDivided: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: palette.goldSoft,
  },
  body: { flex: 1, minWidth: 0, marginRight: s(10) },
  type: font(11, '800', { color: palette.navy }),
  note: {
    ...font(9, '600', { color: palette.slate700, lineHeight: 1.4 }),
    marginTop: s(2),
  },
  error: {
    ...font(9, '700', { color: palette.red, lineHeight: 1.4 }),
    marginTop: s(3),
  },
  send: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: s(6),
    paddingHorizontal: s(10),
    borderRadius: radius.md,
    backgroundColor: palette.white,
    borderWidth: 1,
    borderColor: palette.goldSoft,
  },
  sendText: { ...font(10, '800', { color: palette.navy }), marginLeft: s(5) },
  pressed: { opacity: 0.6 },
});
