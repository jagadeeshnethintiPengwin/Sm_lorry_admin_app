/**
 * What a trip's timeline tells the office to act on — the emergency, the
 * driver's replacement request, the route watch and the halt alerts — and
 * the rules that make each alarm clear itself once answered, matching the
 * web panel and the server's own guard.
 */
import {
  activeEmergency,
  assignmentHistory,
  canTrackLive,
  deviationOf,
  deviationState,
  eventsInOrder,
  haltChange,
  haltStatus,
  isLiveTrip,
  lockedHalves,
  outstandingReplacement,
  replacementNeedOf,
  replacementReason,
  shouldAskAboutDeviation,
} from '../src/utils/tripAlerts';

const at = (minute: number) => `2026-09-30T10:${String(minute).padStart(2, '0')}:00.000Z`;

describe('eventsInOrder', () => {
  it('sorts oldest first and keeps equal stamps in their order', () => {
    const events = [
      { stage: 'B', occurredAt: at(5) },
      { stage: 'A', occurredAt: at(1) },
      { stage: 'C', occurredAt: at(5) },
    ];
    expect(eventsInOrder(events).map(e => e.stage)).toEqual(['A', 'B', 'C']);
  });

  it('ignores junk', () => {
    expect(eventsInOrder(null)).toEqual([]);
    expect(eventsInOrder([null, 3, { stage: 'X' }])).toHaveLength(1);
  });
});

describe('activeEmergency', () => {
  it('is the alarm while it is the latest event', () => {
    const sos = { stage: 'EMERGENCY', label: 'Accident', occurredAt: at(9) };
    expect(activeEmergency([{ stage: 'STARTED', occurredAt: at(1) }, sos])).toBe(sos);
  });

  it('clears once anything — a reassignment — lands after it', () => {
    expect(
      activeEmergency([
        { stage: 'EMERGENCY', occurredAt: at(2) },
        { stage: 'ASSIGNED', label: 'Trip reassigned', occurredAt: at(8) },
      ]),
    ).toBeNull();
  });

  it('reads the latest by time, not by array position', () => {
    expect(
      activeEmergency([
        { stage: 'EMERGENCY', occurredAt: at(9) },
        { stage: 'STARTED', occurredAt: at(1) },
      ])?.stage,
    ).toBe('EMERGENCY');
  });
});

describe('outstandingReplacement', () => {
  const ask = {
    stage: 'REPLACEMENT_REQUESTED',
    label: 'Lorry replacement requested',
    note: 'Needs another lorry — clutch has gone',
    occurredAt: at(10),
  };

  it('is the newest ask nobody has answered', () => {
    expect(outstandingReplacement([ask])).toBe(ask);
  });

  it('is answered by a handover after it (matched on the label)', () => {
    expect(
      outstandingReplacement([
        ask,
        { stage: 'ASSIGNED', label: 'Trip reassigned', occurredAt: at(20) },
      ]),
    ).toBeNull();
  });

  it('is not answered by the original assignment', () => {
    expect(
      outstandingReplacement([
        { stage: 'ASSIGNED', label: 'Vehicle & driver assigned', occurredAt: at(1) },
        ask,
      ]),
    ).toBe(ask);
  });

  it('a new ask after a handover is outstanding again', () => {
    const later = { ...ask, occurredAt: at(30) };
    expect(
      outstandingReplacement([
        ask,
        { stage: 'ASSIGNED', label: 'Trip reassigned', occurredAt: at(20) },
        later,
      ]),
    ).toBe(later);
  });
});

describe('replacement need and reason', () => {
  it('reads the need the way the server wrote it', () => {
    expect(replacementNeedOf('Needs another lorry — clutch')).toBe('vehicle');
    expect(replacementNeedOf('Needs another driver — fever')).toBe('driver');
    expect(
      replacementNeedOf('Needs another lorry and another driver — accident'),
    ).toBe('both');
    expect(replacementNeedOf('Help')).toBeNull();
    expect(replacementNeedOf(null)).toBeNull();
  });

  it('keeps the driver’s own words', () => {
    expect(replacementReason('Needs another lorry — clutch has gone')).toBe(
      'clutch has gone',
    );
    expect(replacementReason('just words')).toBe('just words');
  });

  it('locks the half that was not asked for', () => {
    expect(lockedHalves('vehicle')).toEqual({ driver: true, vehicle: false });
    expect(lockedHalves('driver')).toEqual({ driver: false, vehicle: true });
    expect(lockedHalves('both')).toEqual({ driver: false, vehicle: false });
    expect(lockedHalves(null)).toEqual({ driver: false, vehicle: false });
  });
});

describe('assignmentHistory', () => {
  it('collects every driver and plate from approval and handovers', () => {
    const history = assignmentHistory(
      [
        { stage: 'ASSIGNED', note: 'AP02QR1198 · Ramesh Kumar', occurredAt: at(1) },
        {
          stage: 'ASSIGNED',
          label: 'Trip reassigned',
          note: 'Now with Ravi · Vehicle → AP31US7777',
          occurredAt: at(5),
        },
      ],
      { driver: 'Ravi', vehicle: 'AP31US7777' },
    );
    expect(history.drivers).toEqual(['Ravi', 'Ramesh Kumar']);
    expect(history.vehicles).toEqual(['AP31US7777', 'AP02QR1198']);
  });
});

describe('route watch', () => {
  it('reads the tracking payload field by field', () => {
    expect(
      deviationOf({
        deviation: {
          off: true,
          since: at(3),
          allowed: false,
          limitMeters: 800,
          hasRoute: true,
        },
      }),
    ).toEqual({ off: true, since: at(3), allowed: false, limitMeters: 800, hasRoute: true });
  });

  it('is null without a deviation block, and defaults the limit', () => {
    expect(deviationOf({})).toBeNull();
    expect(deviationOf(null)).toBeNull();
    expect(deviationOf({ deviation: { off: false } })?.limitMeters).toBe(500);
  });

  it('names the state and asks only when off and not allowed', () => {
    const base = { off: false, since: null, allowed: false, limitMeters: 500, hasRoute: true };
    expect(deviationState(base)).toBe('on');
    expect(deviationState({ ...base, off: true })).toBe('off');
    expect(deviationState({ ...base, off: true, allowed: true })).toBe('allowed');
    expect(shouldAskAboutDeviation({ ...base, off: true })).toBe(true);
    expect(shouldAskAboutDeviation({ ...base, off: true, allowed: true })).toBe(false);
    expect(shouldAskAboutDeviation(null)).toBe(false);
  });
});

describe('halt alerts', () => {
  it('reads on/off and whose figure it is', () => {
    expect(haltStatus({ haltEnabled: true, haltMinutes: null }, 30)).toMatchObject({
      on: true,
      minutes: 30,
      fleetDefault: true,
    });
    expect(haltStatus({ haltMinutes: 45 }, 30)).toMatchObject({
      on: true,
      minutes: 45,
      fleetDefault: false,
    });
    const off = haltStatus({ haltEnabled: false }, 30);
    expect(off.on).toBe(false);
    expect(off.line).toMatch(/no stop alerts/i);
  });

  it('sends only what changed', () => {
    const on = { on: true, minutes: 30 };
    const off = { on: false, minutes: 30 };
    expect(haltChange({ enabled: false, minutes: '30' }, on)).toEqual({ enabled: false });
    expect(haltChange({ enabled: false, minutes: '30' }, off)).toBeNull();
    expect(haltChange({ enabled: true, minutes: '30' }, on)).toBeNull();
    // Turning back on at the figure it follows does not pin it.
    expect(haltChange({ enabled: true, minutes: '30' }, off)).toEqual({ enabled: true });
    expect(haltChange({ enabled: true, minutes: '45' }, on)).toEqual({
      enabled: true,
      minutes: 45,
    });
  });

  it('refuses a figure the API would', () => {
    const on = { on: true, minutes: 30 };
    expect(haltChange({ enabled: true, minutes: '4' }, on)).toBeNull();
    expect(haltChange({ enabled: true, minutes: '241' }, on)).toBeNull();
    expect(haltChange({ enabled: true, minutes: '' }, on)).toBeNull();
  });
});

describe('live and trackable', () => {
  it('is live while scheduled or running and not handed over', () => {
    expect(isLiveTrip({ status: 'SCHEDULED' })).toBe(true);
    expect(isLiveTrip({ status: 'IN_TRANSIT' })).toBe(true);
    expect(isLiveTrip({ status: 'IN_TRANSIT', deliveredAt: at(1) })).toBe(false);
    expect(isLiveTrip({ status: 'DELIVERED' })).toBe(false);
  });

  it('offers Track Live only while the load is moving', () => {
    expect(canTrackLive({ status: 'IN_TRANSIT' })).toBe(true);
    expect(canTrackLive({ status: 'SCHEDULED' })).toBe(false);
    expect(canTrackLive({ status: 'IN_TRANSIT', deliveredAt: at(1) })).toBe(false);
    expect(canTrackLive({ status: 'CANCELLED' })).toBe(false);
    expect(canTrackLive(null)).toBe(false);
  });
});
