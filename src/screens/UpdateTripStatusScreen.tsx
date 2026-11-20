import React, { useCallback, useMemo, useRef, useState } from 'react';
import {
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import {
  useNavigation,
  usePreventRemove,
  useRoute,
} from '@react-navigation/native';
import type { RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';

import {
  AppHeader,
  Button,
  Callout,
  Card,
  Content,
  FORM_KEYBOARD_BEHAVIOR,
  Icon,
  ImageSourceSheet,
  Input,
  ListState,
  ProgressBar,
  Screen,
} from '@components/index';
import { ConfirmDialog } from '@components/modals/ConfirmDialog';
import type { ConfirmTone } from '@components/modals/ConfirmDialog';
import { palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { s } from '@theme/metrics';
import type { IconName } from '@components/common/Icon';
import type { RootStackParamList } from '@navigation/types';
import { tripService } from '@services/fleet.service';
import { uploadService } from '@services/upload.service';
import { useApi } from '@hooks/useApi';
import { useDocumentPicker, useImagePicker } from '@hooks/useImagePicker';
import type { PickedImage } from '@hooks/useImagePicker';
import { PickupDocuments } from './pickup/PickupDocuments';
import { HaltSettingsCard } from '@components/trips/HaltSettingsCard';
import { useFleetHaltMinutes } from '@components/inputs/HaltAlertsPicker';
import { deliveryRemarks } from '@utils/officeForms';
import { tripStatusLabel } from '@utils/tripPhase';
import { PhotoSourceSheet } from './pickup/PhotoSourceSheet';
import {
  PICKUP_DOC_TYPES,
  PICKUP_PHOTO_LIMIT,
  PICKUP_PHOTO_OPTIONS,
  UPLOAD_CONCURRENCY,
  admitNotice,
  admitPhotos,
  countOnFile,
  nameNewPhotos,
  runWithConcurrency,
  type PickupDocKind,
  type StagedKind,
  type StagedPhoto,
} from './pickup/helpers';

/**
 * Update Trip Status — the office's manual control over a trip's lifecycle.
 *
 * The driver app drives a trip through its states from the road, but the office
 * needs the same power for the trips a driver cannot: a run started before the
 * driver marked it, a delivery confirmed over the radio, a trip that must be
 * called off. It offers only the moves the trip's current state allows — a
 * scheduled trip can start, an in-transit one can be delivered, either can be
 * cancelled — and a settled trip is left alone. Every action posts to the same
 * endpoints the driver app uses, so the vehicle, driver and booking move the
 * one, consistent way. Recording a delivery here does not close the trip: that
 * waits for the customer's confirmation and the office's approval, on the trip
 * screen.
 *
 * Start Pickup also files the load's papers — e-way bill, way bill and invoice,
 * photographed page by page (see `./pickup`) — and confirms the pickup only
 * once every photo is on the trip.
 */
type Nav = NativeStackNavigationProp<RootStackParamList, 'UpdateTripStatus'>;
type Rt = RouteProp<RootStackParamList, 'UpdateTripStatus'>;

type Dialog = {
  tone: ConfirmTone;
  icon?: IconName;
  title: string;
  message?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  onConfirm: () => void;
};

/** Where a picker is attaching to: a pickup paper, the loading photos, or the POD. */
type PickTarget = PickupDocKind | 'photos' | 'pod' | null;

/** Filed this session — counted as on file until the trip is read again. */
type FiledDoc = { id: string; kind: string };

/**
 * The loaded weight as typed: `undefined` when left blank, `null` when it is
 * not a weight a lorry carries.
 */
function readTons(text: string): number | undefined | null {
  const clean = text.trim().replace(',', '.');
  if (!clean) {
    return undefined;
  }
  const tons = Number(clean);
  return Number.isFinite(tons) && tons > 0 && tons <= 100 ? tons : null;
}

const countPhotos = (n: number) => `${n} photo${n === 1 ? '' : 's'}`;

/**
 * The booking's declared weight as the field shows it — `"12.50"` or `12.5`
 * becomes `12.5`, `12.00` becomes `12`. Blank when the booking has none.
 */
function tonsText(value: unknown): string {
  if (value === null || value === undefined || value === '') {
    return '';
  }
  const tons = Number(value);
  return Number.isFinite(tons) && tons > 0 ? String(tons) : '';
}

const STATUS_META: Record<string, { label: string; color: string }> = {
  SCHEDULED: { label: 'Scheduled', color: palette.gold },
  IN_TRANSIT: { label: 'In Transit', color: palette.gold },
  DELIVERED: { label: 'Delivered', color: palette.navy },
  CANCELLED: { label: 'Cancelled', color: palette.red },
};

export const UpdateTripStatusScreen: React.FC = () => {
  const navigation = useNavigation<Nav>();
  const { tripId } = useRoute<Rt>().params;

  const trip = useApi(() => tripService.get(tripId), [tripId]);
  const fleetHaltMinutes = useFleetHaltMinutes();

  const [mode, setMode] = useState<'complete' | 'cancel' | 'pickup' | null>(
    null,
  );
  const [loadedWeight, setLoadedWeight] = useState('');
  /*
   * Every photo picked in Start Pickup — the three papers and the loading
   * photos — with how far its upload has got. One list, so a retry sends
   * exactly what has not reached the trip, whichever section it came from.
   */
  const [staged, setStaged] = useState<StagedPhoto[]>([]);
  const [filed, setFiled] = useState<FiledDoc[]>([]);
  const [pickNotice, setPickNotice] = useState<{
    kind: StagedKind;
    text: string;
  } | null>(null);
  const [ewayAsk, setEwayAsk] = useState(false);
  const [ewayWaived, setEwayWaived] = useState(false);
  const [pickupProgress, setPickupProgress] = useState<{
    label: string;
    ratio: number;
  } | null>(null);
  /** Filed by runs that had failures — for "the other 9 are filed". */
  const [lastFiled, setLastFiled] = useState(0);
  const photoSeq = useRef(0);
  /** The highest number each paper's names have used this session. */
  const namedUpTo = useRef<Record<StagedKind, number>>({
    EWAY: 0,
    WAYBILL: 0,
    INVOICE: 0,
    OTHER: 0,
  });
  const [pickTarget, setPickTarget] = useState<PickTarget>(null);
  const [progress, setProgress] = useState('');
  const { fromCamera, fromGallery } = useImagePicker();
  const { pickDocument } = useDocumentPicker();
  const [receiverName, setReceiverName] = useState('');
  const [receiverPhone, setReceiverPhone] = useState('');
  const [podFiles, setPodFiles] = useState<PickedImage[]>([]);
  const [remarks, setRemarks] = useState('');
  const [designation, setDesignation] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [dialog, setDialog] = useState<Dialog | null>(null);

  /*
   * Held on the screen while a save is running. The header's back arrow was
   * already a no-op then, but Android's back button and the iOS swipe still
   * left mid-upload — photos half filed on the trip, the pickup or the
   * delivery never confirmed, and nothing on screen to retry from.
   */
  usePreventRemove(busy, () => undefined);

  const data = (trip.data ?? null) as Record<string, any> | null;
  const reference: string = data?.reference ?? '';
  const status: string = data?.status ?? '';
  /*
   * Delivered on the road but not yet closed: the trip stays IN_TRANSIT until
   * the customer confirms and the office completes it from the trip screen.
   * The server refuses pickups, milestones and cancelling from here on, so
   * this screen treats it as settled rather than offering moves that fail.
   */
  const handedOver = status === 'IN_TRANSIT' && Boolean(data?.deliveredAt);
  const meta = handedOver
    ? { label: 'Delivered · awaiting completion', color: palette.green }
    : status === 'IN_TRANSIT'
      ? // Set at Start: a trip not yet loaded is heading to, or at, its pickup.
        { label: tripStatusLabel(data), color: palette.gold }
      : (STATUS_META[status] ?? { label: status, color: palette.slate500 });
  const live = (status === 'SCHEDULED' || status === 'IN_TRANSIT') && !handedOver;
  /*
   * The load is on board once the pickup milestone is on the timeline — the
   * driver app files it on Confirm Pickup, the office through Start pickup
   * here. Delivery is locked until then, exactly as on the web panel.
   */
  const events: Array<{ stage?: string }> = Array.isArray(data?.events)
    ? data.events
    : [];
  const pickupDone = events.some(e => e.stage === 'PICKUP_COMPLETED');
  // The office rarely weighs the load itself — start from what was booked.
  const declaredWeight = tonsText(data?.booking?.weightTons);

  /*
   * What is already on file, counted per paper — the booking's scans and the
   * trip's own, the same two lists Trip Details draws — plus whatever this
   * screen has filed since the trip was read. Matched by id, so a re-read
   * never counts one twice. These never count against the photo limit.
   */
  const bookingDocs = data?.booking?.documents;
  const tripDocs = data?.documents;
  const onFile = useMemo(() => {
    const server: Array<{ id?: unknown; kind?: unknown }> = [
      ...(Array.isArray(bookingDocs) ? bookingDocs : []),
      ...(Array.isArray(tripDocs) ? tripDocs : []),
    ];
    const known = new Set(server.map(d => String(d.id)));
    return countOnFile([...server, ...filed.filter(d => !known.has(d.id))]);
  }, [bookingDocs, tripDocs, filed]);

  // The limit covers the three papers; loading photos sit outside it.
  const room = PICKUP_PHOTO_LIMIT - staged.filter(p => p.kind !== 'OTHER').length;
  const loadingPhotos = staged.filter(p => p.kind === 'OTHER');
  const loadingFailed = loadingPhotos.filter(p => p.status === 'failed').length;
  const failedCount = staged.filter(p => p.status === 'failed').length;
  const hasEway = onFile.EWAY > 0 || staged.some(p => p.kind === 'EWAY');
  const showEwayAsk = ewayAsk && !hasEway && !busy;
  const sheetType = PICKUP_DOC_TYPES.find(t => t.kind === pickTarget) ?? null;

  const succeed = useCallback(
    (title: string, message: string) =>
      setDialog({
        tone: 'success',
        icon: 'check-circle-2',
        title,
        message,
        confirmLabel: 'Done',
        onConfirm: () => {
          setDialog(null);
          navigation.goBack();
        },
      }),
    [navigation],
  );

  const failWith = useCallback(
    (message: string) =>
      setDialog({
        tone: 'danger',
        icon: 'alert-circle',
        title: 'Could not update the trip',
        message,
        confirmLabel: 'Close',
        onConfirm: () => setDialog(null),
      }),
    [],
  );

  const run = useCallback(
    async (action: () => Promise<unknown>, title: string, message: string) => {
      setBusy(true);
      try {
        await action();
        succeed(title, message);
      } catch (error) {
        failWith(
          error instanceof Error ? error.message : 'That action failed',
        );
      } finally {
        setBusy(false);
      }
    },
    [succeed, failWith],
  );

  const askStart = useCallback(() => {
    setDialog({
      tone: 'gold',
      icon: 'arrow-right',
      title: `Start #${reference}?`,
      message:
        'The trip moves to In Transit and the lorry is marked on the road.',
      confirmLabel: 'Start trip',
      cancelLabel: 'Cancel',
      onConfirm: () =>
        run(
          () => tripService.start(tripId),
          'Trip started',
          `#${reference} is now in transit.`,
        ),
    });
  }, [reference, run, tripId]);

  /*
   * The booking already names who takes the load — pre-filled, so the office
   * confirms rather than retypes it. Typed from scratch, a real delivery was
   * recorded as received by "fsjg khjag".
   */
  const bookingReceiver: string = data?.booking?.receiverName ?? '';
  const openComplete = useCallback(() => {
    setReceiverName(bookingReceiver);
    setReceiverPhone(data?.booking?.receiverPhone ?? '');
    setRemarks('');
    setDesignation('');
    setPodFiles([]);
    setMode('complete');
  }, [bookingReceiver, data?.booking?.receiverPhone]);

  const confirmComplete = useCallback(() => {
    if (receiverName.trim().length < 2) {
      failWith('Enter the name of who received the load.');
      return;
    }
    const phone = receiverPhone.trim();
    if (phone && phone.replace(/\D/g, '').length < 10) {
      failWith("Enter the receiver's 10-digit mobile number, or leave it blank.");
      return;
    }
    const files = [...podFiles];
    run(
      async () => {
        /*
         * Proof of delivery first, then the delivery — never a delivered trip
         * with an empty POD gallery. Each file leaves the form once filed, so a retry
         * after a dropped connection never sends the same photo twice.
         */
        for (const [i, file] of files.entries()) {
          setProgress(`Uploading ${i + 1} of ${files.length}…`);
          // Named, so the proof of delivery stays off the public file domain
          // — an office upload with no kind is stored as public.
          const stored = await uploadService.upload(file, { kind: 'POD' });
          await tripService.attachDocument(tripId, {
            name: file.fileName || `POD-${reference}-${i + 1}.jpg`,
            kind: 'POD',
            fileUrl: stored.url,
            sizeBytes: stored.size,
          });
          setPodFiles(prev => prev.filter(f => f !== file));
        }
        setProgress('Marking delivered…');
        await tripService.complete(tripId, {
          receiverName: receiverName.trim(),
          receiverPhone: phone || undefined,
          remarks: deliveryRemarks(designation, remarks) || undefined,
        });
      },
      'Marked delivered',
      `#${reference} is delivered. It completes once the customer confirms and you approve it from the trip — the lorry and driver stay on it until then.`,
    ).finally(() => setProgress(''));
  }, [
    receiverName,
    receiverPhone,
    remarks,
    designation,
    podFiles,
    run,
    tripId,
    reference,
    failWith,
  ]);

  const openPickup = useCallback(() => {
    setLoadedWeight(declaredWeight);
    setStaged([]);
    setPickNotice(null);
    setEwayAsk(false);
    setEwayWaived(false);
    setLastFiled(0);
    setMode('pickup');
  }, [declaredWeight]);

  const openAdd = useCallback((kind: PickupDocKind) => {
    Keyboard.dismiss();
    setPickTarget(kind);
  }, []);

  const removePhoto = useCallback((id: string) => {
    setStaged(prev => prev.filter(p => p.id !== id));
    setPickNotice(null);
  }, []);

  const patchPhoto = useCallback(
    (id: string, change: Partial<StagedPhoto>) =>
      setStaged(prev => prev.map(p => (p.id === id ? { ...p, ...change } : p))),
    [],
  );

  /** Attaches what a picker returned to the slot it was opened for. */
  const attachPicked = useCallback(
    async (pickFn: () => Promise<PickedImage[]>) => {
      const target = pickTarget;
      setPickTarget(null);
      const picked = await pickFn();
      if (!picked.length || !target) {
        return;
      }
      if (target === 'pod') {
        setPodFiles(prev => [...prev, ...picked]);
        return;
      }
      /*
       * Pickup photos. The picker was asked for a 1600px, 0.8-quality copy;
       * one that still comes back over the server's 5 MB is left out here
       * rather than failing on submit, and the three papers share one limit.
       */
      const kind: StagedKind = target === 'photos' ? 'OTHER' : target;
      const result = admitPhotos(picked, kind === 'OTHER' ? Infinity : room);
      const fresh = result.admitted.map((file): StagedPhoto => {
        photoSeq.current += 1;
        return { id: `photo-${photoSeq.current}`, kind, file, status: 'ready' };
      });
      if (fresh.length) {
        setStaged(prev => [...prev, ...fresh]);
        if (kind === 'EWAY') {
          setEwayAsk(false);
        }
      }
      const text = admitNotice(result);
      setPickNotice(text ? { kind, text } : null);
    },
    [pickTarget, room],
  );

  /**
   * Files every staged photo on the trip, then confirms the pickup.
   *
   * Three uploads at a time; each photo is attached as soon as its bytes are
   * stored. The pickup is confirmed only once every one of them is on the
   * trip. When any fail, the step stays open: the ones that made it leave the
   * form, the failed stay marked, and Retry failed sends just those — a photo
   * whose bytes went up but whose attach failed is attached again without
   * being re-sent.
   */
  const submitPickup = useCallback(
    async (loadedTons?: number) => {
      const taken = { ...namedUpTo.current };
      (Object.keys(taken) as StagedKind[]).forEach(kind => {
        taken[kind] = Math.max(taken[kind], onFile[kind]);
      });
      const named = nameNewPhotos(
        staged.filter(p => p.status !== 'done'),
        taken,
        reference,
      );
      namedUpTo.current = named.taken;
      const queue = named.items;
      const names = new Map(queue.map(p => [p.id, p.name]));
      setStaged(prev =>
        prev.map(p =>
          names.has(p.id)
            ? { ...p, name: names.get(p.id), status: 'ready' as const }
            : p,
        ),
      );
      setPickNotice(null);
      setBusy(true);

      const total = queue.length;
      let finished = 0;
      let failed = 0;
      const filedNow: FiledDoc[] = [];
      const report = () =>
        setPickupProgress({
          label: `Uploading ${Math.min(finished + 1, total)} of ${total}…`,
          ratio: finished / total,
        });
      try {
        if (total) {
          report();
          await runWithConcurrency(queue, UPLOAD_CONCURRENCY, async photo => {
            patchPhoto(photo.id, { status: 'uploading' });
            try {
              let stored = photo.stored;
              if (!stored) {
                // Named (e-way bill, invoice…), so the paper stays private.
                const sent = await uploadService.upload(photo.file, {
                  kind: photo.kind,
                });
                stored = { url: sent.url, size: sent.size };
                patchPhoto(photo.id, { stored });
              }
              const doc = await tripService.attachDocument(tripId, {
                name: photo.name ?? photo.file.fileName,
                kind: photo.kind,
                fileUrl: stored.url,
                sizeBytes: stored.size,
              });
              filedNow.push({ id: String(doc?.id ?? photo.id), kind: photo.kind });
              patchPhoto(photo.id, { status: 'done' });
            } catch {
              failed += 1;
              patchPhoto(photo.id, { status: 'failed' });
            } finally {
              finished += 1;
              report();
            }
          });
          setFiled(prev => [...prev, ...filedNow]);
        }
        if (failed) {
          setLastFiled(prev => prev + filedNow.length);
          setStaged(prev => prev.filter(p => p.status !== 'done'));
          return;
        }
        setPickupProgress({ label: 'Confirming pickup…', ratio: 1 });
        await tripService.pickupComplete(tripId, loadedTons);
        succeed(
          'Pickup complete',
          `#${reference} is loaded — Mark as Delivered is now unlocked.`,
        );
      } catch (error) {
        // Every photo is on the trip; only the pickup itself failed, and
        // confirming again sends just that.
        setStaged(prev => prev.filter(p => p.status !== 'done'));
        failWith(error instanceof Error ? error.message : 'That action failed');
      } finally {
        setBusy(false);
        setPickupProgress(null);
      }
    },
    [staged, onFile, reference, patchPhoto, tripId, succeed, failWith],
  );

  const confirmPickup = useCallback(
    (startAnyway = false) => {
      const loadedTons = readTons(loadedWeight);
      if (loadedTons === null) {
        failWith('Enter the loaded weight in tons, e.g. 12.5 — or leave it blank.');
        return;
      }
      /*
       * The papers are optional, but a load on the road without an e-way bill
       * is worth one question — asked inline, once per pickup, so answering
       * it never means closing one dialog while opening the picker.
       */
      if (!hasEway && !ewayWaived && !startAnyway) {
        Keyboard.dismiss();
        setEwayAsk(true);
        return;
      }
      if (startAnyway) {
        setEwayWaived(true);
      }
      setEwayAsk(false);
      submitPickup(loadedTons);
    },
    [loadedWeight, hasEway, ewayWaived, submitPickup, failWith],
  );

  const confirmCancel = useCallback(() => {
    run(
      () => tripService.cancel(tripId, reason.trim() || 'Cancelled by the office'),
      'Trip cancelled',
      `#${reference} has been cancelled and the lorry freed.`,
    );
  }, [reason, run, tripId, reference]);

  return (
    <Screen backgroundColor={palette.white}>
      <AppHeader
        title="Trip Status"
        subtitle={reference ? `#${reference}` : 'Loading…'}
        showBack
        /* A no-op while saving — photos still uploading would be orphaned. */
        onBackPress={busy ? () => undefined : navigation.goBack}
      />

      {/*
        The pickup step runs long: it scrolls clear of the keyboard and of the
        gesture bar. iOS insets the scroll view for the keyboard by itself
        (`automaticallyAdjustKeyboardInsets`); Android does not resize an
        edge-to-edge window for it, so there an avoiding view lifts the page
        instead — enabled on Android only, so iOS is not lifted twice. See
        `FORM_KEYBOARD_BEHAVIOR`.
      */}
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={FORM_KEYBOARD_BEHAVIOR}
        enabled={Platform.OS === 'android'}
      >
      <Content
        safeBottom
        automaticallyAdjustKeyboardInsets
        keyboardDismissMode="on-drag"
      >
        {/* A failed re-read (after a halt-alert change) keeps the trip on
            screen rather than stacking an error above it. */}
        <ListState
          loading={trip.loading}
          error={data ? null : trip.error}
          empty={!trip.loading && !trip.error && !data}
          what="trip"
          emptyIcon="truck"
          emptyHint="This trip could not be found."
          onRetry={trip.refetch}
        />

        {data ? (
          <>
            <Card padding={14} style={styles.card}>
              <Text style={styles.kicker}>CURRENT STATUS</Text>
              <View style={styles.statusRow}>
                <View style={[styles.dot, { backgroundColor: meta.color }]} />
                <Text style={styles.statusText}>{meta.label}</Text>
              </View>
            </Card>

            {!live ? (
              <Card padding={14} style={styles.settled}>
                <Icon name="check-circle-2" size={18} color={palette.navy} />
                <Text style={styles.settledText}>
                  {handedOver
                    ? 'This trip is delivered. Complete it from the trip screen once the customer has confirmed — its status can no longer be changed here.'
                    : `This trip is ${meta.label.toLowerCase()} — its status is settled and cannot be changed.`}
                </Text>
              </Card>
            ) : mode === 'complete' ? (
              <Card padding={14} style={styles.card}>
                <Text style={styles.kicker}>MARK AS DELIVERED</Text>
                <Input
                  label="Received by"
                  placeholder="Name of who took the load"
                  value={receiverName}
                  onChangeText={setReceiverName}
                  autoCapitalize="words"
                />
                <Text style={styles.hint}>
                  {bookingReceiver &&
                  receiverName.trim() === bookingReceiver.trim()
                    ? 'The receiver on the booking — change it if someone else took the load.'
                    : 'Who actually signed for the load.'}
                </Text>
                <Input
                  label="Receiver mobile (optional)"
                  placeholder="e.g. 98765 43210"
                  value={receiverPhone}
                  onChangeText={setReceiverPhone}
                  keyboardType="phone-pad"
                />
                {/* Filed in front of the remarks ("Store Manager · …"), as the
                    web panel does — the API keeps no column of its own for it. */}
                <Input
                  label="Designation (optional)"
                  placeholder="e.g. Store Manager"
                  value={designation}
                  onChangeText={setDesignation}
                  autoCapitalize="words"
                />
                <Input
                  label="Remarks (optional)"
                  placeholder="Any note on the delivery"
                  value={remarks}
                  onChangeText={setRemarks}
                  multiline
                />

                <Text style={styles.subKicker}>PROOF OF DELIVERY</Text>
                <Pressable
                  style={[styles.slot, podFiles.length ? styles.slotDone : null]}
                  onPress={() => setPickTarget('pod')}
                  disabled={busy}
                  accessibilityRole="button"
                  accessibilityLabel="Add proof of delivery"
                >
                  <Icon
                    name={podFiles.length ? 'check-circle-2' : 'camera'}
                    size={16}
                    color={podFiles.length ? palette.green : palette.navy}
                  />
                  <View style={styles.slotText}>
                    <Text style={styles.slotLabel}>
                      {podFiles.length
                        ? `${podFiles.length} file${podFiles.length > 1 ? 's' : ''} ready`
                        : 'Signed challan, photos or POD scan'}
                    </Text>
                    <Text style={styles.slotMeta}>
                      Optional · photo or PDF · tap to add
                    </Text>
                  </View>
                  {podFiles.length ? (
                    <Pressable
                      hitSlop={10}
                      disabled={busy}
                      onPress={() => setPodFiles([])}
                      accessibilityRole="button"
                      accessibilityLabel="Remove proof of delivery"
                    >
                      <Icon name="x" size={16} color={palette.slate500} />
                    </Pressable>
                  ) : (
                    <Icon name="upload" size={16} color={palette.slate500} />
                  )}
                </Pressable>

                {/* No "approve now" any more: a trip completes only when the
                    customer has confirmed too, which cannot have happened to a
                    delivery only now being recorded. The trip screen's
                    completion checklist takes it from here. */}
                <Text style={styles.fieldHint}>
                  The trip stays open, with the lorry and driver on it, until
                  the customer confirms and you complete it.
                </Text>

                <Button
                  label={busy ? progress || 'Saving…' : 'Confirm Delivery'}
                  variant="gold"
                  icon="package-check"
                  loading={busy}
                  disabled={busy}
                  onPress={confirmComplete}
                  style={styles.action}
                />
                <Button
                  label="Back"
                  variant="ghost"
                  disabled={busy}
                  onPress={() => setMode(null)}
                />
              </Card>
            ) : mode === 'pickup' ? (
              <Card padding={14} style={styles.card}>
                <Text style={styles.kicker}>START PICKUP</Text>
                <Text style={styles.help}>
                  Record the pickup the way the driver app does. Everything here
                  is optional — confirming marks the load as picked up.
                </Text>
                <Input
                  label="Loaded weight (tons)"
                  placeholder="e.g. 12.5"
                  value={loadedWeight}
                  onChangeText={setLoadedWeight}
                  keyboardType="decimal-pad"
                />
                {/* Says where the figure came from, so a booked weight is
                    not mistaken for one somebody put on a weighbridge. */}
                {/* Compared as numbers, as the web panel does — "12.50"
                    is the booked 12.5 — and a changed figure still shows
                    what was booked. */}
                {!declaredWeight ? (
                  <Text style={styles.fieldHint}>
                    Not on the booking — leave blank if unknown.
                  </Text>
                ) : loadedWeight.trim() !== '' &&
                  readTons(loadedWeight) === Number(declaredWeight) ? (
                  <Text style={styles.fieldHint}>
                    Declared on the booking — change it if the actual load
                    differs.
                  </Text>
                ) : (
                  <Text style={styles.fieldHint}>
                    The booking declared {declaredWeight} t.
                  </Text>
                )}

                <PickupDocuments
                  staged={staged}
                  onFile={onFile}
                  notice={pickNotice}
                  busy={busy}
                  onAdd={openAdd}
                  onRemove={removePhoto}
                />

                <Text style={styles.subKicker}>LOADING PHOTOS</Text>
                <Pressable
                  style={[
                    styles.slot,
                    loadingFailed
                      ? styles.slotFailed
                      : loadingPhotos.length
                        ? styles.slotDone
                        : null,
                  ]}
                  onPress={() => {
                    Keyboard.dismiss();
                    setPickTarget('photos');
                  }}
                  disabled={busy}
                  accessibilityRole="button"
                  accessibilityLabel="Add loading photos"
                >
                  <Icon
                    name={
                      loadingFailed
                        ? 'alert-circle'
                        : loadingPhotos.length
                          ? 'check-circle-2'
                          : 'camera'
                    }
                    size={16}
                    color={
                      loadingFailed
                        ? palette.red
                        : loadingPhotos.length
                          ? palette.green
                          : palette.navy
                    }
                  />
                  <View style={styles.slotText}>
                    <Text style={styles.slotLabel}>
                      {loadingFailed
                        ? `${countPhotos(loadingFailed)} didn't upload`
                        : loadingPhotos.length
                          ? `${countPhotos(loadingPhotos.length)} ready`
                          : 'Photos of the loaded goods'}
                    </Text>
                    <Text style={styles.slotMeta}>Tap to add more</Text>
                  </View>
                  {loadingPhotos.length ? (
                    <Pressable
                      hitSlop={10}
                      disabled={busy}
                      onPress={() =>
                        setStaged(prev => prev.filter(p => p.kind !== 'OTHER'))
                      }
                      accessibilityRole="button"
                      accessibilityLabel="Remove loading photos"
                    >
                      <Icon name="x" size={16} color={palette.slate500} />
                    </Pressable>
                  ) : (
                    <Icon name="upload" size={16} color={palette.slate500} />
                  )}
                </Pressable>
                {pickNotice?.kind === 'OTHER' ? (
                  <Callout
                    icon="alert-circle"
                    iconSize={14}
                    text={pickNotice.text}
                    style={styles.pickupNote}
                  />
                ) : null}

                {failedCount && !busy ? (
                  <Callout
                    icon="alert-triangle"
                    iconSize={14}
                    iconColor={palette.red}
                    backgroundColor={palette.redTint}
                    borderColor={palette.redSoft}
                    textColor={palette.redDark}
                    title={`${countPhotos(failedCount)} didn't upload`}
                    text={`${
                      lastFiled
                        ? `The other ${countPhotos(lastFiled)} ${lastFiled === 1 ? 'is' : 'are'} filed on the trip. `
                        : ''
                    }Retry failed sends only the ones marked in red — or remove them to start the pickup without them.`}
                    style={styles.pickupNote}
                  />
                ) : null}

                {busy && pickupProgress ? (
                  <View style={styles.progress}>
                    <Text style={styles.progressText}>
                      {pickupProgress.label}
                    </Text>
                    <ProgressBar
                      progress={pickupProgress.ratio}
                      height={5}
                      trackColor={palette.gray200}
                      fillColor={palette.gold}
                      duration={250}
                      delay={0}
                    />
                  </View>
                ) : null}

                {showEwayAsk ? (
                  <View style={styles.ask}>
                    <View style={styles.askHead}>
                      <Icon name="alert-triangle" size={16} color={palette.gold} />
                      <Text style={styles.askTitle}>
                        No e-way bill attached — start the pickup anyway?
                      </Text>
                    </View>
                    <View style={styles.askActions}>
                      <Button
                        label="Add e-way bill"
                        variant="outline"
                        flex={1}
                        padding={10}
                        fontSize={12}
                        onPress={() => openAdd('EWAY')}
                        style={styles.askGap}
                      />
                      <Button
                        label="Start anyway"
                        variant="gold"
                        flex={1}
                        padding={10}
                        fontSize={12}
                        onPress={() => confirmPickup(true)}
                      />
                    </View>
                  </View>
                ) : (
                  <Button
                    label={failedCount ? 'Retry failed' : 'Confirm Pickup'}
                    variant="gold"
                    icon={failedCount ? 'upload-cloud' : 'package-check'}
                    loading={busy}
                    disabled={busy}
                    onPress={() => confirmPickup()}
                    style={styles.action}
                  />
                )}
                <Button
                  label="Back"
                  variant="ghost"
                  disabled={busy}
                  onPress={() => setMode(null)}
                />
              </Card>
            ) : mode === 'cancel' ? (
              <Card padding={14} style={styles.card}>
                <Text style={styles.kicker}>CANCEL TRIP</Text>
                <Input
                  label="Reason"
                  placeholder="e.g. Customer postponed the load"
                  value={reason}
                  onChangeText={setReason}
                  multiline
                />
                <Button
                  label={busy ? 'Cancelling…' : 'Confirm Cancellation'}
                  variant="red"
                  icon="alert-triangle"
                  loading={busy}
                  disabled={busy}
                  onPress={confirmCancel}
                  style={styles.action}
                />
                <Button
                  label="Back"
                  variant="ghost"
                  disabled={busy}
                  onPress={() => setMode(null)}
                />
              </Card>
            ) : (
              <Card padding={14} style={styles.card}>
                <Text style={styles.kicker}>CHANGE STATUS</Text>
                {status === 'SCHEDULED' ? (
                  /* "Ongoing" is the web's name for a loaded trip; Start
                     only sets In Transit — the web's label says so. */
                  <Button
                    label="Start trip · set In Transit"
                    variant="gold"
                    icon="arrow-right"
                    onPress={askStart}
                    style={styles.action}
                  />
                ) : null}
                {status === 'IN_TRANSIT' ? (
                  <>
                    {/*
                      * Both steps always show; only the one the trip is up to
                      * is live — the same as the web panel. Before pickup,
                      * Start pickup is live and delivery is locked; after it,
                      * Start pickup reads done and delivery unlocks.
                      */}
                    <Button
                      label={pickupDone ? 'Pickup Complete' : 'Start Pickup'}
                      variant={pickupDone ? 'outline' : 'gold'}
                      icon={pickupDone ? 'check-circle-2' : 'file-text'}
                      disabled={pickupDone}
                      onPress={openPickup}
                      style={styles.action}
                    />
                    <Button
                      label="Mark as Delivered"
                      variant="gold"
                      icon={pickupDone ? 'package-check' : 'lock'}
                      disabled={!pickupDone}
                      onPress={openComplete}
                      style={styles.action}
                    />
                    {!pickupDone ? (
                      <Text style={styles.lockNote}>
                        Delivery unlocks once the pickup is complete.
                      </Text>
                    ) : null}
                  </>
                ) : null}
                <Button
                  label="Cancel Trip"
                  variant="outline"
                  icon="alert-triangle"
                  color={palette.red}
                  borderColor={palette.redSoft}
                  onPress={() => setMode('cancel')}
                  style={styles.action}
                />
              </Card>
            )}

            {/* Idle-halt alerts, changeable while the trip is on the road —
                the web panel keeps the same switch in its status dialog. */}
            {live && mode === null ? (
              <HaltSettingsCard
                tripId={tripId}
                trip={data}
                fleetMinutes={fleetHaltMinutes}
                disabled={busy}
                onSaved={message => {
                  trip.refetch();
                  setDialog({
                    tone: 'success',
                    icon: 'check-circle-2',
                    title: 'Halt alerts updated',
                    message,
                    confirmLabel: 'Done',
                    onConfirm: () => setDialog(null),
                  });
                }}
                onError={failWith}
              />
            ) : null}
          </>
        ) : null}
      </Content>
      </KeyboardAvoidingView>

      <ImageSourceSheet
        visible={pickTarget === 'photos' || pickTarget === 'pod'}
        onClose={() => setPickTarget(null)}
        // Loading photos are sized to fit the upload limit, like the papers.
        onCamera={() =>
          attachPicked(
            pickTarget === 'photos'
              ? () => fromCamera(PICKUP_PHOTO_OPTIONS)
              : fromCamera,
          )
        }
        onGallery={() =>
          attachPicked(() =>
            fromGallery(
              10,
              pickTarget === 'photos' ? PICKUP_PHOTO_OPTIONS : undefined,
            ),
          )
        }
        // Proof of delivery can be a PDF; loading photos are photographs.
        onDocument={
          pickTarget === 'pod' ? () => attachPicked(pickDocument) : undefined
        }
        title={pickTarget === 'photos' ? 'Loading Photos' : 'Proof of Delivery'}
        subtitle={pickTarget === 'pod' ? 'JPG · PNG · PDF' : 'JPG · PNG'}
      />

      {/* The pickup papers: camera or a multi-select gallery pick, sized by
          the picker and capped at what the 20-photo limit leaves. */}
      <PhotoSourceSheet
        visible={sheetType !== null}
        label={sheetType?.label ?? ''}
        room={room}
        limit={PICKUP_PHOTO_LIMIT}
        onClose={() => setPickTarget(null)}
        onCamera={() => attachPicked(() => fromCamera(PICKUP_PHOTO_OPTIONS))}
        onGallery={() =>
          attachPicked(() =>
            fromGallery(Math.max(1, room), PICKUP_PHOTO_OPTIONS),
          )
        }
      />

      <ConfirmDialog
        visible={dialog !== null}
        tone={dialog?.tone}
        icon={dialog?.icon}
        title={dialog?.title ?? ''}
        message={dialog?.message}
        confirmLabel={dialog?.confirmLabel}
        cancelLabel={dialog?.cancelLabel}
        busy={busy}
        onConfirm={() => dialog?.onConfirm()}
        onCancel={() => (busy ? undefined : setDialog(null))}
      />
    </Screen>
  );
};

const styles = StyleSheet.create({
  flex: { flex: 1 },
  card: { marginBottom: s(10) },
  kicker: {
    ...font(9, '800', { color: palette.red, letterSpacing: 1 }),
    marginBottom: s(8),
  },
  statusRow: { flexDirection: 'row', alignItems: 'center' },
  dot: { width: s(9), height: s(9), borderRadius: s(5), marginRight: s(8) },
  statusText: font(14, '800', { color: palette.navy }),
  action: { marginTop: s(10) },
  hint: {
    ...font(10, '500', { color: palette.slate500 }),
    marginTop: s(-4),
    marginBottom: s(10),
  },
  help: {
    ...font(11, '500', { color: palette.slate500 }),
    marginBottom: s(10),
  },
  fieldHint: {
    ...font(10, '500', { color: palette.slate500, lineHeight: 1.4 }),
    marginTop: s(4),
  },
  subKicker: {
    ...font(9, '800', { color: palette.navy, letterSpacing: 1 }),
    marginTop: s(6),
    marginBottom: s(6),
  },
  slot: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: palette.border,
    borderRadius: s(10),
    paddingVertical: s(10),
    paddingHorizontal: s(12),
    marginBottom: s(8),
  },
  slotDone: {
    borderColor: palette.green,
    backgroundColor: palette.greenTint,
  },
  slotFailed: {
    borderColor: palette.redSoft,
    backgroundColor: palette.redTint,
  },
  pickupNote: { marginBottom: s(8) },
  progress: { marginTop: s(4) },
  progressText: {
    ...font(10, '700', { color: palette.navy }),
    marginBottom: s(6),
  },
  ask: {
    marginTop: s(6),
    padding: s(10),
    borderWidth: 1,
    borderColor: palette.goldSoft,
    borderRadius: s(10),
    backgroundColor: palette.goldTint,
  },
  askHead: { flexDirection: 'row', alignItems: 'center' },
  // Icon takes no style, so the spacing after it sits on the text.
  askTitle: {
    ...font(11, '800', { color: palette.goldText, lineHeight: 1.4 }),
    flex: 1,
    marginLeft: s(8),
  },
  askActions: { flexDirection: 'row', marginTop: s(10) },
  askGap: { marginRight: s(8) },
  // Margins, not `gap`: column gap misbehaves on the New Architecture here.
  slotText: { flex: 1, minWidth: 0, marginHorizontal: s(10) },
  slotLabel: font(12, '700', { color: palette.navy }),
  slotMeta: font(10, '500', { color: palette.slate500 }),
  lockNote: {
    ...font(10, '600', { color: palette.slate500 }),
    textAlign: 'center',
    marginTop: s(6),
  },
  settled: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: palette.navyTint,
  },
  // Icon takes no style, so the spacing after it sits on the text.
  settledText: {
    ...font(11, '600', { color: palette.navy }),
    flex: 1,
    marginLeft: s(10),
  },
});
