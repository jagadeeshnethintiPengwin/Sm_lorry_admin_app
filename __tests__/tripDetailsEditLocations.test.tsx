/**
 * Trip Details' "Edit locations": offered beside Reassign only while the trip
 * is scheduled or in transit and not yet handed over; it opens the sheet on
 * the booking's reference with the pickup locked once the load is aboard; and
 * a save closes the sheet, says who was told and reads the trip again.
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
jest.mock('@components/fleet/DriverAppStatus', () => ({ DriverAppCard: () => null }));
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

const sheets = (root: ReactTestInstance) => root.findAllByProps({ testID: 'locations-sheet' });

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

describe('the Edit locations button', () => {
  it('is beside Reassign while the trip is in transit', async () => {
    const root = await render(tripOf());
    expect(buttons(root, 'Reassign driver or vehicle')).toHaveLength(1);
    expect(buttons(root, 'Edit locations')).toHaveLength(1);
  });

  it('is there while the trip is scheduled', async () => {
    const root = await render(tripOf({ status: 'SCHEDULED' }));
    expect(buttons(root, 'Edit locations')).toHaveLength(1);
  });

  it('goes once the driver has handed the load over', async () => {
    const root = await render(tripOf({ deliveredAt: '2026-10-05T09:00:00Z' }));
    expect(buttons(root, 'Edit locations')).toHaveLength(0);
  });

  it('is not offered on a delivered or a cancelled trip', async () => {
    const delivered = await render(
      tripOf({ status: 'DELIVERED', deliveredAt: '2026-10-05T09:00:00Z' }),
    );
    expect(buttons(delivered, 'Edit locations')).toHaveLength(0);
    const cancelled = await render(tripOf({ status: 'CANCELLED' }));
    expect(buttons(cancelled, 'Edit locations')).toHaveLength(0);
  });
});

describe('the sheet', () => {
  it('opens on the booking’s reference, the pickup free before the load is aboard', async () => {
    const root = await render(tripOf());
    expect(sheets(root)).toHaveLength(0);
    act(() => {
      buttons(root, 'Edit locations')[0].props.onPress();
    });
    const [sheet] = sheets(root);
    expect(sheet.props.bookingKey).toBe('SMB214');
    expect(sheet.props.tripReference).toBe('SMT166');
    expect(sheet.props.driverName).toBe('Ramesh Kumar');
    // Whose recent places the sheet offers.
    expect(sheet.props.customerId).toBe('cu_1');
    expect(sheet.props.pickupLocked).toBe(false);
    expect((sheet.props.booking as { dropPlace: string }).dropPlace).toBe('Vijayawada');
  });

  it('locks the pickup once the timeline has the load aboard', async () => {
    const root = await render(
      tripOf({
        events: [
          { stage: 'ASSIGNED', createdAt: '2026-10-05T03:00:00Z' },
          { stage: 'PICKUP_COMPLETED', createdAt: '2026-10-05T04:00:00Z' },
        ],
      }),
    );
    act(() => {
      buttons(root, 'Edit locations')[0].props.onPress();
    });
    expect(sheets(root)[0].props.pickupLocked).toBe(true);
  });

  it('closes on a save, says who was told and reads the trip again', async () => {
    const root = await render(tripOf());
    act(() => {
      buttons(root, 'Edit locations')[0].props.onPress();
    });
    const tripReads = mockTripGet.mock.calls.length;
    const trackingReads = mockTracking.mock.calls.length;
    const message =
      'Trip #SMT166: drop changed. The road and distance are re-planned, and the customer and Ramesh Kumar have been told.';
    await act(async () => {
      (sheets(root)[0].props.onSaved as (m: string) => void)(message);
    });
    expect(sheets(root)).toHaveLength(0);
    expect(textOf(root.findByProps({ testID: 'toast' }))).toBe(message);
    expect(mockTripGet.mock.calls.length).toBe(tripReads + 1);
    expect(mockTracking.mock.calls.length).toBe(trackingReads + 1);
  });

  it('closes on Cancel without reading anything again', async () => {
    const root = await render(tripOf());
    act(() => {
      buttons(root, 'Edit locations')[0].props.onPress();
    });
    const tripReads = mockTripGet.mock.calls.length;
    act(() => {
      (sheets(root)[0].props.onClose as () => void)();
    });
    expect(sheets(root)).toHaveLength(0);
    expect(root.findAllByProps({ testID: 'toast' })).toHaveLength(0);
    expect(mockTripGet.mock.calls.length).toBe(tripReads);
  });
});
