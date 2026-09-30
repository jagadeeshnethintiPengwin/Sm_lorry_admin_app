/**
 * Trip Complete opens the review first. With a reported problem still open it
 * asks once more, in the customer's words, before it sends; the optional note
 * goes with the approval; a one-letter note is refused as the API would; and
 * a refusal from the server stays on the sheet.
 */
const mockApprove = jest.fn();
jest.mock('@services/fleet.service', () => ({
  tripService: { approveCompletion: (...a: unknown[]) => mockApprove(...a) },
}));
jest.mock('@components/modals/BottomSheet', () => ({
  BottomSheet: ({ visible, children }: { visible: boolean; children: unknown }) =>
    visible ? children : null,
}));
jest.mock('@components/cards/DeliveryReport', () => ({
  DeliveryProblemBanner: () => null,
  DeliveryReportSummary: () => null,
}));
jest.mock('@components/common/Icon', () => ({ Icon: () => null }));
jest.mock('react-native-responsive-screen', () => ({
  widthPercentageToDP: (value: string) => parseFloat(value),
  heightPercentageToDP: (value: string) => parseFloat(value),
}));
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
jest.mock('@utils/mediaUrl', () => ({ authedImageSource: () => undefined }));

import React from 'react';
import { Text, TextInput } from 'react-native';
import TestRenderer, { act, type ReactTestInstance } from 'react-test-renderer';

import { CompletionReviewSheet } from '../src/components/trips/CompletionReviewSheet';
import type { DeliveryReport } from '../src/utils/deliveryReport';

const textOf = (node: ReactTestInstance) =>
  ([] as unknown[]).concat(node.props.children).join('');

const button = (root: ReactTestInstance, label: string) =>
  root.findAll(
    node =>
      typeof node.props.onPress === 'function' &&
      node.findAll(child => child.type === Text && textOf(child) === label).length > 0,
  )[0];

const report = {
  problem: true,
  rating: 2,
  condition: 'DAMAGED',
  conditionLabel: 'Goods damaged',
  tone: 'bad',
  issue: 'Two cartons crushed',
  comment: null,
  photos: [],
  confirmedAt: '2026-09-30T08:00:00Z',
} as unknown as DeliveryReport;

const render = (over: Partial<React.ComponentProps<typeof CompletionReviewSheet>> = {}) => {
  const onCompleted = jest.fn();
  let renderer: TestRenderer.ReactTestRenderer | null = null;
  act(() => {
    renderer = TestRenderer.create(
      <CompletionReviewSheet
        visible
        tripId="t1"
        reference="SMT9"
        deliveredAt="2026-09-30T07:00:00Z"
        receiver={{ name: 'Anita', phone: '98765 43210', remarks: 'Back gate' }}
        report={null}
        resolution={null}
        mark={null}
        openProblem={false}
        readyToComplete
        documents={[
          { id: 'd1', name: 'eway.pdf', kind: 'EWAY', sizeBytes: 1, createdAt: null, editable: true, origin: 'trip', fileUrl: '/u/e.pdf' },
        ]}
        onClose={jest.fn()}
        onCompleted={onCompleted}
        {...over}
      />,
    );
  });
  return {
    root: (renderer as unknown as TestRenderer.ReactTestRenderer).root,
    onCompleted,
  };
};

beforeEach(() => mockApprove.mockReset());

describe('CompletionReviewSheet', () => {
  it('shows who received the load and the papers on file', () => {
    const { root } = render();
    const texts = root.findAllByType(Text).map(textOf);
    expect(texts).toEqual(expect.arrayContaining(['Anita', '98765 43210', 'Back gate', 'eway.pdf']));
  });

  it('approves with the note', async () => {
    mockApprove.mockResolvedValue({});
    const { root, onCompleted } = render();
    await act(async () => {
      root.findByType(TextInput).props.onChangeText('LR re-taken');
    });
    await act(async () => {
      button(root, 'Trip Complete').props.onPress();
    });
    expect(mockApprove).toHaveBeenCalledWith('t1', 'LR re-taken');
    expect(onCompleted).toHaveBeenCalled();
  });

  it('asks again while the customer’s problem is open', async () => {
    mockApprove.mockResolvedValue({});
    const { root, onCompleted } = render({ report, openProblem: true });
    await act(async () => {
      button(root, 'Trip Complete').props.onPress();
    });
    expect(mockApprove).not.toHaveBeenCalled();
    await act(async () => {
      button(root, 'Approve anyway').props.onPress();
    });
    expect(mockApprove).toHaveBeenCalledWith('t1', '');
    expect(onCompleted).toHaveBeenCalled();
  });

  it('refuses a one-letter note and is locked until the customer confirms', async () => {
    const { root } = render({ readyToComplete: false });
    expect(button(root, 'Trip Complete').props.disabled).toBe(true);
    const ready = render();
    await act(async () => {
      ready.root.findByType(TextInput).props.onChangeText('k');
    });
    expect(button(ready.root, 'Trip Complete').props.disabled).toBe(true);
  });

  it('keeps the server’s refusal on the sheet', async () => {
    mockApprove.mockRejectedValue(new Error('The customer has not confirmed yet'));
    const { root, onCompleted } = render();
    await act(async () => {
      button(root, 'Trip Complete').props.onPress();
    });
    expect(onCompleted).not.toHaveBeenCalled();
    expect(root.findAllByType(Text).map(textOf)).toContain(
      'The customer has not confirmed yet',
    );
  });
});
