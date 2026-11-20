import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  KeyboardAvoidingView,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import type { ScrollViewInstance } from 'react-native';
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
  ConfirmDialog,
  Footer,
  FORM_KEYBOARD_BEHAVIOR,
  Icon,
  ImageSourceSheet,
  Input,
  Screen,
} from '@components/index';
import { palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { radius } from '@theme/radius';
import { s } from '@theme/metrics';
import type { RootStackParamList } from '@navigation/types';
import { driverService } from '@services/fleet.service';
import { uploadService } from '@services/upload.service';
import { useDocumentPicker, useImagePicker } from '@hooks/useImagePicker';
import type { PickedImage } from '@hooks/useImagePicker';
import { driverEditChanges } from '@utils/driverEdit';
import {
  isClean,
  packLicence,
  packMobile,
  validateEmail,
  validateFutureDate,
  validateLicence,
  validateMobile,
  validateName,
  type Errors,
} from '@utils/validation';
import { checkDocumentDates, toDateInput } from '@utils/documentDates';
import {
  newDriverOutcome,
  newDriverPapers,
  type PaperFailure,
} from '@utils/newDriverPapers';

/**
 * Screen 12 — Add New Driver.
 *
 *   photo upload strip · PERSONAL INFO · DRIVING LICENSE (number, dates) ·
 *   KYC DOCUMENTS · UPLOAD DOCUMENTS dashed gold tiles (optional) · gold Add
 *   Driver footer
 *
 * The mock's date of birth, years of experience and "Authorized for" licence
 * classes are gone. The driver record has no column for any of them and the
 * API refuses fields it does not know, so they were typed in and dropped —
 * and the office believed a DOB and a licence class were on record. The web
 * panel's form does not ask for them either.
 */

/**
 * A file that is on the server, plus the local copy used to preview it.
 *
 * `url` is where it now lives and is what gets filed against the driver.
 * `preview` is the picker's own `file://` path on this handset, and it is what
 * renders — `GET /uploads/*` sits behind the bearer guard, and an `<Image>`
 * issues a plain GET with no Authorization header, so pointing a thumbnail at
 * `url` gives a 401 and a blank square over a file that uploaded perfectly.
 */
type StoredFile = {
  name: string;
  size: number;
  url: string;
  preview: string;
  type: string;
};

/** `904 KB`, `1.2 MB` — the caption under a filled tile. */
const readableSize = (bytes: number): string => {
  if (!bytes) {
    return '';
  }
  return bytes < 1024 * 1024
    ? `${Math.round(bytes / 1024)} KB`
    : `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};

/** The fields the form validates, which is what `errors` is keyed by. */
type DriverForm = {
  name: string;
  mobile: string;
  email: string;
  dlNumber: string;
  issueDate: string;
  validTill: string;
};

/**
 * What each upload tile files, as the server's upload `kind` — which also
 * decides where the file is kept. `PHOTO_PROFILE` is a picture for show; every
 * other kind is a paper and stays private (signed links only).
 */
const UPLOAD_KIND: Record<string, string> = {
  photo: 'PHOTO_PROFILE',
  dl: 'DL',
  kyc: 'AADHAAR',
};

export const AddDriverScreen: React.FC = () => {
  const navigation = useNavigation();
  const route = useRoute<RouteProp<RootStackParamList, 'AddDriver'>>();

  /**
   * The id of the driver being edited, or `null` for a fresh registration.
   *
   * Everything the edit form does differently — prefilling the fields, saving
   * as an update, hiding the document tiles, the header and button wording —
   * keys off this one value.
   */
  const editingId = route.params?.driverId ?? null;

  const [name, setName] = useState('');
  const [mobile, setMobile] = useState('');
  /*
   * Optional, as on the web panel's forms — and sent only when filled, since
   * the DTO's `@IsEmail` would refuse an empty string. On an edit it is sent
   * only when changed: the API cannot blank an email, only replace it.
   */
  const [email, setEmail] = useState('');
  const seededEmail = useRef('');
  // What the edit form was filled with, so Save sends only what changed —
  // see `driverEditChanges`.
  const original = useRef({
    name: '',
    mobile: '',
    licence: '',
    valid: '',
    address: '',
  });
  const [address, setAddress] = useState('');
  const [dlNumber, setDlNumber] = useState('');
  const [issueDate, setIssueDate] = useState('');
  const [validTill, setValidTill] = useState('');
  const [aadhar, setAadhar] = useState('');
  const [pan, setPan] = useState('');
  const [target, setTarget] = useState<string | null>(null);

  /**
   * What has actually been attached, and to which tile.
   *
   * There was no state here at all: the photo tile and both document tiles
   * opened a sheet whose Camera, Gallery and Files buttons were each wired
   * straight to `closeSheet`. Tapping any of them dismissed the sheet and did
   * nothing else — no picker, no file, no upload, and no way for the screen to
   * have remembered one if there had been.
   */
  const [photo, setPhoto] = useState<StoredFile | null>(null);
  const [docs, setDocs] = useState<Record<string, StoredFile | null>>({
    dl: null,
    kyc: null,
  });
  const [uploading, setUploading] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const { fromCamera, fromGallery } = useImagePicker();
  const { pickDocument } = useDocumentPicker();

  const [errors, setErrors] = useState<Errors<DriverForm>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  /*
   * The "driver added, with these caveats" report — the scans still waiting on
   * approval, a paper that would not save. Shown in the app's own result dialog
   * (navy cap, tinted well) rather than the platform `Alert`, which arrives in
   * the system's chrome and ignores the navy-and-gold everything else obeys.
   */
  const [added, setAdded] = useState<string | null>(null);

  /*
   * The form scrolls; the "Add Driver" button is a fixed footer, and the
   * submit error sits at the foot of the content above it. Tapping Add while
   * scrolled up — the licence and KYC are a long way below the name — put the
   * server's reason ("that email already belongs to …", a duplicate licence)
   * off-screen, so a refused save looked like a dead button. Reveal it.
   */
  const scrollRef = useRef<ScrollViewInstance | null>(null);
  useEffect(() => {
    if (submitError) {
      requestAnimationFrame(() => scrollRef.current?.scrollToEnd({ animated: true }));
    }
  }, [submitError]);

  /**
   * The KYC numbers as they were prefilled, and the kind the licence is filed
   * under.
   *
   * Save re-files a document only when its number actually changed, so an
   * already-approved licence, Aadhaar or PAN is not needlessly dropped back to
   * PENDING for a field the operator never touched. The DL kind is remembered
   * so a re-file updates that row rather than opening a second one beside an
   * older `LICENCE`.
   */
  const seededDl = useRef<string>('');
  const seededAadhaar = useRef<string>('');
  const seededPan = useRef<string>('');
  const dlKind = useRef<string>('DL');
  /*
   * The DL document's own dates as loaded, so an edit re-files them only when
   * the form's differ — a changed date, or a licence document that never had
   * one while the form does. Dates alone never reset the document's review,
   * but there is no reason to write what did not change. Only for a driver
   * whose licence is actually on file as a document: an edit must not conjure
   * an empty DL record out of two dates.
   */
  const seededIssue = useRef<string>('');
  const seededValid = useRef<string>('');
  const dlOnFile = useRef(false);

  /**
   * Fills the form from the driver being edited.
   *
   * Runs once, only in edit mode, and reverses the transforms the create path
   * applies on the way out: the mobile is stored in E.164 and the field holds
   * the ten national digits (`packMobile` strips the country code either way);
   * the licence and KYC numbers live in the driver's `documents` relation (the
   * licence also as a column), seeded raw so they stay editable and are
   * re-packed on save.
   *
   * `prev || next` on each field so a fetch that lands after the operator has
   * started typing never wipes what they wrote; best-effort on failure.
   */
  const seeded = useRef(false);
  /*
   * Where the edit form's read stands. A driver that would not load used to
   * leave the form silently blank — it looked like a driver with no details,
   * and nothing said the read had failed or offered another go.
   */
  const [loadState, setLoadState] = useState<'loading' | 'failed' | null>(
    editingId ? 'loading' : null,
  );
  const [loadAttempt, setLoadAttempt] = useState(0);
  const retryLoad = useCallback(() => setLoadAttempt(n => n + 1), []);
  useEffect(() => {
    if (!editingId || seeded.current) {
      return;
    }
    let cancelled = false;
    setLoadState('loading');
    driverService
      .get(editingId)
      .then(d => {
        if (cancelled) {
          return;
        }
        seeded.current = true;
        setLoadState(null);

        const user = (d.user ?? null) as {
          name?: string;
          mobile?: string;
          email?: string | null;
          photoUrl?: string;
        } | null;
        const documents = (d.documents ?? []) as Array<{
          kind?: string;
          number?: string;
          issuedAt?: string | null;
          expiresAt?: string | null;
        }>;
        const kindOf = (row: { kind?: string }) =>
          String(row.kind ?? '').toUpperCase();
        const dlDoc = documents.find(
          row => kindOf(row) === 'DL' || kindOf(row) === 'LICENCE',
        );
        const aadhaarDoc = documents.find(row => kindOf(row) === 'AADHAAR');
        const panDoc = documents.find(row => kindOf(row) === 'PAN');

        setName(prev => prev || String(user?.name ?? ''));
        // E.164 (`+9198…`) → the ten national digits the +91 field holds; the
        // prefix is re-added by `packMobile` on save.
        setMobile(prev => prev || packMobile(String(user?.mobile ?? '')));
        setAddress(prev => prev || String(d.address ?? ''));
        original.current.name = String(user?.name ?? '').trim();
        original.current.mobile = packMobile(String(user?.mobile ?? ''));
        original.current.address = String(d.address ?? '').trim();
        seededEmail.current = String(user?.email ?? '').trim();
        setEmail(prev => prev || seededEmail.current);

        // The licence: the DL document's number, else the driver's own column.
        const licence = String(dlDoc?.number ?? d.licenceNumber ?? '');
        setDlNumber(prev => prev || licence);
        original.current.licence = packLicence(licence);
        if (dlDoc?.kind) {
          dlKind.current = kindOf(dlDoc);
        }
        // `2029-03-11T00:00:00Z` → `2029-03-11`, which is what DateField shows.
        // The driver's own column first (it is what this form saves), then the
        // DL document's expiry for a driver whose column predates it.
        const validDay =
          toDateInput(d.licenceValid as string | undefined) ||
          toDateInput(dlDoc?.expiresAt);
        if (validDay) {
          setValidTill(prev => prev || validDay);
          original.current.valid = validDay;
        }
        /*
         * The licence's issue date lives on the DL document (`issuedAt`), the
         * same record the office reviews — read back so an edit shows it and
         * does not silently drop it.
         */
        const issueDay = toDateInput(dlDoc?.issuedAt);
        if (issueDay) {
          setIssueDate(prev => prev || issueDay);
        }

        setAadhar(prev => prev || String(aadhaarDoc?.number ?? ''));
        setPan(prev => prev || String(panDoc?.number ?? ''));

        const extra = d as Record<string, unknown>;

        // The photograph already on file, shown so the operator can see it
        // landed. The stored URL is a signed display link, so it loads without
        // a bearer — pointed at both `url` and `preview` for the tile to draw.
        const photoUrl = user?.photoUrl ?? (extra.avatarUrl as string | undefined);
        if (photoUrl) {
          setPhoto(
            prev =>
              prev || {
                name: 'Current photo',
                size: 0,
                url: String(photoUrl),
                preview: String(photoUrl),
                type: 'image/*',
              },
          );
        }

        // Remembered so save can tell which numbers and dates the operator changed.
        seededDl.current = packLicence(licence);
        seededIssue.current = issueDay;
        seededValid.current = toDateInput(dlDoc?.expiresAt);
        dlOnFile.current = Boolean(dlDoc);
        seededAadhaar.current = String(aadhaarDoc?.number ?? '');
        seededPan.current = String(panDoc?.number ?? '');
      })
      // A driver that will not load leaves the form as-is — and says so, with
      // a retry, rather than passing the blank form off as their details.
      .catch(() => {
        if (!cancelled && !seeded.current) {
          setLoadState('failed');
        }
      });
    return () => {
      cancelled = true;
    };
  }, [editingId, loadAttempt]);

  const closeSheet = useCallback(() => setTarget(null), []);

  /**
   * Attaches a real file to whichever tile opened the sheet.
   *
   * The picker runs, the bytes go to the server, and the tile is filled only
   * by a URL the server gave back. A cancelled picker leaves the tile
   * untouched; a failed upload says why and leaves it empty, which is the
   * honest state — a tile that looks filled over nothing is how a driver ends
   * up on the roster with no licence on file.
   */
  const attach = useCallback(
    async (pick: () => Promise<PickedImage[]>) => {
      const slot = target;
      // Closed first: the picker takes over the screen, and leaving the sheet
      // underneath means it is still there when the camera returns.
      setTarget(null);
      if (!slot) {
        return;
      }

      const [file] = await pick();
      if (!file) {
        // Dismissing the picker is an ordinary outcome, not a failure.
        return;
      }

      setUploadError(null);
      setUploading(slot);
      try {
        /*
         * Named, so the server keeps the licence and the Aadhaar + PAN scan off
         * the public file domain. An office upload that names no kind is
         * stored as public (the office's uploads used to be notification
         * pictures), which put these KYC scans on an open address. Only the
         * driver's photo is a picture for show.
         */
        const stored = await uploadService.upload(file, {
          kind: UPLOAD_KIND[slot] ?? 'DL',
        });
        const held: StoredFile = {
          // The picker's name, not the server's: `filename` comes back as a
          // 32-character hex key, which tells an operator nothing.
          name: file.fileName,
          size: stored.size ?? file.fileSize,
          url: stored.url,
          preview: file.uri,
          type: stored.mimetype ?? file.type,
        };
        if (slot === 'photo') {
          setPhoto(held);
        } else {
          setDocs(current => ({ ...current, [slot]: held }));
        }
      } catch (error) {
        setUploadError(
          error instanceof Error
            ? error.message
            : 'That file could not be uploaded',
        );
      } finally {
        setUploading(null);
      }
    },
    [target],
  );

  /**
   * Writes the driver — an update when editing, a create otherwise.
   *
   * The footer button used to be `navigation.goBack` — the whole form was
   * collected and dropped, so "Add Driver" added nobody. The licence expiry is
   * checked before anything is sent because a driver whose licence has already
   * run out is the one case this screen exists to catch, and nothing
   * downstream looks again. Editing writes the changed details and returns to
   * the driver; its scans stay managed from the details screen, which is why
   * the document tiles are hidden in edit mode.
   */
  const addDriver = useCallback(async () => {
    /*
     * The licence's two dates are held to the server's rules for a document's
     * dates — issued no later than today, expiring after the issue — in its own
     * words, since the issue date is now filed on the DL document and the API
     * checks the pair there.
     */
    const licenceDates = checkDocumentDates({
      issuedAt: issueDate,
      expiresAt: validTill,
    });
    const found: Errors<DriverForm> = {
      name: validateName(name),
      mobile: validateMobile(mobile),
      email: validateEmail(email),
      dlNumber: validateLicence(dlNumber),
      issueDate: licenceDates.issuedAt,
      validTill:
        validateFutureDate('expiry date')(validTill) ?? licenceDates.expiresAt,
    };

    setErrors(found);
    setSubmitError(null);
    if (!isClean(found)) {
      return;
    }

    setSaving(true);
    try {
      if (editingId) {
        /*
         * Edit: write the details and return to the driver.
         *
         * The update DTO mirrors the create body's shape, so the same field
         * mapping serves it — the mobile packed to its national digits, the
         * licence packed of spaces, the address sent only when filled (an empty
         * string fails the DTO's length rule and would reject a valid driver).
         */
        const changes = driverEditChanges(
          { ...original.current, email: seededEmail.current },
          {
            name,
            mobile: packMobile(mobile),
            licence: packLicence(dlNumber),
            valid: validTill,
            address,
            email,
          },
        );
        // Nothing on the driver record changed — the papers below may have.
        if (Object.keys(changes).length > 0) {
          await driverService.update(editingId, changes);
        }

        /*
         * A KYC number is re-filed only when it actually changed from what was
         * prefilled. Re-sending an unchanged number would drop an
         * already-approved document back to PENDING for review — the backend
         * clears the verdict on any `number` edit — so an untouched field is
         * left alone. The DL number also rides on the driver column above; this
         * keeps the document row's own number in step when it is the one edited.
         *
         * Deliberately not fatal, as on create: the details are already saved,
         * and a number that would not file can be corrected from the driver's
         * screen rather than failing the whole edit.
         */
        const nextDl = packLicence(dlNumber);
        const nextAadhaar = aadhar.trim();
        const nextPan = pan.trim();
        const refiled: Array<Promise<unknown>> = [];
        /*
         * The licence's dates ride on the same DL re-file, sent only when one
         * changed. Unlike a number, a refused date is reported rather than
         * swallowed — the issue date is kept nowhere else, so dropping it
         * quietly would lose what the operator just corrected. The details
         * above are already saved, so the form stays open with the server's
         * sentence and nothing else to redo.
         */
        const dlNumberChanged = Boolean(nextDl) && nextDl !== seededDl.current;
        const dlDatesChanged =
          dlOnFile.current &&
          ((Boolean(issueDate) && issueDate !== seededIssue.current) ||
            (Boolean(validTill) && validTill !== seededValid.current));
        const datesFailures: string[] = [];
        if (dlNumberChanged || dlDatesChanged) {
          const filing = driverService.saveDocument(editingId, {
            kind: dlKind.current,
            ...(dlNumberChanged ? { number: nextDl } : {}),
            ...(dlDatesChanged
              ? {
                  ...(issueDate ? { issuedAt: issueDate } : {}),
                  ...(validTill ? { expiresAt: validTill } : {}),
                }
              : {}),
          });
          refiled.push(
            dlDatesChanged
              ? filing.catch(error => {
                  datesFailures.push(
                    error instanceof Error
                      ? error.message
                      : 'The licence dates could not be saved.',
                  );
                })
              : filing.catch(() => undefined),
          );
        }
        if (nextAadhaar && nextAadhaar !== seededAadhaar.current) {
          refiled.push(
            driverService
              .saveDocument(editingId, { kind: 'AADHAAR', number: nextAadhaar })
              .catch(() => undefined),
          );
        }
        if (nextPan && nextPan !== seededPan.current) {
          refiled.push(
            driverService
              .saveDocument(editingId, { kind: 'PAN', number: nextPan })
              .catch(() => undefined),
          );
        }
        await Promise.all(refiled);

        if (datesFailures.length) {
          setSubmitError(
            `The driver's details were saved, but not the licence dates: ${datesFailures[0]}`,
          );
          return;
        }
        navigation.goBack();
        return;
      }

      const created = await driverService.create({
        name: name.trim(),
        // The API normalises to E.164 itself; sending the ten national digits
        // is what the +91 prefix on the field already promised.
        mobile: packMobile(mobile),
        licenceNumber: packLicence(dlNumber),
        licenceValid: validTill,
        /*
         * The photograph and the address, both of which the form has always
         * collected and never sent. Omitted rather than sent empty: they are
         * optional, and a blank string fails the DTO's length rule and would
         * reject an otherwise valid driver.
         */
        ...(photo ? { photoUrl: photo.url } : {}),
        ...(address.trim() ? { address: address.trim() } : {}),
        ...(email.trim() ? { email: email.trim() } : {}),
      });

      /*
       * The papers, filed against the driver who now exists — the web panel's
       * rule (`newDriverPapers`): what the office typed with no scan to look
       * at is approved as entered by the office, so the new driver can be
       * assigned straight away; a scan goes to the review queue.
       *
       * Not fatal: the driver is already on the roster by this point, and a
       * second Add would clash on the mobile number. What did not file is said
       * — with the server's reason — and can be added from the profile.
       */
      const failed: PaperFailure[] = [];
      const pendingScans: string[] = [];
      for (const paper of newDriverPapers({
        licenceNumber: packLicence(dlNumber),
        issuedAt: issueDate,
        validTill,
        licenceScan: docs.dl?.url,
        aadhaarNumber: aadhar,
        aadhaarScan: docs.kyc?.url,
        panNumber: pan,
      })) {
        try {
          const saved = await driverService.saveDocument(created.id, paper.body);
          if (!paper.approve) {
            pendingScans.push(paper.label);
          } else if (saved?.id) {
            await driverService.reviewDocument(created.id, saved.id, 'APPROVED', paper.note);
          }
        } catch (error) {
          failed.push({
            label: paper.label,
            message:
              error instanceof Error && error.message
                ? error.message
                : 'try again from the driver’s profile.',
          });
        }
      }

      const outcome = newDriverOutcome(name.trim(), failed, pendingScans);
      if (outcome) {
        // Report it in the app's own dialog; leaving the screen waits for the
        // operator to read it and tap OK.
        setAdded(outcome);
        return;
      }
      navigation.goBack();
    } catch (error) {
      // A number or licence already on the roster arrives here as the sentence
      // the API wrote for it, naming who holds it.
      setSubmitError(
        error instanceof Error
          ? error.message
          : editingId
            ? 'Could not update the driver'
            : 'Could not add the driver',
      );
    } finally {
      setSaving(false);
    }
  }, [
    aadhar,
    address,
    dlNumber,
    docs,
    editingId,
    email,
    issueDate,
    mobile,
    name,
    navigation,
    pan,
    photo,
    validTill,
  ]);

  return (
    <Screen backgroundColor={palette.white}>
      <AppHeader
        title={editingId ? 'Edit Driver' : 'Add New Driver'}
        subtitle={editingId ? 'Update driver profile' : 'Register driver profile'}
        showBack
        backIcon="x"
        onBackPress={navigation.goBack}
      />

      {/*
        Keeps the field being typed in, and the Save button, above the
        keyboard — a ScrollView does not move for it on its own, so Aadhaar,
        PAN and the footer were typed into blind. Both platforms: see
        `FORM_KEYBOARD_BEHAVIOR`.
      */}
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={FORM_KEYBOARD_BEHAVIOR}
      >
        <Content ref={scrollRef}>
          {loadState ? (
            <Card
              padding={11}
              style={[
                styles.loadCard,
                loadState === 'failed' ? styles.loadCardFailed : null,
              ]}
            >
              {loadState === 'loading' ? (
                <ActivityIndicator size="small" color={palette.navy} />
              ) : (
                <Icon name="alert-circle" size={14} color={palette.red} />
              )}
              <Text
                style={[
                  styles.loadText,
                  loadState === 'failed' ? styles.loadTextFailed : null,
                ]}
              >
                {loadState === 'loading'
                  ? 'Loading the driver’s details…'
                  : 'Could not load this driver’s details, so the form is blank.'}
              </Text>
              {loadState === 'failed' ? (
                <Pressable
                  onPress={retryLoad}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel="Try loading the driver again"
                  style={({ pressed }) => [styles.loadRetry, pressed && styles.pressed]}
                >
                  <Text style={styles.loadRetryText}>TRY AGAIN</Text>
                </Pressable>
              ) : null}
            </Card>
          ) : null}

          {/* Photo upload */}
          <View style={styles.photoCard}>
            <View>
              {photo ? (
                /* The picture that was actually taken, not a placeholder over
                   nothing — the office needs to see it landed. */
                <View>
                  <Image
                    source={{ uri: photo.preview }}
                    style={styles.photo}
                    resizeMethod="resize"
                  />
                  {/* The picture says "chosen"; the tick says "and it is on the
                      server". Only drawn once the upload has returned. */}
                  <View style={styles.photoTick}>
                    <Icon name="check" size={11} color={palette.white} />
                  </View>
                </View>
              ) : (
                <LinearGradient
                  colors={[palette.navyTint, '#c7d5e5']}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 1 }}
                  style={styles.photo}
                >
                  {uploading === 'photo' ? (
                    <ActivityIndicator size="small" color={palette.navy} />
                  ) : (
                    <Icon name="user" size={24} color={palette.slate400} />
                  )}
                </LinearGradient>
              )}
              <Pressable
                onPress={() => setTarget('photo')}
                accessibilityRole="button"
                accessibilityLabel="Take driver photo"
                style={({ pressed }) => [styles.photoFab, pressed && styles.pressed]}
              >
                <Icon name="camera" size={11} color={palette.navy} />
              </Pressable>
            </View>

            <View style={styles.photoBody}>
              <Text style={styles.photoTitle}>Driver Photo</Text>
              <Text style={styles.photoMeta} numberOfLines={1}>
                {uploading === 'photo'
                  ? 'Uploading…'
                  : photo
                    ? ['Uploaded', readableSize(photo.size)]
                        .filter(Boolean)
                        .join(' · ')
                    : 'JPG or PNG · Max 5 MB'}
              </Text>
              <Pressable
                onPress={() => setTarget('photo')}
                accessibilityRole="button"
                accessibilityLabel="Upload driver photo"
                style={({ pressed }) => [
                  styles.uploadBtn,
                  pressed && styles.pressed,
                ]}
              >
                <Icon name="upload" size={12} color={palette.navy} />
                <Text style={styles.uploadText}>
                  {photo ? 'REPLACE' : 'UPLOAD'}
                </Text>
              </Pressable>
            </View>
          </View>

          {/* PERSONAL INFO */}
          <Text style={styles.section}>
            PERSONAL INFO <Text style={styles.star}>*</Text>
          </Text>
          <Card padding={12}>
            <Input
              label="Full Name"
              required
              value={name}
              onChangeText={setName}
              placeholder="e.g. Ramesh Kumar"
              marginBottom={10}
              error={errors.name}
            />

            <Text style={styles.fieldLabel}>
              MOBILE NUMBER <Text style={styles.star}>*</Text>
            </Text>
            <View
              style={[styles.prefixWrap, errors.mobile && styles.prefixInvalid]}
            >
              <Text style={styles.prefix}>+91</Text>
              <Input
                value={mobile}
                onChangeText={setMobile}
                placeholder="10-digit mobile"
                keyboardType="phone-pad"
                maxLength={10}
                bare
                marginBottom={0}
                containerStyle={styles.prefixInputWrap}
                inputStyle={styles.prefixInput}
                accessibilityLabel="Mobile number"
              />
            </View>
            {/* The box is a compound row, so its reason sits outside it. */}
            <FieldError>{errors.mobile}</FieldError>

            <Input
              label="Email"
              labelNote="(optional)"
              value={email}
              onChangeText={setEmail}
              placeholder="name@example.com"
              keyboardType="email-address"
              autoCapitalize="none"
              autoCorrect={false}
              marginBottom={10}
              containerStyle={styles.emailField}
              error={errors.email}
            />

            <Input
              label="Home Address"
              value={address}
              onChangeText={setAddress}
              placeholder="Village/Street, District, State, PIN"
              multiline
              numberOfLines={2}
              minHeight={44}
              marginBottom={0}
            />
          </Card>

          {/* DRIVING LICENSE */}
          <Text style={[styles.section, styles.sectionGap]}>
            DRIVING LICENSE <Text style={styles.star}>*</Text>
          </Text>
          <Card padding={12}>
            <Input
              label="DL Number"
              required
              value={dlNumber}
              onChangeText={setDlNumber}
              placeholder="AP04 20100012345"
              autoCapitalize="characters"
              marginBottom={10}
              inputStyle={styles.spaced}
              error={errors.dlNumber}
            />

            <View style={styles.row}>
              <View style={[styles.col, styles.colGap]}>
                <DateField
                  label="Issue Date"
                  value={issueDate}
                  onChange={setIssueDate}
                  marginBottom={10}
                  maximumDate={new Date()}
                  error={errors.issueDate}
                />
              </View>
              <View style={styles.col}>
                <DateField
                  label="Valid Till"
                  required
                  value={validTill}
                  onChange={setValidTill}
                  marginBottom={10}
                  minimumDate={new Date()}
                  error={errors.validTill}
                />
              </View>
            </View>

          </Card>

          {/* KYC DOCUMENTS */}
          <Text style={[styles.section, styles.sectionGap]}>
            KYC DOCUMENTS <Text style={styles.star}>*</Text>
          </Text>
          <Card padding={12}>
            <Input
              label="Aadhar Number"
              value={aadhar}
              onChangeText={setAadhar}
              placeholder="XXXX XXXX XXXX"
              keyboardType="number-pad"
              maxLength={14}
              marginBottom={10}
              inputStyle={styles.aadharInput}
            />
            <Input
              label="PAN Number"
              value={pan}
              onChangeText={setPan}
              placeholder="ABCDE1234F"
              autoCapitalize="characters"
              maxLength={10}
              marginBottom={0}
              inputStyle={styles.panInput}
            />
          </Card>

          {/*
            UPLOAD DOCUMENTS — create only.

            Editing an existing driver is purely their details; the licence and
            KYC scans are filed and reviewed from the Driver Profile screen, so
            the tiles would be a second, confusing way in that this form's update
            does not even read.
          */}
          {!editingId ? (
            <>
          {/*
            Optional, as on the web panel — a driver is added from the details
            the office reads off the cards. A scan attached here goes to the
            review queue (somebody looks at it before the driver is cleared);
            details typed with no scan are approved as entered by the office.
            The note says so, because it decides whether the new driver can be
            given a trip straight away.
          */}
          <Text style={[styles.section, styles.sectionGap]}>
            UPLOAD DOCUMENTS <Text style={styles.optional}>(OPTIONAL)</Text>
          </Text>
          <Text style={styles.slotNote}>
            A scan added here waits for approval on the driver’s profile, and a
            trip can’t be assigned until it is approved. Details typed without a
            scan are approved as entered by the office.
          </Text>
          <View style={styles.slotGrid}>
            {[
              { key: 'dl', label: 'DL Photo' },
              // The Aadhaar card only — the PAN is filed from its number above.
              { key: 'kyc', label: 'Aadhaar' },
            ].map((slot, index) => {
              const attached = docs[slot.key];
              const busy = uploading === slot.key;
              return (
                <Pressable
                  key={slot.key}
                  onPress={() => setTarget(slot.key)}
                  disabled={busy}
                  accessibilityRole="button"
                  accessibilityState={{ disabled: busy, busy }}
                  accessibilityLabel={
                    attached
                      ? `${slot.label} uploaded. Tap to replace.`
                      : `Upload ${slot.label}`
                  }
                  style={({ pressed }) => [
                    styles.slot,
                    index > 0 && styles.slotGap,
                    attached && styles.slotDone,
                    pressed && styles.pressed,
                  ]}
                >
                  {busy ? (
                    <ActivityIndicator size="small" color={palette.gold} />
                  ) : attached?.type?.startsWith('image/') ? (
                    /* Drawn from the local file so it appears instantly and
                       cannot 401; the tick is what reports the upload. */
                    <View style={styles.slotThumbWrap}>
                      <Image
                        source={{ uri: attached.preview }}
                        style={styles.slotThumb}
                        resizeMethod="resize"
                      />
                      <View style={styles.slotThumbTick}>
                        <Icon name="check" size={9} color={palette.white} />
                      </View>
                    </View>
                  ) : (
                    <Icon
                      name={attached ? 'file-check' : 'camera'}
                      size={18}
                      color={palette.gold}
                    />
                  )}
                  <Text style={styles.slotLabel}>{slot.label}</Text>
                  <Text style={styles.slotFile} numberOfLines={1}>
                    {busy
                      ? 'Uploading…'
                      : attached
                        ? /* Said outright, rather than left to a colour change. */
                          ['Uploaded', readableSize(attached.size)]
                            .filter(Boolean)
                            .join(' · ')
                        : 'Tap to upload'}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          {uploadError ? (
            <Text style={styles.uploadError}>{uploadError}</Text>
          ) : null}
            </>
          ) : null}

          {submitError ? (
            <Card padding={11} marginBottom={0} style={styles.errorCard}>
              <Icon name="alert-circle" size={14} color={palette.red} />
              <Text style={styles.errorText}>{submitError}</Text>
            </Card>
          ) : null}
        </Content>

        <Footer>
          <Button
            label={
              editingId
                ? saving
                  ? 'Saving…'
                  : 'Save Changes'
                : saving
                  ? 'Adding…'
                  : 'Add Driver'
            }
            variant="gold"
            icon="user-check"
            padding={12}
            fontSize={13}
            loading={saving}
            onPress={addDriver}
          />
        </Footer>
      </KeyboardAvoidingView>

      <ImageSourceSheet
        visible={target !== null}
        onClose={closeSheet}
        onCamera={() => attach(fromCamera)}
        onGallery={() => attach(fromGallery)}
        // A driver's face is photographed, never attached as a PDF, so the
        // Files option is offered for documents only.
        onDocument={target === 'photo' ? undefined : () => attach(pickDocument)}
        title={target === 'photo' ? 'Driver Photo' : 'Upload Document'}
        subtitle="JPG · PNG · Max 5 MB"
      />

      <ConfirmDialog
        visible={added !== null}
        tone="success"
        icon="check-circle-2"
        title="Driver added"
        message={added ?? undefined}
        confirmLabel="OK"
        onConfirm={() => {
          setAdded(null);
          navigation.goBack();
        }}
        onCancel={() => {
          setAdded(null);
          navigation.goBack();
        }}
      />
    </Screen>
  );
};

const styles = StyleSheet.create({
  flex: { flex: 1 },
  // The edit form's read — loading, or failed with a retry.
  loadCard: { flexDirection: 'row', alignItems: 'center' },
  loadCardFailed: { backgroundColor: palette.redTint },
  loadText: {
    ...font(10, '700', { color: palette.slate500 }),
    flex: 1,
    marginLeft: s(8),
  },
  loadTextFailed: { color: palette.red },
  loadRetry: { marginLeft: s(8) },
  loadRetryText: font(9, '800', { color: palette.navy, letterSpacing: 1 }),

  photoCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: palette.white,
    borderRadius: radius.xl,
    padding: s(14),
    marginBottom: s(12),
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.border,
  },
  photo: {
    width: s(56),
    height: s(56),
    borderRadius: radius.xl,
    alignItems: 'center',
    justifyContent: 'center',
  },
  photoFab: {
    position: 'absolute',
    bottom: s(-3),
    right: s(-3),
    width: s(22),
    height: s(22),
    backgroundColor: palette.gold,
    borderWidth: s(2),
    borderColor: palette.white,
    borderRadius: radius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  photoBody: { flex: 1, minWidth: 0, marginLeft: s(12) },
  photoTitle: font(11, '800', { color: palette.navy }),
  photoMeta: {
    ...font(9, '400', { color: palette.slate500 }),
    marginTop: s(2),
  },
  uploadBtn: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: s(5),
    paddingVertical: s(5),
    paddingHorizontal: s(10),
    backgroundColor: palette.navyTint,
    borderRadius: radius.sm,
  },
  uploadText: { ...font(9, '800', { color: palette.navy }), marginLeft: s(4) },

  section: {
    ...font(9, '800', { color: palette.red, letterSpacing: 1 }),
    marginBottom: s(8),
  },
  sectionGap: { marginTop: s(14) },
  star: font(9, '800', { color: palette.red }),
  optional: font(8, '700', { color: palette.slate400, letterSpacing: 0.5 }),
  // What attaching a scan does to the new driver's assignability.
  slotNote: {
    ...font(9, '500', { color: palette.slate500, lineHeight: 1.4 }),
    marginBottom: s(8),
  },
  fieldLabel: {
    ...font(9, '800', { color: palette.slate500 }),
    textTransform: 'uppercase',
    marginBottom: s(4),
  },

  row: { flexDirection: 'row' },
  col: { flex: 1, minWidth: 0 },
  colGap: { marginRight: s(8) },
  spaced: { letterSpacing: s(0.5) },
  aadharInput: { letterSpacing: s(2) },
  panInput: { letterSpacing: s(1.5) },

  prefixWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: palette.white,
    borderWidth: s(1.5),
    borderColor: palette.gray200,
    borderRadius: radius.md,
    overflow: 'hidden',
    marginBottom: s(10),
  },
  emailField: { marginTop: s(10) },
  prefixInvalid: {
    borderColor: palette.red,
    // The reason sits below this row rather than inside it, so the gap that
    // normally separates fields would strand it against the next one.
    marginBottom: s(2),
  },
  errorCard: {
    marginTop: s(12),
    flexDirection: 'row',
    alignItems: 'flex-start',
    backgroundColor: palette.redTint,
  },
  errorText: {
    flex: 1,
    marginLeft: s(8),
    ...font(10, '700', { color: palette.red }),
  },
  prefix: {
    ...font(11, '800', { color: palette.navy }),
    paddingVertical: s(9),
    paddingHorizontal: s(10),
    backgroundColor: palette.surfaceAlt,
    borderRightWidth: StyleSheet.hairlineWidth,
    borderRightColor: palette.gray200,
  },
  prefixInputWrap: { flex: 1, minWidth: 0 },
  prefixInput: { paddingVertical: s(9), paddingHorizontal: s(11) },

  slotGrid: { flexDirection: 'row', marginBottom: s(10) },
  slotGap: { marginLeft: s(6) },
  slot: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: s(14),
    paddingHorizontal: s(8),
    backgroundColor: palette.goldTint,
    borderWidth: s(1.5),
    borderStyle: 'dashed',
    borderColor: palette.goldSoft,
    borderRadius: radius.lg,
  },
  slotLabel: { ...font(10, '800', { color: palette.goldText }), marginTop: s(4) },
  /* Solid once something is on file, so a filled tile reads as finished
     rather than as one still waiting to be tapped. */
  slotDone: {
    borderStyle: 'solid',
    borderColor: palette.gold,
    backgroundColor: palette.white,
  },
  slotThumbWrap: { width: s(26), height: s(26) },
  slotThumb: {
    width: s(26),
    height: s(26),
    borderRadius: radius.sm,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.gold,
  },
  slotThumbTick: {
    position: 'absolute',
    right: s(-3),
    bottom: s(-3),
    width: s(13),
    height: s(13),
    borderRadius: radius.full,
    backgroundColor: palette.green,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: s(1.5),
    borderColor: palette.white,
  },
  photoTick: {
    position: 'absolute',
    right: s(-2),
    top: s(-2),
    width: s(18),
    height: s(18),
    borderRadius: radius.full,
    backgroundColor: palette.green,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: s(2),
    borderColor: palette.white,
  },
  slotFile: {
    ...font(8, '600', { color: palette.goldText }),
    opacity: 0.85,
    maxWidth: '100%',
    marginTop: s(4),
  },
  uploadError: {
    ...font(9, '600', { color: palette.red }),
    marginTop: s(6),
  },

  pressed: { opacity: 0.8 },
});
