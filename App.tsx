/**
 * SMT Simhadri Transport — Owner / Admin App
 *
 * React Native CLI conversion of `admin-mobile-app.html`.
 *
 * @format
 */

import React from 'react';
import { StyleSheet } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { ErrorBoundary } from '@components/common/ErrorBoundary';
import { NotificationBanner } from '@components/common/NotificationBanner';
import { SeparationAlarm } from '@components/common/SeparationAlarm';
import { alertsService } from '@services/alerts.service';
import { openNotificationLink } from '@navigation/navigationRef';
import { Provider as ReduxProvider } from 'react-redux';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

import { RootNavigator } from '@navigation/RootNavigator';
import { ThemeProvider } from '@theme/ThemeProvider';
import { store } from '@store/index';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 2,
      staleTime: 30_000,
      refetchOnWindowFocus: false,
    },
  },
});

const App = () => (
  <GestureHandlerRootView style={styles.root}>
    <ErrorBoundary>
    <ReduxProvider store={store}>
      <QueryClientProvider client={queryClient}>
        <SafeAreaProvider>
          <ThemeProvider>
            <RootNavigator />
            {/*
              The driver-away alarm — beside the banner for the same reason:
              it has to stay up over whatever screen the operator is on.
            */}
            <SeparationAlarm />
            {/*
              Outside the navigator, so a notification arriving during a shift
              slides in over whatever screen is open — including a modal or a
              bottom sheet. Inside it, the banner would be clipped by the
              current screen and would unmount on every navigation.
            */}
            <NotificationBanner
              onPress={notification => {
                // Tapping it is reading it — the feed's dot and the badge
                // should not keep counting what has just been opened.
                alertsService.markReadQuietly(notification.id);
                openNotificationLink(notification.link);
              }}
            />
          </ThemeProvider>
        </SafeAreaProvider>
      </QueryClientProvider>
    </ReduxProvider>
    </ErrorBoundary>
  </GestureHandlerRootView>
);

const styles = StyleSheet.create({ root: { flex: 1 } });

export default App;
