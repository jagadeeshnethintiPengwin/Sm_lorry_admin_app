/**
 * A vehicle request's papers open through the archive's signed-link opener,
 * not as their stored `/uploads/…` path — which is guarded, so the phone's
 * viewer (no token) was answered 401 on every paper.
 */
const mockGetRequest = jest.fn();
const mockView = jest.fn();

jest.mock('@services/fleet.service', () => ({
  vehicleRequestService: {
    get: (...a: unknown[]) => mockGetRequest(...a),
    setStatus: jest.fn(),
  },
}));
jest.mock('@hooks/useDocumentOpener', () => ({
  useDocumentOpener: () => ({
    openingId: null,
    viewer: null,
    view: (...a: unknown[]) => mockView(...a),
    share: jest.fn(),
    closeViewer: jest.fn(),
  }),
}));
jest.mock('@components/fleet/AnswerRequestSheet', () => ({ AnswerRequestSheet: () => null }));
jest.mock('react-native-responsive-screen', () => ({
  widthPercentageToDP: (value: string) => parseFloat(value),
  heightPercentageToDP: (value: string) => parseFloat(value),
}));
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ goBack: jest.fn(), navigate: jest.fn() }),
  useRoute: () => ({ params: { requestId: 'r1' } }),
}));
jest.mock('@hooks/useApi', () => {
  const ReactLib = require('react');
  return {
    useApi: (fetcher: () => Promise<unknown>, deps: unknown[]) => {
      const [state, setState] = ReactLib.useState({ data: null, loading: true, error: null });
      ReactLib.useEffect(() => {
        let live = true;
        fetcher().then(
          (data: unknown) => live && setState({ data, loading: false, error: null }),
          (e: Error) => live && setState({ data: null, loading: false, error: e.message }),
        );
        return () => {
          live = false;
        };
      }, deps);
      return { ...state, refreshing: false, refetch: jest.fn() };
    },
  };
});
jest.mock('@components/index', () => {
  const ReactLib = require('react');
  const RN = require('react-native');
  const Pass = ({ children }: { children?: unknown }) =>
    ReactLib.createElement(RN.View, null, children);
  const Nothing = () => null;
  return {
    AppHeader: Nothing,
    Button: Nothing,
    Card: Pass,
    ContactPersonRow: Nothing,
    Content: Pass,
    Footer: Pass,
    Icon: Nothing,
    ImageViewerModal: Nothing,
    ListState: Nothing,
    Screen: Pass,
    Toast: Nothing,
  };
});

import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';

import { VehicleRequestDetailsScreen } from '../src/screens/VehicleRequestDetailsScreen';

it('opens a paper by its id through the signed-link opener', async () => {
  mockGetRequest.mockResolvedValue({
    id: 'r1',
    status: 'CONFIRMED',
    vehicleType: 'Tata Ace',
    pickupPlace: 'Vizag',
    dropPlace: 'Hyderabad',
    createdAt: '2026-10-01T10:00:00Z',
    booking: { status: 'APPROVED' },
    documents: [
      { id: 'd1', name: 'Waybill', kind: 'WAYBILL', fileUrl: 'http://10.0.0.1:4000/uploads/wb.pdf' },
      { id: 'd2', name: 'Invoice', kind: 'INVOICE', fileUrl: null },
    ],
  });
  let root!: TestRenderer.ReactTestRenderer;
  await act(async () => {
    root = TestRenderer.create(<VehicleRequestDetailsScreen />);
  });
  await act(async () => {
    await Promise.resolve();
  });

  const waybill = root.root.find(node => node.props.accessibilityLabel === 'Open Waybill');
  await act(async () => {
    waybill.props.onPress();
  });
  expect(mockView).toHaveBeenCalledWith({
    id: 'd1',
    name: 'Waybill',
    fileUrl: 'http://10.0.0.1:4000/uploads/wb.pdf',
  });

  // A paper with nothing stored says so and cannot be pressed.
  const invoice = root.root.find(
    node => node.props.accessibilityLabel === 'Invoice — no file stored',
  );
  expect(invoice.props.disabled).toBe(true);
});
