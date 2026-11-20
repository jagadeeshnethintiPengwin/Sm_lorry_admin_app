import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
// The New-Architecture-safe wrapper — see Gradient.tsx for why not the raw lib.
import { Gradient as LinearGradient } from '@components/common/Gradient';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';

import {
  AppHeader,
  Button,
  Card,
  Checkbox,
  ConfirmDialog,
  Content,
  Footer,
  Icon,
  IconWell,
  ImageViewerModal,
  ListState,
  Screen,
  Toast,
} from '@components/index';
import type { IconName } from '@components/common/Icon';
import { FilterChips, type FilterChip } from '@components/fleet/FilterChips';
import { LoadMoreFooter } from '@components/fleet/LoadMoreFooter';
import { palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { radius } from '@theme/radius';
import { s } from '@theme/metrics';
import type { RootStackParamList } from '@navigation/types';
import { usePagedList } from '@hooks/usePagedList';
import { useDocumentOpener } from '@hooks/useDocumentOpener';
import { archiveService } from '@services/fleetRecords.service';
import {
  DOCUMENT_KINDS,
  KIND_CHIP,
  dayOf,
  deleteTitle,
  formatSize,
  groupByShipment,
  kindCounts,
  matchesArchiveSearch,
  type ArchiveDocument,
} from '@utils/documentsArchive';
import { nearBottom, showingLine } from '@utils/paging';

/**
 * Screen 24 — Documents.
 *
 *   search · a chip per document type with its count · the documents grouped
 *   by the shipment they belong to (trip, booking only, or not filed), each
 *   group with its "n of m attached" rail · per file: open, share, delete ·
 *   Select mode for deleting several at once
 *
 * The archive is read a page at a time and filtered by type on the server;
 * it used to be one read of 100 rows, so anything older was simply not there.
 * Tapping a file opens its own screen (preview, details, delete).
 *
 * The web panel's "Upload Documents" is deliberately not here: it records a
 * file's name and size and stores no file, so it would only add rows nobody
 * can open. Paperwork is filed against its trip, where the file is real.
 */
type Kind = 'all' | (typeof DOCUMENT_KINDS)[number];

const PAGE = 50;
/** The bulk route takes at most 200 ids a call. */
const BULK_MAX = 200;

const KIND_STYLE: Record<string, { icon: IconName; bg: string; color: string }> = {
  WAYBILL: { icon: 'file-text', bg: palette.navyTint, color: palette.navy },
  EWAY: { icon: 'scroll-text', bg: palette.goldTint, color: palette.gold },
  INVOICE: { icon: 'receipt', bg: palette.navyTint, color: palette.navy },
  LR: { icon: 'file-check', bg: palette.goldTint, color: palette.gold },
  CHALLAN: { icon: 'file-check', bg: palette.goldTint, color: palette.gold },
  POD: { icon: 'package-check', bg: palette.redTint, color: palette.red },
  OTHER: { icon: 'folder-archive', bg: palette.navyTint, color: palette.navy },
};

const FILING_LABEL: Record<string, string> = {
  TRIP: 'TRIP',
  BOOKING: 'BOOKING',
  UNFILED: 'NOT FILED',
};

export const DocumentsScreen: React.FC = () => {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState<Kind>('all');

  const list = usePagedList<ArchiveDocument>(
    (page, limit) => archiveService.page({ page, limit, kind }),
    [kind],
    PAGE,
  );

  /*
   * The chips' numbers. The server counts within the filter it was given, so
   * a list narrowed to POD says there are no invoices. The whole archive's
   * tally is kept from the last unfiltered read, and the picked kind's own
   * count refreshed from each filtered one.
   */
  const [tally, setTally] = useState<Record<string, number> | null>(null);
  useEffect(() => {
    const counts = list.meta?.counts as Record<string, number> | undefined;
    if (!counts) {
      return;
    }
    if (kind === 'all') {
      setTally(counts);
    } else {
      setTally(prev => ({ ...(prev ?? {}), [kind]: Number(counts[kind] ?? 0) }));
    }
  }, [kind, list.meta]);
  const counts = useMemo(() => kindCounts(tally), [tally]);

  const chips = useMemo<Array<FilterChip<Kind>>>(
    () => [
      { key: 'all', label: 'All', count: counts.all },
      ...DOCUMENT_KINDS.map(k => ({ key: k as Kind, label: KIND_CHIP[k], count: counts[k] })),
    ],
    [counts],
  );

  /*
   * Search reads the name and the trip or booking a file is filed under — the
   * office mostly searches by trip number, which the server's own search
   * (file names only) cannot find. It runs over the rows loaded, and while a
   * search is typed the rest of the archive keeps loading behind it, so a
   * match on page six is found without scrolling to it.
   */
  const term = query.trim();
  const { hasMore, loading, loadingMore, loadMore, error: listError } = list;
  /*
   * Stops at a failed page. A failure leaves `hasMore` true and flips
   * `loadingMore` back off, which re-ran this effect straight into another
   * request — on a dropped connection the search fired page reads back to back
   * for as long as it was typed. The error and its TRY AGAIN show instead.
   */
  useEffect(() => {
    if (term && hasMore && !loading && !loadingMore && !listError) {
      loadMore();
    }
  }, [term, hasMore, loading, loadingMore, listError, loadMore, list.items.length]);

  const visible = useMemo(
    () => (term ? list.items.filter(d => matchesArchiveSearch(d, term)) : list.items),
    [list.items, term],
  );
  const groups = useMemo(() => groupByShipment(visible), [visible]);

  const opener = useDocumentOpener();

  // ------------------------------------------------------------- selecting
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const toggle = useCallback((id: string) => {
    setSelected(prev => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  }, []);
  const stopSelecting = useCallback(() => {
    setSelecting(false);
    setSelected(new Set());
  }, []);
  const allVisibleSelected =
    visible.length > 0 && visible.every(d => selected.has(String(d.id)));

  // --------------------------------------------------------------- deleting
  const [pendingDelete, setPendingDelete] = useState<ArchiveDocument[] | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const askDelete = useCallback((docs: ArchiveDocument[]) => {
    if (docs.length === 0) {
      return;
    }
    setDeleteError(null);
    setPendingDelete(docs);
  }, []);

  const confirmDelete = useCallback(async () => {
    if (!pendingDelete) {
      return;
    }
    setDeleting(true);
    setDeleteError(null);
    try {
      const ids = pendingDelete.map(d => String(d.id));
      if (ids.length === 1) {
        await archiveService.remove(ids[0]);
      } else {
        for (let i = 0; i < ids.length; i += BULK_MAX) {
          await archiveService.removeMany(ids.slice(i, i + BULK_MAX));
        }
      }
      setToast(ids.length === 1 ? 'Document deleted.' : `${ids.length} documents deleted.`);
      setPendingDelete(null);
      stopSelecting();
      list.refetch();
    } catch (failure) {
      setDeleteError(
        failure instanceof Error ? failure.message : 'The documents could not be deleted.',
      );
    } finally {
      setDeleting(false);
    }
  }, [list, pendingDelete, stopSelecting]);

  const total = Number(list.meta?.total ?? list.items.length);

  return (
    <Screen backgroundColor={palette.white}>
      <AppHeader
        title="Documents"
        subtitle={
          selecting
            ? `${selected.size} selected`
            : `${counts.all || total} documents · trip-wise archive`
        }
        showBack
        onBackPress={navigation.goBack}
        showRightSlot
        rightIcon={selecting ? 'x' : 'clipboard-check'}
        rightAccessibilityLabel={selecting ? 'Stop selecting' : 'Select documents'}
        onRightPress={selecting ? stopSelecting : () => setSelecting(true)}
      />

      <View style={styles.searchWrap}>
        <View style={styles.search}>
          <Icon name="search" size={16} color={palette.slate400} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Search by trip ID or file name..."
            placeholderTextColor={palette.slate400}
            style={styles.searchInput}
            accessibilityLabel="Search documents"
            autoCapitalize="characters"
            autoCorrect={false}
          />
          {query ? (
            <Pressable
              onPress={() => setQuery('')}
              accessibilityRole="button"
              accessibilityLabel="Clear search"
              hitSlop={s(6)}
            >
              <Icon name="x" size={14} color={palette.slate400} />
            </Pressable>
          ) : null}
        </View>
      </View>

      <FilterChips chips={chips} value={kind} onChange={setKind} label="Document type" />

      <Content
        padding={12}
        contentStyle={styles.contentTop}
        safeBottom={!selecting}
        scrollEventThrottle={200}
        onScroll={e => {
          if (nearBottom(e.nativeEvent)) {
            list.loadMore();
          }
        }}
        refreshControl={
          <RefreshControl refreshing={list.refreshing} onRefresh={list.refetch} />
        }
      >
        <ListState
          loading={list.loading}
          error={list.error}
          empty={groups.length === 0}
          what="documents"
          emptyIcon="folder-archive"
          emptyHint={
            term
              ? list.hasMore
                ? 'Still searching the rest of the archive…'
                : 'Nothing matches that search.'
              : kind === 'all'
                ? 'Paperwork filed against trips lands here.'
                : 'No documents of this type.'
          }
          onRetry={list.refetch}
        />

        {groups.map(group => (
          <Card key={group.key} padding={0} clip accentColor={palette.gold} accentWidth={3}>
            <View style={styles.groupHead}>
              <View style={styles.groupTop}>
                <View style={styles.groupTitleBlock}>
                  <Text style={styles.groupRef}>{group.title}</Text>
                  <Text style={styles.groupRoute}>{group.subtitle}</Text>
                </View>
                <View style={styles.statusChip}>
                  <Text style={styles.statusText}>{FILING_LABEL[group.filing]}</Text>
                </View>
              </View>

              <View style={styles.progressRow}>
                <Text style={styles.progressText}>
                  {group.attached} of {group.docs.length} with a file attached
                </Text>
                <View style={styles.track}>
                  <LinearGradient
                    colors={[palette.gold, palette.goldDark]}
                    start={{ x: 0, y: 0 }}
                    end={{ x: 1, y: 0 }}
                    style={[
                      styles.fill,
                      { width: `${(group.attached / Math.max(1, group.docs.length)) * 100}%` },
                    ]}
                  />
                </View>
              </View>
            </View>

            <View style={styles.tray}>
              {group.docs.map(doc => {
                const id = String(doc.id);
                const k = String(doc.kind ?? 'OTHER').toUpperCase();
                const look = KIND_STYLE[k] ?? KIND_STYLE.OTHER;
                const hasFile = Boolean(doc.fileUrl);
                const name = String(doc.name ?? k);
                const checked = selected.has(id);
                return (
                  <Pressable
                    key={id}
                    onPress={() =>
                      selecting
                        ? toggle(id)
                        : navigation.navigate('DocumentDetails', { documentId: id })
                    }
                    onLongPress={() => {
                      if (!selecting) {
                        setSelecting(true);
                      }
                      toggle(id);
                    }}
                    accessibilityRole="button"
                    accessibilityLabel={selecting ? `${checked ? 'Deselect' : 'Select'} ${name}` : `Open ${name}`}
                    accessibilityState={selecting ? { selected: checked } : undefined}
                    style={({ pressed }) => [
                      styles.fileRow,
                      checked && styles.fileRowOn,
                      pressed && styles.pressed,
                    ]}
                  >
                    <View style={styles.fileLeft}>
                      {selecting ? (
                        <Checkbox
                          checked={checked}
                          onValueChange={() => toggle(id)}
                          accessibilityLabel={`Select ${name}`}
                          style={styles.check}
                        />
                      ) : null}
                      <IconWell
                        icon={look.icon}
                        size={26}
                        iconSize={14}
                        backgroundColor={look.bg}
                        color={look.color}
                        borderRadius={radius.md}
                      />
                      <View style={styles.fileBody}>
                        <Text style={styles.fileName} numberOfLines={1}>
                          {name}
                        </Text>
                        <Text style={styles.fileMeta} numberOfLines={1}>
                          {[KIND_CHIP[k] ?? k, hasFile ? formatSize(doc.sizeBytes) : 'No file', dayOf(doc.createdAt)]
                            .filter(Boolean)
                            .join(' · ')}
                        </Text>
                      </View>
                    </View>

                    {!selecting ? (
                      <View style={styles.fileActions}>
                        <Pressable
                          onPress={() => opener.view(doc)}
                          disabled={!hasFile || opener.openingId !== null}
                          accessibilityRole="button"
                          accessibilityLabel={hasFile ? `View ${name}` : `${name} — no file stored`}
                          accessibilityState={{
                            disabled: !hasFile,
                            busy: opener.openingId === id,
                          }}
                          style={({ pressed }) => [
                            styles.iconBtn,
                            !hasFile && styles.iconBtnDisabled,
                            pressed && hasFile && styles.pressed,
                          ]}
                        >
                          {opener.openingId === id ? (
                            <ActivityIndicator size="small" color={palette.navy} />
                          ) : (
                            <Icon name="eye" size={13} color={hasFile ? palette.navy : palette.slate400} />
                          )}
                        </Pressable>
                        <Pressable
                          onPress={() => opener.share(doc)}
                          disabled={!hasFile || opener.openingId !== null}
                          accessibilityRole="button"
                          accessibilityLabel={`Share ${name}`}
                          accessibilityState={{ disabled: !hasFile }}
                          style={({ pressed }) => [
                            styles.iconBtn,
                            styles.iconBtnGap,
                            !hasFile && styles.iconBtnDisabled,
                            pressed && hasFile && styles.pressed,
                          ]}
                        >
                          <Icon name="share-2" size={13} color={hasFile ? palette.navy : palette.slate400} />
                        </Pressable>
                        <Pressable
                          onPress={() => askDelete([doc])}
                          accessibilityRole="button"
                          accessibilityLabel={`Delete ${name}`}
                          style={({ pressed }) => [
                            styles.iconBtn,
                            styles.iconBtnGap,
                            styles.iconBtnRed,
                            pressed && styles.pressed,
                          ]}
                        >
                          <Icon name="trash-2" size={13} color={palette.red} />
                        </Pressable>
                      </View>
                    ) : null}
                  </Pressable>
                );
              })}
            </View>
          </Card>
        ))}

        {!list.loading && !term ? (
          <LoadMoreFooter
            caption={showingLine(list.items.length, total, 'documents')}
            hasMore={list.hasMore}
            loadingMore={list.loadingMore}
            onLoadMore={list.loadMore}
          />
        ) : null}
      </Content>

      <Toast message={toast} onHide={() => setToast(null)} />

      {selecting ? (
        <Footer>
          <View style={styles.footerRow}>
            <Button
              label={allVisibleSelected ? 'Clear' : 'Select all'}
              variant="outline"
              icon="clipboard-check"
              padding={11}
              fontSize={11.5}
              flex={1}
              borderColor={palette.border}
              onPress={() =>
                setSelected(
                  allVisibleSelected ? new Set() : new Set(visible.map(d => String(d.id))),
                )
              }
              style={styles.footerGap}
            />
            <Button
              label={selected.size ? `Delete ${selected.size}` : 'Delete'}
              variant="red"
              icon="trash-2"
              padding={11}
              fontSize={11.5}
              flex={1.3}
              disabled={selected.size === 0}
              onPress={() => askDelete(list.items.filter(d => selected.has(String(d.id))))}
            />
          </View>
        </Footer>
      ) : null}

      <ConfirmDialog
        visible={pendingDelete !== null}
        tone="danger"
        icon="trash-2"
        title={deleteTitle((pendingDelete ?? []).map(d => String(d.name ?? 'document')))}
        message={
          deleteError ??
          (pendingDelete && pendingDelete.length > 1
            ? 'They are removed from the archive. This cannot be undone.'
            : 'It is removed from the archive. This cannot be undone.')
        }
        confirmLabel={deleting ? 'Deleting…' : 'Delete'}
        cancelLabel="Keep"
        busy={deleting}
        onConfirm={confirmDelete}
        onCancel={() => (deleting ? undefined : setPendingDelete(null))}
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
  searchWrap: {
    paddingVertical: s(10),
    paddingHorizontal: s(12),
    backgroundColor: palette.white,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: palette.border,
  },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: s(9),
    paddingHorizontal: s(11),
    backgroundColor: palette.screenBg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.border,
    borderRadius: radius.lg,
  },
  searchInput: {
    flex: 1,
    padding: 0,
    marginHorizontal: s(8),
    ...font(11, '600', { color: palette.navy }),
  },

  contentTop: { paddingTop: s(10) },

  groupHead: { padding: s(11), backgroundColor: palette.white },
  groupTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: s(6),
  },
  groupTitleBlock: { flex: 1, minWidth: 0, marginRight: s(8) },
  groupRef: font(11, '800', { color: palette.navy, letterSpacing: 0.3 }),
  groupRoute: {
    ...font(9, '600', { color: palette.slate500 }),
    marginTop: s(1),
  },
  statusChip: {
    paddingVertical: s(3),
    paddingHorizontal: s(8),
    backgroundColor: palette.goldTint,
    borderRadius: s(20),
  },
  statusText: font(8, '800', { color: palette.goldText, letterSpacing: 0.5 }),

  progressRow: { flexDirection: 'row', alignItems: 'center' },
  progressText: font(9, '800', { color: palette.navy }),
  track: {
    height: s(5),
    flex: 1,
    maxWidth: s(80),
    backgroundColor: palette.border,
    borderRadius: s(5),
    marginLeft: s(8),
    overflow: 'hidden',
  },
  fill: { height: '100%', borderRadius: s(5) },

  tray: {
    backgroundColor: palette.surfaceAlt,
    paddingVertical: s(6),
    paddingHorizontal: s(8),
  },
  fileRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: s(7),
    paddingHorizontal: s(8),
    backgroundColor: palette.white,
    borderRadius: radius.md,
    marginBottom: s(5),
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.white,
  },
  fileRowOn: { borderColor: palette.navy, backgroundColor: palette.navyTint },
  fileLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    minWidth: 0,
  },
  check: { marginRight: s(8) },
  fileBody: { flex: 1, minWidth: 0, marginLeft: s(8) },
  fileName: font(10, '800', { color: palette.navy }),
  fileMeta: font(8, '400', { color: palette.slate500 }),
  fileActions: { flexDirection: 'row', marginLeft: s(6) },
  iconBtnGap: { marginLeft: s(4) },
  iconBtnDisabled: { opacity: 0.45 },
  iconBtnRed: { backgroundColor: palette.redTint, borderColor: palette.redSoft },
  iconBtn: {
    width: s(26),
    height: s(26),
    backgroundColor: palette.surfaceAlt,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.border,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },

  pressed: { opacity: 0.75 },
  footerRow: { flexDirection: 'row' },
  footerGap: { marginRight: s(8) },
});
