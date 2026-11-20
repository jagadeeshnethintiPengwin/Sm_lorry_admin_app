/**
 * Rejecting a paper from the phone, the way an operator does it: an expired
 * paper opens with the fix already written and cannot be rejected with the
 * reason cleared; a refusal from the server stays on the sheet, in the
 * server's words; a good rejection sends the trimmed reason and closes.
 *
 * The sheet's chrome (the modal, the animated button, the icon set) is stubbed
 * down to plain views — what is under test is what the sheet sends.
 */
import React from 'react';
import { Text, View } from 'react-native';
import TestRenderer, { act } from 'react-test-renderer';

// An ES-module-only package the theme's metrics read; the percentages are
// irrelevant to what the sheet sends.
jest.mock('react-native-responsive-screen', () => ({
  widthPercentageToDP: () => 0,
  heightPercentageToDP: () => 0,
}));
jest.mock('../src/components/modals/BottomSheet', () => ({
  BottomSheet: ({ children }: { children: React.ReactNode }) => children,
}));
jest.mock('../src/components/common/Icon', () => ({ Icon: () => null }));
jest.mock('../src/components/buttons/Button', () => {
  const RN = jest.requireActual('react-native');
  const R = jest.requireActual('react');
  return {
    Button: ({ label, onPress, disabled }: { label: string; onPress?: () => void; disabled?: boolean }) =>
      R.createElement(
        RN.Pressable,
        { onPress, disabled, accessibilityLabel: label },
        R.createElement(RN.Text, null, label),
      ),
  };
});

import { RejectReasonSheet } from '../src/components/fleet/RejectReasonSheet';

const BLOCKER =
  'This insurance expired on 01 Sep 2026 — ask for the renewed one instead of approving it.';

function render(
  onReject: (note: string | undefined) => Promise<void>,
  blocker: string | null,
  revoking = false,
) {
  const onClose = jest.fn();
  let tree!: TestRenderer.ReactTestRenderer;
  act(() => {
    tree = TestRenderer.create(
      <RejectReasonSheet
        paperName="Insurance"
        blocker={blocker}
        revoking={revoking}
        onClose={onClose}
        onReject={onReject}
      />,
    );
  });
  // Found by what they do, not by component identity: the preset's
  // react-native and the mock's `requireActual` copy are not the same object.
  const button = (label: string) =>
    tree.root.findAll(
      n => n.props.accessibilityLabel === label && typeof n.props.onPress === 'function',
    )[0];
  const texts = () =>
    tree.root.findAllByType(Text).map(t => [].concat(t.props.children).join(''));
  const input = () =>
    tree.root.findAll(
      n => n.props.accessibilityLabel === 'Reason' && typeof n.props.onChangeText === 'function',
    )[0];
  return { tree, onClose, button, texts, input };
}

describe('RejectReasonSheet', () => {
  it('opens an expired paper on the fix, and will not reject it with no reason', async () => {
    const onReject = jest.fn(async () => undefined);
    const sheet = render(onReject, BLOCKER);

    expect(sheet.input().props.value).toBe(
      'Insurance has expired — please upload the renewed one.',
    );
    expect(sheet.texts()).toContain(BLOCKER);

    act(() => sheet.input().props.onChangeText('   '));
    await act(async () => sheet.button('Reject').props.onPress());

    expect(onReject).not.toHaveBeenCalled();
    expect(sheet.onClose).not.toHaveBeenCalled();
    expect(sheet.texts().some(t => t.startsWith('Say why'))).toBe(true);
  });

  it('sends the trimmed reason and closes', async () => {
    const onReject = jest.fn(async () => undefined);
    const sheet = render(onReject, null);

    act(() => sheet.input().props.onChangeText('  Scan is blurred  '));
    await act(async () => sheet.button('Reject').props.onPress());

    expect(onReject).toHaveBeenCalledWith('Scan is blurred');
    expect(sheet.onClose).toHaveBeenCalled();
  });

  it('lets an ordinary paper be rejected without a reason', async () => {
    const onReject = jest.fn(async () => undefined);
    const sheet = render(onReject, null);
    await act(async () => sheet.button('Reject').props.onPress());
    expect(onReject).toHaveBeenCalledWith(undefined);
  });

  it('keeps a refusal on the sheet, in the server’s words', async () => {
    const onReject = jest.fn(async () => {
      throw new Error('That document was already reviewed.');
    });
    const sheet = render(onReject, null);
    await act(async () => sheet.button('Reject').props.onPress());

    expect(sheet.onClose).not.toHaveBeenCalled();
    expect(sheet.texts()).toContain('That document was already reviewed.');
    // The sheet is still usable afterwards.
    expect(sheet.tree.root.findAllByType(View).length).toBeGreaterThan(0);
  });

  it('overturns an approval as "Reject instead", saying what it does first', async () => {
    const onReject = jest.fn(async () => undefined);
    const sheet = render(onReject, null, true);

    expect(sheet.texts()).toContain('Reject Insurance instead');
    expect(
      sheet.texts().some(t => t.startsWith('This paper is approved. Rejecting it sends it back')),
    ).toBe(true);
    // An approved paper in date needs no reason — the web viewer asks none.
    act(() => sheet.input().props.onChangeText('Policy is for another lorry'));
    await act(async () => sheet.button('Reject instead').props.onPress());
    expect(onReject).toHaveBeenCalledWith('Policy is for another lorry');
    expect(sheet.onClose).toHaveBeenCalled();
  });

  it('an ordinary rejection says nothing about an approval', () => {
    const sheet = render(jest.fn(async () => undefined), null);
    expect(sheet.texts()).toContain('Reject Insurance');
    expect(sheet.texts().some(t => t.includes('This paper is approved'))).toBe(false);
    expect(sheet.button('Reject instead')).toBeUndefined();
  });
});
