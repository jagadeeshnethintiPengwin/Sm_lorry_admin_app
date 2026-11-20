/**
 * Settings → Operations, as the web panel's Operations and Alerts sections:
 *
 *   - the idle-halt box emptied: an empty box reads as `0`, which is not the
 *     stored value — it must not light up Save, claim "0 min", or stop Minus
 *     from stepping down from what is stored;
 *   - the panel's other fields are there, opened on what is stored (else the
 *     panel's defaults), and a save sends only what changed;
 *   - the document warning is held to the panel's 1–180 days, in its words;
 *   - the alert switches are saved as the whole list, and only when one moved.
 */
const mockAll = jest.fn();
const mockSaveOperations = jest.fn();
const mockSaveAlerts = jest.fn();

jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ goBack: jest.fn(), navigate: jest.fn() }),
  useFocusEffect: () => undefined,
}));
jest.mock('react-native-responsive-screen', () => ({
  widthPercentageToDP: (value: string) => parseFloat(value),
  heightPercentageToDP: (value: string) => parseFloat(value),
}));
jest.mock('@services/settings.service', () => ({
  settingsService: {
    all: (...a: unknown[]) => mockAll(...a),
    saveOperations: (...a: unknown[]) => mockSaveOperations(...a),
    saveAlerts: (...a: unknown[]) => mockSaveAlerts(...a),
  },
}));
jest.mock('@services/fleet.service', () => ({
  vehicleService: {
    types: () => Promise.resolve([{ id: 't1', name: '14 Feet Truck' }, { id: 't2', name: 'Trailer' }]),
  },
}));
jest.mock('@components/inputs/TimeField', () => {
  const RN = require('react-native');
  const ReactLib = require('react');
  return {
    TimeField: ({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) =>
      ReactLib.createElement(RN.TextInput, { accessibilityLabel: label, value, onChangeText: onChange }),
  };
});
jest.mock('@components/index', () => {
  const RN = require('react-native');
  const ReactLib = require('react');
  const h = ReactLib.createElement;
  const Pass = ({ children }: { children?: unknown }) =>
    h(RN.View, null, children);
  return {
    Screen: Pass,
    Content: Pass,
    Footer: Pass,
    Card: Pass,
    AppHeader: ({ title }: { title: string }) => h(RN.Text, null, title),
    Icon: () => null,
    Callout: () => null,
    ListState: () => null,
    Toast: ({ message }: { message: string | null }) =>
      message ? h(RN.Text, null, `TOAST ${message}`) : null,
    Toggle: (props: { value: boolean; onValueChange: (v: boolean) => void; accessibilityLabel: string }) =>
      h(RN.Switch, {
        value: props.value,
        onValueChange: props.onValueChange,
        accessibilityLabel: props.accessibilityLabel,
      }),
    Select: (props: {
      label: string;
      value: string;
      options: Array<{ label: string; value: string }>;
      onChange: (v: string) => void;
    }) =>
      h(
        RN.View,
        { accessibilityLabel: props.label, onChange: props.onChange },
        h(RN.Text, null, `SELECT ${props.label}: ${props.value}`),
        ...props.options.map(o => h(RN.Text, { key: o.value }, `OPTION ${o.label}`)),
      ),
    Button: (props: {
      label: string;
      disabled?: boolean;
      onPress: () => void;
    }) =>
      h(
        RN.Pressable,
        {
          onPress: props.onPress,
          disabled: props.disabled,
          accessibilityLabel: props.label,
        },
        h(RN.Text, null, props.label),
      ),
  };
});

import React from 'react';
import { Switch, Text, TextInput } from 'react-native';
import TestRenderer, { act } from 'react-test-renderer';

import { OperationsSettingsScreen } from '../src/screens/OperationsSettingsScreen';
import { DEFAULT_ALERTS } from '../src/utils/operationsSettings';

beforeEach(() => {
  mockAll.mockReset();
  mockAll.mockResolvedValue({ operations: { haltMinutes: 30 } });
  mockSaveOperations.mockReset();
  mockSaveOperations.mockResolvedValue(undefined);
  mockSaveAlerts.mockReset();
  mockSaveAlerts.mockResolvedValue(undefined);
});

async function render() {
  let root!: TestRenderer.ReactTestRenderer;
  await act(async () => {
    root = TestRenderer.create(<OperationsSettingsScreen />);
  });
  await act(async () => {});
  return root;
}

const input = (root: TestRenderer.ReactTestRenderer, label: string) =>
  root.root.find(node => node.type === TextInput && node.props.accessibilityLabel === label);
const box = (root: TestRenderer.ReactTestRenderer) => input(root, 'Idle halt alert, in minutes');
const toggle = (root: TestRenderer.ReactTestRenderer, label: string) =>
  root.root.find(node => node.type === Switch && node.props.accessibilityLabel === label);
/* The outermost node carrying the label and a press — Pressable is memoised,
   so its instance does not compare equal to the import. */
const pressable = (root: TestRenderer.ReactTestRenderer, label: string) =>
  root.root.findAll(
    node =>
      node.props.accessibilityLabel === label &&
      typeof node.props.onPress === 'function',
  )[0];
const texts = (root: TestRenderer.ReactTestRenderer) =>
  root.root.findAllByType(Text).map(node => [node.props.children].flat().join(''));
const press = async (root: TestRenderer.ReactTestRenderer, label: string) => {
  await act(async () => {
    pressable(root, label).props.onPress();
  });
};

it('keeps Save off and the line honest while the box is empty', async () => {
  const root = await render();
  expect(box(root).props.value).toBe('30');
  expect(pressable(root, 'Save').props.disabled).toBe(true);

  await act(async () => {
    box(root).props.onChangeText('');
  });
  expect(pressable(root, 'Save').props.disabled).toBe(true);
  expect(texts(root)).toContain('5–240 min, in steps of 5');
  expect(texts(root).some(line => line.includes('0 min ·'))).toBe(false);

  await act(async () => {
    box(root).props.onChangeText('45');
  });
  expect(pressable(root, 'Save').props.disabled).toBe(false);
});

it('steps down from the stored value when the box is empty', async () => {
  const root = await render();
  await act(async () => {
    box(root).props.onChangeText('');
  });
  const minus = pressable(root, 'Decrease by 5 minutes');
  expect(minus.props.disabled).toBe(false);
  await act(async () => {
    minus.props.onPress();
  });
  expect(box(root).props.value).toBe('25');
});

it('opens the web panel’s other fields on its defaults when nothing else is stored', async () => {
  const root = await render();
  expect(input(root, 'Workday Start').props.value).toBe('06:00');
  expect(input(root, 'Workday End').props.value).toBe('22:00');
  expect(input(root, 'Auto-assign radius, in kilometres').props.value).toBe('25');
  expect(input(root, 'Document warning, in days').props.value).toBe('30');
  expect(toggle(root, 'Auto-assign nearest driver').props.value).toBe(true);
  expect(toggle(root, 'Require E-way bill').props.value).toBe(true);
  expect(toggle(root, 'Require POD photos').props.value).toBe(true);
  // The stored default vehicle stays offered beside the catalogue.
  const text = texts(root);
  expect(text).toContain('SELECT Default Vehicle Type: 14 Ft Truck');
  expect(text).toContain('OPTION 14 Ft Truck');
  expect(text).toContain('OPTION Trailer');
});

it('reads what is stored, and saves only the fields that changed', async () => {
  mockAll.mockResolvedValue({
    operations: {
      haltMinutes: '45',
      docWarningDays: '15',
      workdayStart: '07:00',
      requireEwayBill: false,
      defaultVehicle: 'Trailer',
    },
  });
  const root = await render();
  expect(box(root).props.value).toBe('45');
  expect(input(root, 'Document warning, in days').props.value).toBe('15');
  expect(toggle(root, 'Require E-way bill').props.value).toBe(false);

  await act(async () => {
    input(root, 'Document warning, in days').props.onChangeText('20');
    toggle(root, 'Require POD photos').props.onValueChange(false);
  });
  await press(root, 'Save');
  expect(mockSaveOperations).toHaveBeenCalledWith({
    docWarningDays: '20',
    requirePodPhotos: false,
  });
  expect(mockSaveAlerts).not.toHaveBeenCalled();
  expect(texts(root)).toContain('TOAST Operations settings saved.');
});

it('sends the halt minutes as a number, and says what they now mean', async () => {
  const root = await render();
  await act(async () => {
    box(root).props.onChangeText('45');
  });
  await press(root, 'Save');
  expect(mockSaveOperations).toHaveBeenCalledWith({ haltMinutes: 45 });
  expect(texts(root)).toContain('TOAST Saved — a lorry still for 45 min raises an alert.');
});

it('refuses a document warning outside 1–180 days in the web panel’s words', async () => {
  const root = await render();
  await act(async () => {
    input(root, 'Document warning, in days').props.onChangeText('365');
  });
  await press(root, 'Save');
  expect(mockSaveOperations).not.toHaveBeenCalled();
  expect(texts(root)).toContain('Document warning must be between 1 and 180 days.');
});

it('turns the radius box off with auto-assign, and does not hold the save on it', async () => {
  const root = await render();
  await act(async () => {
    toggle(root, 'Auto-assign nearest driver').props.onValueChange(false);
  });
  expect(input(root, 'Auto-assign radius, in kilometres').props.editable).toBe(false);
  await press(root, 'Save');
  expect(mockSaveOperations).toHaveBeenCalledWith({ autoAssign: false });
});

it('saves the alert channels as the whole list when a switch moves', async () => {
  const root = await render();
  expect(toggle(root, 'GPS signal lost — SMS').props.value).toBe(true);
  await act(async () => {
    toggle(root, 'New booking received — SMS').props.onValueChange(true);
  });
  expect(pressable(root, 'Save').props.disabled).toBe(false);
  await press(root, 'Save');
  expect(mockSaveOperations).not.toHaveBeenCalled();
  expect(mockSaveAlerts).toHaveBeenCalledTimes(1);
  const sent = mockSaveAlerts.mock.calls[0][0];
  expect(sent).toHaveLength(DEFAULT_ALERTS.length);
  expect(sent[0]).toEqual({ ...DEFAULT_ALERTS[0], sms: true });
  expect(sent.slice(1)).toEqual(DEFAULT_ALERTS.slice(1));
});

it('a refusal from the server stays on the screen', async () => {
  mockSaveOperations.mockRejectedValue(new Error('Only the owner may change this'));
  const root = await render();
  await act(async () => {
    input(root, 'Workday End').props.onChangeText('21:00');
  });
  await press(root, 'Save');
  expect(texts(root)).toContain('Only the owner may change this');
});
