import React, { useCallback, useEffect, useState } from 'react';
import {
  Image,
  KeyboardAvoidingView,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
// The New-Architecture-safe wrapper — see Gradient.tsx for why not the raw lib.
import { Gradient as LinearGradient } from '@components/common/Gradient';
import { useNavigation, useRoute } from '@react-navigation/native';
import type { RouteProp } from '@react-navigation/native';

import {
  AppHeader,
  Button,
  Card,
  Content,
  DateField,
  FieldError,
  Footer,
  FORM_KEYBOARD_BEHAVIOR,
  Icon,
  IconWell,
  ImageSourceSheet,
  Input,
  RadialGlow,
  Screen,
  ValidityChip,
} from '@components/index';
import { alpha, gradients, palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { radius } from '@theme/radius';
import { shadows } from '@theme/shadows';
import { s, wp } from '@theme/metrics';
import type { RootStackParamList } from '@navigation/types';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { IconName } from '@components/common/Icon';
import { vehicleService } from '@services/fleet.service';
import { settingsService } from '@services/settings.service';
import { uploadService } from '@services/upload.service';
import { useApi } from '@hooks/useApi';
import { authedImageSource, isImageDoc, resolveMediaUrl } from '@utils/mediaUrl';
import {
  UPLOAD_HINT,
  paperEditPlan,
  slotOf,
  uploadFailureMessage,
  type PaperOnFile,
} from '@utils/documentUpload';
import { dayAfter, toDateInput, validity } from '@utils/documentDates';
import { docWarningDaysOf } from '@utils/operationsSettings';
import { useDocumentPicker, useImagePicker } from '@hooks/useImagePicker';
import type { PickedImage } from '@hooks/useImagePicker';

/**
 * How the screen dresses itself for each paper it can file.
 *
 * One screen serves all four of a truck's papers, so the kicker, the hero icon
 * and — the one that used to be wrong for everything but RC — the number
 * field's label all come from the kind the caller passed. A policy has a Policy
 * Number, not an "RC Number".
 */
const DOC_FORM: Record<
  string,
  { kicker: string; icon: IconName; numberLabel: string; numberPlaceholder: string }
> = {
  RC: {
    kicker: 'REGISTRATION CERTIFICATE',
    icon: 'file-text',
    numberLabel: 'RC Number',
    numberPlaceholder: 'e.g. TS0987654321',
  },
  INS: {
    kicker: 'INSURANCE POLICY',
    icon: 'shield-check',
    numberLabel: 'Policy Number',
    numberPlaceholder: 'e.g. 1234567890',
  },
  FIT: {
    kicker: 'FITNESS CERTIFICATE',
    icon: 'badge-check',
    numberLabel: 'Certificate Number',
    numberPlaceholder: 'e.g. FC-1234567',
  },
  PUC: {
    kicker: 'PUC CERTIFICATE',
    icon: 'leaf',
    numberLabel: 'Certificate Number',
    numberPlaceholder: 'e.g. PUC-1234567',
  },
};

/** A file that is on the server, plus the local copy used to preview it. */
type StoredFile = {
  name: string;
  size: number;
  url: string;
  preview: string;
  type: string;
  /** Read back from the server rather than picked here — no local copy. */
  remote?: boolean;
};

/**
 * A `StoredFile` for a scan already on the server — used to prefill the form
 * when an existing document is opened for editing. There is no local copy, so
 * the preview is the stored URL itself (re-rooted onto the app's host).
 */
const existingFile = (url: string): StoredFile => ({
  name: isImageDoc(url) ? 'Current scan' : 'Current document',
  size: 0,
  url,
  preview: resolveMediaUrl(url) ?? url,
  type: isImageDoc(url) ? 'image/jpeg' : 'application/pdf',
  remote: true,
});

/*
 * What a thumbnail loads from.
 *
 * A file picked here previews from its local copy, which cannot fail. A scan
 * already on file has no local copy, and `GET /uploads/*` sits behind the
 * bearer guard — a bare `{ uri }` was answered 401, so reopening a filed paper
 * showed an empty square where its scan should be. It goes with the session
 * token instead, as every other stored picture in the app does.
 */
const previewSource = (file: StoredFile) =>
  file.remote ? authedImageSource(file.url) ?? { uri: file.preview } : { uri: file.preview };

/** `904 KB`, `1.2 MB` — the caption under an attached file. */
const readableSize = (bytes: number): string => {
  if (!bytes) {
    return '';
  }
  return bytes < 1024 * 1024
    ? `${Math.round(bytes / 1024)} KB`
    : `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};

/**
 * Screen 9 — Upload Document.
 *
 *   navy hero (REGISTRATION CERTIFICATE / RC Book) · FRONT SIDE card with a
 *   green ✓ UPLOADED rail and the file preview + red remove · BACK SIDE
 *   dashed red PENDING card, tappable to open the source sheet ·
 *   DOCUMENT DETAILS (number, Issued On / Valid Till) · Expiry Reminder switch ·
 *   Cancel / Save Document footer
 *
 * Both sides are captures of a physical card, so the sheet offers Camera and
 * Gallery only — attaching a PDF here would have no front/back to file. The
 * mock's inline Take Photo / Gallery pair is dropped: the sheet already asks
 * that question, and asking it twice in one screen is noise.
 */
export const UploadDocumentScreen: React.FC = () => {
  const navigation =
    useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const route =
    useRoute<RouteProp<RootStackParamList, 'UploadDocument'>>();

  // Reached from Add Vehicle the registration comes through as a param;
  // opened straight from a vehicle's document list it falls back to the mock.
  const ownerId = route.params?.ownerId ?? null;
  const ownerLabel = route.params?.ownerLabel ?? 'this vehicle';

  // Which of the truck's papers is being filed. RC is the default — the screen
  // was RC-only before the document list learned to say which one it wanted.
  const kind = route.params?.kind ?? 'RC';
  const kindLabel = route.params?.kindLabel ?? 'RC Book';
  const form = DOC_FORM[kind] ?? DOC_FORM.RC;
  /*
   * Only the RC is a two-sided card. Insurance, fitness and PUC are one sheet
   * each — the web panel and the vehicle's own paper list give them no back —
   * yet every one of them was offered a BACK SIDE "required" here, inviting an
   * `INS_BACK` record nothing else reads. A back already on file still shows.
   */
  const twoSided = slotOf(kind).twoSided;

  /*
   * Empty, because nothing has been uploaded.
   *
   * The screen opened with `RC-front.jpg · 842 KB` already filled in, along
   * with a registration number, both dates and an RTO — all carried over from
   * the HTML mock, where they existed to show what a completed form looks
   * like. On a real screen it meant every document appeared to be on file
   * before anyone had touched it, and an operator pressing Save would have
   * filed a record describing a scan that does not exist.
   */
  const [front, setFront] = useState<StoredFile | null>(null);
  const [back, setBack] = useState<StoredFile | null>(null);
  const [target, setTarget] = useState<'front' | 'back' | null>(null);

  const [docNumber, setDocNumber] = useState('');
  /*
   * The "given date" printed on the paper. Optional — plenty of papers were
   * filed before it was asked for, and the office may not have it to hand —
   * but when given it is checked against the expiry, as the server checks it.
   */
  const [issuedOn, setIssuedOn] = useState('');
  const [validTill, setValidTill] = useState('');
  /*
   * What the paper held when the screen opened — what a save is diffed
   * against, so only what changed is sent (`paperEditPlan`). Empty until the
   * read lands, or for a paper never filed.
   */
  const [onFile, setOnFile] = useState<PaperOnFile>({});
  /*
   * The fleet's document-warning lead time — Settings → Operations, shared
   * with the web panel. The "Expiry Reminder" switch this replaces saved
   * nothing anywhere: there is no per-paper reminder, only this one setting.
   */
  const storedSettings = useApi(() => settingsService.all(), []);
  const warningDays = docWarningDaysOf(storedSettings.data?.operations);

  const [uploading, setUploading] = useState<'front' | 'back' | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Per-field messages: nothing saves until the scan, the number and the expiry
  // are all filled in, and the two dates agree with each other.
  const [errors, setErrors] = useState<{
    front?: string;
    issuedOn?: string;
    validTill?: string;
  }>({});
  // "Today" for the issue date's picker — the day, not the moment, matters.
  const [today] = useState(() => new Date());

  const { fromCamera, fromGallery } = useImagePicker();
  const { pickDocument } = useDocumentPicker();

  /*
   * Editing prefills the form from what is already on file.
   *
   * Opened on a paper that has been filed before, the number, both dates and
   * the scan are read back so the operator corrects an existing record rather than
   * retyping it from scratch. Best-effort: a failed read leaves a blank form to
   * fill by hand. Each field is only seeded while still untouched, so a fetch
   * that lands late never overwrites something the operator has begun typing.
   */
  useEffect(() => {
    if (!ownerId) {
      return;
    }
    let alive = true;
    (async () => {
      try {
        const vehicle = await vehicleService.get(ownerId);
        const rows = Array.isArray(vehicle.documents)
          ? (vehicle.documents as Array<{
              kind: string;
              number?: string | null;
              issuedAt?: string | null;
              expiresAt?: string | null;
              fileUrl?: string | null;
            }>)
          : [];
        const paper = rows.find(row => row.kind === kind);
        const backPaper = rows.find(row => row.kind === `${kind}_BACK`);
        if (!alive || !paper) {
          return;
        }
        setOnFile({
          number: paper.number ?? null,
          issuedAt: paper.issuedAt ?? null,
          expiresAt: paper.expiresAt ?? null,
          fileUrl: paper.fileUrl ?? null,
        });
        if (paper.number) {
          setDocNumber(prev => (prev ? prev : paper.number!.trim()));
        }
        // Read as the IST day, so a date saved as IST midnight (`…T18:30Z` the
        // day before) does not prefill one day early.
        if (paper.issuedAt) {
          setIssuedOn(prev => prev || toDateInput(paper.issuedAt));
        }
        if (paper.expiresAt) {
          setValidTill(prev => prev || toDateInput(paper.expiresAt));
        }
        if (paper.fileUrl) {
          setFront(prev => prev ?? existingFile(paper.fileUrl!));
        }
        if (backPaper?.fileUrl) {
          setBack(prev => prev ?? existingFile(backPaper.fileUrl!));
        }
      } catch {
        // Prefill is best-effort; the operator can still fill the form by hand.
      }
    })();
    return () => {
      alive = false;
    };
  }, [ownerId, kind]);

  const closeSheet = useCallback(() => setTarget(null), []);

  /**
   * Attaches a real file to whichever side opened the sheet.
   *
   * Replaces `applyUpload('RC-photo.jpg', '1.2 MB')` — a filename and a size
   * both invented by the screen, for a file that was never chosen and never
   * sent anywhere.
   */
  const attach = useCallback(
    async (pick: () => Promise<PickedImage[]>) => {
      const side = target;
      setTarget(null);
      if (!side) {
        return;
      }

      const [file] = await pick();
      if (!file) {
        return;
      }

      setError(null);
      setUploading(side);
      try {
        // Named, so the server keeps the vehicle's paper off the public file
        // domain — an office upload with no kind is stored as public.
        const stored = await uploadService.upload(file, {
          kind: side === 'back' ? `${kind}_BACK` : kind,
        });
        const held: StoredFile = {
          name: file.fileName,
          size: stored.size ?? file.fileSize,
          url: stored.url,
          preview: file.uri,
          type: stored.mimetype ?? file.type,
        };
        if (side === 'front') {
          setFront(held);
          setErrors(prev => ({ ...prev, front: undefined }));
        } else {
          setBack(held);
        }
      } catch (err) {
        // `uploadFailureMessage` turns multer's bare 413 into the 5 MB limit.
        setError(uploadFailureMessage(err));
      } finally {
        setUploading(null);
      }
    },
    [kind, target],
  );

  /**
   * Files the paper — a new scan, a corrected number or dates, or both.
   *
   * The Save button once called `goBack` and nothing else, which is why
   * `fileUrl` was null on every vehicle document in the fleet. It then went
   * the other way and demanded a front scan, a number and an expiry on every
   * save, re-sending all three: a misread date could not be fixed without
   * photographing the card again, and the re-sent number sent an approved
   * paper back to PENDING. Now only what changed is sent, as the web viewer's
   * "Edit number & dates" does (`paperEditPlan`).
   */
  const save = useCallback(async () => {
    if (saving) {
      return;
    }
    const newFront = front && !front.remote ? front.url : null;
    const newBack = back && !back.remote ? back.url : null;
    const plan = paperEditPlan(kind, onFile, {
      number: docNumber,
      issuedAt: issuedOn,
      expiresAt: validTill,
      newFileUrl: newFront,
    });
    const nextErrors = {
      front: plan.errors.front,
      issuedOn: plan.errors.issuedAt,
      validTill: plan.errors.expiresAt,
    };
    setErrors(nextErrors);
    if (nextErrors.front || nextErrors.issuedOn || nextErrors.validTill) {
      setError(null);
      return;
    }

    if (!ownerId) {
      setError('This screen was opened without a vehicle to file against.');
      return;
    }

    // Nothing moved: leave, as the web form does, without a write.
    if (Object.keys(plan.patch).length === 0 && !newBack) {
      navigation.goBack();
      return;
    }

    setSaving(true);
    setError(null);
    try {
      if (Object.keys(plan.patch).length > 0) {
        const vehicle = await vehicleService.get(ownerId);
        const rows = Array.isArray(vehicle.documents)
          ? (vehicle.documents as Array<{ id: string; kind: string }>)
          : [];
        /*
         * File against the paper the caller chose — each kind has its own row.
         * A lorry added before the four rows were seeded may have none for
         * this kind; it is created then, by kind, through the same upsert the
         * back of a card uses, rather than refused.
         */
        const paper = rows.find(row => row.kind === kind);
        if (paper) {
          await vehicleService.saveDocument(paper.id, plan.patch);
        } else {
          await vehicleService.saveDocumentByKind(ownerId, { kind, ...plan.patch });
        }
      }
      // The back of the card is a separate record (`${kind}_BACK`), filed only
      // when a new back scan was attached on this visit.
      if (newBack) {
        await vehicleService.saveDocumentByKind(ownerId, {
          kind: `${kind}_BACK`,
          fileUrl: newBack,
        });
      }
      navigation.goBack();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Could not save the document',
      );
    } finally {
      setSaving(false);
    }
  }, [
    back,
    docNumber,
    front,
    issuedOn,
    kind,
    navigation,
    onFile,
    ownerId,
    saving,
    validTill,
  ]);

  return (
    <Screen backgroundColor={palette.white}>
      <AppHeader
        title="Upload Document"
        subtitle={`${kindLabel} · ${ownerLabel}`}
        showBack
        onBackPress={navigation.goBack}
      />

      {/*
        A wider gutter than the 12 design-px `Content` defaults to.

        This screen is a single column of full-width cards, so the default
        padding left them almost touching the edges. Only the horizontal side
        is overridden — the vertical rhythm between cards is unchanged.
      */}
      {/*
        * Lifts the form, the error line and the footer clear of the
        * keyboard, which otherwise sits over the number field being typed
        * into. Both platforms: see `FORM_KEYBOARD_BEHAVIOR`.
        */}
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={FORM_KEYBOARD_BEHAVIOR}
      >
      <Content contentStyle={styles.page}>
        {/* Document type hero */}
        <LinearGradient
          colors={gradients.navyHero as unknown as string[]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={styles.hero}
        >
          <RadialGlow
            size={100}
            color={palette.gold}
            opacity={0.3}
            top={-20}
            right={-20}
          />
          <View style={styles.heroRow}>
            <View style={styles.heroTile}>
              <Icon name={form.icon} size={20} color={palette.gold} />
            </View>
            <View style={styles.heroBody}>
              <Text style={styles.heroKicker}>{form.kicker}</Text>
              <Text style={styles.heroTitle}>{kindLabel}</Text>
              <Text style={styles.heroMeta}>
                Original scan or clear photo required
              </Text>
            </View>
          </View>
        </LinearGradient>

        {/* FRONT SIDE */}
        <Text style={styles.section}>
          FRONT SIDE{' '}
          {front ? (
            <Text style={styles.sectionOk}>✓ UPLOADED</Text>
          ) : (
            <Text style={styles.sectionPending}>PENDING</Text>
          )}
        </Text>

        {front ? (
          <Card padding={0} clip accentColor={palette.green} accentWidth={3}>
            <LinearGradient
              colors={[palette.navyTint, palette.screenBg]}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={styles.preview}
            >
              <View style={styles.previewBody}>
                {front.type?.startsWith('image/') ? (
                  /* The local file, so it appears instantly and cannot 401 —
                     `GET /uploads/*` is behind the bearer guard. */
                  <Image
                    source={previewSource(front)}
                    style={styles.previewThumb}
                    resizeMethod="resize"
                  />
                ) : (
                  <View style={styles.previewTile}>
                    <Icon name="file-text" size={20} color={palette.gold} />
                  </View>
                )}
                <Text style={styles.previewName} numberOfLines={1}>
                  {front.name}
                </Text>
                <Text style={styles.previewSize}>
                  {['Uploaded', readableSize(front.size)].filter(Boolean).join(' · ')}
                </Text>
              </View>

              <View style={styles.tagGreen}>
                <Icon name="check" size={10} color={palette.white} />
                <Text style={styles.tagGreenText}>FRONT</Text>
              </View>

              <Pressable
                onPress={() => setFront(null)}
                accessibilityRole="button"
                accessibilityLabel="Remove front side"
                style={({ pressed }) => [
                  styles.removeBtn,
                  pressed && styles.pressed,
                ]}
              >
                <Icon name="x" size={12} color={palette.white} />
              </Pressable>
            </LinearGradient>
          </Card>
        ) : (
          <Pressable
            onPress={() => setTarget('front')}
            disabled={uploading === 'front'}
            accessibilityRole="button"
            accessibilityState={{ busy: uploading === 'front' }}
            accessibilityLabel={
              uploading === 'front' ? 'Uploading front side' : 'Upload front side'
            }
            style={({ pressed }) => [styles.empty, pressed && styles.pressed]}
          >
            <View style={styles.emptyBody}>
              <IconWell
                icon="upload-cloud"
                size={46}
                iconSize={20}
                backgroundColor={palette.redTint}
                color={palette.red}
                borderRadius={radius.lg}
              />
              <Text style={styles.emptyTitle}>
                {uploading === 'front' ? 'Uploading…' : 'Upload front side'}
              </Text>
              <Text style={styles.emptyMeta}>
                {twoSided ? 'Both sides required' : 'Not uploaded yet'}
              </Text>
            </View>
            <View style={styles.tagRed}>
              <Text style={styles.tagRedText}>FRONT</Text>
            </View>
          </Pressable>
        )}
        {errors.front ? <FieldError>{errors.front}</FieldError> : null}

        {/* BACK SIDE — the RC's, or a back already on file. */}
        {twoSided || back ? (
          <>
        <Text style={[styles.section, styles.sectionGap]}>
          BACK SIDE{' '}
          {back ? (
            <Text style={styles.sectionOk}>✓ UPLOADED</Text>
          ) : (
            <Text style={styles.sectionPending}>PENDING</Text>
          )}
        </Text>

        <View style={styles.backCard}>
          {back ? (
            <LinearGradient
              colors={[palette.navyTint, palette.screenBg]}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={styles.preview}
            >
              <View style={styles.previewBody}>
                {back.type?.startsWith('image/') ? (
                  /* The local file, so it appears instantly and cannot 401 —
                     `GET /uploads/*` is behind the bearer guard. */
                  <Image
                    source={previewSource(back)}
                    style={styles.previewThumb}
                    resizeMethod="resize"
                  />
                ) : (
                  <View style={styles.previewTile}>
                    <Icon name="file-text" size={20} color={palette.gold} />
                  </View>
                )}
                <Text style={styles.previewName} numberOfLines={1}>
                  {back.name}
                </Text>
                <Text style={styles.previewSize}>
                  {['Uploaded', readableSize(back.size)].filter(Boolean).join(' · ')}
                </Text>
              </View>
              <View style={styles.tagGreen}>
                <Icon name="check" size={10} color={palette.white} />
                <Text style={styles.tagGreenText}>BACK</Text>
              </View>
              <Pressable
                onPress={() => setBack(null)}
                accessibilityRole="button"
                accessibilityLabel="Remove back side"
                style={({ pressed }) => [
                  styles.removeBtn,
                  pressed && styles.pressed,
                ]}
              >
                <Icon name="x" size={12} color={palette.white} />
              </Pressable>
            </LinearGradient>
          ) : (
            <Pressable
              onPress={() => setTarget('back')}
              disabled={uploading === 'back'}
              accessibilityRole="button"
              accessibilityState={{ busy: uploading === 'back' }}
              accessibilityLabel={
                uploading === 'back' ? 'Uploading back side' : 'Upload back side'
              }
              style={({ pressed }) => [styles.emptyBack, pressed && styles.pressed]}
            >
              <View style={styles.emptyBody}>
                <IconWell
                  icon="upload-cloud"
                  size={46}
                  iconSize={20}
                  backgroundColor={palette.redTint}
                  color={palette.red}
                  borderRadius={radius.lg}
                />
                <Text style={styles.emptyTitle}>
                {uploading === 'back' ? 'Uploading…' : 'Upload back side'}
              </Text>
                <Text style={styles.emptyMeta}>Both sides required</Text>
              </View>
              <View style={styles.tagRed}>
                <Text style={styles.tagRedText}>BACK</Text>
              </View>
            </Pressable>
          )}
        </View>
          </>
        ) : null}

        {/* Document details */}
        <Text style={[styles.section, styles.sectionGap]}>DOCUMENT DETAILS</Text>
        <Card padding={12}>
          {/*
            Optional, as on the web: a scan can be replaced, or a date fixed,
            without retyping it. Sent only when it differs from the one on
            file — a changed number sends the paper back for review.
          */}
          <Input
            label={form.numberLabel}
            value={docNumber}
            onChangeText={setDocNumber}
            placeholder={form.numberPlaceholder}
            autoCapitalize="characters"
            marginBottom={10}
            inputStyle={styles.numberInput}
          />

          {/*
            Both dates printed on the paper, side by side as they sit on most
            certificates. Issued On cannot be after today; Valid Till cannot
            be on or before the issue — the picker's bounds say so first, and
            save checks again in the server's words.
          */}
          <View style={styles.dateRow}>
            <View style={[styles.dateCol, styles.dateColGap]}>
              <DateField
                label="Issued On"
                value={issuedOn}
                onChange={iso => {
                  setIssuedOn(iso);
                  if (errors.issuedOn || errors.validTill) {
                    setErrors(prev => ({
                      ...prev,
                      issuedOn: undefined,
                      validTill: undefined,
                    }));
                  }
                }}
                maximumDate={today}
                error={errors.issuedOn}
                marginBottom={0}
              />
            </View>
            <View style={styles.dateCol}>
              <DateField
                label="Valid Till"
                required={!onFile.expiresAt}
                value={validTill}
                onChange={iso => {
                  setValidTill(iso);
                  if (errors.validTill) {
                    setErrors(prev => ({ ...prev, validTill: undefined }));
                  }
                }}
                minimumDate={issuedOn ? new Date(dayAfter(issuedOn)) : undefined}
                error={errors.validTill}
                marginBottom={0}
              />
            </View>
          </View>

          {/* How the paper will read on the vehicle once saved. */}
          {validTill ? (
            <View style={styles.validityRow}>
              <Text style={styles.validityLabel}>VALIDITY</Text>
              <ValidityChip validity={validity(validTill, kind)} />
            </View>
          ) : null}
        </Card>

        {/*
          The expiry warning, as it really works: one lead time for the whole
          fleet, set in Settings → Operations ("Document Warning (days)", the
          web panel's field). This was a per-paper switch that saved nothing —
          there is no per-paper reminder to save it to. Tapping opens the
          setting.
        */}
        <Card
          padding={11}
          marginBottom={0}
          style={styles.reminderRow}
          onPress={() => navigation.navigate('OperationsSettings')}
          accessibilityLabel={`Expiry warning, ${warningDays} days before. Change it in Operations settings`}
        >
          <IconWell
            icon="bell-ring"
            size={38}
            iconSize={20}
            backgroundColor={palette.goldTint}
            color={palette.gold}
            borderRadius={radius.lg}
          />
          <View style={styles.reminderBody}>
            <Text style={styles.reminderTitle}>Expiry Warning</Text>
            <Text style={styles.reminderMeta}>
              {warningDays} days before expiry · the fleet-wide setting in
              Operations
            </Text>
          </View>
          <Icon name="chevron-right" size={14} color={palette.slate400} />
        </Card>
      </Content>

      {error ? (
        <View style={styles.errorBar}>
          <Icon name="alert-circle" size={13} color={palette.red} />
          <Text style={styles.errorText}>{error}</Text>
        </View>
      ) : null}

      <Footer row>
        <Button
          label="Cancel"
          variant="outline"
          flex={1}
          padding={10}
          fontSize={11}
          gap={5}
          borderColor={palette.border}
          onPress={navigation.goBack}
        />
        <Button
          label={saving ? 'Saving…' : 'Save Document'}
          variant="gold"
          icon="check-circle-2"
          flex={1.6}
          padding={10}
          fontSize={11}
          gap={5}
          loading={saving}
          onPress={save}
        />
      </Footer>
      </KeyboardAvoidingView>

      <ImageSourceSheet
        visible={target !== null}
        onClose={closeSheet}
        onCamera={() => attach(fromCamera)}
        onGallery={() => attach(fromGallery)}
        onDocument={() => attach(pickDocument)}
        title={target === 'back' ? 'Back Side' : 'Front Side'}
        subtitle={UPLOAD_HINT}
      />
    </Screen>
  );
};

const styles = StyleSheet.create({
  flex: { flex: 1 },
  /** Page gutter, as a share of the display rather than a scaled mock value. */
  page: { paddingHorizontal: wp(5) },
  hero: {
    padding: s(14),
    borderRadius: radius.xl,
    marginBottom: s(12),
    overflow: 'hidden',
  },
  heroRow: {
    position: 'relative',
    flexDirection: 'row',
    alignItems: 'center',
  },
  heroTile: {
    width: s(44),
    height: s(44),
    backgroundColor: alpha.gold20,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: alpha.gold40,
    borderRadius: radius.card,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroBody: { flex: 1, minWidth: 0, marginLeft: s(10) },
  heroKicker: font(9, '800', { color: palette.gold, letterSpacing: 1.5 }),
  heroTitle: {
    ...font(14, '800', { color: palette.white }),
    marginTop: s(2),
  },
  heroMeta: {
    ...font(9, '600', { color: palette.white }),
    opacity: 0.75,
    marginTop: s(1),
  },

  section: {
    ...font(9, '800', { color: palette.red, letterSpacing: 1 }),
    marginBottom: s(8),
  },
  sectionGap: { marginTop: s(12) },
  sectionOk: font(9, '800', { color: palette.green }),
  sectionPending: font(9, '800', { color: palette.red }),

  preview: {
    height: s(110),
    alignItems: 'center',
    justifyContent: 'center',
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: palette.border,
  },
  previewBody: { alignItems: 'center' },
  previewTile: {
    width: s(46),
    height: s(46),
    backgroundColor: palette.white,
    borderWidth: s(2),
    borderColor: palette.gold,
    borderRadius: radius.lg,
    alignItems: 'center',
    justifyContent: 'center',
    ...shadows.goldSmall,
  },
  previewName: {
    ...font(9, '800', { color: palette.navy }),
    marginTop: s(6),
  },
  errorBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: s(12),
    paddingBottom: s(6),
  },
  errorText: {
    ...font(10, '600', { color: palette.red }),
    flex: 1,
    marginLeft: s(6),
  },
  previewThumb: {
    width: s(52),
    height: s(52),
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.gold,
    marginBottom: s(6),
  },
  previewSize: {
    ...font(8, '700', { color: palette.slate500 }),
    marginTop: s(1),
  },
  tagGreen: {
    position: 'absolute',
    top: s(8),
    left: s(8),
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: s(3),
    paddingHorizontal: s(8),
    backgroundColor: palette.green,
    borderRadius: s(20),
  },
  tagGreenText: {
    ...font(8, '800', { color: palette.white, letterSpacing: 0.5 }),
    marginLeft: s(3),
  },
  removeBtn: {
    position: 'absolute',
    top: s(8),
    right: s(8),
    width: s(24),
    height: s(24),
    backgroundColor: 'rgba(220,38,38,0.9)',
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },

  backCard: {
    borderRadius: radius.card,
    borderWidth: s(1.5),
    borderStyle: 'dashed',
    borderColor: '#fca5a5',
    backgroundColor: '#fff8f8',
    overflow: 'hidden',
    marginBottom: s(12),
  },
  empty: {
    height: s(110),
    borderRadius: radius.card,
    borderWidth: s(1.5),
    borderStyle: 'dashed',
    borderColor: '#fca5a5',
    backgroundColor: '#fff8f8',
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyBack: {
    height: s(110),
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyBody: { alignItems: 'center' },
  emptyTitle: {
    ...font(10, '800', { color: palette.red }),
    marginTop: s(6),
  },
  emptyMeta: {
    ...font(8, '700', { color: palette.slate500 }),
    marginTop: s(1),
  },
  tagRed: {
    position: 'absolute',
    top: s(8),
    left: s(8),
    paddingVertical: s(3),
    paddingHorizontal: s(8),
    backgroundColor: palette.red,
    borderRadius: s(20),
  },
  tagRedText: font(8, '800', { color: palette.white, letterSpacing: 0.5 }),

  numberInput: {
    letterSpacing: s(0.5),
    ...font(12, '800', { color: palette.navy }),
  },

  dateRow: { flexDirection: 'row', alignItems: 'flex-start' },
  dateCol: { flex: 1, minWidth: 0 },
  dateColGap: { marginRight: s(10) },
  validityRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: s(10),
  },
  validityLabel: {
    ...font(8, '800', { color: palette.slate400, letterSpacing: 0.8 }),
    marginRight: s(8),
  },

  reminderRow: { flexDirection: 'row', alignItems: 'center' },
  reminderBody: { flex: 1, minWidth: 0, marginHorizontal: s(10) },
  reminderTitle: font(11, '800', { color: palette.navy }),
  reminderMeta: {
    ...font(9, '400', { color: palette.slate500 }),
    marginTop: s(1),
  },

  pressed: { opacity: 0.8 },
});
