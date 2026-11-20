import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';

/**
 * The last thing between a render error and a white screen.
 *
 * Without this, one thrown error anywhere in the tree unmounts the whole app
 * and leaves a blank view with no way back — the operator has to force-quit, and
 * whatever they were part-way through entering is gone. React gives no default
 * here: an uncaught error in a component *is* an unmounted tree.
 *
 * Deliberately dependency-light. It imports no theme provider, no navigation,
 * no store — a boundary that relies on the machinery which may be the thing
 * that broke is not a boundary. The colours are literals for the same reason.
 *
 * It sits outside the navigator, so a crash on any screen lands here rather
 * than inside a stack that can no longer render.
 */
type Props = { children: React.ReactNode };
type State = { error: Error | null };

export class ErrorBoundary extends React.Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    /*
     * Logged only in development. In a release build this is where a crash
     * reporter belongs — the component stack is the useful half and it is not
     * in the stack trace, so shipping without one means these are invisible.
     */
    if (__DEV__) {
      // eslint-disable-next-line no-console
      console.error('[ErrorBoundary]', error, info.componentStack);
    }
  }

  /**
   * Clears the error and re-renders the children.
   *
   * Honest about what it does: it retries the render, which fixes a transient
   * failure — a bad response already replaced, a race on mount — and will fail
   * straight back here if the cause is still present. That is still better
   * than a dead screen, and it is why the button says "Try again" rather than
   * promising a repair.
   */
  private retry = () => this.setState({ error: null });

  render() {
    const { error } = this.state;
    if (!error) {
      return this.props.children;
    }

    return (
      <View style={styles.root}>
        <View style={styles.card}>
          <Text style={styles.title}>Something went wrong</Text>
          <Text style={styles.body}>
            The app hit an unexpected problem and stopped this screen. Your fleet
            and booking details are safe — nothing was lost.
          </Text>
          {__DEV__ ? (
            <Text style={styles.detail} numberOfLines={6}>
              {error.message}
            </Text>
          ) : null}
          <TouchableOpacity
            style={styles.button}
            onPress={this.retry}
            accessibilityRole="button"
            accessibilityLabel="Try again"
          >
            <Text style={styles.buttonText}>Try again</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  }
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#f7f9fc',
    padding: 24,
  },
  card: {
    width: '100%',
    maxWidth: 420,
    backgroundColor: '#ffffff',
    borderRadius: 18,
    borderWidth: 1,
    borderColor: '#eef2f7',
    padding: 24,
  },
  title: { fontSize: 18, fontWeight: '800', color: '#0d2647' },
  body: { marginTop: 8, fontSize: 13, lineHeight: 20, color: '#64748b' },
  detail: {
    marginTop: 12,
    fontSize: 11,
    color: '#991b1b',
    backgroundColor: '#fff1f2',
    borderRadius: 8,
    padding: 10,
  },
  button: {
    marginTop: 20,
    backgroundColor: '#0d2647',
    borderRadius: 12,
    paddingVertical: 13,
    alignItems: 'center',
  },
  buttonText: { color: '#ffffff', fontSize: 14, fontWeight: '800' },
});
