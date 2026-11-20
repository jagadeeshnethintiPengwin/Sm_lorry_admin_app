/**
 * Giving a driver a lorry offers every spare lorry in the fleet, not only
 * those on its first hundred rows — and a long list can be searched.
 */
const mockPage = jest.fn();
jest.mock('@services/fleet.service', () => ({
  vehicleService: { page: (...a: unknown[]) => mockPage(...a) },
}));

jest.mock('../src/components/modals/CenterModal', () => ({ CenterModal: () => null }));
jest.mock('@components/common/ListSearch', () => ({ ListSearchBar: () => null }));
jest.mock('@components/common/Loader', () => ({ Loader: () => null }));
jest.mock('@components/common/ListState', () => ({ ListState: () => null }));
jest.mock('@components/common/DocumentDates', () => ({ PaperList: () => null }));
jest.mock('@components/common/Gradient', () => ({ Gradient: () => null }));
jest.mock('@components/common/Icon', () => ({ Icon: () => null }));
jest.mock('@components/common/RadialGlow', () => ({ RadialGlow: () => null }));
jest.mock('@hooks/useApi', () => ({ useApi: () => ({}) }));
jest.mock('react-native-responsive-screen', () => ({
  widthPercentageToDP: (value: string) => parseFloat(value),
  heightPercentageToDP: (value: string) => parseFloat(value),
}));

import { readWholeFleet, vehicleMatches } from '../src/components/modals/AssignVehicleDialog';

const lorries = (from: number, n: number) =>
  Array.from({ length: n }, (_, i) => ({ id: `v${from + i}`, registration: `AP31TV${1000 + from + i}` }));

beforeEach(() => mockPage.mockReset());

it('reads past the first hundred lorries', async () => {
  mockPage.mockImplementation(({ page, limit }: { page: number; limit: number }) =>
    Promise.resolve({ items: lorries((page - 1) * limit, page === 1 ? 100 : 40), meta: { total: 140 } }),
  );
  const fleet = await readWholeFleet();
  expect(mockPage.mock.calls.map(c => c[0])).toEqual([
    { page: 1, limit: 100 },
    { page: 2, limit: 100 },
  ]);
  expect(fleet.items).toHaveLength(140);
  expect(fleet.items[139].id).toBe('v139');
});

it('stops on a short page from a server that sends no total', async () => {
  mockPage.mockResolvedValue({ items: lorries(0, 12), meta: {} });
  const fleet = await readWholeFleet();
  expect(mockPage).toHaveBeenCalledTimes(1);
  expect(fleet.items).toHaveLength(12);
});

it('matches a plate with or without its spaces, and a type, make or model', () => {
  const v = { id: 'v1', registration: 'AP31TV2207', type: '14 Feet Truck', make: 'Tata', model: '1109' };
  expect(vehicleMatches(v, 'ap 31 tv')).toBe(true);
  expect(vehicleMatches(v, '2207')).toBe(true);
  expect(vehicleMatches(v, 'feet')).toBe(true);
  expect(vehicleMatches(v, 'tata')).toBe(true);
  expect(vehicleMatches(v, 'trailer')).toBe(false);
  expect(vehicleMatches(v, '  ')).toBe(true);
});
