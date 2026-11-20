/**
 * The New-Architecture-safe gradient.
 *
 * `react-native-linear-gradient` 2.8.3 has no Fabric component, and on iOS the
 * interop layer ignores its padding and mislays its children. The wrapper keeps
 * the native gradient as an absolute-fill background and hands the padding and
 * children to a plain View — without clipping the container, so a shadow on it
 * survives on iOS.
 */
jest.mock('react-native-linear-gradient', () => {
  const RN = require('react-native');
  const ReactLib = require('react');
  return (props: { style?: unknown; colors: string[] }) =>
    ReactLib.createElement(RN.View, { testID: 'native-gradient', ...props });
});

import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import TestRenderer, { act } from 'react-test-renderer';

import { Gradient } from '../src/components/common/Gradient';

function render(element: React.ReactElement) {
  let root!: TestRenderer.ReactTestRenderer;
  act(() => {
    root = TestRenderer.create(element);
  });
  return root;
}

const nativeGradient = (root: TestRenderer.ReactTestRenderer) =>
  root.root.find(
    node => typeof node.type === 'string' && node.props.testID === 'native-gradient',
  );

it('puts the padding and children on a plain View, the gradient behind them', () => {
  const root = render(
    <Gradient
      colors={['#0d2647', '#1a3a63']}
      style={{ padding: 14, borderRadius: 18, shadowOpacity: 0.3 }}
    >
      <Text>Hero</Text>
    </Gradient>,
  );
  const outer = root.root.findAll(node => node.type === View)[0];
  const style = StyleSheet.flatten(outer.props.style);
  expect(style.padding).toBe(14);
  // Solid first stop as the backing, so an iOS shadow has something to cast.
  expect(style.backgroundColor).toBe('#0d2647');
  // Not clipped: clipping the container would clip its shadow on iOS.
  expect(style.overflow).toBeUndefined();

  const gradient = nativeGradient(root);
  expect(StyleSheet.flatten(gradient.props.style)).toMatchObject({
    position: 'absolute',
  });
  expect(gradient.props.colors).toEqual(['#0d2647', '#1a3a63']);

  // The square gradient is clipped to the container's radius by its own view.
  const clips = root.root.findAll(
    node =>
      node.type === View &&
      StyleSheet.flatten(node.props.style)?.overflow === 'hidden',
  );
  expect(clips).toHaveLength(1);
  expect(StyleSheet.flatten(clips[0].props.style)).toMatchObject({
    position: 'absolute',
    borderRadius: 18,
  });
  expect(clips[0].findAll(node => node === gradient)).toHaveLength(1);

  const label = root.root.findByType(Text);
  expect(label.props.children).toBe('Hero');
});

it('lays no translucent stop under the whole gradient', () => {
  const root = render(
    <Gradient colors={['rgba(13,38,71,0)', '#0d2647']} style={{ height: 40 }} />,
  );
  const outer = root.root.findAll(node => node.type === View)[0];
  expect(StyleSheet.flatten(outer.props.style).backgroundColor).toBeUndefined();
});
