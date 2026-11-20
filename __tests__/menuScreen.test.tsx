/**
 * The Menu's Business Details row names the GSTIN on file.
 *
 * The number lives on the company, which only `GET /owner/profile` carries.
 * The row used to read `profile.gstin` — a field no profile has — so it always
 * fell back to the fixed "Company profile & GSTIN" label.
 */
const mockGetProfile = jest.fn();

jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ navigate: jest.fn(), getParent: () => undefined }),
  useFocusEffect: () => undefined,
}));
jest.mock('react-native-responsive-screen', () => ({
  widthPercentageToDP: (value: string) => parseFloat(value),
  heightPercentageToDP: (value: string) => parseFloat(value),
}));
jest.mock('@hooks/useTopInset', () => ({ useTopInset: () => 24 }));
jest.mock('@store/index', () => ({ useAppSelector: () => null }));
jest.mock('@services/auth.service', () => ({
  authService: { getProfile: (...a: unknown[]) => mockGetProfile(...a) },
}));
jest.mock('@services/report.service', () => ({
  reportService: { dashboard: () => Promise.resolve({}) },
}));
jest.mock('@components/common/Gradient', () => {
  const RN = require('react-native');
  const ReactLib = require('react');
  return {
    Gradient: ({ children }: { children?: unknown }) =>
      ReactLib.createElement(RN.View, null, children),
  };
});
jest.mock('@components/index', () => {
  const RN = require('react-native');
  const ReactLib = require('react');
  const Pass = ({ children }: { children?: unknown }) =>
    ReactLib.createElement(RN.View, null, children);
  return {
    Screen: Pass,
    Content: Pass,
    Icon: () => null,
    IconWell: () => null,
    RadialGlow: () => null,
    TwinkleDot: () => null,
  };
});

import React from 'react';
import { Text } from 'react-native';
import TestRenderer, { act } from 'react-test-renderer';

import { MenuScreen } from '../src/screens/MenuScreen';

async function render() {
  let root!: TestRenderer.ReactTestRenderer;
  await act(async () => {
    root = TestRenderer.create(<MenuScreen />);
  });
  await act(async () => {});
  return root;
}

const texts = (root: TestRenderer.ReactTestRenderer) =>
  root.root.findAllByType(Text).map(node => [node.props.children].flat().join(''));

beforeEach(() => mockGetProfile.mockReset());

it("shows the company's GSTIN from the server profile", async () => {
  mockGetProfile.mockResolvedValue({
    id: 'u1',
    name: 'SMT Admin',
    mobile: '+919876500001',
    role: 'OWNER',
    company: { name: 'Simhadri Transport', gstin: '36ABCDE1234F1Z5' },
  });
  const root = await render();
  expect(texts(root)).toContain('GSTIN 36ABCDE1234F1Z5');
});

it('falls back to the plain label when no GSTIN is on file', async () => {
  mockGetProfile.mockResolvedValue({
    id: 'u1',
    name: 'SMT Admin',
    mobile: '+919876500001',
    company: { name: 'Simhadri Transport', gstin: '  ' },
  });
  const root = await render();
  expect(texts(root)).toContain('Company profile & GSTIN');
  expect(texts(root).some(line => line.startsWith('GSTIN'))).toBe(false);
});
