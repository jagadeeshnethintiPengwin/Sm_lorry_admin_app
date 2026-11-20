import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Image, StyleSheet, Text, View } from 'react-native';
// The New-Architecture-safe wrapper — see Gradient.tsx for why not the raw lib.
import { Gradient as LinearGradient } from '@components/common/Gradient';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';

import {
  AppHeader,
  Button,
  Card,
  ConfirmDialog,
  Content,
  Footer,
  Icon,
  IconWell,
  ImageViewerModal,
  ListState,
  RadialGlow,
  Screen,
} from '@components/index';
import type { IconName } from '@components/common/Icon';
import { alpha, gradients, palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { radius } from '@theme/radius';
import { s } from '@theme/metrics';
import type { RootStackParamList } from '@navigation/types';
import { useApi } from '@hooks/useApi';
import { useDocumentOpener } from '@hooks/useDocumentOpener';
import { archiveService } from '@services/fleetRecords.service';
import { documentService } from '@services/fleet.service';
import {
  bookingRefOf,
  formatSize,
  kindLabel,
  stampOf,
  tripRefOf,
  type ArchiveDocument,
} from '@utils/documentsArchive';
import { isImageDoc } from '@utils/mediaUrl';

/**
 * One archive document in full — the web panel's document page.
 *
 *   navy hero (kind well, name, kind · trip · size) · the file itself — a
 *   picture inline, anything else one tap from the phone's viewer, or a plain
 *   "metadata only" note when nothing was stored · DETAILS (type, trip,
 *   booking, uploaded by and when, size) · Open trip / Share / Delete
 *
 * Deleting asks first and cannot be undone; on success the screen closes and
 * the archive list re-reads on focus.
 */
type Rt = RouteProp<RootStackParamList, 'DocumentDetails'>;

const KIND_ICON: Record<string, IconName> = {
  WAYBILL: 'file-text',
  EWAY: 'scroll-text',
  INVOICE: 'receipt',
  LR: 'file-check',
  CHALLAN: 'file-check',
  POD: 'package-check',
  OTHER: 'folder-archive',
};

export const DocumentDetailsScreen: React.FC = () => {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { params } = useRoute<Rt>();
  const { data, loading, error, refetch } = useApi<ArchiveDocument>(
    () => archiveService.get(params.documentId),
    [params.documentId],
  );
  const opener = useDocumentOpener();

  const name = String(data?.name ?? 'Document');
  const kind = String(data?.kind ?? 'OTHER').toUpperCase();
  const tripRef = data ? tripRefOf(data) : null;
  const bookingRef = data ? bookingRefOf(data) : null;
  const stored = Boolean(data?.fileUrl);
  const picture = stored && isImageDoc(data?.fileUrl ?? '', name);

  /*
   * The preview, through a signed link. The detail read hands back a display
   * URL that may be the guarded route, which `<Image>` cannot authenticate
   * against; the download route signs it for an hour.
   */
  const [preview, setPreview] = useState<string | null>(null);
  const [previewFailed, setPreviewFailed] = useState(false);
  useEffect(() => {
    if (!picture || !data?.id) {
      return;
    }
    let active = true;
    documentService
      .downloadUrl(data.id)
      .then(url => active && setPreview(url))
      .catch(() => active && setPreviewFailed(true));
    return () => {
      active = false;
    };
  }, [data?.id, picture]);

  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const remove = useCallback(async () => {
    setDeleting(true);
    setDeleteError(null);
    try {
      await archiveService.remove(params.documentId);
      setConfirming(false);
      navigation.goBack();
    } catch (failure) {
      setDeleteError(
        failure instanceof Error ? failure.message : 'The document could not be deleted.',
      );
    } finally {
      setDeleting(false);
    }
  }, [navigation, params.documentId]);

  const rows: Array<[string, string]> = data
    ? [
        ['Type', kindLabel(kind)],
        ['Related trip', tripRef ? `#${tripRef}` : '—'],
        ['Booking', bookingRef ? `#${bookingRef}` : '—'],
        ['Uploaded by', String(data.uploadedBy ?? '—')],
        ['Uploaded', stampOf(data.createdAt)],
        ['Size on record', formatSize(data.sizeBytes)],
      ]
    : [];

  return (
    <Screen backgroundColor={palette.white}>
      <AppHeader
        title="Document"
        subtitle={kindLabel(kind)}
        showBack
        onBackPress={navigation.goBack}
      />

      <Content padding={12} safeBottom>
        <ListState
          loading={loading}
          error={error}
          empty={!data}
          what="this document"
          onRetry={refetch}
        />

        {data ? (
          <>
            <LinearGradient
              colors={gradients.navyHero as unknown as string[]}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={styles.hero}
            >
              <RadialGlow size={120} color={palette.gold} opacity={0.3} top={-30} right={-30} />
              <View style={styles.heroRow}>
                <View style={styles.heroWell}>
                  <Icon name={KIND_ICON[kind] ?? 'file-text'} size={20} color={palette.gold} />
                </View>
                <View style={styles.heroBody}>
                  <Text style={styles.heroName} numberOfLines={2}>
                    {name}
                  </Text>
                  <Text style={styles.heroMeta} numberOfLines={1}>
                    {[kindLabel(kind), tripRef ? `Trip #${tripRef}` : null, formatSize(data.sizeBytes)]
                      .filter(Boolean)
                      .join(' · ')}
                  </Text>
                </View>
              </View>
            </LinearGradient>

            <Text style={styles.section}>PREVIEW</Text>
            <Card padding={stored && picture && preview ? 0 : 14} clip>
              {!stored ? (
                <View style={styles.center}>
                  <IconWell
                    icon="file-text"
                    size={34}
                    iconSize={16}
                    backgroundColor={palette.surfaceAlt}
                    color={palette.slate400}
                    borderRadius={radius.lg}
                  />
                  <Text style={styles.noteText}>
                    This is a metadata-only entry — nothing was stored against it.
                  </Text>
                </View>
              ) : picture && preview && !previewFailed ? (
                <Image
                  source={{ uri: preview }}
                  style={styles.image}
                  resizeMode="contain"
                  onError={() => setPreviewFailed(true)}
                  accessibilityLabel={name}
                />
              ) : picture && !previewFailed ? (
                <View style={styles.center}>
                  <ActivityIndicator color={palette.navy} />
                  <Text style={styles.noteText}>Loading preview…</Text>
                </View>
              ) : (
                <View style={styles.center}>
                  <IconWell
                    icon={KIND_ICON[kind] ?? 'file-text'}
                    size={34}
                    iconSize={16}
                    backgroundColor={palette.navyTint}
                    color={palette.navy}
                    borderRadius={radius.lg}
                  />
                  <Text style={styles.noteText}>
                    {previewFailed
                      ? 'The preview could not be loaded here.'
                      : 'This file opens in the phone’s own viewer.'}
                  </Text>
                  <Button
                    label="Open file"
                    variant="outline"
                    icon="external-link"
                    iconSize={13}
                    padding={8}
                    fontSize={11}
                    borderColor={palette.border}
                    loading={opener.openingId === data.id}
                    onPress={() => opener.view(data)}
                    style={styles.openBtn}
                  />
                </View>
              )}
            </Card>

            <Text style={styles.section}>DETAILS</Text>
            <Card padding={0} clip>
              {rows.map(([label, value], index) => (
                <View key={label} style={[styles.row, index > 0 && styles.rowDivider]}>
                  <Text style={styles.rowLabel}>{label}</Text>
                  <Text style={styles.rowValue} numberOfLines={2}>
                    {value}
                  </Text>
                </View>
              ))}
            </Card>

            {data.tripId ? (
              <Button
                label={`Open trip #${tripRef ?? ''}`.trim()}
                variant="outline"
                icon="route"
                iconSize={13}
                padding={10}
                fontSize={11.5}
                borderColor={palette.border}
                onPress={() => navigation.navigate('TripDetails', { tripId: String(data.tripId) })}
                style={styles.tripBtn}
              />
            ) : null}
          </>
        ) : null}
      </Content>

      {data ? (
        <Footer>
          <View style={styles.footerRow}>
            <Button
              label="Delete"
              variant="outline"
              icon="trash-2"
              color={palette.red}
              borderColor={palette.redSoft}
              padding={12}
              fontSize={12}
              flex={1}
              onPress={() => {
                setDeleteError(null);
                setConfirming(true);
              }}
              style={styles.footerGap}
            />
            <Button
              label="Share"
              variant="gold"
              icon="share-2"
              padding={12}
              fontSize={12}
              flex={1.4}
              disabled={!stored || opener.openingId !== null}
              loading={opener.openingId === data.id}
              onPress={() => opener.share(data)}
            />
          </View>
        </Footer>
      ) : null}

      <ConfirmDialog
        visible={confirming}
        tone="danger"
        icon="trash-2"
        title="Delete document?"
        message={
          deleteError ??
          `"${name}" is removed from the archive. This cannot be undone.`
        }
        confirmLabel={deleting ? 'Deleting…' : 'Delete'}
        cancelLabel="Keep document"
        busy={deleting}
        onConfirm={remove}
        onCancel={() => (deleting ? undefined : setConfirming(false))}
      />

      <ImageViewerModal
        visible={opener.viewer !== null}
        uri={opener.viewer?.uri}
        title={opener.viewer?.title}
        onClose={opener.closeViewer}
      />
    </Screen>
  );
};

const styles = StyleSheet.create({
  hero: { borderRadius: radius.xxl, padding: s(14), overflow: 'hidden' },
  heroRow: { flexDirection: 'row', alignItems: 'center' },
  heroWell: {
    width: s(44),
    height: s(44),
    borderRadius: radius.lg,
    backgroundColor: alpha.white12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroBody: { flex: 1, minWidth: 0, marginLeft: s(12) },
  heroName: font(14, '800', { color: palette.white }),
  heroMeta: { ...font(9.5, '600', { color: alpha.white70 }), marginTop: s(3) },
  section: {
    ...font(9, '800', { color: palette.red, letterSpacing: 0.8 }),
    marginTop: s(14),
    marginBottom: s(6),
  },
  center: { alignItems: 'center' },
  noteText: {
    ...font(9.5, '600', { color: palette.slate500, lineHeight: 1.45 }),
    marginTop: s(8),
    textAlign: 'center',
  },
  openBtn: { marginTop: s(10) },
  image: { width: '100%', height: s(300), backgroundColor: palette.surfaceAlt },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingVertical: s(9),
    paddingHorizontal: s(11),
  },
  rowDivider: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: palette.divider,
  },
  rowLabel: { width: s(95), ...font(9.5, '700', { color: palette.slate500 }) },
  rowValue: { flex: 1, textAlign: 'right', ...font(10.5, '800', { color: palette.navy }) },
  tripBtn: { marginTop: s(12) },
  footerRow: { flexDirection: 'row' },
  footerGap: { marginRight: s(8) },
});
