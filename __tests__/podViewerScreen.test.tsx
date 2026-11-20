/**
 * The proof-of-delivery screen, opened from a notification with the trip's
 * REFERENCE: its photos are asked for by the trip's own id once the trip has
 * loaded — asking with the reference found nothing on a trip with photos.
 */
const mockGet = jest.fn();
const mockPodPhotos = jest.fn();

jest.mock('@services/fleet.service', () => ({
  tripService: { get: (...a: unknown[]) => mockGet(...a) },
  documentService: { podPhotos: (...a: unknown[]) => mockPodPhotos(...a) },
}));
jest.mock('@services/tripReport.service', () => ({ exportTripPod: jest.fn() }));
jest.mock('react-native-responsive-screen', () => ({
  widthPercentageToDP: (value: string) => parseFloat(value),
  heightPercentageToDP: (value: string) => parseFloat(value),
}));
jest.mock('@utils/mediaUrl', () => ({ resolveMediaUrl: (u: string) => u }));
jest.mock('react-native-linear-gradient', () => {
  const RN = require('react-native');
  return { __esModule: true, default: RN.View };
});
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ goBack: jest.fn(), navigate: jest.fn() }),
  useRoute: () => ({ params: { tripId: 'SMT181' } }),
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
      return { ...state, refetch: jest.fn() };
    },
  };
});
jest.mock('@components/index', () => {
  const ReactLib = require('react');
  const RN = require('react-native');
  const Pass = ({ children }: { children?: unknown }) =>
    ReactLib.createElement(RN.View, null, children);
  return {
    AppHeader: () => null,
    Button: () => null,
    Card: Pass,
    Content: Pass,
    Footer: Pass,
    Icon: () => null,
    ListState: () => null,
    PulseGlow: () => null,
    RadialGlow: () => null,
    RouteView: () => null,
    Screen: Pass,
    TwinkleDot: () => null,
  };
});

import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';

import { PodViewerScreen } from '../src/screens/PodViewerScreen';

const flush = () => act(async () => {
  await Promise.resolve();
  await Promise.resolve();
});

it('asks for the photos by the trip id, not the reference it was opened with', async () => {
  mockGet.mockResolvedValue({ id: 'cmuwmreui', reference: 'SMT181', deliveredAt: '2026-10-06T10:00:00Z' });
  mockPodPhotos.mockResolvedValue([{ id: 'p1', name: 'POD 1', url: 'https://x/p1.jpg' }]);
  let root!: TestRenderer.ReactTestRenderer;
  await act(async () => {
    root = TestRenderer.create(<PodViewerScreen />);
  });
  await flush();
  await flush();

  expect(mockGet).toHaveBeenCalledWith('SMT181');
  expect(mockPodPhotos).toHaveBeenCalledTimes(1);
  expect(mockPodPhotos).toHaveBeenCalledWith('cmuwmreui');
  const text = JSON.stringify(root.toJSON());
  expect(text).not.toContain('No delivery photos were uploaded');
});

it('asks for no photos, and claims none, while the trip is still being found', async () => {
  mockGet.mockReturnValue(new Promise(() => {}));
  mockPodPhotos.mockClear();
  let root!: TestRenderer.ReactTestRenderer;
  await act(async () => {
    root = TestRenderer.create(<PodViewerScreen />);
  });
  expect(JSON.stringify(root.toJSON())).not.toContain('No delivery photos were uploaded');
  expect(mockPodPhotos).not.toHaveBeenCalled();
});

it('says the photos could not be loaded, rather than that there are none', async () => {
  mockGet.mockResolvedValue({ id: 'cmuwmreui', reference: 'SMT181', deliveredAt: '2026-10-06T10:00:00Z' });
  mockPodPhotos.mockRejectedValue(new Error('Network Error'));
  let root!: TestRenderer.ReactTestRenderer;
  await act(async () => {
    root = TestRenderer.create(<PodViewerScreen />);
  });
  await flush();
  await flush();

  const text = JSON.stringify(root.toJSON());
  expect(text).toContain('Could not load the photos. Tap to try again.');
  expect(text).not.toContain('No delivery photos were uploaded');
});

it('draws a scanned PDF as a file tile, and every photo a third of the row', async () => {
  mockGet.mockResolvedValue({ id: 'cmuwmreui', reference: 'SMT181', deliveredAt: '2026-10-06T10:00:00Z' });
  mockPodPhotos.mockResolvedValue([
    { id: 'p1', name: 'POD 1', url: 'https://x/p1.jpg' },
    { id: 'p2', name: 'POD-SMT181-2.pdf', url: 'https://x/doc?sig=1' },
  ]);
  let root!: TestRenderer.ReactTestRenderer;
  await act(async () => {
    root = TestRenderer.create(<PodViewerScreen />);
  });
  await flush();
  await flush();

  const { Image, StyleSheet } = require('react-native');
  // The photo is an image; the PDF is not handed to <Image>, which draws nothing.
  expect(root.root.findAllByType(Image)).toHaveLength(1);
  expect(JSON.stringify(root.toJSON())).toContain('"PDF"');
  // Fixed thirds, so a long delivery wraps instead of squeezing onto one line.
  const thirds = root.root.findAll(
    node =>
      typeof node.type === 'string' &&
      StyleSheet.flatten(node.props.style)?.width === '33.333%',
  );
  expect(thirds).toHaveLength(2);
});

it('names an individual customer from their user record', async () => {
  mockGet.mockResolvedValue({
    id: 'cmuwmreui',
    reference: 'SMT181',
    deliveredAt: '2026-10-06T10:00:00Z',
    booking: { customer: { company: null, user: { name: 'Ravi Teja' } } },
  });
  mockPodPhotos.mockResolvedValue([]);
  let root!: TestRenderer.ReactTestRenderer;
  await act(async () => {
    root = TestRenderer.create(<PodViewerScreen />);
  });
  await flush();
  await flush();

  expect(JSON.stringify(root.toJSON())).toContain('Ravi Teja');
});
