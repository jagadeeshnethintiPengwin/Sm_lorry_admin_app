import React, { useEffect, useMemo } from 'react';
import {
  NavigationContainer,
  DefaultTheme,
  Theme,
} from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';

import { AuthNavigator } from './AuthNavigator';
import { TabNavigator } from './TabNavigator';
import { VehicleDetailsScreen } from '@screens/VehicleDetailsScreen';
import { AddVehicleScreen } from '@screens/AddVehicleScreen';
import { UploadDocumentScreen } from '@screens/UploadDocumentScreen';
import { FleetExpensesScreen } from '@screens/FleetExpensesScreen';
import { FleetTripsScreen } from '@screens/FleetTripsScreen';
import { VehicleRevenueScreen } from '@screens/VehicleRevenueScreen';
import { VehicleTrailScreen } from '@screens/VehicleTrailScreen';
import { DocumentDetailsScreen } from '@screens/DocumentDetailsScreen';
import { CustomerShipmentsScreen } from '@screens/CustomerShipmentsScreen';
import { CustomerWalletScreen } from '@screens/CustomerWalletScreen';
import { DriverDetailsScreen } from '@screens/DriverDetailsScreen';
import { AddDriverScreen } from '@screens/AddDriverScreen';
import { CustomersScreen } from '@screens/CustomersScreen';
import { CustomerDetailsScreen } from '@screens/CustomerDetailsScreen';
import { AddCustomerScreen } from '@screens/AddCustomerScreen';
import { BookingReviewScreen } from '@screens/BookingReviewScreen';
import { EditBookingScreen } from '@screens/EditBookingScreen';
import { VehicleTypesScreen } from '@screens/VehicleTypesScreen';
import { VehicleRequestsScreen } from '@screens/VehicleRequestsScreen';
import { VehicleRequestDetailsScreen } from '@screens/VehicleRequestDetailsScreen';
import { TripsScreen } from '@screens/TripsScreen';
import { NewTripScreen } from '@screens/NewTripScreen';
import { NewBookingScreen } from '@screens/NewBookingScreen';
import { TripDetailsScreen } from '@screens/TripDetailsScreen';
import { ReassignTripScreen } from '@screens/ReassignTripScreen';
import { UpdateTripStatusScreen } from '@screens/UpdateTripStatusScreen';
import { TripTimelineScreen } from '@screens/TripTimelineScreen';
import { TripSignalLogScreen } from '@screens/TripSignalLogScreen';
import { LiveTripTrackScreen } from '@screens/LiveTripTrackScreen';
import { TripReplayScreen } from '@screens/TripReplayScreen';
import { TripTrailScreen } from '@screens/TripTrailScreen';
import { RouteHistoryScreen } from '@screens/RouteHistoryScreen';
import { LiveFleetMapScreen } from '@screens/LiveFleetMapScreen';
import { GeoMapScreen } from '@screens/GeoMapScreen';
import { PodViewerScreen } from '@screens/PodViewerScreen';
import { RequestDocumentsScreen } from '@screens/RequestDocumentsScreen';
import { DocumentsScreen } from '@screens/DocumentsScreen';
import { NotificationsScreen } from '@screens/NotificationsScreen';
import { SendNotificationScreen } from '@screens/SendNotificationScreen';
import { BusinessDetailsScreen } from '@screens/BusinessDetailsScreen';
import { StaffScreen } from '@screens/StaffScreen';
import { StaffFormScreen } from '@screens/StaffFormScreen';
import { SignInCodesScreen } from '@screens/SignInCodesScreen';
import { ChangePasswordScreen } from '@screens/ChangePasswordScreen';
import { DeleteAccountScreen } from '@screens/DeleteAccountScreen';
import { LogoutConfirmScreen } from '@screens/LogoutConfirmScreen';
import { ReportsScreen } from '@screens/ReportsScreen';
import { ReportViewScreen } from '@screens/ReportViewScreen';
import { SearchScreen } from '@screens/SearchScreen';
import { OperationsSettingsScreen } from '@screens/OperationsSettingsScreen';
import { SecuritySettingsScreen } from '@screens/SecuritySettingsScreen';
import { IntegrationsScreen } from '@screens/IntegrationsScreen';
import { SmsLogScreen } from '@screens/SmsLogScreen';
import { TripFinanceScreen } from '@screens/TripFinanceScreen';
import { useTheme } from '@theme/ThemeProvider';
import { palette } from '@theme/colors';
import { watchNotificationTaps } from '@services/push';
import { onSessionEnded } from '@services/api.client';
import { disconnectRealtime } from '@services/realtime';
import { useAppDispatch } from '@store/index';
import { sessionCleared } from '@store/slices/auth.slice';
import {
  followPendingNotificationLink,
  navigationRef,
  openNotificationLink,
  returnToSignIn,
} from './navigationRef';
import type { RootStackParamList } from './types';

const Stack = createNativeStackNavigator<RootStackParamList>();

export const RootNavigator: React.FC = () => {
  const { colors, isDark } = useTheme();

  /*
   * Tapping a notification opens what it is about.
   *
   * `watchNotificationTaps` was written and then never called, so every
   * notification — a new booking, a breakdown reported, a delivery — opened
   * the app on whatever screen it was last left on. The operator was told
   * something had happened and then had to go and find it, which is most of
   * the value of a notification gone.
   *
   * Two cases, both handled inside the watcher: the app backgrounded and
   * brought forward, and the app closed with the tap being what launched it.
   * A cold start's tap lands while the navigator is still on Splash (or Sign
   * in), so `openNotificationLink` holds it, and the container's `onReady` /
   * `onStateChange` below follow it once the dashboard is up.
   *
   * It used to navigate at once (retrying after 600 ms when the navigator was
   * not mounted yet) — pushing the trip over Splash, whose reset to the
   * dashboard a moment later wiped it.
   */
  useEffect(() => watchNotificationTaps(openNotificationLink), []);

  /*
   * A session the server ended mid-use goes back to sign-in.
   *
   * The client clears the tokens when `/auth/refresh` is refused or a 401
   * survives its retry, and used to stop there — every screen kept failing
   * until Logout or a restart. Now the socket the dead token opened is closed,
   * the account is forgotten in redux (Menu must not keep naming it), and the
   * stack is reset to the sign-in form with a line saying why — the web
   * panel's `signOut(next)`.
   */
  const dispatch = useAppDispatch();
  useEffect(
    () =>
      onSessionEnded(() => {
        disconnectRealtime();
        dispatch(sessionCleared());
        returnToSignIn();
      }),
    [dispatch],
  );

  const navTheme = useMemo<Theme>(
    () => ({
      ...DefaultTheme,
      dark: isDark,
      colors: {
        ...DefaultTheme.colors,
        primary: palette.gold,
        background: colors.background,
        card: colors.surface,
        text: colors.text,
        border: colors.border,
        notification: palette.red,
      },
    }),
    [colors, isDark],
  );

  return (
    <NavigationContainer
      ref={navigationRef}
      theme={navTheme}
      onReady={followPendingNotificationLink}
      onStateChange={followPendingNotificationLink}
    >
      <Stack.Navigator
        initialRouteName="Auth"
        screenOptions={{
          headerShown: false,
          animation: 'slide_from_right',
          /*
           * Freeze a screen once it is navigated away from, so it stops
           * re-rendering while off-screen. The app holds a live socket that
           * pushes trip, fleet and notification updates continuously; without
           * this, every screen left on the stack re-renders on each update —
           * work that competes with the JS thread exactly when the next
           * screen is trying to animate in, which is what makes navigation
           * feel slow. react-native-screens revives the screen on focus.
           */
          freezeOnBlur: true,
        }}
      >
        <Stack.Screen
          name="Auth"
          component={AuthNavigator}
          options={{ animation: 'fade' }}
        />
        <Stack.Screen
          name="Tabs"
          component={TabNavigator}
          options={{ animation: 'fade' }}
        />

        {/* Fleet */}
        <Stack.Screen name="VehicleDetails" component={VehicleDetailsScreen} />
        {/* A full screen in its own right, not a sheet — it pushes like every
            other detail screen so the back chevron reads consistently. */}
        <Stack.Screen name="AddVehicle" component={AddVehicleScreen} />
        <Stack.Screen name="UploadDocument" component={UploadDocumentScreen} />

        {/* Fleet records — a lorry's, driver's or customer's ledgers and history */}
        <Stack.Screen name="FleetExpenses" component={FleetExpensesScreen} />
        <Stack.Screen name="FleetTrips" component={FleetTripsScreen} />
        <Stack.Screen name="VehicleRevenue" component={VehicleRevenueScreen} />
        <Stack.Screen name="VehicleTrail" component={VehicleTrailScreen} />
        <Stack.Screen name="DocumentDetails" component={DocumentDetailsScreen} />
        <Stack.Screen name="CustomerShipments" component={CustomerShipmentsScreen} />
        <Stack.Screen name="CustomerWallet" component={CustomerWalletScreen} />

        {/* People */}
        <Stack.Screen name="DriverDetails" component={DriverDetailsScreen} />
        <Stack.Screen
          name="AddDriver"
          component={AddDriverScreen}
          options={{ animation: 'slide_from_bottom' }}
        />
        <Stack.Screen name="Customers" component={CustomersScreen} />
        <Stack.Screen name="CustomerDetails" component={CustomerDetailsScreen} />
        <Stack.Screen
          name="AddCustomer"
          component={AddCustomerScreen}
          options={{ animation: 'slide_from_bottom' }}
        />

        {/* Bookings & trips */}
        <Stack.Screen name="BookingReview" component={BookingReviewScreen} />
        <Stack.Screen
          name="EditBooking"
          component={EditBookingScreen}
          options={{ animation: 'slide_from_bottom' }}
        />
        <Stack.Screen name="VehicleTypes" component={VehicleTypesScreen} />
        <Stack.Screen
          name="VehicleRequests"
          component={VehicleRequestsScreen}
        />
        <Stack.Screen
          name="VehicleRequestDetails"
          component={VehicleRequestDetailsScreen}
        />
        <Stack.Screen name="Trips" component={TripsScreen} />
        <Stack.Screen name="NewTrip" component={NewTripScreen} />
        <Stack.Screen name="NewBooking" component={NewBookingScreen} />
        <Stack.Screen name="TripDetails" component={TripDetailsScreen} />
        <Stack.Screen name="ReassignTrip" component={ReassignTripScreen} />
        <Stack.Screen
          name="UpdateTripStatus"
          component={UpdateTripStatusScreen}
        />
        <Stack.Screen name="TripFinance" component={TripFinanceScreen} />
        <Stack.Screen name="TripTimeline" component={TripTimelineScreen} />
        <Stack.Screen name="TripSignalLog" component={TripSignalLogScreen} />
        <Stack.Screen name="LiveTripTrack" component={LiveTripTrackScreen} />
        <Stack.Screen name="TripReplay" component={TripReplayScreen} />
        <Stack.Screen name="TripTrail" component={TripTrailScreen} />
        <Stack.Screen name="RouteHistory" component={RouteHistoryScreen} />
        <Stack.Screen name="LiveFleetMap" component={LiveFleetMapScreen} />
        <Stack.Screen name="GeoMap" component={GeoMapScreen} />
        <Stack.Screen name="PodViewer" component={PodViewerScreen} />
        <Stack.Screen
          name="RequestDocuments"
          component={RequestDocumentsScreen}
        />

        {/* Account */}
        <Stack.Screen name="Reports" component={ReportsScreen} />
        <Stack.Screen name="ReportView" component={ReportViewScreen} />
        <Stack.Screen
          name="Search"
          component={SearchScreen}
          options={{ animation: 'fade' }}
        />
        <Stack.Screen
          name="OperationsSettings"
          component={OperationsSettingsScreen}
        />
        <Stack.Screen
          name="SecuritySettings"
          component={SecuritySettingsScreen}
        />
        <Stack.Screen name="Integrations" component={IntegrationsScreen} />
        <Stack.Screen name="SmsLog" component={SmsLogScreen} />
        <Stack.Screen name="Documents" component={DocumentsScreen} />
        <Stack.Screen name="Notifications" component={NotificationsScreen} />
        <Stack.Screen
          name="SendNotification"
          component={SendNotificationScreen}
        />
        <Stack.Screen name="BusinessDetails" component={BusinessDetailsScreen} />
        <Stack.Screen name="Staff" component={StaffScreen} />
        <Stack.Screen name="SignInCodes" component={SignInCodesScreen} />
        <Stack.Screen
          name="StaffForm"
          component={StaffFormScreen}
          options={{ animation: 'slide_from_bottom' }}
        />
        <Stack.Screen name="ChangePassword" component={ChangePasswordScreen} />
        <Stack.Screen name="DeleteAccount" component={DeleteAccountScreen} />
        <Stack.Screen
          name="LogoutConfirm"
          component={LogoutConfirmScreen}
          options={{ animation: 'fade', presentation: 'transparentModal' }}
        />
      </Stack.Navigator>
    </NavigationContainer>
  );
};
