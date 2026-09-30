import React, { useCallback } from 'react';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import type { BottomTabBarProps } from '@react-navigation/bottom-tabs';

import { TabBar } from '@components/common/TabBar';
import { DashboardScreen } from '@screens/DashboardScreen';
import { VehiclesScreen } from '@screens/VehiclesScreen';
import { DriversScreen } from '@screens/DriversScreen';
import { BookingsScreen } from '@screens/BookingsScreen';
import { MenuScreen } from '@screens/MenuScreen';
import { usePendingBookings } from '@hooks/useOfficeWatch';
import { officeWatch } from '@services/officeWatch';
import type { TabParamList } from './types';

const Tab = createBottomTabNavigator<TabParamList>();

/** `.tabs` in the mock — Home / Vehicles / Drivers / Bookings / Menu. */
export const TabNavigator: React.FC = () => {
  /*
   * The Bookings dot is the live count of bookings awaiting approval — the
   * web sidebar's badge, from the same `/reports/dashboard` figure. It was the
   * literal 12, so the dot was lit on every device for ever and meant nothing.
   * Read from the app's one background poller rather than a timer of its own.
   */
  const pending = usePendingBookings() ?? 0;
  const renderTabBar = useCallback(
    (props: BottomTabBarProps) => <TabBar {...props} unreadCount={pending} />,
    [pending],
  );

  return (
    <Tab.Navigator
      screenOptions={{ headerShown: false, lazy: true }}
      tabBar={renderTabBar}
      /*
       * Moving between tabs re-reads the count, as the web sidebar does on
       * every page change — so approving a booking and going back shows the
       * dot gone, not a minute later.
       */
      screenListeners={{ focus: () => officeWatch.refreshCounts() }}
    >
      <Tab.Screen
        name="Home"
        component={DashboardScreen}
        options={{ tabBarLabel: 'Home' }}
      />
      <Tab.Screen
        name="Vehicles"
        component={VehiclesScreen}
        options={{ tabBarLabel: 'Vehicles' }}
      />
      <Tab.Screen
        name="Drivers"
        component={DriversScreen}
        options={{ tabBarLabel: 'Drivers' }}
      />
      <Tab.Screen
        name="Bookings"
        component={BookingsScreen}
        options={{ tabBarLabel: 'Bookings' }}
      />
      <Tab.Screen
        name="Menu"
        component={MenuScreen}
        options={{ tabBarLabel: 'Menu' }}
      />
    </Tab.Navigator>
  );
};
