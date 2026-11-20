/**
 * Where a running trip is, from its pickup milestones rather than `status`.
 *
 * The server sets IN_TRANSIT the moment the driver taps Start — before the
 * pickup. A trip still driving out to load read "In transit" on the details
 * header, the trips list, the exports and the live board. Now: started →
 * heading to pickup, REACHED_PICKUP → at pickup, PICKUP_COMPLETED (or any
 * later milestone) → in transit; the live board, which sends no timeline,
 * reads its distance summary's `to-pickup` stage instead.
 */
import type { LiveTrip } from '../src/services/fleet.service';
import { pillOf } from '../src/utils/liveFleet';
import { tripStatusText, tripsTable } from '../src/utils/listExports';
import { tripStatusMeta } from '../src/utils/fleetRecords';
import { PHASE_LABEL, tripPhase, tripStatusLabel } from '../src/utils/tripPhase';

const ev = (...stages: string[]) => stages.map(stage => ({ stage, occurredAt: '2026-10-01T10:00:00Z' }));

describe('tripPhase', () => {
  it('a started trip with no pickup milestone is heading to the pickup', () => {
    expect(tripPhase({ status: 'IN_TRANSIT', events: ev('ASSIGNED', 'STARTED') })).toBe('started');
    expect(tripStatusLabel({ status: 'IN_TRANSIT', events: ev('STARTED') })).toBe(
      'Started · heading to pickup',
    );
  });

  it('reaching the pickup puts it at the pickup', () => {
    expect(
      tripPhase({ status: 'IN_TRANSIT', events: ev('STARTED', 'REACHED_PICKUP') }),
    ).toBe('at-pickup');
  });

  it('only a confirmed pickup — or a step that follows one — is in transit', () => {
    expect(
      tripPhase({
        status: 'IN_TRANSIT',
        events: ev('STARTED', 'REACHED_PICKUP', 'PICKUP_COMPLETED'),
      }),
    ).toBe('in-transit');
    // Loaded before Start: the pickup is recorded first.
    expect(tripPhase({ status: 'IN_TRANSIT', events: ev('PICKUP_COMPLETED', 'STARTED') })).toBe(
      'in-transit',
    );
    // An office-filed drop on a trip whose pickup nobody filed.
    expect(tripPhase({ status: 'IN_TRANSIT', events: ev('STARTED', 'REACHED_DROP') })).toBe(
      'in-transit',
    );
    expect(tripPhase({ status: 'in_transit', events: [{ stage: 'pickup_completed' }] })).toBe(
      'in-transit',
    );
  });

  it('without a timeline, reads the distance summary', () => {
    expect(tripPhase({ status: 'IN_TRANSIT', distance: { coveredKm: 0, stage: 'to-pickup' } })).toBe(
      'started',
    );
    expect(
      tripPhase({ status: 'IN_TRANSIT', distance: { coveredKm: 40, plannedKm: 600, stage: 'on-the-way' } }),
    ).toBe('in-transit');
    // Nothing at all to go on: the status stands, as before.
    expect(tripPhase({ status: 'IN_TRANSIT' })).toBe('in-transit');
  });

  it('a handed-over load is awaiting completion whatever the timeline says', () => {
    expect(
      tripPhase({ status: 'IN_TRANSIT', deliveredAt: '2026-10-02T09:00:00Z', events: ev('STARTED') }),
    ).toBe('awaiting-completion');
  });

  it('settled and unknown statuses', () => {
    expect(tripPhase({ status: 'SCHEDULED', events: ev('ASSIGNED') })).toBe('scheduled');
    expect(tripPhase({ status: 'DELIVERED' })).toBe('delivered');
    expect(tripPhase({ status: 'CANCELLED' })).toBe('cancelled');
    expect(tripPhase({ status: 'ON_HOLD' })).toBeNull();
    expect(tripPhase(null)).toBeNull();
    expect(tripStatusLabel({ status: 'ON_HOLD' })).toBe('ON HOLD');
    expect(tripStatusLabel(null)).toBe('');
    expect(tripStatusLabel({ status: 'IN_TRANSIT', events: ev('STARTED') }, true)).toBe(
      'Started · to pickup',
    );
    expect(PHASE_LABEL['in-transit']).toBe('In transit');
  });
});

describe('the surfaces that word it', () => {
  it('exports say what the list says', () => {
    expect(tripStatusText({ status: 'IN_TRANSIT', events: ev('STARTED') })).toBe(
      'Started · heading to pickup',
    );
    expect(tripStatusText({ status: 'IN_TRANSIT', events: ev('STARTED', 'PICKUP_COMPLETED') })).toBe(
      'In transit',
    );
    const table = tripsTable([{ reference: 'SMT1', status: 'IN_TRANSIT', events: ev('REACHED_PICKUP') }]);
    expect(table.rows[0][6]).toBe('At pickup');
  });

  it('a lorry’s and a driver’s trip history', () => {
    expect(tripStatusMeta('IN_TRANSIT', { events: ev('STARTED') }).label).toBe('STARTED · TO PICKUP');
    expect(tripStatusMeta('IN_TRANSIT', { events: ev('REACHED_PICKUP') }).label).toBe('AT PICKUP');
    expect(tripStatusMeta('IN_TRANSIT', { events: ev('PICKUP_COMPLETED') }).label).toBe('IN TRANSIT');
    // Without the trip, the status alone — as every older caller had it.
    expect(tripStatusMeta('IN_TRANSIT')).toEqual({ label: 'IN TRANSIT', tone: 'gold' });
  });

  describe('the live board pill', () => {
    const row = (over: Partial<LiveTrip> & { events?: unknown }): LiveTrip & { events?: unknown } => ({
      tripId: 't1',
      status: 'IN_TRANSIT',
      location: { lat: 17.4, lng: 78.5 },
      ...over,
    });

    it('a lorry driving out to load is going to the pickup, not just "moving"', () => {
      const toPickup = row({
        motion: 'moving',
        speedKmph: 38,
        distance: {
          plannedKm: 600,
          plannedEstimated: false,
          coveredKm: 0,
          remainingKm: 600,
          percent: 0,
          etaAt: null,
          etaMinutes: null,
          paceKph: null,
          stage: 'to-pickup',
        },
      });
      expect(pillOf(toPickup, 'moving').label).toBe('TO PICKUP · 38 km/h');
      expect(pillOf(row({ motion: 'moving', events: ev('STARTED') }), 'moving').label).toBe(
        'TO PICKUP',
      );
    });

    it('standing at the pickup says so; a loaded lorry keeps its motion words', () => {
      expect(pillOf(row({ motion: 'parked', events: ev('REACHED_PICKUP') }), 'parked')).toEqual({
        label: 'AT PICKUP',
        kind: 'at_pickup',
      });
      expect(pillOf(row({ motion: 'moving', events: ev('PICKUP_COMPLETED') }), 'moving').label).toBe(
        'MOVING',
      );
      expect(pillOf(row({ motion: 'parked', events: ev('PICKUP_COMPLETED') }), 'parked').label).toBe(
        'PARKED',
      );
    });
  });
});
