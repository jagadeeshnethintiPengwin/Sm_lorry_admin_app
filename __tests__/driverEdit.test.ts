import {
  driverEditChanges,
  type DriverEditValues,
} from '../src/utils/driverEdit';

/**
 * A driver edit sends only what changed. Re-sending an unchanged, lapsed
 * licence expiry made every edit of that driver fail — even a phone change.
 */
describe('driverEditChanges', () => {
  const stored: DriverEditValues = {
    name: 'Ravi Kumar',
    mobile: '9876543210',
    licence: 'TS0920190001234',
    valid: '2025-01-31', // lapsed
    address: 'Kompally, Hyderabad',
    email: 'ravi@example.com',
  };

  it('sends nothing when nothing changed', () => {
    expect(driverEditChanges(stored, { ...stored })).toEqual({});
  });

  it('changes the phone without re-sending the lapsed licence', () => {
    expect(
      driverEditChanges(stored, { ...stored, mobile: '9000011111' }),
    ).toEqual({ mobile: '9000011111' });
  });

  it('sends a renewed licence expiry', () => {
    expect(
      driverEditChanges(stored, { ...stored, valid: '2031-01-31' }),
    ).toEqual({ licenceValid: '2031-01-31' });
  });

  it('ignores whitespace-only differences in the name', () => {
    expect(
      driverEditChanges(stored, { ...stored, name: ' Ravi Kumar ' }),
    ).toEqual({});
  });

  it('never sends a cleared optional field as a blank', () => {
    expect(
      driverEditChanges(stored, { ...stored, address: '  ', email: '' }),
    ).toEqual({});
  });

  it('sends each changed field under the API name', () => {
    expect(
      driverEditChanges(stored, {
        ...stored,
        name: 'Ravi K',
        licence: 'TS0920190009999',
        address: 'Medchal',
        email: 'ravi.k@example.com',
      }),
    ).toEqual({
      name: 'Ravi K',
      licenceNumber: 'TS0920190009999',
      address: 'Medchal',
      email: 'ravi.k@example.com',
    });
  });
});
