import React, { useMemo } from 'react';
import { useNavigation, useRoute } from '@react-navigation/native';
import type { RouteProp } from '@react-navigation/native';

import { AppHeader, Content, ListState, Screen } from '@components/index';
import { SignalLogList } from '@components/fleet/GpsSignalsPanel';
import { useGpsSignals, type GpsSignalsSubject } from '@hooks/useGpsSignals';
import { palette } from '@theme/colors';
import type { RootStackParamList } from '@navigation/types';

/**
 * Trip Signal Log — the full GPS signal log on its own screen, opened from the
 * "View signal log" button on Trip Details. Moved off that screen so a trip
 * with hundreds of fixes no longer mounts the whole log inside its scroll. The
 * same view-model and paged list as the inline panel, read by trip.
 */
export const TripSignalLogScreen: React.FC = () => {
  const navigation = useNavigation();
  const route = useRoute<RouteProp<RootStackParamList, 'TripSignalLog'>>();
  const { tripId, reference } = route.params;

  const subject = useMemo<GpsSignalsSubject>(
    () => ({ kind: 'trip', tripId }),
    [tripId],
  );
  const { signals, loading, error, missing, retry } = useGpsSignals(subject);
  const empty =
    !signals ||
    (signals.points.length === 0 && signals.heartbeats.length === 0);

  return (
    <Screen backgroundColor={palette.white}>
      <AppHeader
        title="Signal Log"
        subtitle={reference}
        showBack
        onBackPress={navigation.goBack}
      />
      <Content safeBottom>
        <ListState
          loading={loading && !signals}
          error={signals ? null : error}
          empty={!loading && empty}
          what="signal"
          emptyIcon="list"
          emptyHint={
            missing
              ? 'GPS signals are not available on this server yet.'
              : 'No GPS signals were recorded on this trip.'
          }
          onRetry={retry}
        />
        {signals && !empty ? <SignalLogList signals={signals} /> : null}
      </Content>
    </Screen>
  );
};
