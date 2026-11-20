/**
 * The place search searches only what the operator typed, as the web panel's
 * field does: typing asks for suggestions after a pause; a value the form
 * writes itself (a booking opening prefilled, a recent-place chip, the town a
 * pick fills in) never does; and picking a suggestion does not search again.
 */
const mockSearch = jest.fn();
const mockDetails = jest.fn();
jest.mock('@services/places.service', () => ({
  placesService: {
    search: (...a: unknown[]) => mockSearch(...a),
    details: (...a: unknown[]) => mockDetails(...a),
  },
}));
jest.mock('@components/common/Icon', () => ({ Icon: () => null }));
jest.mock('react-native-responsive-screen', () => ({
  widthPercentageToDP: (value: string) => parseFloat(value),
  heightPercentageToDP: (value: string) => parseFloat(value),
}));
// The text box itself, as a plain input with the same contract.
jest.mock('../src/components/inputs/Input', () => {
  const ReactLib = require('react');
  const RN = require('react-native');
  return {
    Input: ({ value, onChangeText }: { value: string; onChangeText: (v: string) => void }) =>
      ReactLib.createElement(RN.TextInput, { testID: 'place', value, onChangeText }),
  };
});

import React, { useState } from 'react';
import { Text } from 'react-native';
import TestRenderer, { act, type ReactTestInstance } from 'react-test-renderer';

import { PlaceInput } from '../src/components/inputs/PlaceInput';
import { ScrollRevealContext } from '../src/components/common/ScreenContainer';
import type { PlaceDetail } from '../src/services/places.service';

const SUGGESTIONS = [
  { id: 'p1', label: 'Guntur Bus Stand, Guntur', primary: 'Guntur Bus Stand', secondary: 'Guntur, AP' },
  { id: 'p2', label: 'Guntur Junction, Guntur', primary: 'Guntur Junction', secondary: 'Guntur, AP' },
];

const DETAIL: PlaceDetail = {
  address: 'Bus Stand Rd, Guntur, Andhra Pradesh, India',
  place: 'Guntur',
  latitude: 16.3067,
  longitude: 80.4365,
};

/**
 * A form around the field, as Edit Locations is: typing writes the box, a
 * pick writes the town back into it, and `setOutside` stands for a chip.
 */
let setOutside: (value: string) => void = () => undefined;
const onSelect = jest.fn();

const Host: React.FC<{ opening: string }> = ({ opening }) => {
  const [value, setValue] = useState(opening);
  setOutside = setValue;
  return (
    <PlaceInput
      value={value}
      onChangeText={setValue}
      onSelect={detail => {
        onSelect(detail);
        setValue(detail.place);
      }}
    />
  );
};

const textOf = (node: ReactTestInstance) => ([] as unknown[]).concat(node.props.children).join('');

const render = (opening = '') => {
  let renderer: TestRenderer.ReactTestRenderer | null = null;
  act(() => {
    renderer = TestRenderer.create(<Host opening={opening} />);
  });
  return (renderer as unknown as TestRenderer.ReactTestRenderer).root;
};

const box = (root: ReactTestInstance) => root.findByProps({ testID: 'place' });

/** The suggestion rows on screen, by their bold name. */
const rows = (root: ReactTestInstance) =>
  root.findAll(
    node =>
      typeof node.props.onPress === 'function' &&
      SUGGESTIONS.some(sug => node.props.accessibilityLabel === sug.label),
  );

const type = (root: ReactTestInstance, value: string) =>
  act(() => {
    box(root).props.onChangeText(value);
  });

/** Past the pause, and the answer in. */
const settle = async () => {
  await act(async () => {
    jest.advanceTimersByTime(300);
  });
  await act(async () => {});
};

beforeEach(() => {
  jest.useFakeTimers();
  mockSearch.mockReset().mockResolvedValue(SUGGESTIONS);
  mockDetails.mockReset().mockResolvedValue(DETAIL);
  onSelect.mockReset();
});

afterEach(() => {
  jest.useRealTimers();
});

it('searches what is typed, after a pause, and lists the answers', async () => {
  const root = render();
  type(root, 'Gun');
  expect(mockSearch).not.toHaveBeenCalled();
  await settle();
  expect(mockSearch).toHaveBeenCalledTimes(1);
  expect(mockSearch.mock.calls[0][0]).toBe('Gun');
  expect(rows(root)).toHaveLength(2);
});

it('does not search a place the form opened with', async () => {
  const root = render('Vijayawada');
  await settle();
  expect(mockSearch).not.toHaveBeenCalled();
  expect(rows(root)).toHaveLength(0);
});

it('does not search a value written from outside, and shuts a list left open', async () => {
  const root = render();
  type(root, 'Gun');
  await settle();
  expect(rows(root)).toHaveLength(2);
  // A recent-place chip writes the field.
  act(() => {
    setOutside('Medchal Yard');
  });
  await settle();
  expect(mockSearch).toHaveBeenCalledTimes(1);
  expect(rows(root)).toHaveLength(0);
  expect(box(root).props.value).toBe('Medchal Yard');
});

it('does not search again when a suggestion is picked and its town written back', async () => {
  const root = render();
  type(root, 'Gun');
  await settle();
  await act(async () => {
    rows(root)[0].props.onPress();
  });
  await settle();
  expect(mockDetails).toHaveBeenCalledWith('p1', expect.any(String));
  expect(onSelect).toHaveBeenCalledWith(DETAIL);
  // The name echoed, then the town — neither is a question.
  expect(box(root).props.value).toBe('Guntur');
  expect(mockSearch).toHaveBeenCalledTimes(1);
  expect(rows(root)).toHaveLength(0);
  expect(root.findAll(node => node.type === Text && textOf(node) === 'Searching…')).toHaveLength(0);

  // Typing again searches again.
  type(root, 'Guntur J');
  await settle();
  expect(mockSearch).toHaveBeenCalledTimes(2);
  expect(mockSearch.mock.calls[1][0]).toBe('Guntur J');
});

it('asks nothing for a single letter', async () => {
  const root = render();
  type(root, 'G');
  await settle();
  expect(mockSearch).not.toHaveBeenCalled();
});

/*
 * The list is drawn under the field, and Android scrolls a focused field only
 * until it clears the keyboard — so on New Trip the suggestions sat behind the
 * keyboard and the footer, unseen, and a place typed but never picked saved
 * with no coordinates. Opening a list asks the form's Content to bring the
 * field to the top of the view; a value written from outside never does.
 */
it('asks the form to scroll the field up when suggestions open', async () => {
  const reveal = jest.fn();
  let renderer: TestRenderer.ReactTestRenderer | null = null;
  act(() => {
    renderer = TestRenderer.create(
      <ScrollRevealContext.Provider value={reveal}>
        <Host opening="" />
      </ScrollRevealContext.Provider>,
    );
  });
  const root = (renderer as unknown as TestRenderer.ReactTestRenderer).root;
  act(() => {
    setOutside('Vijayawada');
  });
  await settle();
  expect(reveal).not.toHaveBeenCalled();

  type(root, 'Gun');
  await settle();
  expect(rows(root)).toHaveLength(2);
  expect(reveal).toHaveBeenCalledTimes(1);
});

it('still works with no form around it to scroll', async () => {
  const root = render();
  type(root, 'Gun');
  await settle();
  expect(rows(root)).toHaveLength(2);
});
