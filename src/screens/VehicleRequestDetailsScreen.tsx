import React, { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';

import {
  vehicleRequestService,
  type AdminVehicleRequestDetail,
} from '@services/fleet.service';
import { useApi } from '@hooks/useApi';
import { useDocumentOpener } from '@hooks/useDocumentOpener';

import {
  AppHeader,
  Button,
  Card,
  ContactPersonRow,
  Content,
  Footer,
  Icon,
  ImageViewerModal,
  ListState,
  Screen,
  Toast,
} from '@components/index';
import { AnswerRequestSheet } from '@components/fleet/AnswerRequestSheet';
import { palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { radius } from '@theme/radius';
import { s } from '@theme/metrics';
import type { IconName } from '@components/common/Icon';
import type { RootStackParamList } from '@navigation/types';
import {
  canAnswer,
  requestCompanyOf,
  statusLabel,
  type RequestAnswer,
} from '@utils/vehicleRequests';

/**
 * One vehicle request, read in full — the same record the web panel shows.
 *
 * Grouped the way the decision is made rather than as a flat list of fields:
 * route, load, timing, people, paperwork. An operator reads this before
 * quoting, so it answers "what are they actually asking for" in one screen.
 *
 * Sender, receiver and documents come from the booking the request became,
 * because that is where they exist — a request is an enquiry, and the customer
 * has not been asked for consignee details or papers yet. On an unconfirmed one
 * the app says so rather than showing blanks, which read as data that failed to
 * load instead of data that does not exist.
 *
 * "Answer this request" at the foot is the web panel's dialog — quote,
 * confirm, close or cancel, with the note the customer reads. A closed or
 * cancelled request has had its answer and offers none.
 */

type Rt = RouteProp<RootStackParamList, 'VehicleRequestDetails'>;

function stamp(iso?: string | null): string {
  if (!iso) {
    return '—';
  }
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? '—'
    : d.toLocaleString('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
      });
}

const Line: React.FC<{ label: string; value?: unknown }> = ({ label, value }) => {
  const text =
    value === null || value === undefined || value === '' ? null : String(value);
  if (!text) {
    return null;
  }
  return (
    <View style={styles.line}>
      <Text style={styles.lineLabel}>{label}</Text>
      <Text style={styles.lineValue}>{text}</Text>
    </View>
  );
};

const Block: React.FC<{
  icon: IconName;
  title: string;
  children: React.ReactNode;
}> = ({ icon, title, children }) => (
  <Card style={styles.block}>
    <View style={styles.blockHead}>
      <Icon name={icon} size={13} color={palette.red} />
      <Text style={styles.blockTitle}>{title}</Text>
    </View>
    {children}
  </Card>
);

export const VehicleRequestDetailsScreen: React.FC = () => {
  const { params } = useRoute<Rt>();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { data, loading, error, refetch } = useApi<AdminVehicleRequestDetail>(
    () => vehicleRequestService.get(params.requestId),
    [params.requestId],
  );

  const booking = (data?.booking ?? null) as Record<string, unknown> | null;
  const papers = data?.documents ?? [];
  const company = requestCompanyOf(data);
  /*
   * The booking's papers open through a signed link, as the Documents archive
   * does. They were handed to the phone as their stored `/uploads/…` path,
   * which is guarded and which the system viewer sends no token to — every
   * paper opened onto a 401 — and a refusal from the OS was never caught.
   */
  const opener = useDocumentOpener();

  const [answering, setAnswering] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const submitAnswer = useCallback(
    async (body: { status: RequestAnswer; note?: string }) => {
      await vehicleRequestService.setStatus(params.requestId, body.status, body.note);
      setToast(`Marked ${statusLabel(body.status).toLowerCase()} — the customer is notified.`);
      refetch();
    },
    [params.requestId, refetch],
  );

  return (
    <Screen>
      <AppHeader title="Vehicle Request" subtitle={data?.status ?? ''} showBack />
      <Content>
        <ListState
          loading={loading}
          error={error}
          empty={false}
          what="this request"
          onRetry={refetch}
        />

        {data ? (
          <>
            <Card style={styles.block}>
              <Text style={styles.company}>
                {data.company ?? data.contactName ?? 'Customer'}
              </Text>
              <Text style={styles.raised}>Raised {stamp(data.createdAt)}</Text>
              {data.bookingReference && data.bookingId ? (
                <Pressable
                  onPress={() =>
                    navigation.navigate('BookingReview', { bookingId: String(data.bookingId) })
                  }
                  accessibilityRole="button"
                  accessibilityLabel={`Open booking ${data.bookingReference}`}
                  style={styles.booked}
                >
                  <Icon name="check-circle-2" size={12} color="#166534" />
                  <Text style={styles.bookedText}>
                    Booked as #{data.bookingReference} — open the booking
                  </Text>
                </Pressable>
              ) : null}
            </Card>

            {/*
              Filed on a company's behalf — the same panel the booking review's
              customer card shows: whose load it is, whose GSTIN the invoice
              carries, and the company's person handing the load over, with
              Call and WhatsApp.
            */}
            {company ? (
              <Card style={styles.block}>
                <View
                  style={styles.forCompany}
                  accessible
                  accessibilityLabel={[
                    'Booked for a company',
                    company.companyName || 'company name not given',
                    company.gstin ? `GSTIN ${company.gstin}` : 'GSTIN not given',
                    company.address,
                  ]
                    .filter(Boolean)
                    .join(', ')}
                >
                  <View style={styles.forCompanyIcon}>
                    <Icon name="building-2" size={15} color={palette.goldText} />
                  </View>
                  <View style={styles.forCompanyBody}>
                    <Text style={styles.forCompanyLabel}>BOOKED FOR A COMPANY</Text>
                    <Text
                      style={company.companyName ? styles.forCompanyName : styles.forCompanyMissing}
                    >
                      {company.companyName || 'Company name not given'}
                    </Text>
                    {/*
                      The web panel has a Copy button here; the phone has no
                      clipboard module, so the number itself is selectable —
                      hold it for the system's Copy. Only the GSTIN is in the
                      selectable text, so nothing else comes along with it.
                    */}
                    {company.gstin ? (
                      <View style={styles.forCompanyGstinRow}>
                        <Text style={styles.forCompanyGstin}>GSTIN </Text>
                        <Text selectable style={styles.forCompanyGstin}>
                          {company.gstin}
                        </Text>
                        <Text style={styles.forCompanyCopyHint}>· hold to copy</Text>
                      </View>
                    ) : (
                      <Text style={styles.forCompanyMissing}>GSTIN not given</Text>
                    )}
                    {/* Only when given — the web leaves the line out otherwise. */}
                    {company.address ? (
                      <View style={styles.forCompanyPlaceRow}>
                        <Icon name="map-pin" size={11} color={palette.goldText} />
                        <Text style={styles.forCompanyPlace}>{company.address}</Text>
                      </View>
                    ) : null}
                  </View>
                </View>
                <ContactPersonRow
                  label="SENDER — HANDS THE LOAD OVER"
                  icon="send"
                  name={company.senderName}
                  phone={company.senderPhone}
                  emptyText="No sender named on the request"
                />
              </Card>
            ) : null}

            <Block icon="map-pin" title="Route">
              <Line label="Pickup" value={data.pickupPlace} />
              <Line label="Pickup address" value={booking?.pickupAddress} />
              <Line label="Drop" value={data.dropPlace} />
              <Line label="Drop address" value={booking?.dropAddress} />
              {/*
                The booking's own `distanceKm` is never filled in (it read
                `0 km`); the road distance is measured on approval and kept on
                the trip. Said while pending, left out after.
              */}
              <Line
                label="Distance"
                value={booking?.status === 'PENDING' ? 'Measured when approved' : null}
              />
            </Block>

            <Block icon="package-search" title="Cargo">
              <Line label="Vehicle asked for" value={data.vehicleType} />
              <Line label="Material" value={data.material} />
              <Line
                label="Weight"
                value={data.weightTons != null ? `${data.weightTons} Ton` : null}
              />
              <Line label="Packaging" value={booking?.packageType} />
              <Line label="Units" value={booking?.units} />
            </Block>

            <Block icon="calendar-days" title="Schedule">
              <Line label="Needed" value={data.neededAt ? stamp(data.neededAt) : null} />
              <Line
                label="Pickup at"
                value={booking?.pickupAt ? stamp(String(booking.pickupAt)) : null}
              />
              <Line label="Time slot" value={booking?.timeSlot} />
              <Line
                label="Expected"
                value={booking?.expectedAt ? stamp(String(booking.expectedAt)) : null}
              />
            </Block>

            <Block icon="user" title="Sender and receiver">
              {booking ? (
                <>
                  <Line label="Sender" value={booking.senderName} />
                  <Line label="Sender phone" value={booking.senderPhone} />
                  <Line label="Receiver" value={booking.receiverName} />
                  <Line label="Receiver phone" value={booking.receiverPhone} />
                </>
              ) : (
                <Text style={styles.note}>
                  Collected when the request becomes a booking — the customer has
                  not been asked for consignee details yet.
                </Text>
              )}
              <View style={styles.divider} />
              <Line label="Customer" value={data.company ?? data.contactName} />
              <Line label="Contact" value={data.contactName} />
              <Line label="Mobile" value={data.customerMobile ?? data.mobile} />
              <Line label="Email" value={data.customerEmail} />
              <Line label="Address" value={data.customerAddress} />
            </Block>

            <Block icon="file-text" title="Documents">
              {papers.length === 0 ? (
                <Text style={styles.note}>
                  {booking
                    ? 'No papers on this booking yet.'
                    : 'Papers are attached once the request becomes a booking.'}
                </Text>
              ) : (
                papers.map((d, i) => {
                  const id = d.id ? String(d.id) : null;
                  const name = String(d.name ?? 'Document');
                  const openable = Boolean(d.fileUrl) && id !== null;
                  const opening = id !== null && opener.openingId === id;
                  return (
                    <Pressable
                      key={id ?? String(i)}
                      disabled={!openable || opener.openingId !== null}
                      onPress={() =>
                        id
                          ? opener.view({
                              id,
                              name,
                              fileUrl: d.fileUrl ? String(d.fileUrl) : null,
                            })
                          : undefined
                      }
                      accessibilityRole="button"
                      accessibilityLabel={openable ? `Open ${name}` : `${name} — no file stored`}
                      accessibilityState={{ disabled: !openable, busy: opening }}
                      style={({ pressed }) => [styles.paper, pressed && styles.pressed]}
                    >
                      <Text style={styles.paperName} numberOfLines={1}>
                        {name}
                      </Text>
                      <Text style={styles.paperKind}>{String(d.kind ?? '')}</Text>
                      {opening ? (
                        <ActivityIndicator size="small" color={palette.navy} />
                      ) : openable ? (
                        <Icon name="chevron-right" size={13} color={palette.navy} />
                      ) : null}
                    </Pressable>
                  );
                })
              )}
            </Block>

            {data.note ? (
              <Block icon="package-search" title="Note — the customer's, or the office's latest reply">
                <Text style={styles.noteBody}>{data.note}</Text>
              </Block>
            ) : null}
          </>
        ) : null}
      </Content>

      <Toast message={toast} onHide={() => setToast(null)} />

      {data && canAnswer(data.status) ? (
        <Footer>
          <Button
            label="Answer this request"
            variant="gold"
            icon="send"
            padding={12}
            fontSize={12}
            onPress={() => setAnswering(true)}
          />
        </Footer>
      ) : null}

      {answering && data ? (
        <AnswerRequestSheet
          status={data.status}
          bookingId={data.bookingId}
          note={data.note}
          subject={data.company ?? data.contactName ?? data.vehicleType}
          onClose={() => setAnswering(false)}
          onSubmit={submitAnswer}
        />
      ) : null}

      {/* A picture opens here; a PDF goes to the phone's own viewer. */}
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
  block: { marginBottom: s(10) },
  blockHead: { flexDirection: 'row', alignItems: 'center', marginBottom: s(6) },
  blockTitle: {
    marginLeft: s(5),
    ...font(9, '800', { color: palette.red, letterSpacing: 0.6 }),
  },
  company: font(15, '800', { color: palette.navy }),
  raised: font(10, '600', { color: palette.slate500 }),
  booked: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    marginTop: s(6),
    paddingVertical: s(5),
    paddingHorizontal: s(8),
    borderRadius: radius.md,
    backgroundColor: '#dcfce7',
  },
  bookedText: { flexShrink: 1, marginLeft: s(5), ...font(9, '800', { color: '#166534' }) },
  forCompany: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    padding: s(10),
    marginBottom: s(8),
    backgroundColor: palette.goldTint,
    borderWidth: 1,
    borderColor: palette.gold,
    borderRadius: radius.md,
  },
  forCompanyIcon: {
    width: s(30),
    height: s(30),
    borderRadius: radius.md,
    backgroundColor: palette.goldSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  forCompanyBody: { flex: 1, minWidth: 0, marginLeft: s(9) },
  forCompanyLabel: font(8, '800', { color: palette.goldText, letterSpacing: 0.8 }),
  forCompanyName: {
    ...font(12, '800', { color: palette.navy, lineHeight: 1.3 }),
    marginTop: s(2),
  },
  forCompanyGstinRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    marginTop: s(2),
  },
  forCompanyGstin: font(9, '700', { color: palette.slate700, letterSpacing: 0.3 }),
  forCompanyCopyHint: {
    ...font(8, '600', { color: palette.slate400 }),
    marginLeft: s(4),
  },
  forCompanyMissing: {
    ...font(9, '600', { color: palette.slate400, lineHeight: 1.35 }),
    marginTop: s(2),
  },
  forCompanyPlaceRow: { flexDirection: 'row', alignItems: 'flex-start', marginTop: s(4) },
  forCompanyPlace: {
    flex: 1,
    minWidth: 0,
    marginLeft: s(4),
    ...font(9, '600', { color: palette.slate700, lineHeight: 1.4 }),
  },
  line: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    paddingVertical: s(2),
  },
  lineLabel: font(10, '600', { color: palette.slate500 }),
  lineValue: {
    flex: 1,
    marginLeft: s(10),
    textAlign: 'right',
    ...font(11, '700', { color: palette.navy }),
  },
  note: font(10, '600', { color: palette.slate500 }),
  noteBody: font(11, '600', { color: palette.navy }),
  divider: {
    height: 1,
    backgroundColor: palette.border,
    marginVertical: s(6),
  },
  paper: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: s(5),
    borderRadius: radius.sm,
  },
  paperName: { flex: 1, minWidth: 0, ...font(11, '700', { color: palette.navy }) },
  pressed: { opacity: 0.7 },
  paperKind: {
    marginHorizontal: s(6),
    ...font(9, '700', { color: palette.slate500 }),
  },
});
