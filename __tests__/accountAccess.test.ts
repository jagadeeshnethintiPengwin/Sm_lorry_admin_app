/**
 * The account rules behind Block / Unblock / Delete on the customer and driver
 * profiles and the customer's invoice switch — the web panel's, decided once
 * so both screens and the sheets agree.
 */
import {
  DELETE_WORD,
  blockCopy,
  blockedBanner,
  customerAccessView,
  deleteConfirmed,
  deletionView,
  driverBlockAction,
  driverOnLiveTrip,
  invoicesOn,
  isBlocked,
  keptSummary,
  readDeletionPreview,
} from '../src/utils/accountAccess';

describe('isBlocked / invoicesOn', () => {
  it('is blocked only when user.active is false', () => {
    expect(isBlocked({ user: { active: false } })).toBe(true);
    expect(isBlocked({ user: { active: true } })).toBe(false);
    expect(isBlocked({ user: {} })).toBe(false);
    expect(isBlocked({})).toBe(false);
    expect(isBlocked(null)).toBe(false);
  });

  it('has invoices on unless switched off (missing means on)', () => {
    expect(invoicesOn({ invoicesEnabled: false })).toBe(false);
    expect(invoicesOn({ invoicesEnabled: true })).toBe(true);
    expect(invoicesOn({})).toBe(true);
    expect(invoicesOn(null)).toBe(true);
  });
});

describe('customerAccessView', () => {
  it('offers Block and Delete with no trip running', () => {
    expect(customerAccessView(false, { liveTrips: 0 })).toEqual({
      blockAction: 'block',
      showDelete: true,
      liveNote: null,
    });
    // An older server without the field reads as none running.
    expect(customerAccessView(false, {})).toEqual({
      blockAction: 'block',
      showDelete: true,
      liveNote: null,
    });
  });

  it('hides Block and Delete while a trip runs, and says when they return', () => {
    expect(customerAccessView(false, { liveTrips: 1 })).toEqual({
      blockAction: null,
      showDelete: false,
      liveNote: 'Block and delete return once their trip is complete',
    });
    expect(customerAccessView(false, { liveTrips: 3 }).liveNote).toBe(
      'Block and delete return once their 3 trips are complete',
    );
  });

  it('always offers Unblock, and only Delete is waiting when blocked', () => {
    expect(customerAccessView(true, { liveTrips: 1 })).toEqual({
      blockAction: 'unblock',
      showDelete: false,
      liveNote: 'Delete returns once their trip is complete',
    });
    expect(customerAccessView(true, { liveTrips: 0 })).toEqual({
      blockAction: 'unblock',
      showDelete: true,
      liveNote: null,
    });
  });

  it('waits for the stats before offering Block or Delete', () => {
    expect(customerAccessView(false, null)).toEqual({
      blockAction: null,
      showDelete: false,
      liveNote: null,
    });
    expect(customerAccessView(true, null).blockAction).toBe('unblock');
  });
});

describe('driver on a live trip', () => {
  it('takes the API’s liveTrip when it is there', () => {
    expect(driverOnLiveTrip({ liveTrip: { id: 't1', reference: 'SMT166' }, status: 'ONLINE' })).toBe(true);
    expect(driverOnLiveTrip({ liveTrip: null, status: 'ON_TRIP' })).toBe(false);
  });

  it('falls back to the ON_TRIP status (or a known running trip) without it', () => {
    expect(driverOnLiveTrip({ status: 'ON_TRIP' })).toBe(true);
    expect(driverOnLiveTrip({ status: 'ONLINE' })).toBe(false);
    expect(driverOnLiveTrip({ status: 'ONLINE' }, true)).toBe(true);
    expect(driverOnLiveTrip(null)).toBe(false);
  });

  it('offers Block only off a trip, Unblock always', () => {
    expect(driverBlockAction(false, false)).toBe('block');
    expect(driverBlockAction(false, true)).toBeNull();
    expect(driverBlockAction(true, true)).toBe('unblock');
    expect(driverBlockAction(true, false)).toBe('unblock');
  });
});

describe('block copy', () => {
  it('words the customer block the web’s way', () => {
    const copy = blockCopy('customer', 'Sri Sai Traders', false);
    expect(copy.title).toBe('Block customer?');
    // The name leads on its own (bold in the sheet), the sentence carries on.
    expect(copy.name).toBe('Sri Sai Traders');
    expect(copy.lead).toBe(
      'is signed out of the customer app at once, and cannot sign in or book until you unblock them.',
    );
    expect(copy.note).toMatch(/^Nothing is deleted/);
    expect([copy.keepLabel, copy.confirmLabel]).toEqual(['Keep active', 'Block']);
  });

  it('words the driver block, and both unblocks', () => {
    expect(blockCopy('driver', ' Ramesh ', false).name).toBe('Ramesh');
    expect(blockCopy('driver', 'Ramesh', false).lead).toBe(
      'is signed out of the driver app at once, set off duty, and cannot sign in or be given a trip until you unblock them.',
    );
    expect(blockCopy('driver', 'Ramesh', false).note).toMatch(/roster record and every trip they drove stay/);
    const unblock = blockCopy('customer', 'Sri Sai Traders', true);
    expect(unblock.title).toBe('Unblock customer?');
    expect(unblock.note).toBeNull();
    expect([unblock.keepLabel, unblock.confirmLabel]).toEqual(['Keep blocked', 'Unblock']);
    expect(unblock.name).toBe('Sri Sai Traders');
    expect(unblock.lead).toBe(
      'can sign in to the customer app and book again, with everything as it was.',
    );
    const nameless = blockCopy('driver', '', true);
    expect(nameless.name).toBe('This driver');
    expect(nameless.lead).toMatch(/^can sign in to the driver app again/);
  });

  it('says what blocked means on the profile', () => {
    expect(blockedBanner('customer', 'X')).toMatch(/cannot sign in or book/);
    expect(blockedBanner('driver', 'Ramesh')).toMatch(/^Blocked — Ramesh is signed out of the driver app/);
  });
});

describe('the delete preview', () => {
  it('reads the preview, checking every field', () => {
    expect(
      readDeletionPreview({
        canDelete: true,
        blockers: [],
        erase: false,
        company: ' Sri Sai Traders ',
        bookings: 4,
        trips: '2',
      }),
    ).toEqual({
      canDelete: true,
      blockers: [],
      erase: false,
      company: 'Sri Sai Traders',
      bookings: 4,
      trips: 2,
    });
    expect(readDeletionPreview(null)).toEqual({
      canDelete: false,
      blockers: [],
      erase: false,
      company: '',
      bookings: 0,
      trips: 0,
    });
  });

  it('treats a preview with reasons as refused, whatever its flag says', () => {
    expect(
      readDeletionPreview({ canDelete: true, blockers: ['A trip is running'] }).canDelete,
    ).toBe(false);
  });

  it('picks the face of the sheet', () => {
    const base = readDeletionPreview({ canDelete: true, company: 'X' });
    expect(deletionView(null, false)).toBe('loading');
    expect(deletionView(null, true)).toBe('failed');
    expect(deletionView({ ...base, canDelete: false, blockers: ['x'] }, false)).toBe('refused');
    expect(deletionView({ ...base, erase: true }, false)).toBe('erase');
    expect(deletionView(base, false)).toBe('keep');
  });

  it('counts what is kept', () => {
    expect(keptSummary({ bookings: 3, trips: 1 })).toBe(
      '3 bookings, 1 trip, payments and invoices — GST law needs them kept.',
    );
    expect(keptSummary({ bookings: 1, trips: 0 })).toBe(
      '1 booking, 0 trips, payments and invoices — GST law needs them kept.',
    );
  });

  it('confirms only on DELETE typed (case and spaces forgiven)', () => {
    expect(DELETE_WORD).toBe('DELETE');
    expect(deleteConfirmed('DELETE')).toBe(true);
    expect(deleteConfirmed('  delete ')).toBe(true);
    expect(deleteConfirmed('DELET')).toBe(false);
    expect(deleteConfirmed('')).toBe(false);
  });
});
