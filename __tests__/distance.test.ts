/**
 * Trip distances: the one adapter every screen reads a trip's kilometres
 * through, and the formatters that are the only way a figure or an arrival
 * time reaches the screen.
 */
import {
  arrivalLabel,
  distanceOf,
  durationLabel,
  formatEta,
  formatKm,
  formatPlanned,
  formatRemaining,
  kmProgress,
  type TripDistance,
} from '../src/utils/distance';

const summary = (over: Partial<TripDistance> = {}): TripDistance => ({
  plannedKm: 620,
  plannedEstimated: false,
  coveredKm: 128.4,
  remainingKm: 491.6,
  percent: 21,
  etaAt: '2026-09-29T11:00:00.000Z',
  etaMinutes: 737,
  paceKph: 40,
  stage: 'on-the-way',
  ...over,
});

describe('formatKm', () => {
  it('shows a dash when there is no figure', () => {
    expect(formatKm(null)).toBe('—');
    expect(formatKm(undefined)).toBe('—');
    expect(formatKm(Number.NaN)).toBe('—');
    // No "≈ —": an estimate of nothing is still nothing.
    expect(formatKm(null, { approx: true })).toBe('—');
  });

  it('keeps one decimal under 100 km, without a trailing .0', () => {
    expect(formatKm(0)).toBe('0 km');
    expect(formatKm(12)).toBe('12 km');
    expect(formatKm(12.04)).toBe('12 km');
    expect(formatKm(12.34)).toBe('12.3 km');
    expect(formatKm(99.94)).toBe('99.9 km');
  });

  it('rounds to whole kilometres from 100, grouped the Indian way', () => {
    // 99.96 rounds up to 100.0 — which is the whole-number side.
    expect(formatKm(99.96)).toBe('100 km');
    expect(formatKm(100)).toBe('100 km');
    expect(formatKm(620.4)).toBe('620 km');
    expect(formatKm(1234.5)).toBe('1,235 km');
    expect(formatKm(123456)).toBe('1,23,456 km');
    expect(formatKm(1234567)).toBe('12,34,567 km');
  });

  it('marks an estimate and can leave the unit off', () => {
    expect(formatKm(45.2, { approx: true })).toBe('≈ 45.2 km');
    expect(formatKm(1500, { approx: true })).toBe('≈ 1,500 km');
    expect(formatKm(12.5, { unit: false })).toBe('12.5');
    expect(formatKm(45, { approx: true, unit: false })).toBe('≈ 45');
  });

  it('never shows a negative distance', () => {
    expect(formatKm(-3)).toBe('0 km');
  });
});

describe('formatEta', () => {
  // Local times, so the test reads the same in any time zone. 29 Sep 2026 is a Tuesday.
  const now = new Date(2026, 8, 29, 14, 0);

  it('gives a time of day for today, rounded to five minutes', () => {
    expect(formatEta(new Date(2026, 8, 29, 16, 28), now)).toBe('Arrives ~4:30 PM');
    expect(formatEta(new Date(2026, 8, 29, 16, 32).toISOString(), now)).toBe(
      'Arrives ~4:30 PM',
    );
    expect(formatEta(new Date(2026, 8, 29, 14, 3), now)).toBe('Arrives ~2:05 PM');
  });

  it('says tomorrow, then the weekday, then the date', () => {
    expect(formatEta(new Date(2026, 8, 30, 9, 8), now)).toBe('Arrives tomorrow ~9:10 AM');
    const sunday = new Date(2026, 8, 27, 12, 0);
    expect(formatEta(new Date(2026, 8, 29, 10, 14), sunday)).toBe('Arrives Tue ~10:15 AM');
    expect(formatEta(new Date(2026, 9, 5, 10, 15), now)).toBe('Arrives Mon ~10:15 AM');
    expect(formatEta(new Date(2026, 9, 6, 8, 0), now)).toBe('Arrives 6 Oct ~8:00 AM');
  });

  it('carries the rounding across midnight and spells noon and midnight', () => {
    expect(formatEta(new Date(2026, 8, 29, 23, 58), now)).toBe('Arrives tomorrow ~12:00 AM');
    expect(formatEta(new Date(2026, 8, 29, 12, 0), now)).toBe('Arrives ~12:00 PM');
  });

  it('is null without a readable time', () => {
    expect(formatEta(null, now)).toBeNull();
    expect(formatEta(undefined, now)).toBeNull();
    expect(formatEta('', now)).toBeNull();
    expect(formatEta('not a date', now)).toBeNull();
  });
});

describe('durationLabel', () => {
  it('reads minutes, hours and days', () => {
    expect(durationLabel(0)).toBe('0 m');
    expect(durationLabel(45)).toBe('45 m');
    expect(durationLabel(59.6)).toBe('1 h');
    expect(durationLabel(120)).toBe('2 h');
    expect(durationLabel(130)).toBe('2 h 10 m');
    expect(durationLabel(1440)).toBe('1 d');
    expect(durationLabel(1530)).toBe('1 d 1 h');
  });

  it('shows a dash without a figure', () => {
    expect(durationLabel(null)).toBe('—');
    expect(durationLabel(undefined)).toBe('—');
    expect(durationLabel(-5)).toBe('—');
  });
});

describe('distanceOf', () => {
  it("takes the server's summary as sent", () => {
    const d = summary();
    expect(distanceOf({ distance: d, distanceKm: 999, coveredKm: 1 })).toEqual(d);
  });

  it('prefers any source carrying the summary over legacy fields', () => {
    // An older tracking read without `distance`, and a trip record with it.
    const tracking = { status: 'IN_TRANSIT', distanceKm: 600, coveredKm: 10, progress: 2 };
    const record = { distance: summary() };
    expect(distanceOf(tracking, record)).toEqual(summary());
    // The first of several summaries wins.
    const board = { distance: summary({ etaMinutes: 900, paceKph: 40 }) };
    expect(distanceOf(null, record, board).etaMinutes).toBe(737);
  });

  it('builds the same shape from the legacy fields', () => {
    expect(distanceOf({ status: 'IN_TRANSIT', distanceKm: 620, coveredKm: 128.44 })).toEqual({
      plannedKm: 620,
      plannedEstimated: false,
      coveredKm: 128.4,
      remainingKm: 491.6,
      percent: 21,
      etaAt: null,
      etaMinutes: null,
      paceKph: null,
      stage: 'on-the-way',
    });
    expect(distanceOf({ status: 'SCHEDULED', distanceKm: 620, coveredKm: 0 }).stage).toBe(
      'scheduled',
    );
  });

  it("never falls back to the booking's distance", () => {
    const trip = { status: 'IN_TRANSIT', distanceKm: 0, coveredKm: 5, booking: { distanceKm: 300 } };
    const d = distanceOf(trip);
    expect(d.plannedKm).toBeNull();
    expect(d.remainingKm).toBeNull();
    expect(d.percent).toBe(0);
    expect(d.coveredKm).toBe(5);
  });

  it('caps percent at 99 until delivered, and 100 once delivered', () => {
    const overshot = distanceOf({ status: 'IN_TRANSIT', distanceKm: 620, coveredKm: 700 });
    expect(overshot.percent).toBe(99);
    expect(overshot.remainingKm).toBe(0);
    expect(overshot.stage).toBe('arriving');

    expect(distanceOf({ distance: summary({ percent: 100 }) }).percent).toBe(99);
    expect(distanceOf({ distance: summary({ percent: -4 }) }).percent).toBe(0);
    expect(
      distanceOf({ distance: summary({ percent: 140, stage: 'delivered' }) }).percent,
    ).toBe(100);
  });

  it('reads a handed-over trip as delivered, with nothing left and no ETA', () => {
    const legacy = distanceOf({
      status: 'IN_TRANSIT',
      deliveredAt: '2026-09-29T10:00:00Z',
      distanceKm: 620,
      coveredKm: 610,
    });
    expect(legacy).toMatchObject({ stage: 'delivered', percent: 100, remainingKm: 0 });

    const sent = distanceOf({ distance: summary({ stage: 'delivered', remainingKm: 3 }) });
    expect(sent).toMatchObject({ percent: 100, remainingKm: 0, etaAt: null, etaMinutes: null });
  });

  it('sanitises a malformed summary rather than trusting it', () => {
    const d = distanceOf({
      distance: {
        plannedKm: 0,
        plannedEstimated: true,
        coveredKm: -2,
        remainingKm: 50,
        percent: 'x',
        etaAt: 'soon',
        stage: 'teleporting',
      },
    });
    // No plan: nothing left to count down, and no estimate to mark.
    expect(d).toMatchObject({
      plannedKm: null,
      plannedEstimated: false,
      coveredKm: 0,
      remainingKm: null,
      percent: 0,
      etaAt: null,
      stage: 'scheduled',
    });
  });

  it('reads nothing as nothing planned', () => {
    expect(distanceOf()).toMatchObject({
      plannedKm: null,
      coveredKm: 0,
      remainingKm: null,
      percent: 0,
      stage: 'scheduled',
    });
    expect(distanceOf(null, undefined).percent).toBe(0);
  });
});

describe('composed lines', () => {
  it('writes covered against planned', () => {
    // Each side follows the formatter's own rule: whole from 100, a decimal under.
    expect(kmProgress(summary())).toBe('128 / 620 km');
    expect(kmProgress(summary({ coveredKm: 45.64 }))).toBe('45.6 / 620 km');
    expect(
      kmProgress(summary({ plannedKm: 45, plannedEstimated: true, coveredKm: 12.5 })),
    ).toBe('12.5 / ≈ 45 km');
    expect(kmProgress(summary({ plannedKm: null, coveredKm: 12.5 }))).toBe('12.5 km covered');
  });

  it('marks planned and remaining as estimates when the plan is one', () => {
    const d = summary({ plannedKm: 45.3, remainingKm: 32.8, plannedEstimated: true });
    expect(formatPlanned(d)).toBe('≈ 45.3 km');
    expect(formatRemaining(d)).toBe('≈ 32.8 km');
    expect(formatRemaining(d, false)).toBe('≈ 32.8');
    expect(formatRemaining(summary({ remainingKm: null }))).toBe('—');
  });

  it('says when the lorry arrives only while it is on the road', () => {
    const now = new Date(2026, 8, 29, 14, 0);
    const eta = new Date(2026, 8, 29, 16, 10).toISOString();
    expect(arrivalLabel(summary({ etaAt: eta, etaMinutes: 130 }), now)).toBe(
      'Arrives ~4:10 PM · in 2 h 10 m',
    );
    expect(arrivalLabel(summary({ etaAt: eta, etaMinutes: null }), now)).toBe('Arrives ~4:10 PM');
    expect(arrivalLabel(summary({ stage: 'arriving' }), now)).toBe('Arriving at the drop');
    expect(arrivalLabel(summary({ stage: 'delivered' }), now)).toBeNull();
    expect(arrivalLabel(summary({ stage: 'scheduled' }), now)).toBeNull();
    expect(arrivalLabel(summary({ etaAt: null }), now)).toBeNull();
  });
});
