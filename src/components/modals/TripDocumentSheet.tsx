import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import {
  SafeAreaProvider,
  initialWindowMetrics,
} from 'react-native-safe-area-context';

import { Button } from '@components/buttons/Button';
import { Icon } from '@components/common/Icon';
import type { IconName } from '@components/common/Icon';
import { IconWell } from '@components/common/IconWell';
import { Input } from '@components/inputs/Input';
import { useDocumentPicker, useImagePicker } from '@hooks/useImagePicker';
import type { PickedImage } from '@hooks/useImagePicker';
import { tripService } from '@services/fleet.service';
import { uploadService } from '@services/upload.service';
import { palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { radius } from '@theme/radius';
import { s } from '@theme/metrics';
import {
  DOCUMENT_PHOTO_OPTIONS,
  UPLOAD_HINT,
  checkUploadFile,
  readableSize,
  uploadFailureMessage,
  type FileRefusal,
  type PickedFile,
} from '@utils/documentUpload';
import {
  DOC_NAME_MAX,
  TRIP_DOC_SET,
  changeMessage,
  documentChanges,
  documentNameError,
  suggestDocumentName,
  SHIPMENT_DOC_DELETE_ENABLED,
  type DocKindSet,
  type DocumentChanges,
  type PaperTrail,
  type TripDocKind,
  type TripDocumentRow,
} from '@utils/tripDocuments';

import {
  UploadErrorBox,
  UploadFilePreview,
  UploadSheetFrame,
  UploadSourceOption,
} from './DocumentUploadSheet';

/**
 * Managing one trip's paperwork from Trip Details — completed trips included.
 *
 *   Add document:  where from (camera · gallery · file) → what it is (type)
 *                  and what to call it → upload → `POST /trips/:id/documents`
 *   One document:  View · Replace file · Rename · Change type · Delete,
 *                  each a step of this same sheet → `PATCH` / `DELETE
 *                  /trips/:id/documents/:documentId`
 *
 * Every step lives in one modal: a confirmation raised as a second modal over
 * a closing one is dropped on iOS, and the native pickers already open over
 * this sheet without closing it. The file is checked (type, 5 MB) before a
 * byte moves; a second tap cannot send twice; and a save that fails after the
 * upload keeps the stored file, so trying again does not upload it again.
 *
 * Built like `DocumentUploadSheet` — React Native's own `Modal` and
 * `Animated`, its own safe-area provider — and sharing its frame and pieces.
 * Mount it with a `key` per opening so each starts clean.
 */

/** How each kind is drawn — the same icon and tint in the list and the sheet. */
export const TRIP_DOC_LOOK: Record<
  TripDocKind,
  { icon: IconName; bg: string; color: string }
> = {
  EWAY: { icon: 'scroll-text', bg: palette.navyTint, color: palette.navy },
  INVOICE: { icon: 'receipt', bg: palette.goldTint, color: palette.gold },
  WAYBILL: { icon: 'file-text', bg: palette.navyTint, color: palette.navy },
  LR: { icon: 'file-check', bg: palette.goldTint, color: palette.gold },
  CHALLAN: { icon: 'file-text', bg: palette.navyTint, color: palette.navy },
  POD: { icon: 'package-check', bg: palette.redTint, color: palette.red },
  OTHER: { icon: 'image', bg: palette.navyTint, color: palette.navy },
};

/**
 * Where the sheet files a change. A trip's own routes unless the caller hands
 * in others: Review Booking passes the booking's (`/bookings/:id/documents`),
 * which the office may change at any stage, so one sheet manages either set
 * of papers. `owner` only words it — "To booking SMB214", "Remove it from
 * this booking" — and the rest say how the host talks about its papers, as
 * the web panel's `DocScope` does: the types on offer and what a change goes
 * on to affect. Left out, they are the trip's.
 */
export type DocumentRoutes = {
  owner: 'trip' | 'booking';
  /** The types on offer and their words. */
  kinds?: DocKindSet;
  /** Said under every change, in place of the trip's delivered/completed line. */
  saveNote?: string | null;
  /** Said on the Delete step, in place of the trip's line. */
  deleteNote?: string | null;
  attach: (body: {
    name: string;
    kind: TripDocKind;
    fileUrl: string;
    sizeBytes: number;
  }) => Promise<unknown>;
  update: (documentId: string, body: DocumentChanges) => Promise<unknown>;
  remove: (documentId: string) => Promise<unknown>;
};

/** The trip's own document routes — what the sheet uses unless given others. */
export const tripDocumentRoutes = (tripId: string): DocumentRoutes => ({
  owner: 'trip',
  attach: body => tripService.attachDocument(tripId, body),
  update: (documentId, body) => tripService.updateDocument(tripId, documentId, body),
  remove: documentId => tripService.removeDocument(tripId, documentId),
});

export type TripDocumentSheetTarget =
  /** `kind`: a section's own Add — the type starts chosen (it can be changed). */
  | { mode: 'add'; kind?: TripDocKind | null }
  /**
   * `step: 'delete'`: a tile's Delete — the sheet opens straight on the
   * confirmation, and "Keep it" closes it rather than showing the menu.
   * `step: 'source'`: a delivery photo's Replace — straight to choosing the
   * new photo; backing out of choosing closes it rather than showing the menu.
   */
  | { mode: 'edit'; doc: TripDocumentRow; step?: 'actions' | 'delete' | 'source' };

export type TripDocumentSheetProps = {
  target: TripDocumentSheetTarget;
  /** The trip's own id — the routes are keyed on it. */
  tripId: string;
  /** Files changes somewhere else — the booking's papers on Review Booking. */
  routes?: DocumentRoutes;
  reference?: string;
  /** Whether changes land on the timeline (delivered / completed). */
  trail: PaperTrail;
  /** Names already on the trip, so a suggested name is not a duplicate. */
  takenNames: readonly string[];
  onClose: () => void;
  /** Open the file — the parent closes the sheet and opens the viewer. */
  onView: (doc: TripDocumentRow) => void;
  /** After a change went through, with the line to confirm it. */
  onDone: (message: string) => void;
};

type Step = 'actions' | 'source' | 'details' | 'replace' | 'rename' | 'kind' | 'delete';
type Source = 'camera' | 'gallery' | 'document';
type Phase = 'idle' | 'uploading' | 'saving' | 'deleting';

/** `26 Sep 2026`, or blank. */
function uploadedOn(iso: string | null): string {
  const at = iso ? new Date(iso) : null;
  return at && !Number.isNaN(at.getTime())
    ? at.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
    : '';
}

/* ----------------------------------------------------------- the pieces */

/** One action in the document's menu; `danger` for Delete. */
const ActionRow: React.FC<{
  icon: IconName;
  label: string;
  hint: string;
  onPress: () => void;
  danger?: boolean;
}> = ({ icon, label, hint, onPress, danger = false }) => (
  <Pressable
    onPress={onPress}
    accessibilityRole="button"
    accessibilityLabel={`${label}. ${hint}`}
    style={({ pressed }) => [
      styles.action,
      danger ? styles.actionDanger : null,
      pressed && styles.pressed,
    ]}
  >
    <View style={[styles.actionTile, danger ? styles.actionTileDanger : null]}>
      <Icon name={icon} size={16} color={danger ? palette.red : palette.navy} />
    </View>
    <View style={styles.actionBody}>
      <Text style={[styles.actionLabel, danger ? styles.actionLabelDanger : null]}>
        {label}
      </Text>
      <Text style={styles.actionHint} numberOfLines={1}>
        {hint}
      </Text>
    </View>
    <Icon name="chevron-right" size={15} color={danger ? palette.red : palette.slate400} />
  </Pressable>
);

/**
 * "Recorded on the trip timeline" — said wherever a change is about to be
 * made. A host with words of its own (the booking's papers) says those.
 */
const TrailNote: React.FC<{ trail: PaperTrail; note?: string | null }> = ({ trail, note }) =>
  note || trail ? (
    <View style={styles.trail}>
      <Icon name="history" size={12} color={palette.goldText} />
      <Text style={styles.trailText}>
        {note
          ? note
          : trail === 'completed'
            ? 'This trip is completed — the change is recorded on the trip timeline with your name.'
            : 'The load is delivered — the change is recorded on the trip timeline with your name.'}
      </Text>
    </View>
  ) : null;

/* -------------------------------------------------------------- the sheet */

const TripDocumentSheetComponent: React.FC<TripDocumentSheetProps> = ({
  target,
  tripId,
  routes,
  reference,
  trail,
  takenNames,
  onClose,
  onView,
  onDone,
}) => {
  const doc = target.mode === 'edit' ? target.doc : null;
  const files = useMemo(() => routes ?? tripDocumentRoutes(tripId), [routes, tripId]);
  const owner = files.owner;
  /** The host's types and words — the trip's unless it files others. */
  const kindSet = files.kinds ?? TRIP_DOC_SET;
  const kindWords = kindSet.meta;
  /** Where this opening started — backing out of it closes the sheet. */
  const entry: Step = target.mode === 'edit' ? target.step ?? 'actions' : 'source';

  const [step, setStep] = useState<Step>(entry);
  const [file, setFile] = useState<PickedFile | null>(null);
  const [isPdf, setIsPdf] = useState(false);
  const [source, setSource] = useState<Source | null>(null);
  const [picking, setPicking] = useState<Source | null>(null);
  const [refusal, setRefusal] = useState<FileRefusal | null>(null);

  const [kind, setKind] = useState<TripDocKind | null>(
    doc?.kind ?? (target.mode === 'add' ? target.kind ?? null : null),
  );
  const [kindError, setKindError] = useState<string | null>(null);
  const [name, setName] = useState(doc?.name ?? '');
  /** The office typed a name — stop suggesting one over it. */
  const [nameTyped, setNameTyped] = useState(false);
  const [nameError, setNameError] = useState<string | null>(null);

  const [phase, setPhase] = useState<Phase>('idle');
  const [progress, setProgress] = useState(0);
  const [failure, setFailure] = useState<string | null>(null);

  /** The file already stored by a send whose save then failed — not re-uploaded. */
  const stored = useRef<{ uri: string; url: string; size: number } | null>(null);
  /** The synchronous guard against a double tap, ahead of any re-render. */
  const sending = useRef(false);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const { fromCamera, fromGallery } = useImagePicker();
  const { pickDocument } = useDocumentPicker();

  const busy = phase !== 'idle';

  const close = useCallback(() => {
    if (!sending.current) {
      onClose();
    }
  }, [onClose]);

  /** Move to a step with its messages cleared. */
  const goTo = useCallback((next: Step) => {
    if (sending.current) {
      return;
    }
    setFailure(null);
    setRefusal(null);
    setNameError(null);
    setKindError(null);
    setStep(next);
  }, []);

  const dropFile = useCallback(() => {
    setFile(null);
    setSource(null);
    stored.current = null;
  }, []);

  /**
   * Back from wherever the sheet is: a document's sub-step returns to its
   * menu (with the edits in it undone), a picked file returns to choosing
   * one, and the first step of adding closes.
   */
  const back = useCallback(() => {
    if (sending.current) {
      return;
    }
    if (doc) {
      if (step === 'actions' || step === entry) {
        onClose();
        return;
      }
      dropFile();
      setName(doc.name);
      setKind(doc.kind);
      // Back to where this opening started — the menu, or choosing the file.
      goTo(entry);
      return;
    }
    if (step === 'details') {
      dropFile();
      goTo('source');
      return;
    }
    onClose();
  }, [doc, step, entry, dropFile, goTo, onClose]);

  const choose = useCallback(
    async (from: Source) => {
      if (picking !== null || sending.current) {
        return;
      }
      setPicking(from);
      setRefusal(null);
      setFailure(null);
      try {
        let picked: PickedImage[];
        if (from === 'camera') {
          picked = await fromCamera(DOCUMENT_PHOTO_OPTIONS);
        } else if (from === 'gallery') {
          picked = await fromGallery(1, DOCUMENT_PHOTO_OPTIONS);
        } else {
          picked = await pickDocument();
        }
        const [first] = picked;
        if (!alive.current || !first) {
          return;
        }
        const check = checkUploadFile(first);
        if (!check.ok) {
          setRefusal(check);
          return;
        }
        stored.current = null;
        setFile(check.file);
        setIsPdf(check.isPdf);
        setSource(from);
        if (!doc && !nameTyped) {
          setName(
            suggestDocumentName(kind ?? 'OTHER', reference, check.file.fileName, takenNames, kindWords),
          );
        }
        setStep(doc ? 'replace' : 'details');
      } catch (error) {
        // The pickers report their own failures; this is anything they did not.
        if (alive.current) {
          setRefusal({
            ok: false,
            title:
              from === 'camera'
                ? 'The camera could not be opened'
                : 'That file could not be opened',
            message:
              error instanceof Error && error.message
                ? error.message
                : 'Try again, or choose the file another way.',
          });
        }
      } finally {
        if (alive.current) {
          setPicking(null);
        }
      }
    },
    [picking, fromCamera, fromGallery, pickDocument, doc, nameTyped, kind, reference, takenNames, kindWords],
  );

  /** Picking the type re-suggests the name, until the office types their own. */
  const pickKind = useCallback(
    (next: TripDocKind) => {
      setKind(next);
      setKindError(null);
      if (!doc && !nameTyped && file) {
        setName(suggestDocumentName(next, reference, file.fileName, takenNames, kindWords));
      }
    },
    [doc, nameTyped, file, reference, takenNames, kindWords],
  );

  const typeName = useCallback((text: string) => {
    setName(text);
    setNameTyped(true);
    setNameError(null);
  }, []);

  /** Stores the picked file once; a retry after a failed save reuses it. */
  const uploadPicked = useCallback(async (picked: PickedFile) => {
    if (stored.current?.uri === picked.uri) {
      return stored.current;
    }
    setPhase('uploading');
    setProgress(0);
    const saved = await uploadService.upload(picked, {
      /*
       * Named, so the trip's paperwork stays off the public file domain — an
       * office upload with no kind is stored as public. A fixed kind, since
       * the file can go up before its type is chosen (and the type can change).
       */
      kind: 'TRIP_DOCUMENT',
      onProgress: fraction => {
        if (alive.current) {
          setProgress(fraction);
        }
      },
    });
    const size = Math.round(Number(saved.size) || picked.fileSize || 0);
    stored.current = { uri: picked.uri, url: saved.url, size };
    return stored.current;
  }, []);

  /** One change, sent once; its refusal is shown here as the server wrote it. */
  const run = useCallback(
    async (work: () => Promise<string>) => {
      if (sending.current) {
        return;
      }
      sending.current = true;
      setFailure(null);
      try {
        const message = await work();
        if (alive.current) {
          onDone(message);
        }
      } catch (error) {
        if (alive.current) {
          setFailure(uploadFailureMessage(error));
        }
      } finally {
        sending.current = false;
        if (alive.current) {
          setPhase('idle');
        }
      }
    },
    [onDone],
  );

  const submitAdd = useCallback(() => {
    if (!file) {
      return;
    }
    if (!kind) {
      setKindError('Choose what this document is.');
      return;
    }
    const problem = documentNameError(name);
    if (problem) {
      setNameError(problem);
      return;
    }
    const finalName = name.trim();
    run(async () => {
      const up = await uploadPicked(file);
      setPhase('saving');
      await files.attach({
        name: finalName,
        kind,
        fileUrl: up.url,
        sizeBytes: up.size,
      });
      return changeMessage('added', { name: finalName, kind }, trail, kindWords);
    });
  }, [file, kind, name, run, uploadPicked, files, trail, kindWords]);

  const submitReplace = useCallback(() => {
    if (!doc || !file) {
      return;
    }
    run(async () => {
      const up = await uploadPicked(file);
      setPhase('saving');
      await files.update(doc.id, {
        fileUrl: up.url,
        sizeBytes: up.size,
      });
      return changeMessage('replaced', doc, trail, kindWords);
    });
  }, [doc, file, run, uploadPicked, files, trail, kindWords]);

  const submitRename = useCallback(() => {
    if (!doc) {
      return;
    }
    const problem = documentNameError(name);
    if (problem) {
      setNameError(problem);
      return;
    }
    const changes = documentChanges(doc, { name });
    if (!changes) {
      setNameError('That is already its name — type the new one.');
      return;
    }
    run(async () => {
      setPhase('saving');
      await files.update(doc.id, changes);
      return changeMessage('renamed', { ...doc, name: name.trim() }, trail, kindWords);
    });
  }, [doc, name, run, files, trail, kindWords]);

  const submitKind = useCallback(() => {
    if (!doc || !kind) {
      return;
    }
    const changes = documentChanges(doc, { kind });
    if (!changes) {
      setKindError(`It is already filed as ${kindWords[kind].label}.`);
      return;
    }
    run(async () => {
      setPhase('saving');
      await files.update(doc.id, changes);
      return changeMessage('retyped', { ...doc, kind }, trail, kindWords);
    });
  }, [doc, kind, run, files, trail, kindWords]);

  const submitDelete = useCallback(() => {
    if (!doc) {
      return;
    }
    run(async () => {
      setPhase('deleting');
      await files.remove(doc.id);
      return changeMessage('deleted', doc, trail, kindWords);
    });
  }, [doc, run, files, trail, kindWords]);

  /* ------------------------------------------------------------ drawing */

  const docLook = TRIP_DOC_LOOK[doc?.kind ?? kind ?? 'OTHER'];
  const docLabel = doc ? kindWords[doc.kind].label : '';
  const heads: Record<Step, { icon: IconName; title: string; sub: string }> = {
    actions: {
      icon: docLook.icon,
      title: doc ? kindWords[doc.kind].short : '',
      sub: doc?.name ?? '',
    },
    source: doc
      ? { icon: 'refresh-cw', title: 'Replace file', sub: doc.name }
      : {
          icon: 'file-plus',
          title: 'Add a document',
          sub: reference ? `To ${owner} ${reference}` : `To this ${owner}`,
        },
    details: {
      icon: 'file-plus',
      title: 'Add a document',
      sub: reference ? `To ${owner} ${reference}` : `To this ${owner}`,
    },
    replace: { icon: 'refresh-cw', title: 'Replace file', sub: doc?.name ?? '' },
    rename: { icon: 'pencil', title: 'Rename', sub: docLabel },
    kind: { icon: 'tag', title: 'Change type', sub: doc?.name ?? '' },
    delete: { icon: 'trash-2', title: 'Delete this document?', sub: doc?.name ?? '' },
  };
  const head = heads[step];
  const danger = step === 'delete';
  const percent = Math.round(progress * 100);

  const meta = doc
    ? [docLabel, readableSize(doc.sizeBytes), uploadedOn(doc.createdAt)]
        .filter(Boolean)
        .join(' · ')
    : '';

  const progressBlock = busy ? (
    <View style={styles.progress} accessibilityLiveRegion="polite">
      <Text style={styles.progressText}>
        {phase === 'uploading'
          ? `Uploading… ${percent}%`
          : phase === 'deleting'
            ? 'Deleting…'
            : 'Saving…'}
      </Text>
      <View style={styles.track}>
        <View
          style={[
            styles.fill,
            phase === 'deleting' ? styles.fillDanger : null,
            { width: `${phase === 'uploading' ? Math.max(4, percent) : 100}%` },
          ]}
        />
      </View>
    </View>
  ) : null;

  const failureBox = failure ? <UploadErrorBox message={failure} /> : null;

  let body: React.ReactNode = null;
  let actions: React.ReactNode = null;

  if (step === 'actions' && doc) {
    body = (
      <>
        {meta ? <Text style={styles.meta}>{meta}</Text> : null}
        <ActionRow
          icon="eye"
          label="View"
          hint="Open the file"
          onPress={() => onView(doc)}
        />
        <ActionRow
          icon="refresh-cw"
          label="Replace file"
          hint="A new photo or PDF — keeps the name and type"
          onPress={() => goTo('source')}
        />
        <ActionRow
          icon="pencil"
          label="Rename"
          hint={doc.name}
          onPress={() => {
            setName(doc.name);
            goTo('rename');
          }}
        />
        <ActionRow
          icon="tag"
          label="Change type"
          hint={`Filed as ${docLabel}`}
          onPress={() => {
            setKind(doc.kind);
            goTo('kind');
          }}
        />
        {/* Delete is a web-panel-only action on the handset — the field app
            manages papers but leaves removal to the desk. See
            SHIPMENT_DOC_DELETE_ENABLED. */}
        {SHIPMENT_DOC_DELETE_ENABLED ? (
          <ActionRow
            icon="trash-2"
            label="Delete"
            hint={`Remove it from this ${owner}`}
            danger
            onPress={() => goTo('delete')}
          />
        ) : null}
        <TrailNote trail={trail} note={files.saveNote} />
      </>
    );
    actions = (
      <Button
        label="Close"
        variant="outline"
        flex={1}
        padding={10}
        fontSize={12}
        borderColor={palette.border}
        onPress={close}
      />
    );
  } else if (step === 'source') {
    body = (
      <>
        <UploadSourceOption
          icon="camera"
          label="Take photo"
          hint="Photograph the paper with the camera"
          highlight
          busy={picking === 'camera'}
          disabled={picking !== null}
          onPress={() => choose('camera')}
        />
        <UploadSourceOption
          icon="image"
          label="Choose from gallery"
          hint="A photo already on this phone"
          busy={picking === 'gallery'}
          disabled={picking !== null}
          onPress={() => choose('gallery')}
        />
        <UploadSourceOption
          icon="file-text"
          label="Pick a file"
          hint="A PDF or image — Files, Drive, downloads"
          busy={picking === 'document'}
          disabled={picking !== null}
          onPress={() => choose('document')}
        />
        <Text style={styles.hint}>{UPLOAD_HINT}</Text>
        {doc ? (
          <Text style={styles.hintMuted}>
            The new file replaces the one on file. The name and type stay.
          </Text>
        ) : null}
        {refusal ? (
          <UploadErrorBox title={refusal.title} message={refusal.message} />
        ) : null}
      </>
    );
    actions = (
      <Button
        label={doc && entry !== 'source' ? 'Back' : 'Cancel'}
        variant="outline"
        icon={doc && entry !== 'source' ? 'chevron-left' : undefined}
        iconSize={14}
        flex={1}
        padding={10}
        fontSize={12}
        borderColor={palette.border}
        disabled={picking !== null}
        onPress={back}
      />
    );
  } else if (step === 'details' && file) {
    body = (
      <>
        <UploadFilePreview
          file={file}
          isPdf={isPdf}
          source={source}
          sideLabel={null}
          onChange={() => {
            dropFile();
            goTo('source');
          }}
          disabled={busy}
        />

        <Text style={styles.section}>WHAT IS IT?</Text>
        <View style={styles.chips}>
          {kindSet.order.map(option => {
            const on = option === kind;
            return (
              <Pressable
                key={option}
                onPress={() => pickKind(option)}
                disabled={busy}
                accessibilityRole="radio"
                accessibilityState={{ selected: on, disabled: busy }}
                accessibilityLabel={kindWords[option].label}
                style={({ pressed }) => [
                  styles.chip,
                  on ? styles.chipOn : null,
                  pressed && styles.pressed,
                ]}
              >
                <Icon
                  name={TRIP_DOC_LOOK[option].icon}
                  size={11}
                  color={on ? palette.white : palette.navy}
                />
                <Text style={on ? styles.chipTextOn : styles.chipText}>
                  {kindWords[option].label}
                </Text>
              </Pressable>
            );
          })}
        </View>
        {kindError ? <Text style={styles.fieldError}>{kindError}</Text> : null}

        <Text style={styles.section}>NAME</Text>
        <Input
          value={name}
          onChangeText={typeName}
          placeholder="e.g. E-way bill 2231"
          maxLength={DOC_NAME_MAX}
          autoCorrect={false}
          editable={!busy}
          error={nameError ?? undefined}
          accessibilityLabel="Document name"
        />
        <TrailNote trail={trail} note={files.saveNote} />
        {failureBox}
        {progressBlock}
      </>
    );
    actions = (
      <>
        <Button
          label="Cancel"
          variant="outline"
          flex={1}
          padding={10}
          fontSize={12}
          borderColor={palette.border}
          disabled={busy}
          onPress={close}
          style={styles.cancelGap}
        />
        <Button
          label="Upload"
          variant="gold"
          icon="upload-cloud"
          iconSize={14}
          flex={1.6}
          padding={10}
          fontSize={12}
          loading={busy}
          disabled={busy}
          accessibilityLabel="Upload and add the document"
          onPress={submitAdd}
        />
      </>
    );
  } else if (step === 'replace' && doc && file) {
    body = (
      <>
        <UploadFilePreview
          file={file}
          isPdf={isPdf}
          source={source}
          sideLabel={null}
          onChange={() => {
            dropFile();
            goTo('source');
          }}
          disabled={busy}
        />
        <Text style={styles.body}>
          {`This file replaces the one on “${doc.name}”. The name and type (${docLabel}) stay the same.`}
        </Text>
        <TrailNote trail={trail} note={files.saveNote} />
        {failureBox}
        {progressBlock}
      </>
    );
    actions = (
      <>
        <Button
          label="Back"
          variant="outline"
          flex={1}
          padding={10}
          fontSize={12}
          borderColor={palette.border}
          disabled={busy}
          onPress={back}
          style={styles.cancelGap}
        />
        <Button
          label="Replace file"
          variant="gold"
          icon="refresh-cw"
          iconSize={14}
          flex={1.6}
          padding={10}
          fontSize={12}
          loading={busy}
          disabled={busy}
          onPress={submitReplace}
        />
      </>
    );
  } else if (step === 'rename' && doc) {
    body = (
      <>
        <Input
          label="Document name"
          required
          value={name}
          onChangeText={typeName}
          maxLength={DOC_NAME_MAX}
          autoCorrect={false}
          autoFocus
          selectTextOnFocus
          editable={!busy}
          error={nameError ?? undefined}
          returnKeyType="done"
          onSubmitEditing={submitRename}
        />
        <TrailNote trail={trail} note={files.saveNote} />
        {failureBox}
        {progressBlock}
      </>
    );
    actions = (
      <>
        <Button
          label="Back"
          variant="outline"
          flex={1}
          padding={10}
          fontSize={12}
          borderColor={palette.border}
          disabled={busy}
          onPress={back}
          style={styles.cancelGap}
        />
        <Button
          label="Save name"
          variant="gold"
          icon="check"
          iconSize={14}
          flex={1.6}
          padding={10}
          fontSize={12}
          loading={busy}
          disabled={busy || !name.trim()}
          onPress={submitRename}
        />
      </>
    );
  } else if (step === 'kind' && doc) {
    body = (
      <>
        {kindSet.order.map((option, index) => {
          const on = option === kind;
          const look = TRIP_DOC_LOOK[option];
          const hint = option === doc.kind ? 'Filed as this now' : kindWords[option].hint;
          return (
            <Pressable
              key={option}
              onPress={() => pickKind(option)}
              disabled={busy}
              accessibilityRole="radio"
              accessibilityState={{ selected: on, disabled: busy }}
              accessibilityLabel={kindWords[option].label}
              style={({ pressed }) => [
                styles.radio,
                index > 0 ? styles.radioDivided : null,
                pressed && styles.pressed,
              ]}
            >
              <IconWell
                icon={look.icon}
                size={28}
                iconSize={13}
                backgroundColor={look.bg}
                color={look.color}
                borderRadius={radius.md}
              />
              <View style={styles.radioBody}>
                <Text style={styles.radioLabel}>{kindWords[option].label}</Text>
                {hint ? (
                  <Text style={styles.radioHint} numberOfLines={1}>
                    {hint}
                  </Text>
                ) : null}
              </View>
              <View style={[styles.radioDot, on ? styles.radioDotOn : null]}>
                {on ? (
                  <Icon name="check" size={10} color={palette.white} strokeWidth={3} />
                ) : null}
              </View>
            </Pressable>
          );
        })}
        {kindError ? <Text style={styles.fieldError}>{kindError}</Text> : null}
        <TrailNote trail={trail} note={files.saveNote} />
        {failureBox}
        {progressBlock}
      </>
    );
    actions = (
      <>
        <Button
          label="Back"
          variant="outline"
          flex={1}
          padding={10}
          fontSize={12}
          borderColor={palette.border}
          disabled={busy}
          onPress={back}
          style={styles.cancelGap}
        />
        <Button
          label="Save type"
          variant="gold"
          icon="check"
          iconSize={14}
          flex={1.6}
          padding={10}
          fontSize={12}
          loading={busy}
          disabled={busy || kind === doc.kind}
          onPress={submitKind}
        />
      </>
    );
  } else if (step === 'delete' && doc) {
    body = (
      <>
        <View style={styles.warn}>
          <Icon name="alert-triangle" size={14} color={palette.redDark} />
          <Text style={styles.warnText}>
            {`${docLabel} “${doc.name}” will be removed from this ${owner}. This can’t be undone — to correct a wrong file, Replace it instead.`}
          </Text>
        </View>
        <TrailNote trail={trail} note={files.deleteNote} />
        {failureBox}
        {progressBlock}
      </>
    );
    actions = (
      <>
        <Button
          label="Keep it"
          variant="outline"
          flex={1}
          padding={10}
          fontSize={12}
          borderColor={palette.border}
          disabled={busy}
          onPress={back}
          style={styles.cancelGap}
        />
        <Button
          label="Delete"
          variant="red"
          icon="trash-2"
          iconSize={14}
          flex={1.4}
          padding={10}
          fontSize={12}
          loading={busy}
          disabled={busy}
          accessibilityLabel={`Delete ${doc.name}`}
          onPress={submitDelete}
        />
      </>
    );
  }

  return (
    <Modal
      visible
      transparent
      animationType="fade"
      onRequestClose={back}
      statusBarTranslucent
      navigationBarTranslucent
    >
      <SafeAreaProvider initialMetrics={initialWindowMetrics}>
        <UploadSheetFrame onBackdropPress={close}>
          <View style={styles.head}>
            <IconWell
              icon={head.icon}
              size={38}
              iconSize={18}
              backgroundColor={danger ? palette.redTint : step === 'actions' ? docLook.bg : palette.goldTint}
              color={danger ? palette.red : step === 'actions' ? docLook.color : palette.gold}
              borderRadius={radius.lg}
            />
            <View style={styles.headBody}>
              <Text style={styles.title} numberOfLines={1}>
                {head.title}
              </Text>
              {head.sub ? (
                <Text style={styles.sub} numberOfLines={1}>
                  {head.sub}
                </Text>
              ) : null}
            </View>
            <Pressable
              onPress={close}
              disabled={busy}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Close"
              style={({ pressed }) => [
                styles.closeBtn,
                busy && styles.dim,
                pressed && styles.pressed,
              ]}
            >
              <Icon name="x" size={15} color={palette.slate500} />
            </Pressable>
          </View>

          <ScrollView
            style={styles.scroll}
            contentContainerStyle={styles.scrollContent}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            bounces={false}
          >
            {body}
          </ScrollView>

          <View style={styles.actions}>{actions}</View>
        </UploadSheetFrame>
      </SafeAreaProvider>
    </Modal>
  );
};

export const TripDocumentSheet = memo(TripDocumentSheetComponent);
TripDocumentSheet.displayName = 'TripDocumentSheet';

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', marginBottom: s(12) },
  headBody: { flex: 1, minWidth: 0, marginHorizontal: s(10) },
  title: font(14, '800', { color: palette.navy }),
  sub: { ...font(9, '600', { color: palette.slate500 }), marginTop: s(1) },
  closeBtn: {
    width: s(28),
    height: s(28),
    borderRadius: radius.full,
    backgroundColor: palette.surfaceAlt,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dim: { opacity: 0.45 },

  // Sized to its content until the sheet's ceiling, then it scrolls.
  scroll: { flexGrow: 0, flexShrink: 1 },
  scrollContent: { paddingBottom: s(4) },

  meta: {
    ...font(9, '600', { color: palette.slate500 }),
    marginBottom: s(10),
  },

  action: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: s(8),
    padding: s(10),
    backgroundColor: palette.white,
    borderWidth: 1,
    borderColor: palette.border,
    borderRadius: radius.xl,
  },
  actionDanger: { borderColor: palette.redSoft, backgroundColor: palette.redTint },
  actionTile: {
    width: s(34),
    height: s(34),
    borderRadius: radius.card,
    backgroundColor: palette.navyTint,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionTileDanger: { backgroundColor: palette.white },
  actionBody: { flex: 1, minWidth: 0, marginHorizontal: s(11) },
  actionLabel: font(12, '800', { color: palette.navy }),
  actionLabelDanger: { color: palette.red },
  actionHint: { ...font(9, '600', { color: palette.slate500 }), marginTop: s(2) },

  hint: {
    ...font(9, '700', { color: palette.slate500 }),
    textAlign: 'center',
    marginTop: s(2),
  },
  hintMuted: {
    ...font(9, '500', { color: palette.slate500, lineHeight: 1.45 }),
    textAlign: 'center',
    marginTop: s(6),
  },
  body: {
    ...font(10, '600', { color: palette.slate700, lineHeight: 1.45 }),
    marginTop: s(10),
  },

  section: {
    ...font(9, '800', { color: palette.red, letterSpacing: 1 }),
    marginTop: s(14),
    marginBottom: s(8),
  },
  // Wrapped chips: margins on each (no `gap`), taken back by the row.
  chips: { flexDirection: 'row', flexWrap: 'wrap', marginRight: -s(6), marginBottom: -s(6) },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    marginRight: s(6),
    marginBottom: s(6),
    paddingVertical: s(6),
    paddingHorizontal: s(9),
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: palette.gray200,
    backgroundColor: palette.white,
  },
  chipOn: { backgroundColor: palette.navy, borderColor: palette.navy },
  chipText: { ...font(9.5, '700', { color: palette.navy }), marginLeft: s(5) },
  chipTextOn: { ...font(9.5, '800', { color: palette.white }), marginLeft: s(5) },
  fieldError: {
    ...font(9, '700', { color: palette.red }),
    marginTop: s(8),
  },

  radio: { flexDirection: 'row', alignItems: 'center', paddingVertical: s(8) },
  radioDivided: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: palette.border,
  },
  radioBody: { flex: 1, minWidth: 0, marginHorizontal: s(10) },
  radioLabel: font(11, '800', { color: palette.navy }),
  radioHint: { ...font(9, '500', { color: palette.slate500 }), marginTop: s(1) },
  radioDot: {
    width: s(20),
    height: s(20),
    borderRadius: radius.full,
    borderWidth: s(1.5),
    borderColor: palette.slate300,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioDotOn: { backgroundColor: palette.navy, borderColor: palette.navy },

  trail: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginTop: s(10),
    paddingVertical: s(7),
    paddingHorizontal: s(10),
    backgroundColor: palette.goldTint,
    borderRadius: radius.md,
  },
  trailText: {
    ...font(9, '600', { color: palette.goldText, lineHeight: 1.4 }),
    flex: 1,
    marginLeft: s(6),
  },

  warn: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingVertical: s(10),
    paddingHorizontal: s(11),
    backgroundColor: palette.redTint,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.redSoft,
  },
  warnText: {
    ...font(10, '700', { color: palette.redDark, lineHeight: 1.45 }),
    flex: 1,
    marginLeft: s(8),
  },

  progress: { marginTop: s(12) },
  progressText: { ...font(9, '800', { color: palette.navy }), marginBottom: s(5) },
  track: {
    height: s(5),
    backgroundColor: palette.border,
    borderRadius: radius.xxs,
    overflow: 'hidden',
  },
  fill: { height: '100%', backgroundColor: palette.gold, borderRadius: radius.xxs },
  fillDanger: { backgroundColor: palette.red },

  actions: { flexDirection: 'row', marginTop: s(12) },
  cancelGap: { marginRight: s(8) },

  pressed: { opacity: 0.75 },
});
