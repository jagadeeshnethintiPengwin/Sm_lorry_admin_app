/**
 * Editing a booking from the office: the form read off the booking, what
 * typing and picking do to it, what Save sends (only what changed, by the web
 * panel's route rules), the server's checks said first, who is told, the
 * confirmation once saved, and the change history as people read it.
 */
import {
  PACKAGE_TYPES,
  TIME_SLOTS,
  bookingDocumentsOf,
  bookingEditFormOf,
  bookingKeyOfTrip,
  bookingSavedMessage,
  changeLines,
  changeWho,
  chooseVehicleType,
  clearExpected,
  editNoticeOf,
  istDayOf,
  istInstant,
  istStamp,
  istTimeOf,
  pickPlace,
  planBookingEdit,
  readBookingChanges,
  routeNoteOf,
  slotLabel,
  slugChoices,
  timeLabel,
  typeAddress,
  typePlace,
  type BookingEditForm,
} from '../src/utils/bookingEdit';

const BOOKING = {
  id: 'bk_1',
  reference: 'SMB214',
  status: 'APPROVED',
  pickupPlace: 'Kompally',
  pickupAddress: 'Kompally, Hyderabad, Telangana',
  pickupLat: 17.5361,
  pickupLng: 78.4867,
  dropPlace: 'Vijayawada',
  dropAddress: 'Benz Circle, Vijayawada',
  dropLat: null,
  dropLng: null,
  vehicleType: '14 Feet Truck',
  vehicleTypeId: 'truck-14ft',
  material: 'Steel pipes',
  weightTons: '12.50',
  units: '25 bundles',
  packageType: null,
  // 9:00 am in India on 5 Oct.
  pickupAt: '2026-10-05T03:30:00.000Z',
  timeSlot: 'morning',
  expectedAt: '2026-10-07T00:00:00.000Z',
  senderName: 'Rajesh Kumar',
  senderPhone: '+91 98111 43210',
  receiverName: 'Anita Sharma',
  receiverPhone: '+91 98123 45678',
  notes: null,
};

const opened = (over: Record<string, unknown> = {}): BookingEditForm =>
  bookingEditFormOf({ ...BOOKING, ...over });

const plan = (change: (form: BookingEditForm, initial: BookingEditForm) => BookingEditForm) => {
  const initial = opened();
  return planBookingEdit(initial, change({ ...initial }, initial));
};

describe('India time', () => {
  it('reads the day and clock in India, whatever the instant', () => {
    expect(istDayOf('2026-10-05T03:30:00.000Z')).toBe('2026-10-05');
    expect(istTimeOf('2026-10-05T03:30:00.000Z')).toBe('09:00');
    // 8 pm UTC is already the next morning in India.
    expect(istDayOf('2026-10-05T20:00:00.000Z')).toBe('2026-10-06');
    expect(istTimeOf('2026-10-05T20:00:00.000Z')).toBe('01:30');
    expect(istDayOf('not a date')).toBe('');
    expect(istDayOf(null)).toBe('');
  });

  it('turns an India day and clock back into the instant', () => {
    expect(istInstant('2026-10-05', '09:00')).toBe('2026-10-05T03:30:00.000Z');
    expect(istInstant('2026-10-06', '01:30')).toBe('2026-10-05T20:00:00.000Z');
    expect(istInstant('', '09:00')).toBeNull();
    expect(istInstant('2026-10-05', '9am')).toBeNull();
  });

  it('says a moment the way the office reads it', () => {
    expect(istStamp('2026-10-03T11:00:00.000Z')).toBe('3 Oct 2026, 4:30 pm IST');
    expect(istStamp('2026-10-02T18:45:00.000Z')).toBe('3 Oct 2026, 12:15 am IST');
    expect(istStamp('')).toBe('');
    expect(timeLabel('14:05')).toBe('2:05 pm');
    expect(timeLabel('00:30')).toBe('12:30 am');
    expect(timeLabel('12:00')).toBe('12:00 pm');
  });
});

describe('the form as it opens', () => {
  it('reads every field off the booking', () => {
    const form = opened();
    expect(form).toMatchObject({
      pickupPlace: 'Kompally',
      pickupPin: { lat: 17.5361, lng: 78.4867 },
      dropPin: null,
      vehicleTypeId: 'truck-14ft',
      // `12.50` from the decimal column, shown as the number it is.
      weightTons: '12.5',
      packageType: '',
      pickupDay: '2026-10-05',
      pickupTime: '09:00',
      expectedDay: '2026-10-07',
      expectedTime: '05:30',
      notes: '',
    });
  });

  it('is not a change until something is changed', () => {
    const initial = opened();
    const result = planBookingEdit(initial, { ...initial });
    expect(result).toEqual({ body: {}, errors: {}, changed: [], dirty: false });
  });
});

describe('what Save sends', () => {
  it('sends only the fields that changed', () => {
    const result = plan(form => ({ ...form, weightTons: '14', receiverName: 'Suresh' }));
    expect(result.body).toEqual({ weightTons: 14, receiverName: 'Suresh' });
    expect(result.changed).toEqual(['Weight', 'Receiver']);
    expect(result.dirty).toBe(true);
  });

  /*
   * The receiver is required, as on New Booking and New Trip: the driver calls
   * them at the drop. Edit let both be blanked and saved as "cleared" (web B5,
   * in the app too). Found end to end on SMB23.
   */
  it('refuses to blank the receiver, and holds a changed one to the form checks', () => {
    const blank = plan(form => ({ ...form, receiverName: '', receiverPhone: '' }));
    expect(blank.body).toEqual({});
    expect(blank.errors).toEqual({
      receiverName: "Enter the receiver's name",
      receiverPhone: "Enter the receiver's mobile number",
    });
    expect(plan(form => ({ ...form, receiverPhone: '12345' })).errors).toEqual({
      receiverPhone: 'A mobile number is 10 digits',
    });
    // A name typed over a booking that never had a number still needs one.
    const noNumber = planBookingEdit(
      { ...opened(), receiverName: '', receiverPhone: '' },
      { ...opened(), receiverName: 'Ravi Teja', receiverPhone: '' },
    );
    expect(noNumber.errors).toEqual({ receiverPhone: "Enter the receiver's mobile number" });
    // The sender may still be cleared.
    expect(plan(form => ({ ...form, senderName: '' })).errors).toEqual({});
  });

  it('does not count the same weight written another way', () => {
    expect(plan(form => ({ ...form, weightTons: '12.50' })).body).toEqual({});
    expect(plan(form => ({ ...form, weightTons: '4,5' })).body).toEqual({ weightTons: 4.5 });
  });

  it('refuses a weight the server would refuse, in its words', () => {
    const errorFor = (weightTons: string) =>
      plan(form => ({ ...form, weightTons })).errors.weightTons;
    expect(errorFor('')).toBe('Enter the weight in tonnes');
    expect(errorFor('heavy')).toBe('Enter the weight in tonnes');
    expect(errorFor('0.05')).toBe('The weight must be at least 0.1 tonnes');
    expect(errorFor('1001')).toBe('That weight is more than any lorry carries');
    expect(errorFor('1000')).toBeUndefined();
  });

  it('never blanks a required field — it says so instead of sending', () => {
    const result = plan(form => ({ ...form, material: '  ', vehicleType: '' }));
    expect(result.body).toEqual({});
    expect(result.errors).toEqual({
      material: 'Enter what is being carried',
      vehicleType: 'Choose a vehicle type',
    });
    // Touched, so Save can be pressed and the reasons shown.
    expect(result.dirty).toBe(true);
  });

  it('clears an optional field with a blank, and trims what is typed', () => {
    const result = plan(form => ({ ...form, units: '', notes: '  Call before 9  ' }));
    expect(result.body).toEqual({ units: '', notes: 'Call before 9' });
    expect(result.changed).toEqual(['Units', 'Instructions']);
  });

  it('refuses text over the server’s limit', () => {
    const result = plan(form => ({ ...form, senderName: 'x'.repeat(191) }));
    expect(result.errors.senderName).toBe("The sender's name is too long");
    expect(result.body).toEqual({});
  });

  it('sends a moved pickup as one India-time instant', () => {
    const result = plan(form => ({ ...form, pickupDay: '2026-10-06', pickupTime: '14:30' }));
    expect(result.body).toEqual({ pickupAt: '2026-10-06T09:00:00.000Z' });
    expect(result.changed).toEqual(['Pickup date']);
  });

  it('sends the expected delivery as one India-time instant — its day, its time or both', () => {
    // A new day keeps the time it had.
    expect(plan(form => ({ ...form, expectedDay: '2026-10-09' })).body).toEqual({
      expectedAt: '2026-10-09T00:00:00.000Z',
    });
    expect(plan(form => ({ ...form, expectedTime: '18:00' })).body).toEqual({
      expectedAt: '2026-10-07T12:30:00.000Z',
    });
    const initial = opened({ expectedAt: null });
    const set = planBookingEdit(initial, {
      ...initial,
      expectedDay: '2026-10-09',
      expectedTime: '14:30',
    });
    expect(set.body).toEqual({ expectedAt: '2026-10-09T09:00:00.000Z' });
    expect(set.changed).toEqual(['Expected delivery']);
  });

  it('refuses half an expected delivery, as the web panel’s date-and-time box does', () => {
    const initial = opened({ expectedAt: null });
    const half = planBookingEdit(initial, { ...initial, expectedDay: '2026-10-09' });
    expect(half.body).toEqual({});
    expect(half.errors.expectedDay).toBe('Choose a full date and time, or clear it');
    expect(half.dirty).toBe(true);
  });

  it('clears the expected delivery with null', () => {
    const initial = opened();
    const cleared = planBookingEdit(initial, clearExpected({ ...initial }));
    expect(cleared.body).toEqual({ expectedAt: null });
    expect(cleared.changed).toEqual(['Expected delivery']);
    expect(cleared.dirty).toBe(true);
    // Nothing to clear on a booking without one.
    const none = opened({ expectedAt: null });
    expect(planBookingEdit(none, clearExpected({ ...none })).body).toEqual({});
  });

  it('sends the catalogue name and id together for a new vehicle type', () => {
    const result = plan(form =>
      chooseVehicleType(form, { id: 'trailer-22ft', name: '22 Ft Trailer' }),
    );
    expect(result.body).toEqual({ vehicleType: '22 Ft Trailer', vehicleTypeId: 'trailer-22ft' });
    expect(result.changed).toEqual(['Vehicle type']);
  });

  it('sends a chosen slot alone — the pickup time stays where it was', () => {
    const result = plan(form => ({ ...form, timeSlot: 'afternoon' }));
    expect(result.body).toEqual({ timeSlot: 'afternoon' });
    expect(result.changed).toEqual(['Time slot']);
    expect(plan(form => ({ ...form, timeSlot: '' })).body).toEqual({ timeSlot: '' });
  });

  it('offers the package types and slots the web panel does, keeping one it does not know', () => {
    expect(PACKAGE_TYPES.map(option => option.value)).toEqual([
      'bundles',
      'bags',
      'boxes',
      'pallets',
      'drums',
      'loose',
      'other',
    ]);
    const packages = slugChoices(PACKAGE_TYPES, '');
    expect(packages[0]).toEqual({ value: '', label: 'Not set' });
    expect(packages).toHaveLength(8);
    expect(slugChoices(PACKAGE_TYPES, 'bags').slice(0, 2)).toEqual([
      { value: '', label: 'Not set' },
      { value: 'bundles', label: 'Bundles' },
    ]);
    expect(slugChoices(PACKAGE_TYPES, ' Crates ').slice(0, 2)).toEqual([
      { value: '', label: 'Not set' },
      { value: 'Crates', label: 'Crates (current)' },
    ]);
    expect(slugChoices(TIME_SLOTS, 'after lunch')[1]).toEqual({
      value: 'after lunch',
      label: 'after lunch (current)',
    });
    expect(plan(form => ({ ...form, packageType: 'bags' })).body).toEqual({ packageType: 'bags' });
  });
});

describe('the route', () => {
  it('lets the address and pin go when the place is typed by hand', () => {
    const initial = opened();
    const form = typePlace({ ...initial }, initial, 'pickup', 'Kompalli');
    expect(form).toMatchObject({ pickupPlace: 'Kompalli', pickupAddress: '', pickupPin: null });
    const result = planBookingEdit(initial, form);
    // The blank address is not sent: the server files the new place as it.
    expect(result.body).toEqual({ pickupPlace: 'Kompalli' });
    expect(result.errors).toEqual({});
    expect(result.changed).toEqual(['Pickup']);
  });

  it('brings the address and pin back when the old name is typed back', () => {
    const initial = opened();
    const typed = typePlace({ ...initial }, initial, 'pickup', 'Kompalli');
    const back = typePlace(typed, initial, 'pickup', ' Kompally ');
    expect(back.pickupAddress).toBe('Kompally, Hyderabad, Telangana');
    expect(back.pickupPin).toEqual({ lat: 17.5361, lng: 78.4867 });
    expect(planBookingEdit(initial, back).body).toEqual({});
  });

  it('sends a typed address under a typed place', () => {
    const initial = opened();
    let form = typePlace({ ...initial }, initial, 'pickup', 'Medchal');
    form = typeAddress(form, initial, 'pickup', 'NH44, Medchal');
    expect(planBookingEdit(initial, form).body).toEqual({
      pickupPlace: 'Medchal',
      pickupAddress: 'NH44, Medchal',
    });
  });

  it('lets the stored pin go when the address is retyped by hand', () => {
    const initial = opened();
    const form = typeAddress({ ...initial }, initial, 'pickup', 'Plot 12, Kompally X Roads');
    expect(form.pickupPin).toBeNull();
    expect(planBookingEdit(initial, form).body).toEqual({
      pickupAddress: 'Plot 12, Kompally X Roads',
    });
    expect(routeNoteOf(form, initial, 'pickup').tone).toBe('warn');
  });

  it('sends a picked suggestion’s address and point', () => {
    const initial = opened();
    let form = typePlace({ ...initial }, initial, 'drop', 'Guntur');
    form = pickPlace(form, 'drop', {
      address: 'Guntur, Andhra Pradesh, India',
      latitude: 16.3067,
      longitude: 80.4365,
    });
    expect(planBookingEdit(initial, form).body).toEqual({
      dropPlace: 'Guntur',
      dropAddress: 'Guntur, Andhra Pradesh, India',
      dropLat: 16.3067,
      dropLng: 80.4365,
    });
    expect(routeNoteOf(form, initial, 'drop')).toEqual({
      tone: 'good',
      text: 'New map pin from the suggestion picked.',
    });
  });

  it('keeps a just-picked pin when its address is refined', () => {
    const initial = opened();
    let form = pickPlace({ ...initial }, 'pickup', {
      address: 'Kompally Bus Stop, Hyderabad',
      latitude: 17.54,
      longitude: 78.49,
    });
    form = typeAddress(form, initial, 'pickup', 'Kompally Bus Stop, Gate 2, Hyderabad');
    expect(form.pickupPin).toEqual({ lat: 17.54, lng: 78.49 });
    expect(planBookingEdit(initial, form).body).toEqual({
      pickupAddress: 'Kompally Bus Stop, Gate 2, Hyderabad',
      pickupLat: 17.54,
      pickupLng: 78.49,
    });
  });

  it('sends no pin picked at the spot it already had, and cuts a long address to the column', () => {
    const initial = opened();
    const same = pickPlace({ ...initial }, 'pickup', {
      address: 'Kompally, Hyderabad, Telangana',
      latitude: 17.5361,
      longitude: 78.4867,
    });
    expect(planBookingEdit(initial, same).body).toEqual({});
    const long = pickPlace({ ...initial }, 'drop', {
      address: 'x'.repeat(250),
      latitude: 16.3,
      longitude: 80.4,
    });
    expect(long.dropAddress).toHaveLength(190);
  });

  it('refuses a place or address the server would', () => {
    const vij = plan((form, initial) => typePlace(form, initial, 'drop', 'Vij'));
    expect(vij.errors.dropPlace).toBe('Enter the drop point (4–190 characters)');
    expect(vij.errors.dropAddress).toBeUndefined();
    expect(plan((form, initial) => typePlace(form, initial, 'drop', '')).errors.dropPlace).toBe(
      'Enter the drop point',
    );
    const initial = opened();
    const blanked = typeAddress({ ...initial }, initial, 'pickup', '');
    expect(planBookingEdit(initial, blanked).errors.pickupAddress).toBe(
      'Enter the pickup address',
    );
  });

  it('says how each address stands', () => {
    const initial = opened();
    expect(routeNoteOf(initial, initial, 'pickup')).toEqual({
      tone: 'info',
      text: 'Pinned on the map.',
    });
    expect(routeNoteOf(initial, initial, 'drop').text).toBe(
      'No map pin — the road is planned from the address.',
    );
    expect(routeNoteOf(typePlace(initial, initial, 'pickup', 'Kompalli'), initial, 'pickup')).toEqual({
      tone: 'warn',
      text: 'The old map pin will be cleared — the road is planned from the new address.',
    });
  });
});

describe('once it is saved', () => {
  const ON_THE_ROAD = { status: 'IN_TRANSIT', deliveredAt: null };

  it('names what changed, in the web panel’s words and order, and who was told', () => {
    expect(
      bookingSavedMessage({
        reference: 'SMB214',
        body: { weightTons: 14, receiverName: 'Suresh' },
        trip: ON_THE_ROAD,
      }),
    ).toBe('Booking #SMB214 updated — Receiver, Weight. The customer and driver have been told.');
    expect(
      bookingSavedMessage({
        reference: 'SMB214',
        body: { vehicleType: '22 Ft Trailer', vehicleTypeId: 'trailer-22ft', expectedAt: null },
        trip: { status: 'SCHEDULED' },
      }),
    ).toBe(
      'Booking #SMB214 updated — Vehicle type, Expected delivery. The customer and driver have been told.',
    );
  });

  it('tells only the customer before a trip, once delivered, or when cancelled', () => {
    const body = { notes: 'Call first' };
    const customerOnly = 'Booking #SMB214 updated — Instructions. The customer has been told.';
    expect(bookingSavedMessage({ reference: 'SMB214', body, trip: null })).toBe(customerOnly);
    expect(
      bookingSavedMessage({
        reference: 'SMB214',
        body,
        trip: { status: 'IN_TRANSIT', deliveredAt: '2026-10-07T10:00:00Z' },
      }),
    ).toBe(customerOnly);
    expect(bookingSavedMessage({ reference: 'SMB214', body, trip: { status: 'DELIVERED' } })).toBe(
      customerOnly,
    );
    expect(bookingSavedMessage({ reference: 'SMB214', body, trip: { status: 'CANCELLED' } })).toBe(
      customerOnly,
    );
  });

  it('says "Map pin" when a pick moved only the pin', () => {
    expect(
      bookingSavedMessage({
        reference: 'SMB214',
        body: { pickupLat: 17.54, pickupLng: 78.49 },
        trip: ON_THE_ROAD,
      }),
    ).toBe('Booking #SMB214 updated — Map pin. The customer and driver have been told.');
  });
});

describe('who is told', () => {
  it('names the driver while the trip is on the road', () => {
    expect(
      editNoticeOf({
        ...BOOKING,
        trip: { status: 'IN_TRANSIT', driver: { user: { name: 'Ramesh Kumar' } } },
      }),
    ).toEqual({
      tone: 'alert',
      title: 'This trip is on the road',
      text: 'The customer and the driver (Ramesh Kumar) will be told what changed. A new pickup or drop re-plans the road distance.',
    });
  });

  it('says a delivered load can still be corrected, and only the customer hears', () => {
    const notice = editNoticeOf({
      ...BOOKING,
      trip: { status: 'DELIVERED', deliveredAt: '2026-10-07T10:00:00Z' },
    });
    expect(notice.tone).toBe('alert');
    expect(notice.title).toBe('This load is already delivered');
    expect(notice.text).toMatch(/customer will be told/);
    expect(notice.text).not.toMatch(/driver/);
  });

  it('is a quiet line before the trip starts', () => {
    expect(editNoticeOf({ ...BOOKING, trip: { status: 'SCHEDULED' } })).toEqual({
      tone: 'info',
      title: null,
      text: 'The customer and the driver will be told what changed.',
    });
    expect(editNoticeOf({ ...BOOKING, status: 'PENDING', trip: null }).text).toBe(
      'The customer will be told what changed.',
    );
    expect(editNoticeOf({ ...BOOKING, trip: { status: 'CANCELLED' } }).text).toBe(
      'The customer will be told what changed.',
    );
  });
});

describe('the change history', () => {
  const RAW = [
    {
      id: 'c1',
      actorRole: 'customer',
      actorName: 'Sri Sai Traders',
      changes: [{ field: 'units', label: 'Units', from: null, to: '30 bundles' }],
      summary: 'Units set to 30 bundles',
      createdAt: '2026-10-02T05:00:00.000Z',
    },
    {
      id: 'c2',
      actorRole: 'office',
      actorName: 'Ravi Kumar',
      changes: [
        { field: 'weightTons', label: 'Weight', from: '12.5 t', to: '14 t' },
        { field: 'timeSlot', label: 'Time slot', from: 'morning', to: 'afternoon' },
        { field: 'receiverPhone', label: 'Receiver phone', from: '98480 22110', to: null },
      ],
      summary: 'Weight 12.5 t → 14 t · …',
      createdAt: '2026-10-03T11:00:00.000Z',
    },
    { actorRole: 'office', summary: 'no id — dropped' },
  ];

  it('reads the rows newest first, dropping any without an id', () => {
    const entries = readBookingChanges(RAW);
    expect(entries.map(e => e.id)).toEqual(['c2', 'c1']);
    expect(readBookingChanges({ items: RAW })).toHaveLength(2);
    expect(readBookingChanges(null)).toEqual([]);
  });

  it('names who made each save, and when, in India time', () => {
    const [office, customer] = readBookingChanges(RAW);
    expect(changeWho(office)).toBe('Office · Ravi Kumar');
    expect(changeWho(customer)).toBe('Customer · Sri Sai Traders');
    expect(changeWho({ actorRole: 'office', actorName: null })).toBe('Office');
    expect(istStamp(office.createdAt)).toBe('3 Oct 2026, 4:30 pm IST');
  });

  it('lists each field from → to, with slots read as their windows', () => {
    const [office, customer] = readBookingChanges(RAW);
    expect(changeLines(office).map(line => line.sentence)).toEqual([
      'Weight: 12.5 t → 14 t',
      'Time slot: Morning (8-11 AM) → Afternoon (2-5 PM)',
      'Receiver phone: cleared (was 98480 22110)',
    ]);
    expect(changeLines(customer)[0]).toMatchObject({
      label: 'Units',
      from: null,
      to: '30 bundles',
      sentence: 'Units: set to 30 bundles',
    });
  });

  it('falls back to the summary when no field list was kept', () => {
    expect(
      changeLines({ id: 'c3', changes: [], summary: 'Pickup Kompally → Medchal' }),
    ).toEqual([
      {
        key: 'c3-summary',
        label: 'Pickup Kompally → Medchal',
        from: null,
        to: null,
        sentence: 'Pickup Kompally → Medchal',
      },
    ]);
    expect(slotLabel('night')).toBe('Night (8-11 PM)');
    expect(slotLabel('After lunch')).toBe('After lunch');
  });
});

describe('the booking’s papers and keys', () => {
  it('makes every booking paper manageable', () => {
    const rows = bookingDocumentsOf([
      { id: 'd2', name: 'Invoice 88.pdf', kind: 'INVOICE', sizeBytes: 2000 },
      { id: 'd1', name: 'EWB.jpg', kind: 'EWAY', sizeBytes: 1000 },
    ]);
    // E-way bill first, as everywhere else papers are listed.
    expect(rows.map(r => [r.id, r.kind, r.editable, r.origin])).toEqual([
      ['d1', 'EWAY', true, 'booking'],
      ['d2', 'INVOICE', true, 'booking'],
    ]);
    expect(bookingDocumentsOf(undefined)).toEqual([]);
    // Unnamed, a paper is called by the booking's word for its type.
    expect(bookingDocumentsOf([{ id: 'd3', kind: 'OTHER', name: '' }])[0].name).toBe('Other');
  });

  it('finds the booking behind a trip', () => {
    expect(bookingKeyOfTrip({ bookingId: 'bk_1', booking: { id: 'bk_2' } })).toBe('bk_1');
    expect(bookingKeyOfTrip({ booking: { id: 'bk_2', reference: 'SMB1' } })).toBe('bk_2');
    expect(bookingKeyOfTrip({ booking: { reference: 'SMB1' } })).toBe('SMB1');
    expect(bookingKeyOfTrip(null)).toBe('');
  });
});
