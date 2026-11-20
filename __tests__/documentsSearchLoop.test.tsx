/**
 * Documents — while a search is typed the rest of the archive loads behind
 * it, but a failed page stops that. It used to re-fire the next page the
 * moment the last one failed, back to back for as long as the search stood.
 */
const mockLoadMore = jest.fn();
let mockError: string | null = null;

jest.mock('@hooks/usePagedList', () => ({
  usePagedList: () => ({
    items: [],
    meta: null,
    loading: false,
    loadingMore: false,
    refreshing: false,
    error: mockError,
    hasMore: true,
    loadMore: mockLoadMore,
    refetch: jest.fn(),
  }),
}));
jest.mock('@hooks/useDocumentOpener', () => ({
  useDocumentOpener: () => ({
    openingId: null,
    viewer: null,
    view: jest.fn(),
    share: jest.fn(),
    closeViewer: jest.fn(),
  }),
}));
jest.mock('@services/fleetRecords.service', () => ({
  archiveService: { page: jest.fn(), remove: jest.fn(), removeMany: jest.fn() },
}));
jest.mock('@components/fleet/FilterChips', () => ({ FilterChips: () => null }));
jest.mock('@components/fleet/LoadMoreFooter', () => ({ LoadMoreFooter: () => null }));
jest.mock('react-native-responsive-screen', () => ({
  widthPercentageToDP: (value: string) => parseFloat(value),
  heightPercentageToDP: (value: string) => parseFloat(value),
}));
jest.mock('react-native-linear-gradient', () => {
  const RN = require('react-native');
  return { __esModule: true, default: RN.View };
});
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ goBack: jest.fn(), navigate: jest.fn() }),
}));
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
    Checkbox: Nothing,
    ConfirmDialog: Nothing,
    Content: Pass,
    Footer: Pass,
    Icon: Nothing,
    IconWell: Nothing,
    ImageViewerModal: Nothing,
    ListState: Nothing,
    Screen: Pass,
    Toast: Nothing,
  };
});

import React from 'react';
import { TextInput } from 'react-native';
import TestRenderer, { act } from 'react-test-renderer';

import { DocumentsScreen } from '../src/screens/DocumentsScreen';

const typeSearch = async () => {
  let root!: TestRenderer.ReactTestRenderer;
  await act(async () => {
    root = TestRenderer.create(<DocumentsScreen />);
  });
  await act(async () => {
    root.root.findByType(TextInput).props.onChangeText('SMT181');
  });
};

beforeEach(() => {
  mockLoadMore.mockReset();
});

it('keeps loading the archive behind a search', async () => {
  mockError = null;
  await typeSearch();
  expect(mockLoadMore).toHaveBeenCalled();
});

it('stops at a failed page instead of re-firing it', async () => {
  mockError = 'Network Error';
  await typeSearch();
  expect(mockLoadMore).not.toHaveBeenCalled();
});
