/**
 * Edit locations, the sheet: Save stays off until an end moves; a typed but
 * unpinned change is refused with the reason; the pickup shows locked once
 * the load is aboard; Save sends only the moved end to the booking's
 * reference and hands the confirmation up; a refusal stays on the sheet; and
 * the customer's recent places offer one-tap, pinned fills.
 */
const mockUpdate = jest.fn();
const mockRecent = jest.fn();
jest.mock('@services/places.service', () => ({
  placesService: { recent: (...a: unknown[]) => mockRecent(...a) },
}));
jest.mock('@services/bookingEdits.service', () => ({
  bookingEditsService: { update: (...a: unknown[]) => mockUpdate(...a) },
}));
jest.mock('@components/modals/BottomSheet', () => ({
  BottomSheet: ({ visible, children }: { visible: boolean; children: unknown }) =>
    visible ? children : null,
}));
jest.mock('@components/common/Icon', () => ({ Icon: () => null }));
jest.mock('react-native-responsive-screen', () => ({
  widthPercentageToDP: (value: string) => parseFloat(value),
  heightPercentageToDP: (value: string) => parseFloat(value),
}));
jest.mock('@components/common/Callout', () => {
  const ReactLib = require('react');
  const RN = require('react-native');
  const h = ReactLib.createElement;
  return {
    Callout: ({ title, text }: { title?: string; text?: string }) =>
      h(RN.View, null, title ? h(RN.Text, null, title) : null, h(RN.Text, null, text)),
  };
});
/*
 * The place search as a text box: typing is `onChangeText`, and a picked
 * suggestion is the real field's two calls — the name echoed, then the
 * detail — made by the test through `onSelect`.
 */
jest.mock('@components/inputs/PlaceInput', () => {
  const ReactLib = require('react');
  const RN = require('react-native');
  const h = ReactLib.createElement;
  return {
    PlaceInput: ({
      accessibilityLabel,
      value,
      onChangeText,
      onSelect,
      error,
    }: {
      accessibilityLabel: string;
      value: string;
      onChangeText: (v: string) => void;
      onSelect: (d: unknown) => void;
      error?: string;
    }) =>
      h(
        RN.View,
        null,
        h(RN.TextInput, { accessibilityLabel, value, onChangeText, onSelect }),
        error ? h(RN.Text, null, error) : null,
      ),
  };
});
jest.mock('@components/buttons/Button', () => {
  const ReactLib = require('react');
  const RN = require('react-native');
  return {
    Button: ({
      label,
      onPress,
      disabled,
    }: {
      label: string;
      onPress?: () => void;
      disabled?: boolean;
    }) =>
      ReactLib.createElement(
        RN.Pressable,
        { onPress, disabled, accessibilityRole: 'button' },
        ReactLib.createElement(RN.Text, null, label),
      ),
  };
});
jest.mock('../src/components/trips/LocationsPreviewMap', () => {
  const ReactLib = require('react');
  const RN = require('react-native');
  return {
    LocationsPreviewMap: (props: Record<string, unknown>) =>
      ReactLib.createElement(RN.View, { testID: 'preview', ...props }),
  };
});

import React from 'react';
import { Text, TextInput } from 'react-native';
import TestRenderer, { act, type ReactTestInstance } from 'react-test-renderer';

import { EditTripLocationsSheet } from '../src/components/trips/EditTripLocationsSheet';

const BOOKING = {
  reference: 'SMB214',
  pickupPlace: 'Kompally',
  pickupAddress: 'Kompally, Hyderabad, Telangana',
  pickupLat: 17.5361,
  pickupLng: 78.4867,
  dropPlace: 'Vijayawada',
  dropAddress: 'Benz Circle, Vijayawada',
  dropLat: 16.5062,
  dropLng: 80.648,
};

const GUNTUR = {
  place: 'Guntur',
  address: 'Brodipet, Guntur, Andhra Pradesh, India',
  latitude: 16.3067,
  longitude: 80.4365,
};

const PIN_PROBLEM = 'Choose the place from the suggestions, so the exact spot is pinned.';

const textOf = (node: ReactTestInstance) =>
  ([] as unknown[]).concat(node.props.children).join('');

const button = (root: ReactTestInstance, label: string) =>
  root.findAll(
    node =>
      typeof node.props.onPress === 'function' &&
      node.findAll(child => child.type === Text && textOf(child) === label).length > 0,
  )[0];

const fields = (root: ReactTestInstance, label: string) =>
  root.findAll(node => node.type === TextInput && node.props.accessibilityLabel === label);

const says = (root: ReactTestInstance, words: string) =>
  root.findAll(node => node.type === Text && textOf(node) === words).length > 0;

const render = (over: Partial<React.ComponentProps<typeof EditTripLocationsSheet>> = {}) => {
  const onSaved = jest.fn();
  const onClose = jest.fn();
  let renderer: TestRenderer.ReactTestRenderer | null = null;
  act(() => {
    renderer = TestRenderer.create(
      <EditTripLocationsSheet
        booking={BOOKING}
        bookingKey="SMB214"
        tripReference="SMT166"
        customerId="cu_1"
        pickupLocked={false}
        driverName="Ramesh Kumar"
        onClose={onClose}
        onSaved={onSaved}
        {...over}
      />,
    );
  });
  const root = (renderer as unknown as TestRenderer.ReactTestRenderer).root;
  return { root, onSaved, onClose };
};

/** Typing into a place field. */
const type = (root: ReactTestInstance, label: string, value: string) =>
  act(() => {
    fields(root, label)[0].props.onChangeText(value);
  });

/** Picking a suggestion: the name is echoed into the field, then the detail lands. */
const pick = (root: ReactTestInstance, label: string, name: string, detail: object) =>
  act(() => {
    fields(root, label)[0].props.onChangeText(name);
    fields(root, label)[0].props.onSelect(detail);
  });

const press = async (root: ReactTestInstance, label: string) => {
  await act(async () => {
    button(root, label).props.onPress();
  });
};

const flush = () => act(async () => {});

beforeEach(() => {
  mockUpdate.mockReset().mockResolvedValue({});
  mockRecent.mockReset().mockResolvedValue([]);
});

it('opens on the trip as it stands, with Save off and the note on what saving does', () => {
  const { root } = render();
  expect(fields(root, 'Pickup place')[0].props.value).toBe('Kompally');
  expect(fields(root, 'Drop place')[0].props.value).toBe('Vijayawada');
  expect(button(root, 'Save locations').props.disabled).toBe(true);
  expect(
    says(
      root,
      'Saving re-plans the trip’s road and distance, records the change on its timeline, and tells the customer and Ramesh Kumar — the driver’s navigation takes the new spot. Off-route alerts start over against the new road.',
    ),
  ).toBe(true);
  // Both ends are pinned, so the map shows them from the start.
  const preview = root.findByProps({ testID: 'preview' });
  expect(preview.props.pickup).toEqual({ latitude: 17.5361, longitude: 78.4867 });
  expect(preview.props.drop).toEqual({ latitude: 16.5062, longitude: 80.648 });
});

it('locks the pickup once the load is aboard — only the drop can change', () => {
  const { root } = render({ pickupLocked: true });
  expect(fields(root, 'Pickup place')).toHaveLength(0);
  expect(fields(root, 'Drop place')).toHaveLength(1);
  expect(says(root, 'Load aboard — locked')).toBe(true);
  expect(says(root, 'Kompally')).toBe(true);
});

it('refuses a typed change that was not picked from the suggestions', async () => {
  const { root, onSaved } = render();
  type(root, 'Drop place', 'Guntur');
  // Something changed, so Save is on — and it says why it will not send.
  expect(button(root, 'Save locations').props.disabled).toBe(false);
  expect(says(root, 'Pick a suggestion to fill the address.')).toBe(true);
  expect(root.findAllByProps({ testID: 'preview' })).toHaveLength(0);
  await press(root, 'Save locations');
  expect(mockUpdate).not.toHaveBeenCalled();
  expect(onSaved).not.toHaveBeenCalled();
  expect(says(root, PIN_PROBLEM)).toBe(true);
  expect(button(root, 'Save locations').props.disabled).toBe(true);
});

it('puts the original back when its name is typed back', () => {
  const { root } = render();
  type(root, 'Drop place', 'Vijay');
  expect(button(root, 'Save locations').props.disabled).toBe(false);
  type(root, 'Drop place', 'Vijayawada');
  expect(button(root, 'Save locations').props.disabled).toBe(true);
  expect(says(root, 'Benz Circle, Vijayawada')).toBe(true);
});

it('sends only the moved drop to the booking, and hands up who was told', async () => {
  const { root, onSaved } = render();
  pick(root, 'Drop place', 'Guntur', GUNTUR);
  expect(says(root, 'Brodipet, Guntur, Andhra Pradesh, India')).toBe(true);
  expect(root.findByProps({ testID: 'preview' }).props.drop).toEqual({
    latitude: 16.3067,
    longitude: 80.4365,
  });
  await press(root, 'Save locations');
  expect(mockUpdate).toHaveBeenCalledTimes(1);
  expect(mockUpdate).toHaveBeenCalledWith('SMB214', {
    dropPlace: 'Guntur',
    dropAddress: 'Brodipet, Guntur, Andhra Pradesh, India',
    dropLat: 16.3067,
    dropLng: 80.4365,
  });
  expect(onSaved).toHaveBeenCalledWith(
    'Trip #SMT166: drop changed. The road and distance are re-planned, and the customer and Ramesh Kumar have been told.',
  );
});

it('sends only the pickup when only the pickup moved', async () => {
  const { root, onSaved } = render();
  pick(root, 'Pickup place', 'Medchal', {
    place: 'Medchal',
    address: '',
    latitude: 17.6299,
    longitude: 78.4815,
  });
  await press(root, 'Save locations');
  expect(mockUpdate).toHaveBeenCalledWith('SMB214', {
    pickupPlace: 'Medchal',
    pickupAddress: 'Medchal',
    pickupLat: 17.6299,
    pickupLng: 78.4815,
  });
  expect(onSaved.mock.calls[0][0]).toMatch(/^Trip #SMT166: pickup changed\./);
});

it('keeps the server’s refusal on the sheet and lets the office try again', async () => {
  mockUpdate.mockRejectedValueOnce(new Error('A delivered trip cannot change its drop.'));
  const { root, onSaved } = render();
  pick(root, 'Drop place', 'Guntur', GUNTUR);
  await press(root, 'Save locations');
  expect(onSaved).not.toHaveBeenCalled();
  expect(says(root, 'Not saved')).toBe(true);
  expect(says(root, 'A delivered trip cannot change its drop.')).toBe(true);
  expect(button(root, 'Save locations').props.disabled).toBe(false);
});

it('closes on Cancel', () => {
  const { root, onClose } = render();
  act(() => {
    button(root, 'Cancel').props.onPress();
  });
  expect(onClose).toHaveBeenCalled();
});

/* ------------------------------------------------- the customer's places */

const recentPlace = (
  place: string,
  lat: number,
  lng: number,
  kinds: Array<'pickup' | 'drop'>,
  uses = 1,
) => ({
  place,
  address: `${place}, Andhra Pradesh, India`,
  lat,
  lng,
  uses,
  lastUsedAt: '2026-09-30T08:00:00Z',
  kinds,
});

const RECENT = [
  recentPlace('Medchal Yard', 17.6299, 78.4815, ['pickup'], 9),
  // The drop as it stands — not offered back to itself.
  { ...recentPlace('Vijayawada', 16.5062, 80.648, ['drop'], 7), address: 'Benz Circle, Vijayawada' },
  recentPlace('Guntur', 16.3067, 80.4365, ['drop'], 4),
  recentPlace('Ongole', 15.5057, 80.0499, ['drop', 'pickup'], 2),
];

/** Every chip's label, in order — the pickup card's row, then the drop card's. */
const chipNames = (root: ReactTestInstance) =>
  root
    .findAll(
      node =>
        typeof node.props.onPress === 'function' &&
        String(node.props.accessibilityLabel ?? '').startsWith('Use '),
    )
    .map(node => String(node.props.accessibilityLabel));

it('asks for the customer’s recent places and offers them under each end', async () => {
  mockRecent.mockResolvedValue(RECENT);
  const { root } = render();
  await flush();
  expect(mockRecent).toHaveBeenCalledWith('cu_1');
  const labels = chipNames(root);
  // Pickup row: pickup places first; the drop's spot (Vijayawada) is not
  // offered — a trip cannot start where it ends.
  // Drop row: drop places first, the current drop (Vijayawada) left out.
  expect(labels).toEqual([
    'Use Medchal Yard, used 9\u00d7',
    'Use Ongole, used 2\u00d7',
    'Use Guntur, used 4\u00d7',
    'Use Guntur, used 4\u00d7',
    'Use Ongole, used 2\u00d7',
    'Use Medchal Yard, used 9\u00d7',
  ]);
  expect(root.findAll(node => node.type === Text && textOf(node) === 'RECENT PLACES')).toHaveLength(2);
});

it('fills the place, address and exact pin from a tapped chip — no suggestion needed', async () => {
  mockRecent.mockResolvedValue(RECENT);
  const { root, onSaved } = render();
  await flush();
  const dropChips = root.findAll(
    node =>
      typeof node.props.onPress === 'function' &&
      node.props.accessibilityLabel === 'Use Guntur, used 4\u00d7',
  );
  // Guntur is offered under both ends; the second is the drop card's.
  expect(dropChips).toHaveLength(2);
  act(() => {
    dropChips[1].props.onPress();
  });
  // The pickup is untouched.
  expect(fields(root, 'Pickup place')[0].props.value).toBe('Kompally');
  expect(fields(root, 'Drop place')[0].props.value).toBe('Guntur');
  expect(says(root, 'Guntur, Andhra Pradesh, India')).toBe(true);
  expect(root.findByProps({ testID: 'preview' }).props.drop).toEqual({
    latitude: 16.3067,
    longitude: 80.4365,
  });
  await press(root, 'Save locations');
  expect(says(root, PIN_PROBLEM)).toBe(false);
  expect(mockUpdate).toHaveBeenCalledWith('SMB214', {
    dropPlace: 'Guntur',
    dropAddress: 'Guntur, Andhra Pradesh, India',
    dropLat: 16.3067,
    dropLng: 80.4365,
  });
  expect(onSaved).toHaveBeenCalled();
});

it('leaves out where either end is, to four decimals', async () => {
  mockRecent.mockResolvedValue([
    // Eleven metres from the pickup as it stands.
    recentPlace('Kompally Yard', 17.53612, 78.48668, ['pickup'], 5),
    recentPlace('Guntur', 16.3067, 80.4365, ['drop'], 4),
  ]);
  const { root } = render();
  await flush();
  expect(chipNames(root)).toEqual(['Use Guntur, used 4\u00d7', 'Use Guntur, used 4\u00d7']);
});

it('puts the drop back as it was when its own first spot is chosen again', async () => {
  mockRecent.mockResolvedValue([
    { ...recentPlace('Vijayawada Depot', 16.5062, 80.648, ['drop'], 7), address: 'Depot road' },
    recentPlace('Guntur', 16.3067, 80.4365, ['drop'], 4),
  ]);
  const { root } = render();
  await flush();
  const chip = (label: string) =>
    root.findAll(
      node => typeof node.props.onPress === 'function' && node.props.accessibilityLabel === label,
    );
  // Moved to Guntur — the drop's first spot is now offered under it.
  act(() => {
    chip('Use Guntur, used 4\u00d7')[1].props.onPress();
  });
  expect(button(root, 'Save locations').props.disabled).toBe(false);
  // Offered under both ends now; the second is the drop card's.
  const depot = chip('Use Vijayawada Depot, used 7\u00d7');
  expect(depot).toHaveLength(2);
  act(() => {
    depot[1].props.onPress();
  });
  // The original, word for word — not the chip's name — and nothing to save.
  expect(fields(root, 'Drop place')[0].props.value).toBe('Vijayawada');
  expect(says(root, 'Benz Circle, Vijayawada')).toBe(true);
  expect(button(root, 'Save locations').props.disabled).toBe(true);
});

it('tells only the customer when no driver is named', () => {
  const { root } = render({ driverName: null });
  expect(
    says(
      root,
      'Saving re-plans the trip’s road and distance, records the change on its timeline, and tells the customer — the driver’s navigation takes the new spot. Off-route alerts start over against the new road.',
    ),
  ).toBe(true);
});

it('names the drop by the picked town, not the suggestion tapped', async () => {
  const { root, onSaved } = render();
  pick(root, 'Drop place', 'Guntur Bus Stand', GUNTUR);
  expect(fields(root, 'Drop place')[0].props.value).toBe('Guntur');
  await press(root, 'Save locations');
  expect(mockUpdate.mock.calls[0][1].dropPlace).toBe('Guntur');
  expect(onSaved).toHaveBeenCalled();
});

it('offers no chips under a locked pickup', async () => {
  mockRecent.mockResolvedValue(RECENT);
  const { root } = render({ pickupLocked: true });
  await flush();
  expect(root.findAll(node => node.type === Text && textOf(node) === 'RECENT PLACES')).toHaveLength(1);
  expect(chipNames(root)).toEqual([
    'Use Guntur, used 4\u00d7',
    'Use Ongole, used 2\u00d7',
    'Use Medchal Yard, used 9\u00d7',
  ]);
});

it('shows no row when there are no recent places, and the form still works', async () => {
  mockRecent.mockResolvedValue([]);
  const { root } = render();
  await flush();
  expect(says(root, 'RECENT PLACES')).toBe(false);
  pick(root, 'Drop place', 'Guntur', GUNTUR);
  expect(button(root, 'Save locations').props.disabled).toBe(false);
});

it('does not ask without a customer', async () => {
  const { root } = render({ customerId: null });
  await flush();
  expect(mockRecent).not.toHaveBeenCalled();
  expect(says(root, 'RECENT PLACES')).toBe(false);
});
