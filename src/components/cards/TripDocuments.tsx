import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { Button } from '@components/buttons/Button';
import { Icon } from '@components/common/Icon';
import type { IconName } from '@components/common/Icon';
import {
  ImageViewerModal,
  type ViewerImage,
} from '@components/modals/ImageViewerModal';
import {
  TRIP_DOC_LOOK,
  TripDocumentSheet,
  type DocumentRoutes,
  type TripDocumentSheetTarget,
} from '@components/modals/TripDocumentSheet';
import { palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { radius } from '@theme/radius';
import { shadows } from '@theme/shadows';
import { s } from '@theme/metrics';
import { readableSize } from '@utils/documentUpload';
import { authedImageSource } from '@utils/mediaUrl';
import {
  TRIP_DOC_META,
  TRIP_DOC_SET,
  groupTripDocuments,
  paperTrailNote,
  photoViewerStart,
  tileRows,
  tripDocIsPdf,
  tripDocIsPhoto,
  SHIPMENT_DOC_DELETE_ENABLED,
  type KindMeta,
  type PaperTrail,
  type TripDocGroupKey,
  type TripDocKind,
  type TripDocumentRow,
} from '@utils/tripDocuments';

/**
 * DOCUMENTS on Trip Details — every paper and photo on the consignment, as
 * the web panel now shows them: four sections (Goods receipt · Invoice ·
 * Proof of delivery · Pickup / loading & other), each a grid of equal medium
 * tiles, two to a row.
 *
 *   - A tile is a 4:3 picture — the photo itself, cover-cropped, or a clean
 *     PDF / file card of the same size — with the type on it, the name and
 *     `date · size` under it, and **Edit** and **Delete** at its foot.
 *   - Tapping a photo opens it full screen in the app, with the rest of its
 *     section's photos a swipe (or an arrow) away and the original a tap away.
 *     A PDF opens in the phone's own viewer, as before.
 *   - Edit opens View · Replace file · Rename · Change type · Delete; Delete
 *     opens straight on its confirmation. Each section has its own Add, with
 *     the type already chosen, and Add document sits under them all.
 *
 * Proof-of-delivery photos are a gallery the office corrects, as on the web
 * panel's Delivery photos: each of the trip's own has **Replace** on the
 * picture (straight to the camera or gallery, then `PATCH` with the new
 * file), Delete at its foot, an **Add photo** tile ends the grid
 * (`POST … kind POD`), and the full-screen viewer offers "Replace photo".
 *
 * On every trip (completed and cancelled ones included) the trip's own papers
 * can be managed. The customer's booking-time scans are theirs and stay view
 * only (the server refuses edits to them). On a delivered or completed trip a
 * line above the sections says each change goes on the timeline, since the
 * server records it there with who made it.
 *
 * Each photo appears once, here — there is no second gallery of the same
 * pictures elsewhere on the screen.
 *
 * Review Booking shows the booking's own papers with this same section, as
 * the web panel's Booking documents card: one grid under one heading
 * (`flat`), the booking's types and words (from its `routes`), and a line at
 * the foot pointing at the driver's papers on the trip (`footer`).
 */
export type TripDocumentsSectionProps = {
  /** The trip's own id — what the document routes are keyed on. */
  tripId: string;
  /**
   * Files changes somewhere else. Review Booking manages the booking's own
   * papers with this same section, through `/bookings/:id/documents`.
   */
  routes?: DocumentRoutes;
  reference?: string;
  documents: TripDocumentRow[];
  /** Whether Add and Edit are offered — on every trip, cancelled ones too. */
  manageable: boolean;
  trail: PaperTrail;
  /** The documents list is still arriving (first load). */
  loading?: boolean;
  error?: string | null;
  onRetry?: () => void;
  /** The document whose file is being opened, for its spinner. */
  openingId?: string | null;
  /** Opens a paper's file in the phone's own viewer (PDFs, originals). */
  onView: (doc: TripDocumentRow) => void;
  /**
   * Downloads one paper as a PDF — the per-document Download the web panel
   * offers. Left out (booking review) and the button is hidden.
   */
  onDownload?: (doc: TripDocumentRow) => void;
  /** The document whose PDF is being prepared, for its own spinner. */
  downloadingId?: string | null;
  /** After a change: re-read the trip and its documents, and say what happened. */
  onChanged: (message: string) => void;
  /**
   * One grid under one heading, with Add in the heading, in place of the
   * four trip sections — the booking's papers, as the web panel shows them.
   */
  flat?: { title: string; subtitle: string; empty: string };
  /** Under everything — Review Booking's line pointing at the trip's papers. */
  footer?: React.ReactNode;
};

/** Each section's mark, beside its title. */
const GROUP_ICON: Record<TripDocGroupKey, IconName> = {
  receipt: 'clipboard-list',
  invoice: 'receipt',
  pod: 'package-check',
  other: 'image',
};

/** `26 Sep 2026, 4:30 pm`, or blank. */
function addedOn(iso: string | null): string {
  const at = iso ? new Date(iso) : null;
  return at && !Number.isNaN(at.getTime())
    ? at.toLocaleString('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
      })
    : '';
}

/* -------------------------------------------------------------- one tile */

/**
 * One paper as a medium tile — the same size for a phone photo and a scanned
 * PDF, so a section reads as a tidy grid. The picture opens it; the foot
 * carries Edit and Delete (or says the paper is the customer's, view only).
 *
 * The photo is decoded at the tile's size (`resizeMethod="resize"` on
 * Android; iOS scales it down itself) — there is no smaller copy on the
 * server to ask for, and a grid of full-size camera photos is what makes a
 * list stutter.
 */
const DocTile: React.FC<{
  doc: TripDocumentRow;
  manageable: boolean;
  opening: boolean;
  /** Another paper is being opened — taps wait for it. */
  busy: boolean;
  /** This paper's PDF is being prepared, for its own spinner. */
  downloading?: boolean;
  onOpen: (doc: TripDocumentRow) => void;
  onEdit: (doc: TripDocumentRow) => void;
  onDelete: (doc: TripDocumentRow) => void;
  /** A delivery photo: Replace on the picture, straight to a new photo. */
  onReplace?: (doc: TripDocumentRow) => void;
  /** Downloads this paper as a PDF — hidden when the host leaves it out. */
  onDownload?: (doc: TripDocumentRow) => void;
  /** The host's words for the kinds — the trip's unless it files others. */
  words?: Record<TripDocKind, KindMeta>;
}> = memo(({ doc, manageable, opening, busy, downloading = false, onOpen, onEdit, onDelete, onReplace, onDownload, words = TRIP_DOC_META }) => {
  const fileUrl = typeof doc.fileUrl === 'string' ? doc.fileUrl : '';
  // The link that would not load — a replaced file gets its own try.
  const [brokenUrl, setBrokenUrl] = useState<string | null>(null);
  const photo = tripDocIsPhoto(doc) && brokenUrl !== fileUrl;
  const pdf = tripDocIsPdf(doc);
  const source = useMemo(
    () => (photo && fileUrl ? authedImageSource(fileUrl) : undefined),
    [photo, fileUrl],
  );
  const kindLabel = words[doc.kind].short;
  const meta = [addedOn(doc.createdAt), readableSize(doc.sizeBytes)]
    .filter(Boolean)
    .join(' · ');
  const canEdit = manageable && doc.editable;
  const openLabel = opening
    ? 'Opening…'
    : photo
    ? 'View'
    : pdf
    ? 'Open PDF'
    : 'Open';

  const replaceable = canEdit && Boolean(onReplace);

  /** The per-document Download, as the web panel offers — a PDF of this paper. */
  const downloadBtn = onDownload ? (
    <Pressable
      onPress={() => onDownload(doc)}
      disabled={busy || downloading}
      hitSlop={4}
      accessibilityRole="button"
      accessibilityLabel={`Download ${doc.name} as PDF`}
      accessibilityState={{ busy: downloading, disabled: busy || downloading }}
      style={({ pressed }) => [styles.downloadBtn, pressed && styles.pressed]}
    >
      {downloading ? (
        <ActivityIndicator size="small" color={palette.navy} />
      ) : (
        <Icon name="download" size={13} color={palette.navy} />
      )}
    </Pressable>
  ) : null;

  return (
    <View style={styles.tile}>
      <View style={styles.picture}>
        <Pressable
          onPress={() => onOpen(doc)}
          disabled={busy}
          accessibilityRole="button"
          accessibilityLabel={`${photo ? 'View' : 'Open'} ${kindLabel}, ${
            doc.name
          }`}
          accessibilityState={{ busy: opening, disabled: busy }}
          style={({ pressed }) => [styles.pictureTap, pressed && styles.pressed]}
        >
          {source ? (
            <Image
              source={source}
              style={styles.pictureImage}
              resizeMode="cover"
              resizeMethod="resize"
              onError={() => setBrokenUrl(fileUrl)}
            />
          ) : (
            <View style={[styles.fileCard, pdf ? styles.fileCardPdf : null]}>
              <Icon
                name={pdf ? 'file-text' : TRIP_DOC_LOOK[doc.kind].icon}
                size={26}
                color={pdf ? palette.red : palette.navy}
              />
              <Text
                style={[styles.fileCardText, pdf ? styles.fileCardTextPdf : null]}
              >
                {pdf ? 'PDF' : 'FILE'}
              </Text>
            </View>
          )}

          <View style={styles.badge}>
            <Text style={styles.badgeText} numberOfLines={1}>
              {kindLabel}
            </Text>
          </View>

          <View style={styles.openHint}>
            {opening ? (
              <ActivityIndicator
                size="small"
                color={palette.navy}
                style={styles.openSpinner}
              />
            ) : (
              <Icon
                name={photo ? 'maximize-2' : 'eye'}
                size={10}
                color={palette.navy}
              />
            )}
            <Text style={styles.openHintText}>{openLabel}</Text>
          </View>
        </Pressable>

        {/* Beside the picture's own tap, not inside it, so a screen reader
            reaches it as a button of its own. */}
        {replaceable && onReplace ? (
          <Pressable
            onPress={() => onReplace(doc)}
            disabled={busy}
            hitSlop={4}
            accessibilityRole="button"
            accessibilityLabel={`Replace ${doc.name} with a new photo`}
            style={({ pressed }) => [styles.replaceChip, pressed && styles.pressed]}
          >
            <Icon name="refresh-cw" size={10} color={palette.navy} />
            <Text style={styles.replaceChipText}>Replace</Text>
          </Pressable>
        ) : null}
      </View>

      <View style={styles.tileBody}>
        <Text style={styles.tileName} numberOfLines={1}>
          {doc.name}
        </Text>
        <Text style={styles.tileMeta} numberOfLines={1}>
          {meta || 'Tap to open'}
        </Text>
      </View>

      <View style={styles.tileFoot}>
        {canEdit ? (
          <>
            <View style={styles.footLeft}>
              <Pressable
                onPress={() => onEdit(doc)}
                hitSlop={4}
                accessibilityRole="button"
                accessibilityLabel={`Edit ${doc.name} — replace, rename or change type`}
                style={({ pressed }) => [
                  styles.editBtn,
                  pressed && styles.pressed,
                ]}
              >
                <Icon name="pencil" size={11} color={palette.navy} />
                <Text style={styles.editText}>Edit</Text>
              </Pressable>
              {downloadBtn}
            </View>
            {/* Delete is a web-panel-only action; the field app stops at
                add/replace/rename/retype. See SHIPMENT_DOC_DELETE_ENABLED. */}
            {SHIPMENT_DOC_DELETE_ENABLED ? (
              <Pressable
                onPress={() => onDelete(doc)}
                hitSlop={4}
                accessibilityRole="button"
                accessibilityLabel={`Delete ${doc.name}`}
                style={({ pressed }) => [
                  styles.deleteBtn,
                  pressed && styles.pressed,
                ]}
              >
                <Icon name="trash-2" size={13} color={palette.red} />
              </Pressable>
            ) : (
              <View />
            )}
          </>
        ) : (
          <>
            <View style={styles.viewOnly}>
              <Text style={styles.viewOnlyText} numberOfLines={1}>
                {doc.origin === 'booking'
                  ? 'FROM BOOKING · VIEW ONLY'
                  : 'VIEW ONLY'}
              </Text>
            </View>
            {downloadBtn ?? <View />}
          </>
        )}
      </View>
    </View>
  );
});
DocTile.displayName = 'DocTile';

/**
 * The last tile of the proof-of-delivery grid: one more photo, from the
 * camera or the gallery, filed as POD. Fills its row's height beside a
 * photo, so the grid stays even.
 */
const AddPhotoTile: React.FC<{ empty: boolean; onPress: () => void }> = memo(
  ({ empty, onPress }) => (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel="Add a delivery photo"
      accessibilityHint="Take a photo or choose one from the gallery"
      style={({ pressed }) => [styles.addTile, pressed && styles.pressed]}
    >
      <View style={styles.addWell}>
        <Icon name="camera" size={18} color={palette.navy} />
      </View>
      <Text style={styles.addTitle}>Add photo</Text>
      <Text style={styles.addHint} numberOfLines={2}>
        {empty ? 'None filed yet — camera or gallery' : 'Camera or gallery'}
      </Text>
    </Pressable>
  ),
);
AddPhotoTile.displayName = 'AddPhotoTile';

/** The Add photo tile's place in the grid, after the delivery photos. */
const ADD_PHOTO = 'add-photo' as const;
type GridItem = TripDocumentRow | typeof ADD_PHOTO;

/* ----------------------------------------------------------- the section */

const TripDocumentsSectionComponent: React.FC<TripDocumentsSectionProps> = ({
  tripId,
  routes,
  reference,
  documents,
  manageable,
  trail,
  loading = false,
  error = null,
  onRetry,
  openingId = null,
  onView,
  onDownload,
  downloadingId = null,
  onChanged,
  flat,
  footer,
}) => {
  /** The host's types and words — the trip's unless its routes file others. */
  const words = (routes?.kinds ?? TRIP_DOC_SET).meta;
  const [sheet, setSheet] = useState<{
    key: number;
    target: TripDocumentSheetTarget;
  } | null>(null);
  const opened = useRef(0);
  const open = useCallback((target: TripDocumentSheetTarget) => {
    opened.current += 1;
    setSheet({ key: opened.current, target });
  }, []);

  const openAdd = useCallback(() => open({ mode: 'add' }), [open]);
  const openAddKind = useCallback(
    (kind: TripDocKind | null) => open({ mode: 'add', kind }),
    [open],
  );
  const openEdit = useCallback(
    (doc: TripDocumentRow) => open({ mode: 'edit', doc }),
    [open],
  );
  const openDelete = useCallback(
    (doc: TripDocumentRow) => open({ mode: 'edit', doc, step: 'delete' }),
    [open],
  );
  /*
   * The delivery photos' own actions — a trip's, not a booking's papers.
   * Replace goes straight to picking the new photo; Add photo files a POD.
   */
  const podGallery = manageable && (routes?.owner ?? 'trip') === 'trip';
  const openReplace = useCallback(
    (doc: TripDocumentRow) => open({ mode: 'edit', doc, step: 'source' }),
    [open],
  );
  const openAddPhoto = useCallback(() => open({ mode: 'add', kind: 'POD' }), [open]);
  const closeSheet = useCallback(() => setSheet(null), []);
  const done = useCallback(
    (message: string) => {
      setSheet(null);
      onChanged(message);
    },
    [onChanged],
  );
  // The sheet goes first — the viewer (and any failure dialog) is not raised over it.
  const viewFromSheet = useCallback(
    (doc: TripDocumentRow) => {
      setSheet(null);
      onView(doc);
    },
    [onView],
  );

  const groups = useMemo(() => groupTripDocuments(documents), [documents]);
  /** Where a photo pages through its neighbours — its section, or the one grid. */
  const sections = useMemo<
    Array<{ key: TripDocGroupKey; title: string; docs: TripDocumentRow[] }>
  >(
    () => (flat ? [{ key: 'other', title: flat.title, docs: documents }] : groups),
    [flat, groups, documents],
  );

  /*
   * The photo viewer. What it shows is kept after it closes, so the fade-out
   * does not flash to an empty viewer; `viewerOpen` alone raises and drops it.
   */
  const [viewer, setViewer] = useState<{
    photos: TripDocumentRow[];
    index: number;
    title: string;
    group: TripDocGroupKey;
  } | null>(null);
  const [viewerOpen, setViewerOpen] = useState(false);
  const closeViewer = useCallback(() => setViewerOpen(false), []);

  // A photo opens in the app, with its section's photos to page through; a
  // PDF (or a file with no picture) opens in the phone's own viewer.
  const openDoc = useCallback(
    (doc: TripDocumentRow) => {
      const group = sections.find(g => g.docs.some(d => d.id === doc.id));
      const start = group ? photoViewerStart(group.docs, doc) : null;
      if (group && start) {
        setViewer({ ...start, title: group.title, group: group.key });
        setViewerOpen(true);
      } else {
        onView(doc);
      }
    },
    [sections, onView],
  );

  const viewerImages = useMemo<ViewerImage[]>(
    () =>
      (viewer?.photos ?? []).map(photo => ({
        uri: String(photo.fileUrl ?? ''),
        label: photo.name,
        caption: [words[photo.kind].short, addedOn(photo.createdAt)]
          .filter(Boolean)
          .join(' · '),
        replaceable: podGallery && viewer?.group === 'pod' && photo.editable,
      })),
    [viewer, podGallery, words],
  );
  const viewerReplaces = viewerImages.some(image => image.replaceable);

  /*
   * "Replace photo" in the viewer: the viewer goes first, then the sheet opens
   * on choosing the new photo. iOS drops a modal raised over one still fading
   * out, so there it waits for the viewer to be gone (its dismiss, with a
   * timer as the backstop); Android has no such limit.
   */
  const pendingReplace = useRef<TripDocumentRow | null>(null);
  const replaceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const flushReplace = useCallback(() => {
    if (replaceTimer.current) {
      clearTimeout(replaceTimer.current);
      replaceTimer.current = null;
    }
    const doc = pendingReplace.current;
    pendingReplace.current = null;
    if (doc) {
      openReplace(doc);
    }
  }, [openReplace]);
  useEffect(
    () => () => {
      if (replaceTimer.current) {
        clearTimeout(replaceTimer.current);
      }
    },
    [],
  );
  const replaceFromViewer = useCallback(
    (index: number) => {
      const doc = viewer?.photos[index];
      if (!doc) {
        return;
      }
      pendingReplace.current = doc;
      setViewerOpen(false);
      if (Platform.OS === 'ios') {
        replaceTimer.current = setTimeout(flushReplace, 600);
      } else {
        flushReplace();
      }
    },
    [viewer, flushReplace],
  );

  // "Original": the viewer goes first, then the file is handed to the phone.
  const openOriginal = useCallback(
    (index: number) => {
      const doc = viewer?.photos[index];
      setViewerOpen(false);
      if (doc) {
        onView(doc);
      }
    },
    [viewer, onView],
  );

  const takenNames = useMemo(() => documents.map(doc => doc.name), [documents]);
  const note = manageable ? paperTrailNote(trail) : null;
  const anyOpening = openingId !== null;

  /** One paper's tile — the same in the trip's sections and the booking's grid. */
  const tile = (item: TripDocumentRow, onReplace?: (doc: TripDocumentRow) => void) => (
    <DocTile
      doc={item}
      manageable={manageable}
      opening={openingId === item.id}
      busy={anyOpening}
      downloading={downloadingId === item.id}
      onOpen={openDoc}
      onEdit={openEdit}
      onDelete={openDelete}
      onReplace={onReplace}
      onDownload={onDownload}
      words={words}
    />
  );

  /** Two tiles to a row; an odd last tile keeps its half width. */
  const grid = (items: GridItem[], emptyOfPod: boolean) =>
    tileRows<GridItem>(items).map(row => (
      <View key={row[0] === ADD_PHOTO ? ADD_PHOTO : row[0].id} style={styles.tileRow}>
        {row.map((item, at) =>
          item === ADD_PHOTO ? (
            <View key={ADD_PHOTO} style={[styles.tileCell, at > 0 && styles.tileCellGap]}>
              <AddPhotoTile empty={emptyOfPod} onPress={openAddPhoto} />
            </View>
          ) : (
            <View key={item.id} style={[styles.tileCell, at > 0 && styles.tileCellGap]}>
              {tile(item, podGallery && item.kind === 'POD' ? openReplace : undefined)}
            </View>
          ),
        )}
        {row.length === 1 ? <View style={[styles.tileCell, styles.tileCellGap]} /> : null}
      </View>
    ));

  const loadingOrFailed =
    !documents.length && loading ? (
      <View style={styles.empty}>
        <ActivityIndicator size="small" color={palette.navy} />
        <Text style={styles.emptyText}>Loading documents…</Text>
      </View>
    ) : !documents.length && error && onRetry ? (
      <Pressable
        onPress={onRetry}
        accessibilityRole="button"
        accessibilityLabel="Retry loading the documents"
        style={({ pressed }) => [styles.empty, pressed && styles.pressed]}
      >
        <Icon name="alert-circle" size={14} color={palette.slate400} />
        <Text style={styles.emptyText}>
          Could not load the documents. Tap to try again.
        </Text>
      </Pressable>
    ) : null;

  const noteBox = note ? (
    <View style={styles.trail}>
      <Icon name="history" size={13} color={palette.goldText} />
      <Text style={styles.trailText}>{note}</Text>
    </View>
  ) : null;

  const body = flat ? (
    /* The booking's papers: one heading with its own Add, one grid. */
    <>
      <View style={[styles.headRow, styles.headRowFlat]}>
        <Text style={styles.section}>{`${flat.title.toUpperCase()} · ${documents.length}`}</Text>
        {manageable ? (
          <Pressable
            onPress={openAdd}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Add document"
            accessibilityHint="Take a photo, choose one from the gallery, or pick a file"
            style={({ pressed }) => [styles.groupAdd, pressed && styles.pressed]}
          >
            <Icon name="file-plus" size={11} color={palette.navy} />
            <Text style={styles.groupAddText}>Add document</Text>
          </Pressable>
        ) : null}
      </View>
      <Text style={styles.headSub}>{flat.subtitle}</Text>
      {noteBox}
      {loadingOrFailed ?? (
        <View style={styles.flatGrid}>
          {documents.length ? (
            grid(documents, false)
          ) : (
            <View style={styles.groupEmpty}>
              <Text style={styles.groupEmptyText}>{flat.empty}</Text>
            </View>
          )}
        </View>
      )}
    </>
  ) : (
    <>
      <View style={styles.headRow}>
        <Text style={styles.section}>{`DOCUMENTS · ${documents.length}`}</Text>
        {documents.some(tripDocIsPhoto) ? (
          <Text style={styles.headHint}>Tap a photo to view it</Text>
        ) : null}
      </View>
      {manageable ? (
        <Text style={styles.headSub}>
          {routes?.owner === 'booking'
            ? 'The papers filed with this booking — add, view, replace, rename, retype or delete any of them.'
            : 'View, replace, rename, retype or delete any paper — the trip PDFs are printed from these.'}
        </Text>
      ) : null}

      {noteBox}

      {loadingOrFailed ??
        groups.map(group => (
          <View key={group.key} style={styles.group}>
            <View style={styles.groupHead}>
              <Icon
                name={GROUP_ICON[group.key]}
                size={12}
                color={palette.red}
              />
              <Text style={styles.groupTitle} numberOfLines={1}>
                {`${group.title.toUpperCase()} · ${group.docs.length}`}
              </Text>
              {manageable && !(podGallery && group.key === 'pod') ? (
                <Pressable
                  onPress={() => openAddKind(group.addKind)}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel={`Add to ${group.title}`}
                  style={({ pressed }) => [
                    styles.groupAdd,
                    pressed && styles.pressed,
                  ]}
                >
                  <Icon name="file-plus" size={11} color={palette.navy} />
                  <Text style={styles.groupAddText}>Add</Text>
                </Pressable>
              ) : null}
            </View>

            {group.docs.length || (podGallery && group.key === 'pod') ? (
              grid(
                podGallery && group.key === 'pod'
                  ? [...group.docs, ADD_PHOTO]
                  : group.docs,
                group.docs.length === 0,
              )
            ) : (
              <View style={styles.groupEmpty}>
                <Text style={styles.groupEmptyText}>{group.empty}</Text>
              </View>
            )}
          </View>
        ))}

      {manageable ? (
        <Button
          label="Add document"
          variant="outline"
          icon="file-plus"
          iconSize={14}
          padding={9}
          fontSize={11}
          gap={6}
          borderColor={palette.border}
          accessibilityHint="Take a photo, choose one from the gallery, or pick a file"
          onPress={openAdd}
          style={styles.addBtn}
        />
      ) : null}
    </>
  );

  return (
    <>
      {body}
      {footer}

      <ImageViewerModal
        visible={viewerOpen && viewer !== null}
        images={viewerImages}
        paging="swipe"
        startIndex={viewer?.index ?? 0}
        title={viewer?.title}
        onOpenOriginal={openOriginal}
        onReplace={viewerReplaces ? replaceFromViewer : undefined}
        onDismissed={flushReplace}
        onClose={closeViewer}
      />

      {sheet ? (
        <TripDocumentSheet
          key={sheet.key}
          target={sheet.target}
          tripId={tripId}
          routes={routes}
          reference={reference}
          trail={trail}
          takenNames={takenNames}
          onClose={closeSheet}
          onView={viewFromSheet}
          onDone={done}
        />
      ) : null}
    </>
  );
};

export const TripDocumentsSection = memo(TripDocumentsSectionComponent);
TripDocumentsSection.displayName = 'TripDocumentsSection';

const styles = StyleSheet.create({
  headRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    marginTop: s(14),
  },
  section: font(9, '800', { color: palette.red, letterSpacing: 1 }),
  headHint: font(8.5, '700', { color: palette.slate400 }),
  // The booking's heading carries its Add, so it centres on the pill.
  headRowFlat: { alignItems: 'center' },
  flatGrid: { marginTop: s(10) },
  headSub: {
    ...font(9, '500', { color: palette.slate500, lineHeight: 1.4 }),
    marginTop: s(3),
  },

  trail: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginTop: s(8),
    paddingVertical: s(8),
    paddingHorizontal: s(10),
    backgroundColor: palette.goldTint,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.goldSoft,
  },
  trailText: {
    ...font(9, '600', { color: palette.goldText, lineHeight: 1.4 }),
    flex: 1,
    marginLeft: s(7),
  },

  // One section: its heading with its own Add, then the tiles.
  // Tiles and the empty line each end with s(10), so sections sit s(18) apart.
  group: { marginTop: s(8) },
  groupHead: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: s(7),
  },
  groupTitle: {
    ...font(8.5, '800', { color: palette.navy, letterSpacing: 0.8 }),
    flex: 1,
    minWidth: 0,
    marginLeft: s(5),
  },
  groupAdd: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: s(3),
    paddingHorizontal: s(8),
    borderRadius: radius.full,
    backgroundColor: palette.navyTint,
  },
  groupAddText: {
    ...font(9, '800', { color: palette.navy }),
    marginLeft: s(4),
  },
  groupEmpty: {
    marginBottom: s(10),
    paddingVertical: s(10),
    paddingHorizontal: s(12),
    borderRadius: radius.lg,
    backgroundColor: palette.surfaceAlt,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.border,
    borderStyle: 'dashed',
  },
  groupEmptyText: {
    ...font(9, '600', { color: palette.slate500 }),
    textAlign: 'center',
  },

  // Two equal tiles to a row, a fixed gutter between them.
  tileRow: { flexDirection: 'row', marginBottom: s(10) },
  tileCell: { flex: 1, minWidth: 0 },
  tileCellGap: { marginLeft: s(10) },

  tile: {
    backgroundColor: palette.white,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.border,
    ...shadows.card,
  },
  // The 4:3 picture — every tile the same size, whatever it holds.
  picture: {
    width: '100%',
    aspectRatio: 4 / 3,
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    overflow: 'hidden',
    backgroundColor: palette.surfaceAlt,
  },
  // The tap that opens it fills the picture; Replace sits beside it, on top.
  pictureTap: { width: '100%', height: '100%' },
  // A delivery photo's Replace, bottom-left of the picture.
  replaceChip: {
    position: 'absolute',
    left: s(7),
    bottom: s(7),
    flexDirection: 'row',
    alignItems: 'center',
    height: s(20),
    paddingHorizontal: s(7),
    borderRadius: radius.full,
    backgroundColor: palette.gold,
  },
  replaceChipText: {
    ...font(8, '800', { color: palette.navy }),
    marginLeft: s(3),
  },
  pictureImage: { width: '100%', height: '100%' },
  fileCard: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: palette.navyTint,
  },
  fileCardPdf: { backgroundColor: palette.redTint },
  fileCardText: {
    ...font(9, '800', { color: palette.navy, letterSpacing: 1.6 }),
    marginTop: s(5),
  },
  fileCardTextPdf: { color: palette.red },
  // The type, on the picture.
  badge: {
    position: 'absolute',
    top: s(7),
    left: s(7),
    maxWidth: '82%',
    paddingVertical: s(2),
    paddingHorizontal: s(7),
    borderRadius: radius.full,
    backgroundColor: 'rgba(255,255,255,0.95)',
    ...shadows.subtle,
  },
  badgeText: font(8, '800', { color: palette.navy }),
  // What a tap does, bottom-right of the picture.
  openHint: {
    position: 'absolute',
    right: s(7),
    bottom: s(7),
    flexDirection: 'row',
    alignItems: 'center',
    height: s(20),
    paddingHorizontal: s(7),
    borderRadius: radius.full,
    backgroundColor: 'rgba(255,255,255,0.92)',
  },
  openSpinner: { transform: [{ scale: 0.7 }] },
  openHintText: {
    ...font(8, '800', { color: palette.navy }),
    marginLeft: s(3),
  },

  tileBody: { paddingTop: s(7), paddingHorizontal: s(9) },
  tileName: font(10.5, '800', { color: palette.navy }),
  tileMeta: {
    ...font(8.5, '600', { color: palette.slate500 }),
    marginTop: s(2),
  },

  tileFoot: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    height: s(28),
    marginTop: s(7),
    marginBottom: s(8),
    paddingHorizontal: s(8),
  },
  footLeft: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  editBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    height: s(28),
    paddingHorizontal: s(11),
    borderRadius: radius.full,
    backgroundColor: palette.gold,
  },
  downloadBtn: {
    width: s(28),
    height: s(28),
    marginLeft: s(6),
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.gray200,
    backgroundColor: palette.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  editText: { ...font(10, '800', { color: palette.navy }), marginLeft: s(4) },
  deleteBtn: {
    width: s(28),
    height: s(28),
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.redSoft,
    backgroundColor: palette.redTint,
    alignItems: 'center',
    justifyContent: 'center',
  },
  viewOnly: {
    paddingVertical: s(3),
    paddingHorizontal: s(7),
    borderRadius: radius.xs,
    backgroundColor: palette.gray200,
    maxWidth: '100%',
  },
  viewOnlyText: font(7, '800', { color: palette.slate500, letterSpacing: 0.4 }),

  empty: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: s(10),
    marginBottom: s(10),
    padding: s(11),
    backgroundColor: palette.surfaceAlt,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.border,
  },
  emptyText: {
    ...font(9, '600', { color: palette.slate500 }),
    flex: 1,
    marginLeft: s(8),
  },

  addBtn: { marginTop: s(2) },

  // Add photo — a dashed tile, as tall as the photo beside it.
  addTile: {
    flexGrow: 1,
    minHeight: s(118),
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: s(14),
    paddingHorizontal: s(10),
    borderRadius: radius.lg,
    borderWidth: s(1.5),
    borderStyle: 'dashed',
    borderColor: palette.slate300,
    backgroundColor: palette.surfaceAlt,
  },
  addWell: {
    width: s(36),
    height: s(36),
    borderRadius: radius.full,
    backgroundColor: palette.navyTint,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addTitle: {
    ...font(10.5, '800', { color: palette.navy }),
    marginTop: s(7),
  },
  addHint: {
    ...font(8.5, '600', { color: palette.slate500 }),
    marginTop: s(2),
    textAlign: 'center',
  },

  pressed: { opacity: 0.8 },
});
