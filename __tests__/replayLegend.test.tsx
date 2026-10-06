/**
 * The trip replay's legend — the web `TripReplay` legend (Route; "No GPS ·
 * road estimated"; the P / D / # pins under "Stops"; H for halts), listing
 * only what the map is drawing.
 */
import React from 'react';
import { Text } from 'react-native';
import TestRenderer, { act } from 'react-test-renderer';

jest.mock('react-native-responsive-screen', () => ({
  widthPercentageToDP: () => 0,
  heightPercentageToDP: () => 0,
}));
jest.mock('../src/components/common/Icon', () => ({ Icon: () => null }));

import {
  ReplayLegend,
  legendLabels,
  type ReplayLegendItems,
} from '../src/screens/replay/ReplayLegend';

const ALL: ReplayLegendItems = {
  route: true,
  estimated: true,
  pickup: true,
  drop: true,
  stops: true,
  halts: true,
};

function textsOf(items: ReplayLegendItems): string[] {
  let renderer: TestRenderer.ReactTestRenderer | null = null;
  act(() => {
    renderer = TestRenderer.create(<ReplayLegend items={items} />);
  });
  const root = (renderer as unknown as TestRenderer.ReactTestRenderer).root;
  return root.findAllByType(Text).map(node => String(node.props.children));
}

describe('replay legend', () => {
  it('lists the web legend in its order when everything is on the map', () => {
    expect(legendLabels(ALL)).toEqual(['Route', 'No GPS · road estimated', 'Stops', 'Halts']);
    // The `#` pin's letter and the halt's `H` are drawn too.
    expect(textsOf(ALL)).toEqual(['Route', 'No GPS · road estimated', '#', 'Stops', 'H', 'Halts']);
  });

  it('leaves out what the map is not drawing', () => {
    const plain = { ...ALL, estimated: false, halts: false, stops: false };
    expect(legendLabels(plain)).toEqual(['Route', 'Stops']);
    expect(textsOf(plain)).toEqual(['Route', 'Stops']);
    // No pins at all — no "Stops".
    expect(legendLabels({ ...plain, pickup: false, drop: false })).toEqual(['Route']);
  });

  it('draws nothing with nothing to explain', () => {
    const none = { route: false, estimated: false, pickup: false, drop: false, stops: false, halts: false };
    expect(legendLabels(none)).toEqual([]);
    let renderer: TestRenderer.ReactTestRenderer | null = null;
    act(() => {
      renderer = TestRenderer.create(<ReplayLegend items={none} />);
    });
    expect((renderer as unknown as TestRenderer.ReactTestRenderer).toJSON()).toBeNull();
  });
});
