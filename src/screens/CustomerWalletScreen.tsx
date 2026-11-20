import React, { useMemo, useState } from 'react';
import { Image, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';

import {
  AppHeader,
  Card,
  Content,
  Icon,
  IconWell,
  ImageViewerModal,
  ListState,
  Screen,
} from '@components/index';
import { palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { radius } from '@theme/radius';
import { s } from '@theme/metrics';
import type { RootStackParamList } from '@navigation/types';
import { useApi } from '@hooks/useApi';
import { customerRecordService } from '@services/fleetRecords.service';
import {
  flattenWallet,
  type CustomerWallet,
  type WalletItem,
} from '@utils/customerRecords';
import { authedImageSource } from '@utils/mediaUrl';
import { formatDate } from '@utils/documentDates';
import { kindLabel } from '@utils/documentsArchive';

/**
 * A customer's bills and delivery photos — the web profile's "Bills & Photos"
 * tab.
 *
 *   BILLS & INVOICES — the scans the customer uploaded against a shipment:
 *   pictures as a grid, other files (PDFs) as rows that open the document ·
 *   DELIVERY PHOTOS — the proof-of-delivery pictures they hold
 *
 * Every picture opens in the in-app viewer as a swipeable gallery, captioned
 * with its shipment. The thumbnails come already signed from the wallet read,
 * so the grid costs one request, not one per picture.
 */
type Rt = RouteProp<RootStackParamList, 'CustomerWallet'>;

export const CustomerWalletScreen: React.FC = () => {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { params } = useRoute<Rt>();
  const { data, loading, error, refreshing, refetch } = useApi<CustomerWallet>(
    () => customerRecordService.wallet(params.customerId),
    [params.customerId],
  );

  const { bills, photos } = useMemo(() => flattenWallet(data), [data]);
  const billPictures = useMemo(() => bills.filter(b => b.isImage && b.url), [bills]);
  const billFiles = useMemo(() => bills.filter(b => !(b.isImage && b.url)), [bills]);
  const deliveryPhotos = useMemo(() => photos.filter(p => p.url), [photos]);

  const [gallery, setGallery] = useState<{ items: WalletItem[]; start: number } | null>(null);

  return (
    <Screen backgroundColor={palette.white}>
      <AppHeader
        title="Bills & Photos"
        subtitle={params.company}
        showBack
        onBackPress={navigation.goBack}
      />
      {/* Pulled to re-read — a bill uploaded meanwhile shows without leaving. */}
      <Content
        padding={12}
        safeBottom
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refetch} />}
      >
        <ListState
          loading={loading}
          error={error}
          empty={false}
          what="the bills and photos"
          onRetry={refetch}
        />

        {data ? (
          <>
            <Text style={styles.section}>BILLS & INVOICES · {bills.length}</Text>
            {bills.length === 0 ? (
              <Card padding={14}>
                <View style={styles.empty}>
                  <IconWell
                    icon="receipt"
                    size={34}
                    iconSize={16}
                    backgroundColor={palette.navyTint}
                    color={palette.slate400}
                    borderRadius={radius.lg}
                  />
                  <Text style={styles.emptyText}>
                    Invoices and bills the customer uploads against a shipment show
                    here.
                  </Text>
                </View>
              </Card>
            ) : (
              <>
                {billPictures.length > 0 ? (
                  <PictureGrid
                    items={billPictures}
                    onOpen={start => setGallery({ items: billPictures, start })}
                  />
                ) : null}
                {billFiles.length > 0 ? (
                  <Card padding={0} clip>
                    {billFiles.map((bill, index) => (
                      <Pressable
                        key={bill.id}
                        onPress={() =>
                          navigation.navigate('DocumentDetails', { documentId: bill.id })
                        }
                        accessibilityRole="button"
                        accessibilityLabel={`Open ${bill.name}`}
                        style={({ pressed }) => [
                          styles.file,
                          index > 0 && styles.fileDivider,
                          pressed && styles.pressed,
                        ]}
                      >
                        <IconWell
                          icon="file-text"
                          size={28}
                          iconSize={14}
                          backgroundColor={palette.navyTint}
                          color={palette.navy}
                          borderRadius={radius.md}
                        />
                        <View style={styles.fileBody}>
                          <Text style={styles.fileName} numberOfLines={1}>
                            {bill.name}
                          </Text>
                          <Text style={styles.fileMeta} numberOfLines={1}>
                            #{bill.reference} · {kindLabel(bill.kind)} · {formatDate(bill.at) ?? ''}
                          </Text>
                        </View>
                        <Icon name="chevron-right" size={13} color={palette.slate300} />
                      </Pressable>
                    ))}
                  </Card>
                ) : null}
              </>
            )}

            <Text style={styles.section}>DELIVERY PHOTOS · {deliveryPhotos.length}</Text>
            {deliveryPhotos.length === 0 ? (
              <Card padding={14}>
                <Text style={styles.emptyText}>
                  No delivery photos yet — they arrive with each proof of delivery.
                </Text>
              </Card>
            ) : (
              <PictureGrid
                items={deliveryPhotos}
                onOpen={start => setGallery({ items: deliveryPhotos, start })}
              />
            )}
          </>
        ) : null}
      </Content>

      <ImageViewerModal
        visible={gallery !== null}
        paging="swipe"
        startIndex={gallery?.start ?? 0}
        images={(gallery?.items ?? []).map(item => ({
          uri: String(item.url),
          label: item.name,
          caption: `#${item.reference} · ${formatDate(item.at) ?? ''}`,
        }))}
        title="Bills & Photos"
        onClose={() => setGallery(null)}
      />
    </Screen>
  );
};

/** Pictures three to a row, each tagged with its shipment. */
const PictureGrid: React.FC<{ items: WalletItem[]; onOpen: (index: number) => void }> = ({
  items,
  onOpen,
}) => (
  <View style={styles.grid}>
    {items.map((item, index) => {
      const source = authedImageSource(item.url);
      return (
        <Pressable
          key={item.id}
          onPress={() => onOpen(index)}
          accessibilityRole="imagebutton"
          accessibilityLabel={`${item.name}, shipment ${item.reference}`}
          style={({ pressed }) => [
            styles.tile,
            index % 3 !== 2 && styles.tileGap,
            pressed && styles.pressed,
          ]}
        >
          {source ? <Image source={source} style={styles.thumb} resizeMode="cover" /> : null}
          <View style={styles.tileTag}>
            <Text style={styles.tileTagText} numberOfLines={1}>
              #{item.reference}
            </Text>
          </View>
        </Pressable>
      );
    })}
  </View>
);

const styles = StyleSheet.create({
  section: {
    ...font(9, '800', { color: palette.red, letterSpacing: 0.8 }),
    marginTop: s(10),
    marginBottom: s(6),
  },
  empty: { alignItems: 'center' },
  emptyText: {
    ...font(9.5, '500', { color: palette.slate500, lineHeight: 1.45 }),
    marginTop: s(6),
    textAlign: 'center',
  },
  grid: { flexDirection: 'row', flexWrap: 'wrap', marginBottom: s(4) },
  tile: {
    width: '32%',
    aspectRatio: 1,
    marginBottom: s(8),
    borderRadius: radius.lg,
    overflow: 'hidden',
    backgroundColor: palette.surfaceAlt,
  },
  tileGap: { marginRight: '2%' },
  thumb: { width: '100%', height: '100%' },
  tileTag: {
    position: 'absolute',
    left: s(4),
    right: s(4),
    bottom: s(4),
    paddingVertical: s(1.5),
    paddingHorizontal: s(4),
    borderRadius: radius.xs,
    backgroundColor: 'rgba(13,38,71,0.72)',
  },
  tileTagText: font(7.5, '800', { color: palette.white }),
  pressed: { opacity: 0.75 },
  file: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: s(9),
    paddingHorizontal: s(11),
  },
  fileDivider: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: palette.divider,
  },
  fileBody: { flex: 1, minWidth: 0, marginHorizontal: s(10) },
  fileName: font(10.5, '800', { color: palette.navy }),
  fileMeta: { ...font(8.5, '500', { color: palette.slate500 }), marginTop: s(1) },
});
