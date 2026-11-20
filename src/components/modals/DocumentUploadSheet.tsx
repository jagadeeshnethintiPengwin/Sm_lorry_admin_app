import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Easing,
  Image,
  KeyboardAvoidingView,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import {
  SafeAreaProvider,
  initialWindowMetrics,
  useSafeAreaInsets,
} from 'react-native-safe-area-context';

import { Button } from '@components/buttons/Button';
import { Icon } from '@components/common/Icon';
import type { IconName } from '@components/common/Icon';
import { IconWell } from '@components/common/IconWell';
import { DocumentNotice, ValidityChip } from '@components/common/DocumentDates';
import { DateField } from '@components/inputs/DateField';
import { Input } from '@components/inputs/Input';
import { useDocumentPicker, useImagePicker } from '@hooks/useImagePicker';
import type { PickedImage } from '@hooks/useImagePicker';
import { uploadService } from '@services/upload.service';
import { palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { radius } from '@theme/radius';
import { s } from '@theme/metrics';
import {
  dayAfter,
  documentLabel,
  isExpired,
  validity,
  type DateLike,
} from '@utils/documentDates';
import {
  DOCUMENT_PHOTO_OPTIONS,
  UPLOAD_HINT,
  buildUploadBody,
  checkUploadFile,
  expiredOnFile,
  expiryInPast,
  initialUploadForm,
  readableSize,
  slotOf,
  uploadFailureMessage,
  uploadedMessage,
  validateUploadForm,
  type DocumentOwner,
  type FileRefusal,
  type OnFile,
  type PickedFile,
  type UploadBody,
  type UploadForm,
  type UploadFormErrors,
} from '@utils/documentUpload';

/**
 * Upload or replace the scan of one side of one paper — the driver and vehicle
 * profiles' shared flow.
 *
 *   1. Where from: Take photo · Choose from gallery · Pick a document (PDF or
 *      image file). The native picker opens over the sheet, so there is no
 *      close-and-reopen for it to race.
 *   2. Check it: a preview (the photo itself, or a PDF card with its name and
 *      size), which side it is, and the number / Issued On / Valid Till read
 *      off the paper — prefilled from what is on file.
 *   3. Send: the file goes to `POST /uploads` with a progress bar, then the
 *      paper is upserted by kind through `onSubmit`. The paper comes back as
 *      PENDING for the office to approve with the review controls it already
 *      has.
 *
 * The type and the 5 MB cap are checked before a byte moves, a second tap
 * cannot send it twice, and a save that fails after the upload keeps the
 * stored file — retrying does not upload it again.
 *
 * Built on React Native's own `Modal` and `Animated` rather than the shared
 * `BottomSheet`, whose reanimated entering/exiting animations are unreliable
 * on this New Architecture build; it carries its own safe-area provider, as
 * anything inside a `Modal` must. Mount it with a `key` per paper so each
 * opening starts from that paper's own state.
 */
export type DocumentUploadTarget = {
  owner: DocumentOwner;
  /** The kind on file, or the empty slot's — `DL`, `RC_BACK`, a legacy `LICENCE`. */
  kind: string;
  /** Whose paper — the driver's name or the registration — for the header. */
  ownerLabel?: string;
  /** A scan is already on file, so this replaces it. */
  hasFile: boolean;
  /** What is on the paper's own record, to prefill and to send only what changed. */
  number?: string | null;
  issuedAt?: DateLike;
  expiresAt?: DateLike;
  /**
   * Values known from elsewhere to start a field with when the paper itself
   * has none — a licence's number and expiry kept on the driver. Since the
   * paper lacks them, they are sent with the scan and so land on it.
   */
  suggested?: OnFile;
};

export type DocumentUploadSheetProps = {
  target: DocumentUploadTarget;
  onClose: () => void;
  /**
   * Files the uploaded scan against the paper. Throws on refusal; the error's
   * message is shown as the server wrote it.
   */
  onSubmit: (body: UploadBody) => Promise<void>;
  /** After a successful save, with the line to confirm it. */
  onUploaded: (message: string) => void;
};

type Source = 'camera' | 'gallery' | 'document';
type Phase = 'idle' | 'uploading' | 'saving';

/** A picker's temp name says nothing — `rn_image_picker_lib_temp_9eb4….jpg`. */
const isTempName = (name: string): boolean =>
  /^rn_image_picker_lib_temp|^image_picker|^[0-9a-f-]{20,}\./i.test(name);

const shortName = (name: string): string =>
  name.length > 30 ? `${name.slice(0, 22)}…${name.slice(-6)}` : name;

/* ------------------------------------------------------------- the frame */

/**
 * The sheet itself: a scrim, and a card that rises from the bottom edge.
 *
 * The bottom padding takes the larger of the modal's own inset and the main
 * window's — inside an edge-to-edge modal on Android the provider can report 0,
 * which left sheet buttons under the gesture bar elsewhere in this app.
 */
const SheetFrame: React.FC<{
  onBackdropPress: () => void;
  children: React.ReactNode;
}> = ({ onBackdropPress, children }) => {
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const rise = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.timing(rise, {
      toValue: 1,
      duration: 260,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [rise]);

  const bottom = Math.max(insets.bottom, initialWindowMetrics?.insets.bottom ?? 0);
  const top = Math.max(insets.top, initialWindowMetrics?.insets.top ?? 0);

  return (
    <View style={styles.scrim}>
      <Pressable
        style={styles.backdrop}
        onPress={onBackdropPress}
        accessibilityRole="button"
        accessibilityLabel="Dismiss"
      />
      {/*
        The top padding is the sheet's ceiling, kept with the keyboard up as
        well as down. With only the `maxHeight` below, a sheet taller than the
        room left above the keyboard — the photo preview, the number and both
        dates — was lifted by the keyboard's full height and ran off the top,
        taking its header and close button with it. Now it shrinks
        (`flexShrink` on the sheet) and the ScrollView inside gives up the
        room instead.
      */}
      <KeyboardAvoidingView
        behavior="padding"
        style={[styles.avoid, { paddingTop: top + s(16) }]}
        pointerEvents="box-none"
      >
        <Animated.View
          accessibilityViewIsModal
          style={[
            styles.sheet,
            {
              maxHeight: height - top - s(16),
              paddingBottom: bottom + s(12),
              opacity: rise,
              transform: [
                {
                  translateY: rise.interpolate({
                    inputRange: [0, 1],
                    outputRange: [s(60), 0],
                  }),
                },
              ],
            },
          ]}
        >
          <View style={styles.handle} />
          {children}
        </Animated.View>
      </KeyboardAvoidingView>
    </View>
  );
};

/* ----------------------------------------------------------- the pieces */

const SourceOption: React.FC<{
  icon: IconName;
  label: string;
  hint: string;
  busy: boolean;
  disabled: boolean;
  onPress: () => void;
  highlight?: boolean;
}> = ({ icon, label, hint, busy, disabled, onPress, highlight = false }) => (
  <Pressable
    onPress={onPress}
    disabled={disabled}
    accessibilityRole="button"
    accessibilityLabel={`${label}. ${hint}`}
    accessibilityState={{ disabled, busy }}
    style={({ pressed }) => [
      styles.option,
      pressed && styles.pressed,
      disabled && !busy && styles.optionDim,
    ]}
  >
    <View style={[styles.optionTile, highlight ? styles.optionTileGold : null]}>
      <Icon name={icon} size={18} color={palette.navy} />
    </View>
    <View style={styles.optionBody}>
      <Text style={styles.optionLabel}>{label}</Text>
      <Text style={styles.optionHint}>{hint}</Text>
    </View>
    {busy ? (
      <ActivityIndicator size="small" color={palette.navy} />
    ) : (
      <Icon name="chevron-right" size={15} color={palette.slate400} />
    )}
  </Pressable>
);

const ErrorBox: React.FC<{ title?: string; message: string }> = ({
  title,
  message,
}) => (
  <View style={styles.errorBox} accessibilityLiveRegion="polite">
    <Icon name="alert-circle" size={13} color={palette.red} />
    <View style={styles.errorBody}>
      {title ? <Text style={styles.errorTitle}>{title}</Text> : null}
      <Text style={styles.errorText}>{message}</Text>
    </View>
  </View>
);

/**
 * What is about to go up. The photo itself (the local file, so it shows at
 * once and cannot 401), or — for a PDF, which an `<Image>` cannot draw — a
 * card with the file's name and size, never a broken picture.
 */
const FilePreview: React.FC<{
  file: PickedFile;
  isPdf: boolean;
  source: Source | null;
  sideLabel: string | null;
  onChange: () => void;
  disabled: boolean;
}> = ({ file, isPdf, source, sideLabel, onChange, disabled }) => {
  const [thumbFailed, setThumbFailed] = useState(false);
  const temp = isTempName(file.fileName);
  const name = temp
    ? source === 'camera'
      ? 'Photo from camera'
      : 'Photo'
    : shortName(file.fileName);
  const ext = (/\.([a-z0-9]+)$/i.exec(file.fileName)?.[1] ?? '').toUpperCase();
  const what = isPdf ? 'PDF document' : `${ext && ext !== 'JPEG' ? ext : 'JPG'} photo`;
  const meta = [what, readableSize(file.fileSize)].filter(Boolean).join(' · ');

  return (
    <View style={styles.preview}>
      <View style={styles.previewStage}>
        {!isPdf && !thumbFailed ? (
          <Image
            source={{ uri: file.uri }}
            style={styles.previewImage}
            resizeMode="contain"
            // Decode the picked file at the tile's size, not its own. A camera
            // or gallery capture is a 2000 px image — ~16 MB as a full bitmap,
            // and a document photo far more — so decoding it at full size to
            // show a small preview is what runs the app out of memory the
            // moment a scan is attached. `resize` downsamples during decode.
            resizeMethod="resize"
            onError={() => setThumbFailed(true)}
            accessibilityLabel="Preview of the chosen photo"
          />
        ) : (
          <View style={styles.pdfCard}>
            <View style={styles.pdfTile}>
              <Icon
                name={isPdf ? 'file-text' : 'image'}
                size={22}
                color={palette.gold}
              />
            </View>
            <Text style={styles.pdfLabel}>
              {isPdf ? 'PDF' : 'No preview for this photo'}
            </Text>
          </View>
        )}
        {sideLabel ? (
          <View style={styles.sideTag}>
            <Text style={styles.sideTagText}>{sideLabel.toUpperCase()}</Text>
          </View>
        ) : null}
      </View>
      <View style={styles.previewFoot}>
        <View style={styles.previewText}>
          <Text style={styles.previewName} numberOfLines={1}>
            {name}
          </Text>
          <Text style={styles.previewMeta} numberOfLines={1}>
            {meta}
          </Text>
        </View>
        <Pressable
          onPress={onChange}
          disabled={disabled}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel="Choose a different file"
          style={({ pressed }) => [
            styles.changeBtn,
            disabled && styles.optionDim,
            pressed && styles.pressed,
          ]}
        >
          <Icon name="refresh-cw" size={11} color={palette.navy} />
          <Text style={styles.changeText}>Change</Text>
        </Pressable>
      </View>
    </View>
  );
};

/* -------------------------------------------------------------- the sheet */

const DocumentUploadSheetComponent: React.FC<DocumentUploadSheetProps> = ({
  target,
  onClose,
  onSubmit,
  onUploaded,
}) => {
  const slot = useMemo(() => slotOf(target.kind), [target.kind]);
  const onFile = useMemo<OnFile>(
    () => ({
      number: target.number,
      issuedAt: target.issuedAt,
      expiresAt: target.expiresAt,
    }),
    [target.expiresAt, target.issuedAt, target.number],
  );
  /** Where the form starts: the paper's own values, else the suggestions. */
  const startFrom = useMemo<OnFile>(
    () => ({
      number: target.number || target.suggested?.number,
      issuedAt: target.issuedAt || target.suggested?.issuedAt,
      expiresAt: target.expiresAt || target.suggested?.expiresAt,
    }),
    [target.expiresAt, target.issuedAt, target.number, target.suggested],
  );
  // "Today", to the day, for the pickers and the checks.
  const [today] = useState(() => new Date());

  const [file, setFile] = useState<PickedFile | null>(null);
  const [isPdf, setIsPdf] = useState(false);
  const [source, setSource] = useState<Source | null>(null);
  const [picking, setPicking] = useState<Source | null>(null);
  const [refusal, setRefusal] = useState<FileRefusal | null>(null);

  const [form, setForm] = useState<UploadForm>(() =>
    initialUploadForm(slot, startFrom, today),
  );
  const [errors, setErrors] = useState<UploadFormErrors>({});
  const [phase, setPhase] = useState<Phase>('idle');
  const [progress, setProgress] = useState(0);
  const [failure, setFailure] = useState<string | null>(null);

  /** The file already stored by a send whose save then failed — not re-uploaded. */
  const stored = useRef<{ uri: string; url: string } | null>(null);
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
  const verb = target.hasFile ? 'Replace' : 'Upload';
  const lapsedOn = expiredOnFile(slot, startFrom, today);
  const validOnFile =
    Boolean(target.expiresAt) && !isExpired(target.expiresAt, today);

  /*
   * A send in flight cannot be walked away from half-way. A picker that is
   * open covers the sheet, so if Cancel can be tapped at all the picker has
   * gone — closing then is safe even if it never called back, and whatever it
   * returns afterwards is ignored.
   */
  const close = useCallback(() => {
    if (!sending.current) {
      onClose();
    }
  }, [onClose]);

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
    [fromCamera, fromGallery, pickDocument, picking],
  );

  const changeFile = useCallback(() => {
    if (sending.current) {
      return;
    }
    setFile(null);
    setSource(null);
    setFailure(null);
    stored.current = null;
  }, []);

  const setField = useCallback(
    (field: keyof UploadForm, value: string) => {
      setForm(prev => ({ ...prev, [field]: value }));
      setErrors(prev =>
        field === 'issuedAt'
          ? { ...prev, issuedAt: undefined, expiresAt: undefined }
          : { ...prev, [field]: undefined },
      );
    },
    [],
  );

  const submit = useCallback(async () => {
    if (!file || sending.current) {
      return;
    }
    const found = validateUploadForm(target.owner, slot, form, onFile, new Date());
    setErrors(found);
    if (found.number || found.issuedAt || found.expiresAt) {
      return;
    }

    sending.current = true;
    setFailure(null);
    try {
      let url = stored.current?.uri === file.uri ? stored.current.url : null;
      if (!url) {
        setPhase('uploading');
        setProgress(0);
        const saved = await uploadService.upload(file, {
          // Named (`DL`, `RC_BACK`…), so the paper stays off the public file
          // domain — an office upload with no kind is stored as public.
          kind: target.kind,
          onProgress: fraction => {
            if (alive.current) {
              setProgress(fraction);
            }
          },
        });
        url = saved.url;
        stored.current = { uri: file.uri, url };
      }
      if (!alive.current) {
        return;
      }
      setPhase('saving');
      await onSubmit(buildUploadBody(slot, form, onFile, url));
      if (alive.current) {
        onUploaded(uploadedMessage(slot, target.hasFile));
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
  }, [
    file,
    form,
    onFile,
    onSubmit,
    onUploaded,
    slot,
    target.hasFile,
    target.kind,
    target.owner,
  ]);

  const chip =
    slot.expiring && form.expiresAt ? validity(form.expiresAt, slot.base) : null;
  const pastExpiry = expiryInPast(slot, form, today);
  const percent = Math.round(progress * 100);
  const subtitle = [slot.twoSided ? slot.sideLabel : null, target.ownerLabel]
    .filter(Boolean)
    .join(' · ');

  return (
    <Modal
      visible
      transparent
      animationType="fade"
      onRequestClose={close}
      statusBarTranslucent
      navigationBarTranslucent
    >
      <SafeAreaProvider initialMetrics={initialWindowMetrics}>
        <SheetFrame onBackdropPress={close}>
          {/* Header — which paper, which side, whose. */}
          <View style={styles.head}>
            <IconWell
              icon={target.hasFile ? 'refresh-cw' : 'upload-cloud'}
              size={38}
              iconSize={18}
              backgroundColor={palette.goldTint}
              color={palette.gold}
              borderRadius={radius.lg}
            />
            <View style={styles.headBody}>
              <Text style={styles.title} numberOfLines={1}>
                {`${verb} ${slot.title}`}
              </Text>
              {subtitle ? (
                <Text style={styles.sub} numberOfLines={1}>
                  {subtitle}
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
                busy && styles.optionDim,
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
            {!file ? (
              <>
                {/* Step 1 — where the scan comes from. */}
                <SourceOption
                  icon="camera"
                  label="Take photo"
                  hint="Photograph the paper with the camera"
                  highlight
                  busy={picking === 'camera'}
                  disabled={picking !== null}
                  onPress={() => choose('camera')}
                />
                <SourceOption
                  icon="image"
                  label="Choose from gallery"
                  hint="A photo already on this phone"
                  busy={picking === 'gallery'}
                  disabled={picking !== null}
                  onPress={() => choose('gallery')}
                />
                <SourceOption
                  icon="file-text"
                  label="Pick a document"
                  hint="A PDF or image file — Files, Drive, downloads"
                  busy={picking === 'document'}
                  disabled={picking !== null}
                  onPress={() => choose('document')}
                />
                <Text style={styles.hint}>{UPLOAD_HINT}</Text>
                {target.hasFile ? (
                  <Text style={styles.hintMuted}>
                    The new scan replaces the one on file and goes back for review.
                  </Text>
                ) : null}
                {refusal ? (
                  <ErrorBox title={refusal.title} message={refusal.message} />
                ) : null}
              </>
            ) : (
              <>
                {/* Step 2 — check it, and the details printed on the paper. */}
                <FilePreview
                  file={file}
                  isPdf={isPdf}
                  source={source}
                  sideLabel={slot.twoSided ? slot.sideLabel : null}
                  onChange={changeFile}
                  disabled={busy}
                />

                <View style={styles.reviewNote}>
                  <Icon name="clock" size={12} color={palette.goldText} />
                  <Text style={styles.reviewNoteText}>
                    Saved as PENDING — approve it on the profile once you have checked it.
                  </Text>
                </View>

                {slot.hasDetails ? (
                  <>
                    <Text style={styles.section}>DETAILS ON THE PAPER</Text>
                    {lapsedOn ? (
                      <DocumentNotice
                        tone="warn"
                        message={`The ${documentLabel(
                          slot.base,
                        )} on file expired on ${lapsedOn}. Enter the valid-till date of the renewed one.`}
                        style={styles.notice}
                      />
                    ) : null}
                    <Input
                      label={slot.numberLabel}
                      value={form.number}
                      onChangeText={text => setField('number', text)}
                      placeholder={slot.numberPlaceholder}
                      autoCapitalize="characters"
                      autoCorrect={false}
                      editable={!busy}
                      error={errors.number}
                      marginBottom={10}
                      inputStyle={styles.numberInput}
                    />
                    <View style={styles.dateRow}>
                      <View
                        style={[styles.dateCol, slot.expiring ? styles.dateColGap : null]}
                      >
                        <DateField
                          label="Issued on"
                          value={form.issuedAt}
                          onChange={iso => setField('issuedAt', iso)}
                          maximumDate={today}
                          error={errors.issuedAt}
                        />
                      </View>
                      {slot.expiring ? (
                        <View style={styles.dateCol}>
                          <DateField
                            label="Valid till"
                            required={!validOnFile}
                            value={form.expiresAt}
                            onChange={iso => setField('expiresAt', iso)}
                            minimumDate={
                              form.issuedAt
                                ? new Date(dayAfter(form.issuedAt))
                                : undefined
                            }
                            error={errors.expiresAt}
                          />
                        </View>
                      ) : null}
                    </View>
                    {chip ? (
                      <View style={styles.chipRow}>
                        <Text style={styles.chipLabel}>VALIDITY</Text>
                        <ValidityChip validity={chip} />
                      </View>
                    ) : null}
                    {pastExpiry ? (
                      <DocumentNotice
                        tone="warn"
                        message="That date has already passed — an expired paper can't be approved. If this is the renewed paper, enter its new valid-till date."
                        style={styles.noticeBelow}
                      />
                    ) : null}
                  </>
                ) : slot.side === 'back' ? (
                  <Text style={styles.hintMuted}>
                    {`The back has no number or dates of its own — the ${slot.title}'s are read from the front.`}
                  </Text>
                ) : null}

                {failure ? <ErrorBox message={failure} /> : null}

                {busy ? (
                  <View style={styles.progress} accessibilityLiveRegion="polite">
                    <View style={styles.progressHead}>
                      <Text style={styles.progressText}>
                        {phase === 'uploading'
                          ? `Uploading… ${percent}%`
                          : 'Saving to the profile…'}
                      </Text>
                    </View>
                    <View style={styles.track}>
                      <View
                        style={[
                          styles.fill,
                          { width: `${phase === 'saving' ? 100 : Math.max(4, percent)}%` },
                        ]}
                      />
                    </View>
                  </View>
                ) : null}
              </>
            )}
          </ScrollView>

          <View style={styles.actions}>
            <Button
              label="Cancel"
              variant="outline"
              flex={1}
              padding={10}
              fontSize={12}
              borderColor={palette.border}
              disabled={busy}
              onPress={close}
              style={file ? styles.cancelGap : null}
            />
            {file ? (
              <Button
                label={target.hasFile ? 'Replace scan' : 'Upload'}
                variant="gold"
                icon={target.hasFile ? 'refresh-cw' : 'upload-cloud'}
                iconSize={14}
                flex={1.6}
                padding={10}
                fontSize={12}
                loading={busy}
                disabled={busy}
                accessibilityLabel={`${verb} ${slot.fullTitle}`}
                onPress={submit}
              />
            ) : null}
          </View>
        </SheetFrame>
      </SafeAreaProvider>
    </Modal>
  );
};

export const DocumentUploadSheet = memo(DocumentUploadSheetComponent);
DocumentUploadSheet.displayName = 'DocumentUploadSheet';

/*
 * The frame and the pieces, for the trip documents sheet — the same look and
 * the same picker flow, so a scan is chosen, checked and sent one way
 * everywhere in the app.
 */
export {
  SheetFrame as UploadSheetFrame,
  SourceOption as UploadSourceOption,
  ErrorBox as UploadErrorBox,
  FilePreview as UploadFilePreview,
};

const styles = StyleSheet.create({
  scrim: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.55)',
  },
  backdrop: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  avoid: { flex: 1, justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: palette.white,
    borderTopLeftRadius: radius.sheet,
    borderTopRightRadius: radius.sheet,
    paddingTop: s(10),
    paddingHorizontal: s(16),
    // Gives way above the keyboard — see the avoiding view.
    flexShrink: 1,
    minHeight: 0,
  },
  handle: {
    width: s(36),
    height: s(4),
    backgroundColor: palette.gray200,
    borderRadius: s(2),
    alignSelf: 'center',
    marginBottom: s(12),
  },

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

  // Sized to its content until the sheet's ceiling, then it scrolls.
  scroll: { flexGrow: 0, flexShrink: 1 },
  scrollContent: { paddingBottom: s(4) },

  option: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: s(8),
    padding: s(11),
    backgroundColor: palette.white,
    borderWidth: 1,
    borderColor: palette.border,
    borderRadius: radius.xl,
  },
  optionDim: { opacity: 0.45 },
  optionTile: {
    width: s(36),
    height: s(36),
    borderRadius: radius.card,
    backgroundColor: palette.navyTint,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  optionTileGold: { backgroundColor: palette.goldSoft },
  optionBody: { flex: 1, minWidth: 0, marginHorizontal: s(12) },
  optionLabel: font(12, '800', { color: palette.navy }),
  optionHint: {
    ...font(9, '600', { color: palette.slate500 }),
    marginTop: s(2),
  },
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

  errorBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginTop: s(10),
    paddingVertical: s(8),
    paddingHorizontal: s(10),
    backgroundColor: palette.redTint,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.redSoft,
  },
  errorBody: { flex: 1, minWidth: 0, marginLeft: s(7) },
  errorTitle: {
    ...font(10, '800', { color: palette.redDark }),
    marginBottom: s(2),
  },
  errorText: font(9, '600', { color: palette.redDark, lineHeight: 1.4 }),

  preview: {
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: palette.border,
    overflow: 'hidden',
  },
  previewStage: {
    height: s(150),
    backgroundColor: palette.navyTint,
    alignItems: 'center',
    justifyContent: 'center',
  },
  previewImage: { width: '100%', height: '100%' },
  pdfCard: { alignItems: 'center' },
  pdfTile: {
    width: s(48),
    height: s(48),
    borderRadius: radius.lg,
    backgroundColor: palette.white,
    borderWidth: s(2),
    borderColor: palette.gold,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pdfLabel: {
    ...font(9, '800', { color: palette.navy, letterSpacing: 0.6 }),
    marginTop: s(6),
  },
  sideTag: {
    position: 'absolute',
    top: s(8),
    left: s(8),
    paddingVertical: s(3),
    paddingHorizontal: s(8),
    backgroundColor: palette.navy,
    borderRadius: radius.pill,
  },
  sideTagText: font(8, '800', { color: palette.white, letterSpacing: 0.6 }),
  previewFoot: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: s(9),
    paddingHorizontal: s(11),
    backgroundColor: palette.white,
  },
  previewText: { flex: 1, minWidth: 0, marginRight: s(10) },
  previewName: font(11, '800', { color: palette.navy }),
  previewMeta: { ...font(9, '600', { color: palette.slate500 }), marginTop: s(1) },
  changeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: s(5),
    paddingHorizontal: s(10),
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.slate300,
  },
  changeText: {
    ...font(10, '800', { color: palette.navy }),
    marginLeft: s(4),
  },

  reviewNote: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: s(10),
    paddingVertical: s(7),
    paddingHorizontal: s(10),
    backgroundColor: palette.goldTint,
    borderRadius: radius.md,
  },
  reviewNoteText: {
    ...font(9, '600', { color: palette.goldText, lineHeight: 1.4 }),
    flex: 1,
    marginLeft: s(6),
  },

  section: {
    ...font(9, '800', { color: palette.red, letterSpacing: 1 }),
    marginTop: s(14),
    marginBottom: s(8),
  },
  notice: { marginBottom: s(10) },
  noticeBelow: { marginTop: s(10) },
  numberInput: {
    letterSpacing: s(0.5),
    ...font(12, '800', { color: palette.navy }),
  },
  dateRow: { flexDirection: 'row', alignItems: 'flex-start' },
  dateCol: { flex: 1, minWidth: 0 },
  dateColGap: { marginRight: s(10) },
  chipRow: { flexDirection: 'row', alignItems: 'center', marginTop: s(10) },
  chipLabel: {
    ...font(8, '800', { color: palette.slate400, letterSpacing: 0.8 }),
    marginRight: s(8),
  },

  progress: { marginTop: s(12) },
  progressHead: { flexDirection: 'row', marginBottom: s(5) },
  progressText: font(9, '800', { color: palette.navy }),
  track: {
    height: s(5),
    backgroundColor: palette.border,
    borderRadius: radius.xxs,
    overflow: 'hidden',
  },
  fill: { height: '100%', backgroundColor: palette.gold, borderRadius: radius.xxs },

  actions: { flexDirection: 'row', marginTop: s(12) },
  cancelGap: { marginRight: s(8) },

  pressed: { opacity: 0.75 },
});
