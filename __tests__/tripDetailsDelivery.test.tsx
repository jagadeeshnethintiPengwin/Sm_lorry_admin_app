/**
 * Trip Details through the three-way close (driver delivers, customer
 * confirms, office approves) — as the web gates it:
 *
 *   - the proof of delivery is offered only once the load is handed over
 *     (`TripProfile.tsx:3024-3039`) — before that the server refuses it;
 *   - the driver-app card stays while completion awaits the office's
 *     approval (`TripProfile.tsx:3273-3276`), since the lorry and driver are
 *     still held on the trip — and goes once it is approved.
 */
const mockTripGet = jest.fn();
const mockTracking = jest.fn();
const mockNavigate = jest.fn();

jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ navigate: mockNavigate, goBack: jest.fn() }),
  useRoute: () => ({ params: { tripId: 't1' } }),
  // Not focused: no half-minute re-reads in a test.
  useIsFocused: () => false,
  useFocusEffect: () => undefined,
}));

/*
 * `useApi` without the focus wiring: read once on mount (and when the deps
 * change), and again on `refetch`.
 */
jest.mock('@hooks/useApi', () => {
  const ReactLib = require('react');
  return {
    useApi: (fn: () => unknown, deps: unknown[] = []) => {
      const [data, setData] = ReactLib.useState(null);
      const fnRef = ReactLib.useRef(fn);
      fnRef.current = fn;
      const refetch = ReactLib.useCallback(() => {
        Promise.resolve()
          .then(() => fnRef.current())
          .then(
            (value: unknown) => setData(value ?? null),
            () => undefined,
          );
      }, []);
      ReactLib.useEffect(() => refetch(), deps);
      return { data, loading: false, error: null, refetch };
    },
  };
});

/** A service whose every call answers nothing, but for the ones named. */
function mockService(named: Record<string, unknown> = {}) {
  return new Proxy(named, {
    get: (target, key: string) => (key in target ? target[key] : () => Promise.resolve(null)),
  });
}

jest.mock('@services/fleet.service', () => ({
  tripService: mockService({
    get: (...a: unknown[]) => mockTripGet(...a),
    tracking: (...a: unknown[]) => mockTracking(...a),
  }),
  documentService: mockService(),
  driverService: mockService(),
  vehicleService: mockService(),
}));
jest.mock('@services/tripReport.service', () => ({
  exportTripExcel: jest.fn(),
  exportTripInvoice: jest.fn(),
  exportTripPdf: jest.fn(),
  exportTripPod: jest.fn(),
}));
jest.mock('@services/directions.service', () => ({
  directionsService: { road: () => Promise.resolve(null) },
}));
jest.mock('@services/tripOps.service', () => ({ tripOpsService: mockService() }));
jest.mock('@utils/openExternalUrl', () => ({ openExternalUrl: jest.fn() }));
jest.mock('@hooks/useReportThread', () => ({
  useReportThread: () => ({ thread: null, loading: false, error: null, refetch: () => undefined }),
}));
jest.mock('@hooks/useTripRoute', () => ({
  useRouteSplit: () => ({ split: null, progress: null }),
}));
jest.mock('@components/inputs/HaltAlertsPicker', () => ({ useFleetHaltMinutes: () => 30 }));
jest.mock('@components/cards/TripDocuments', () => ({ TripDocumentsSection: () => null }));
jest.mock('@components/trips/CompletionReviewSheet', () => ({ CompletionReviewSheet: () => null }));
jest.mock('@components/trips/TripAlerts', () => ({
  CancelledBanner: () => null,
  EmergencyBanner: () => null,
  ReplacementBanner: () => null,
}));
jest.mock('@components/trips/TripWatch', () => ({
  HaltWatchRow: () => null,
  RouteWatchCard: () => null,
}));
jest.mock('@components/trips/OfficeRequestsCard', () => ({ OfficeRequestsCard: () => null }));
jest.mock('@components/trips/TripFactsCard', () => ({ TripFactsCard: () => null }));
// The GPS signals panel has its own test (`gpsSignalsPanel.test.tsx`).
jest.mock('@components/fleet/GpsSignalsPanel', () => ({ TripGpsSignals: () => null }));
// So is the driver-app card (`driverAppStatus.test.tsx`); its status poll
// re-arms a timer every read, which kept Jest from exiting after this file.
jest.mock('@components/fleet/DriverAppStatus', () => {
  const ReactLib = require('react');
  const RN = require('react-native');
  return { DriverAppCard: () => ReactLib.createElement(RN.View, { testID: 'driver-app-card' }) };
});
jest.mock('@components/bookings/BookingChangeHistory', () => ({
  BookingChangeHistory: () => null,
}));
// The sheet is tested on its own; here, what the screen hands it and does with its answer.
jest.mock('@components/trips/EditTripLocationsSheet', () => {
  const ReactLib = require('react');
  const RN = require('react-native');
  return {
    EditTripLocationsSheet: (props: Record<string, unknown>) =>
      ReactLib.createElement(RN.View, { testID: 'locations-sheet', ...props }),
  };
});
jest.mock('react-native-linear-gradient', () => {
  const ReactLib = require('react');
  const RN = require('react-native');
  return {
    __esModule: true,
    default: ({ children }: { children?: unknown }) =>
      ReactLib.createElement(RN.View, null, children),
  };
});
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
  // The full-screen map's Modal measures its own safe area.
  SafeAreaProvider: ({ children }: { children?: unknown }) => children,
  initialWindowMetrics: null,
}));
jest.mock('react-native-responsive-screen', () => ({
  widthPercentageToDP: (value: string) => parseFloat(value),
  heightPercentageToDP: (value: string) => parseFloat(value),
}));
/*
 * The shared components as plain stand-ins: a labelled button, a toast that
 * says its message, containers that draw their children, and nothing for the
 * rest — so what is tested is the screen's own logic.
 */
jest.mock('@components/index', () => {
  const ReactLib = require('react');
  const RN = require('react-native');
  const h = ReactLib.createElement;
  const named: Record<string, unknown> = {
    __esModule: true,
    Button: ({ label, onPress }: { label: string; onPress?: () => void }) =>
      h(RN.Pressable, { onPress, accessibilityRole: 'button' }, h(RN.Text, null, label)),
    Toast: ({ message }: { message: string | null }) =>
      message ? h(RN.Text, { testID: 'toast' }, message) : null,
    Screen: ({ children }: { children?: unknown }) => h(RN.View, null, children),
    Content: ({ children }: { children?: unknown }) => h(RN.View, null, children),
    Card: ({ children }: { children?: unknown }) => h(RN.View, null, children),
    Footer: ({ children }: { children?: unknown }) => h(RN.View, null, children),
    TRACKING_LABEL: { DRIVER: 'Driver app', VEHICLE: 'GPS device', BOTH: 'Both' },
    TRACKING_SOURCES: [],
    asTrackingSource: (value: unknown) => value ?? 'BOTH',
    bookedForOf: () => null,
    canChangeTracking: () => false,
    prettyMobile: (value: string) => value,
    samePerson: () => null,
  };
  const nothing = () => null;
  return new Proxy(named, {
    get: (target, key: string) => (key in target ? target[key] : nothing),
  });
});

import React from 'react';
import { Text } from 'react-native';
import TestRenderer, { act, type ReactTestInstance } from 'react-test-renderer';

import { TripDetailsScreen } from '../src/screens/TripDetailsScreen';

const tripOf = (over: Record<string, unknown> = {}) => ({
  id: 't1',
  reference: 'SMT166',
  status: 'IN_TRANSIT',
  deliveredAt: null,
  bookingId: 'bk_1',
  booking: {
    id: 'bk_1',
    reference: 'SMB214',
    customerId: 'cu_1',
    pickupPlace: 'Kompally',
    pickupAddress: 'Kompally, Hyderabad',
    pickupLat: 17.5361,
    pickupLng: 78.4867,
    dropPlace: 'Vijayawada',
    dropAddress: 'Benz Circle, Vijayawada',
    dropLat: 16.5062,
    dropLng: 80.648,
  },
  driverId: 'd1',
  driver: { id: 'd1', user: { name: 'Ramesh Kumar', mobile: '9876543210' } },
  vehicleId: 'v1',
  vehicle: { id: 'v1', registration: 'TS09AB1234', type: '14 ft' },
  events: [{ stage: 'ASSIGNED', createdAt: '2026-10-05T03:00:00Z' }],
  ...over,
});

const textOf = (node: ReactTestInstance) =>
  ([] as unknown[]).concat(node.props.children).join('');

const buttons = (root: ReactTestInstance, label: string) =>
  root.findAll(
    node =>
      node.props.accessibilityRole === 'button' &&
      typeof node.props.onPress === 'function' &&
      node.findAll(child => child.type === Text && textOf(child) === label).length > 0,
  );


const render = async (trip: Record<string, unknown>) => {
  mockTripGet.mockResolvedValue(trip);
  let renderer: TestRenderer.ReactTestRenderer | null = null;
  await act(async () => {
    renderer = TestRenderer.create(<TripDetailsScreen />);
  });
  return (renderer as unknown as TestRenderer.ReactTestRenderer).root;
};

beforeEach(() => {
  mockTripGet.mockReset();
  mockTracking.mockReset().mockResolvedValue({});
  mockNavigate.mockReset();
});

// Host views only — the stand-in component is matched as its own element too.
const driverApp = (root: ReactTestInstance) =>
  root.findAll(n => typeof n.type === 'string' && n.props.testID === 'driver-app-card');

describe('Delivery Proof', () => {
  it('is not offered before the load is handed over', async () => {
    const root = await render(tripOf());
    expect(buttons(root, 'Delivery Proof')).toHaveLength(0);
    expect(buttons(root, 'Invoice')).toHaveLength(1);
  });

  it('is offered once the driver has delivered, awaiting the customer', async () => {
    const root = await render(tripOf({ deliveredAt: '2026-10-10T06:00:00Z' }));
    expect(buttons(root, 'Delivery Proof')).toHaveLength(1);
  });

  it('is offered on a completed trip', async () => {
    const root = await render(
      tripOf({
        status: 'DELIVERED',
        deliveredAt: '2026-10-10T06:00:00Z',
        completionApprovedAt: '2026-10-10T09:00:00Z',
      }),
    );
    expect(buttons(root, 'Delivery Proof')).toHaveLength(1);
  });
});

describe('the driver-app card', () => {
  it('shows while the trip is on the road', async () => {
    expect(driverApp(await render(tripOf()))).toHaveLength(1);
    expect(driverApp(await render(tripOf({ status: 'SCHEDULED' })))).toHaveLength(1);
  });

  it('stays while completion awaits the office, the lorry and driver still held', async () => {
    const root = await render(
      tripOf({
        deliveredAt: '2026-10-10T06:00:00Z',
        customerConfirmedAt: '2026-10-10T07:00:00Z',
      }),
    );
    expect(driverApp(root)).toHaveLength(1);
  });

  it('goes once the office has approved completion, or the trip was cancelled', async () => {
    expect(
      driverApp(
        await render(
          tripOf({
            status: 'DELIVERED',
            deliveredAt: '2026-10-10T06:00:00Z',
            completionApprovedAt: '2026-10-10T09:00:00Z',
          }),
        ),
      ),
    ).toHaveLength(0);
    expect(driverApp(await render(tripOf({ status: 'CANCELLED' })))).toHaveLength(0);
  });
});
