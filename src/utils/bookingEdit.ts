/**
 * Editing a booking from the office — any field, at any stage — and reading
 * back who changed what.
 *
 * The office corrects bookings long after they were placed: a weighbridge slip
 * after delivery, a drop address fixed mid-trip, a receiver who changed. The
 * server takes any subset of the booking's fields (`PATCH /bookings/:id`,
 * whitelisted, unknown fields refused), records each real change with who made
 * it, re-plans the road when the route moves, and tells the customer and the
 * driver. Everything the edit screen decides lives here so it can be tested
 * without a phone:
 *
 *   - the form as it opens, read off the booking (`bookingEditFormOf`);
 *   - what typing or picking a place, or choosing a vehicle type, does to it;
 *   - what Save sends — only what changed — and why the server would refuse
 *     it, said before it is sent (`planBookingEdit`);
 *   - the note over the form for a trip already on the road or delivered,
 *     and the confirmation once it is saved (`bookingSavedMessage`);
 *   - the change history, formatted for people (`GET /bookings/:id/changes`).
 *
 * Times are India time throughout, worked out by offset rather than the
 * phone's zone or `Intl`, so an office phone set to another zone — or a test
 * runner in UTC — reads the same day and hour as the server's notices.
 *
 * Pure: no React, no network.
 */
import { BOOKING_DOC_SET, tripDocumentsOf, type TripDocumentRow } from './tripDocuments';
import { receiverProblems } from './receiver';

/* ------------------------------------------------------------- the limits */

/** The server's limits (`UpdateBookingDto`), so a refusal is said before Save. */
export const BOOKING_TEXT_MAX = 190;
export const PLACE_MIN = 4;
export const MATERIAL_MIN = 2;
export const VEHICLE_TYPE_MIN = 2;
export const WEIGHT_MIN = 0.1;
export const WEIGHT_MAX = 1000;

/* ---------------------------------------------------------- small readers */

const rec = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' ? (value as Record<string, unknown>) : {};

const text = (value: unknown): string =>
  typeof value === 'string' ? value : value == null ? '' : String(value);

/** Trimmed, with blank as null — how the server compares text. */
const tidy = (value: unknown): string | null => {
  const trimmed = text(value).trim();
  return trimmed ? trimmed : null;
};

/* ------------------------------------------------------------- India time */

const IST_OFFSET_MS = 330 * 60_000;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const timeOf = (value: unknown): number => {
  if (value instanceof Date) {
    return value.getTime();
  }
  return typeof value === 'string' && value ? Date.parse(value) : NaN;
};

/** `2026-10-03T10:00:00Z` → `2026-10-03` — the day in India; blank if unreadable. */
export function istDayOf(value: unknown): string {
  const at = timeOf(value);
  return Number.isFinite(at) ? new Date(at + IST_OFFSET_MS).toISOString().slice(0, 10) : '';
}

/** `2026-10-03T10:00:00Z` → `15:30` — the clock in India; blank if unreadable. */
export function istTimeOf(value: unknown): string {
  const at = timeOf(value);
  return Number.isFinite(at) ? new Date(at + IST_OFFSET_MS).toISOString().slice(11, 16) : '';
}

/** An India day and clock (`2026-10-05`, `14:00`) as the instant the API stores. */
export function istInstant(day: string, time: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !/^\d{2}:\d{2}$/.test(time)) {
    return null;
  }
  const at = Date.parse(`${day}T${time}:00+05:30`);
  return Number.isFinite(at) ? new Date(at).toISOString() : null;
}

/** `14:05` → `2:05 pm`; anything else as given. */
export function timeLabel(time: string): string {
  const m = /^(\d{2}):(\d{2})$/.exec(time);
  if (!m) {
    return time;
  }
  const hour = Number(m[1]);
  return `${hour % 12 || 12}:${m[2]} ${hour < 12 ? 'am' : 'pm'}`;
}

/** `3 Oct 2026, 4:30 pm IST` — when a change was made, as the office reads it. */
export function istStamp(value: unknown): string {
  const at = timeOf(value);
  if (!Number.isFinite(at)) {
    return '';
  }
  const d = new Date(at + IST_OFFSET_MS);
  const clock = timeLabel(d.toISOString().slice(11, 16));
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}, ${clock} IST`;
}

/* ------------------------------------------------------------- time slots */

/**
 * The pickup windows — the same keys the customer app stores in `timeSlot`,
 * so a slot chosen here reads the same on the customer's phone. Choosing one
 * does not move the pickup time: the web panel keeps the two apart.
 */
export const TIME_SLOTS: ReadonlyArray<{ value: string; label: string }> = [
  { value: 'early-morning', label: 'Early Morning (5-8 AM)' },
  { value: 'morning', label: 'Morning (8-11 AM)' },
  { value: 'noon', label: 'Noon (11 AM-2 PM)' },
  { value: 'afternoon', label: 'Afternoon (2-5 PM)' },
  { value: 'evening', label: 'Evening (5-8 PM)' },
  { value: 'night', label: 'Night (8-11 PM)' },
];

/** `afternoon` → `Afternoon (2-5 PM)`; a slot typed elsewhere reads as written. */
export function slotLabel(value: unknown): string {
  const raw = text(value).trim();
  return TIME_SLOTS.find(slot => slot.value === raw)?.label ?? raw;
}

/** The customer app's package types, by the value it stores — the web panel's list. */
export const PACKAGE_TYPES: ReadonlyArray<{ value: string; label: string }> = [
  { value: 'bundles', label: 'Bundles' },
  { value: 'bags', label: 'Bags / Sacks' },
  { value: 'boxes', label: 'Boxes / Cartons' },
  { value: 'pallets', label: 'Pallets' },
  { value: 'drums', label: 'Drums / Barrels' },
  { value: 'loose', label: 'Loose Load' },
  { value: 'other', label: 'Other' },
];

/**
 * A picker's choices, the web panel's way: "Not set" first, then a stored
 * value the list does not know as `… (current)` — so opening the form never
 * changes it by itself — then the list.
 */
export function slugChoices(
  list: ReadonlyArray<{ value: string; label: string }>,
  current: string,
): Array<{ value: string; label: string }> {
  const now = current.trim();
  return [
    { value: '', label: 'Not set' },
    ...(now && !list.some(option => option.value === now)
      ? [{ value: now, label: `${now} (current)` }]
      : []),
    ...list.map(option => ({ value: option.value, label: option.label })),
  ];
}

/* --------------------------------------------------------------- the form */

export type Pin = { lat: number; lng: number };
export type RouteEnd = 'pickup' | 'drop';

/**
 * The form, every value a string as the inputs hold it.
 *
 * `pickupPin`/`dropPin` are the map points behind each address: the stored
 * ones as the form opens, a new one when a suggestion is picked, none once
 * the place or the address is retyped by hand (see `typePlace`,
 * `typeAddress`). The expected delivery is a day and a clock, both blank when
 * there is none.
 */
export type BookingEditForm = {
  pickupPlace: string;
  pickupAddress: string;
  pickupPin: Pin | null;
  dropPlace: string;
  dropAddress: string;
  dropPin: Pin | null;
  vehicleType: string;
  vehicleTypeId: string;
  material: string;
  weightTons: string;
  units: string;
  packageType: string;
  pickupDay: string;
  pickupTime: string;
  timeSlot: string;
  expectedDay: string;
  expectedTime: string;
  senderName: string;
  senderPhone: string;
  receiverName: string;
  receiverPhone: string;
  notes: string;
};

/** What `PATCH /bookings/:id` takes — every field optional. */
export type BookingEditBody = Partial<{
  pickupPlace: string;
  pickupAddress: string;
  pickupLat: number;
  pickupLng: number;
  dropPlace: string;
  dropAddress: string;
  dropLat: number;
  dropLng: number;
  vehicleType: string;
  vehicleTypeId: string;
  material: string;
  weightTons: number;
  units: string;
  packageType: string;
  pickupAt: string;
  timeSlot: string;
  /** `null` clears it — the server's date check refuses a blank, not a null. */
  expectedAt: string | null;
  senderName: string;
  senderPhone: string;
  receiverName: string;
  receiverPhone: string;
  notes: string;
}>;

const pinOf = (lat: unknown, lng: unknown): Pin | null => {
  if (lat == null || lng == null || lat === '' || lng === '') {
    return null;
  }
  const la = Number(lat);
  const ln = Number(lng);
  return Number.isFinite(la) && Number.isFinite(ln) ? { lat: la, lng: ln } : null;
};

const samePin = (a: Pin | null, b: Pin | null): boolean =>
  a === b || (a !== null && b !== null && a.lat === b.lat && a.lng === b.lng);

/** `"12.50"` → `12.5`; nothing readable → blank. */
const weightText = (value: unknown): string => {
  if (value == null || value === '') {
    return '';
  }
  const n = Number(value);
  return Number.isFinite(n) ? String(n) : text(value);
};

/** The form as it opens, from `GET /bookings/:id`. */
export function bookingEditFormOf(booking: unknown): BookingEditForm {
  const b = rec(booking);
  return {
    pickupPlace: text(b.pickupPlace),
    pickupAddress: text(b.pickupAddress),
    pickupPin: pinOf(b.pickupLat, b.pickupLng),
    dropPlace: text(b.dropPlace),
    dropAddress: text(b.dropAddress),
    dropPin: pinOf(b.dropLat, b.dropLng),
    vehicleType: text(b.vehicleType),
    vehicleTypeId: text(b.vehicleTypeId),
    material: text(b.material),
    weightTons: weightText(b.weightTons),
    units: text(b.units),
    packageType: text(b.packageType),
    pickupDay: istDayOf(b.pickupAt),
    pickupTime: istTimeOf(b.pickupAt),
    timeSlot: text(b.timeSlot),
    expectedDay: istDayOf(b.expectedAt),
    expectedTime: istTimeOf(b.expectedAt),
    senderName: text(b.senderName),
    senderPhone: text(b.senderPhone),
    receiverName: text(b.receiverName),
    receiverPhone: text(b.receiverPhone),
    notes: text(b.notes),
  };
}

/* ----------------------------------------------------- what the form does */

const END = {
  pickup: { place: 'pickupPlace', address: 'pickupAddress', pin: 'pickupPin', lat: 'pickupLat', lng: 'pickupLng' },
  drop: { place: 'dropPlace', address: 'dropAddress', pin: 'dropPin', lat: 'dropLat', lng: 'dropLng' },
} as const;

/**
 * Typing the place's name by hand — the web panel's rule, as on the New
 * Booking form: the address and the map pin it came with let go, so a new
 * place is not filed under the old one's address and point. Typing the old
 * name back exactly brings both back, so a slip of the keyboard is not a new
 * route. A suggestion picked afterwards fills them again (`pickPlace`).
 */
export function typePlace(
  form: BookingEditForm,
  initial: BookingEditForm,
  end: RouteEnd,
  value: string,
): BookingEditForm {
  const k = END[end];
  const back = value.trim() === initial[k.place].trim();
  return {
    ...form,
    [k.place]: value,
    [k.address]: back ? initial[k.address] : '',
    [k.pin]: back ? initial[k.pin] : null,
  };
}

/**
 * Typing the address by hand. The stored pin goes with the old words — the
 * server's own rule, so the road is planned from the new address rather than
 * a point that may no longer match it. A pin picked moments ago from a
 * suggestion stays: adding "Gate 2" to it does not move it.
 */
export function typeAddress(
  form: BookingEditForm,
  initial: BookingEditForm,
  end: RouteEnd,
  value: string,
): BookingEditForm {
  const k = END[end];
  const pin = form[k.pin];
  return {
    ...form,
    [k.address]: value,
    [k.pin]: samePin(pin, initial[k.pin]) ? null : pin,
  };
}

/**
 * A suggestion picked: its full address and its point on the map. The column
 * holds 190 characters; a rare long Google address is cut to fit rather than
 * refused for something the office never typed.
 */
export function pickPlace(
  form: BookingEditForm,
  end: RouteEnd,
  detail: { address: string; latitude: number; longitude: number },
): BookingEditForm {
  const k = END[end];
  return {
    ...form,
    [k.address]: text(detail.address).slice(0, BOOKING_TEXT_MAX),
    [k.pin]: pinOf(detail.latitude, detail.longitude) ?? form[k.pin],
  };
}

/** A catalogue type chosen: its name, and its id for the catalogue match. */
export function chooseVehicleType(
  form: BookingEditForm,
  option: { id?: string | null; name: string },
): BookingEditForm {
  return { ...form, vehicleType: option.name, vehicleTypeId: text(option.id) };
}

/** The expected delivery cleared — sent as `null`, which the server reads as none. */
export const clearExpected = (form: BookingEditForm): BookingEditForm => ({
  ...form,
  expectedDay: '',
  expectedTime: '',
});

export type RouteNote = {
  /** `warn` asks the office to look; `info` only says how things stand. */
  tone: 'warn' | 'good' | 'info';
  text: string;
};

/**
 * The line under an address: whether the map point behind it stays, is new,
 * or goes — what decides how the server plans the road.
 */
export function routeNoteOf(
  form: BookingEditForm,
  initial: BookingEditForm,
  end: RouteEnd,
): RouteNote {
  const k = END[end];
  const pin = form[k.pin];
  const before = initial[k.pin];
  if (pin && !samePin(pin, before)) {
    return { tone: 'good', text: 'New map pin from the suggestion picked.' };
  }
  if (pin) {
    return { tone: 'info', text: 'Pinned on the map.' };
  }
  if (before) {
    return {
      tone: 'warn',
      text: 'The old map pin will be cleared — the road is planned from the new address.',
    };
  }
  return { tone: 'info', text: 'No map pin — the road is planned from the address.' };
}

/* --------------------------------------------------------- what Save sends */

/** The form fields a Save can be refused on, each with its own message. */
export type BookingEditField = Exclude<keyof BookingEditForm, 'pickupPin' | 'dropPin' | 'expectedTime'>;

export type BookingEditPlan = {
  /** What `PATCH /bookings/:id` is sent — only what changed. */
  body: BookingEditBody;
  /** Why the server would refuse it, by field — empty when it would not. */
  errors: Partial<Record<BookingEditField, string>>;
  /** What changed, in the server's own labels — "Weight", "Receiver". */
  changed: string[];
  /** Something was touched — a change to send, or one the office must fix first. */
  dirty: boolean;
};

/** The optional text fields — a blank clears them on the server (bar the receiver, below). */
type OptionalTextField =
  | 'units'
  | 'packageType'
  | 'timeSlot'
  | 'senderName'
  | 'senderPhone'
  | 'receiverName'
  | 'receiverPhone'
  | 'notes';

/** Each with the server's label and its own "too long" sentence. */
const OPTIONAL_TEXT: ReadonlyArray<{ field: OptionalTextField; label: string; tooLong: string }> = [
  { field: 'units', label: 'Units', tooLong: 'Keep the units under 190 characters' },
  { field: 'packageType', label: 'Package type', tooLong: 'That package type is too long' },
  { field: 'timeSlot', label: 'Time slot', tooLong: 'That time slot is too long' },
  { field: 'senderName', label: 'Sender', tooLong: "The sender's name is too long" },
  { field: 'senderPhone', label: 'Sender phone', tooLong: "The sender's number is too long" },
  { field: 'receiverName', label: 'Receiver', tooLong: "The receiver's name is too long" },
  { field: 'receiverPhone', label: 'Receiver phone', tooLong: "The receiver's number is too long" },
  { field: 'notes', label: 'Instructions', tooLong: 'Keep the instructions under 190 characters' },
];

/** `4,5` or ` 4.5 ` → 4.5; blank or rubbish → NaN. */
const parseTonnes = (value: string): number => {
  const cleaned = value.trim().replace(',', '.');
  return cleaned ? Number(cleaned) : NaN;
};

/**
 * Compares the form with the booking as it opened and works out the request.
 *
 * Only what changed is sent; the server compares again and records nothing
 * for a value that did not move. The route follows the web panel's rules:
 *
 * - **Addresses.** A blank address is not sent when its place changed — the
 *   server files the new place as the address, as a new booking does.
 *   Blanked with the place left alone it is refused instead, rather than the
 *   save quietly keeping the old one.
 * - **Coordinates** go only when a suggestion was picked, and only when they
 *   moved. A place typed by hand sends none, and the server drops the old pin
 *   and works the route out from the new words.
 * - **Expected delivery** cleared is sent as `null`.
 *
 * The checks are the server's, applied to what would be sent: a required
 * field (the places, the vehicle type, the material, the pickup date) cannot
 * be blanked, lengths and the weight's range are its limits, and its own
 * sentences are used where it has one. A field that was not touched is not
 * checked — the server would not check it either.
 */
export function planBookingEdit(
  initial: BookingEditForm,
  form: BookingEditForm,
): BookingEditPlan {
  const body: BookingEditBody = {};
  const errors: BookingEditPlan['errors'] = {};
  const changed: string[] = [];

  /* The route, one end at a time. */
  (['pickup', 'drop'] as const).forEach(end => {
    const k = END[end];
    const name = end === 'pickup' ? 'Pickup' : 'Drop';
    const place = tidy(form[k.place]);
    const address = tidy(form[k.address]);
    const pin = form[k.pin];
    const placeChanged = place !== tidy(initial[k.place]);
    const addressChanged = address !== tidy(initial[k.address]);
    const pinChanged = pin !== null && !samePin(pin, initial[k.pin]);
    if (placeChanged) {
      changed.push(name);
      if (!place) {
        errors[k.place] = `Enter the ${end} point`;
      } else if (place.length < PLACE_MIN || place.length > BOOKING_TEXT_MAX) {
        errors[k.place] = `Enter the ${end} point (${PLACE_MIN}–${BOOKING_TEXT_MAX} characters)`;
      } else {
        body[k.place] = place;
      }
    }
    // Blank under a new place: not sent — the server files the place as the address.
    if (addressChanged && (address || !placeChanged)) {
      changed.push(`${name} address`);
      if (!address) {
        errors[k.address] = `Enter the ${end} address`;
      } else if (address.length < PLACE_MIN || address.length > BOOKING_TEXT_MAX) {
        errors[k.address] = `Enter the ${end} address (${PLACE_MIN}–${BOOKING_TEXT_MAX} characters)`;
      } else {
        body[k.address] = address;
      }
    }
    // Only a picked point that moved; a held one stays on the server as it is.
    if (pin && pinChanged) {
      body[k.lat] = pin.lat;
      body[k.lng] = pin.lng;
    }
  });

  /* The vehicle type: the name the paperwork prints, and the catalogue id. */
  const vehicleType = tidy(form.vehicleType);
  if (vehicleType !== tidy(initial.vehicleType)) {
    changed.push('Vehicle type');
    if (!vehicleType || vehicleType.length < VEHICLE_TYPE_MIN) {
      errors.vehicleType = 'Choose a vehicle type';
    } else {
      body.vehicleType = vehicleType.slice(0, BOOKING_TEXT_MAX);
    }
  }
  if (tidy(form.vehicleTypeId) !== tidy(initial.vehicleTypeId)) {
    body.vehicleTypeId = (tidy(form.vehicleTypeId) ?? '').slice(0, BOOKING_TEXT_MAX);
  }

  /* The load. */
  const material = tidy(form.material);
  if (material !== tidy(initial.material)) {
    changed.push('Material');
    if (!material || material.length < MATERIAL_MIN) {
      errors.material = 'Enter what is being carried';
    } else if (material.length > BOOKING_TEXT_MAX) {
      errors.material = `Keep the material under ${BOOKING_TEXT_MAX} characters`;
    } else {
      body.material = material;
    }
  }

  const weightNow = form.weightTons.trim();
  const tonnes = parseTonnes(weightNow);
  const tonnesBefore = parseTonnes(initial.weightTons);
  // `12.50` for `12.5` is not a change; rubbish typed over rubbish still is.
  if (weightNow !== initial.weightTons.trim() && tonnes !== tonnesBefore) {
    changed.push('Weight');
    if (!Number.isFinite(tonnes)) {
      errors.weightTons = 'Enter the weight in tonnes';
    } else if (tonnes < WEIGHT_MIN) {
      errors.weightTons = 'The weight must be at least 0.1 tonnes';
    } else if (tonnes > WEIGHT_MAX) {
      errors.weightTons = 'That weight is more than any lorry carries';
    } else {
      body.weightTons = tonnes;
    }
  }

  /* The pickup: an India day and clock, sent as one instant. */
  if (form.pickupDay !== initial.pickupDay || form.pickupTime !== initial.pickupTime) {
    changed.push('Pickup date');
    const at = istInstant(form.pickupDay, form.pickupTime || '00:00');
    if (!at) {
      errors.pickupDay = 'Choose a pickup date';
    } else {
      body.pickupAt = at;
    }
  }

  /*
   * The expected delivery: an India day and clock, sent as one instant — or,
   * cleared, as `null` (the server's date check refuses a blank but lets null
   * through, and reads it as cleared). Half of one is refused, as the web
   * panel's date-and-time box refuses it.
   */
  if (form.expectedDay !== initial.expectedDay || form.expectedTime !== initial.expectedTime) {
    changed.push('Expected delivery');
    if (!form.expectedDay && !form.expectedTime) {
      body.expectedAt = null;
    } else {
      const at = istInstant(form.expectedDay, form.expectedTime);
      if (!at) {
        errors.expectedDay = 'Choose a full date and time, or clear it';
      } else {
        body.expectedAt = at;
      }
    }
  }

  /*
   * Except the receiver: the driver calls this person at the drop and hands
   * the load over, so New Booking and New Trip require a name and a mobile.
   * Edit let either be blanked (and saved, "cleared" in the history) — the
   * web's bug B5, which the app had too. A receiver that is touched is held
   * to the same checks as on those forms; one left alone is not re-checked.
   */
  const receiver = receiverProblems({
    name: form.receiverName ?? '',
    phone: form.receiverPhone ?? '',
  });

  /* Everything optional: a blank is sent as "" and clears it. */
  OPTIONAL_TEXT.forEach(({ field, label, tooLong }) => {
    const now = tidy(form[field]);
    if (now === tidy(initial[field])) {
      return;
    }
    changed.push(label);
    if (now && now.length > BOOKING_TEXT_MAX) {
      errors[field] = tooLong;
    } else {
      body[field] = now ?? '';
    }
  });

  /*
   * Touch either half of the receiver and both must stand — a name typed in
   * over a booking that never had a number still leaves the driver no one to
   * call.
   */
  const receiverTouched = (['receiverName', 'receiverPhone'] as const).some(
    field => tidy(form[field]) !== tidy(initial[field]),
  );
  if (receiverTouched) {
    ([
      ['receiverName', receiver.name],
      ['receiverPhone', receiver.phone],
    ] as const).forEach(([field, problem]) => {
      if (problem) {
        errors[field] = problem;
        delete body[field];
      }
    });
  }

  return {
    body,
    errors,
    changed,
    dirty: Object.keys(body).length > 0 || Object.keys(errors).length > 0,
  };
}

/* ------------------------------------------------- the note over the form */

export type EditNotice = {
  /** `alert` for a trip on the road or delivered; `info` otherwise. */
  tone: 'alert' | 'info';
  title: string | null;
  text: string;
};

/**
 * Who hears about the edit, said before Save.
 *
 * The office may change anything at any stage, so what matters is who is
 * told: the customer always; the driver while the trip is theirs — not once
 * the load is handed over or the trip called off, which is the server's rule
 * for who it notifies.
 */
export function editNoticeOf(booking: unknown): EditNotice {
  const b = rec(booking);
  const trip = b.trip ? rec(b.trip) : null;
  const status = text(trip?.status).toUpperCase();
  const driverName = tidy(rec(rec(trip?.driver).user).name);
  const theDriver = driverName ? `the driver (${driverName})` : 'the driver';
  if (trip && (trip.deliveredAt || status === 'DELIVERED' || text(b.status).toUpperCase() === 'COMPLETED')) {
    return {
      tone: 'alert',
      title: 'This load is already delivered',
      text: 'You can still correct anything. The customer will be told what changed, and the change is kept on the trip timeline.',
    };
  }
  if (trip && status === 'IN_TRANSIT') {
    return {
      tone: 'alert',
      title: 'This trip is on the road',
      text: `The customer and ${theDriver} will be told what changed. A new pickup or drop re-plans the road distance.`,
    };
  }
  if (trip && status !== 'CANCELLED') {
    return {
      tone: 'info',
      title: null,
      text: `The customer and ${theDriver} will be told what changed.`,
    };
  }
  return { tone: 'info', title: null, text: 'The customer will be told what changed.' };
}

/* -------------------------------------------------------- once it is saved */

/** What a save sent, in the web panel's words and order — its change log's labels. */
const SAVED_LABELS: ReadonlyArray<[keyof BookingEditBody, string]> = [
  ['pickupPlace', 'Pickup'],
  ['dropPlace', 'Drop'],
  ['vehicleType', 'Vehicle type'],
  ['material', 'Material'],
  ['units', 'Units'],
  ['packageType', 'Package type'],
  ['timeSlot', 'Time slot'],
  ['senderName', 'Sender'],
  ['senderPhone', 'Sender phone'],
  ['receiverName', 'Receiver'],
  ['receiverPhone', 'Receiver phone'],
  ['notes', 'Instructions'],
  ['pickupAddress', 'Pickup address'],
  ['dropAddress', 'Drop address'],
  ['weightTons', 'Weight'],
  ['pickupAt', 'Pickup date'],
  ['expectedAt', 'Expected delivery'],
];

/**
 * The line Review Booking and Trip Details show once a save went through —
 * the web panel's: `Booking #SMB214 updated — Weight, Receiver. The customer
 * and driver have been told.` A pick that moved only the map pin says so.
 * The driver is told while the trip is theirs: not once it is delivered or
 * cancelled, and not before there is one.
 */
export function bookingSavedMessage({
  reference,
  body,
  trip,
}: {
  reference: string;
  body: BookingEditBody;
  /** `booking.trip` — its status and `deliveredAt`. */
  trip: unknown;
}): string {
  const sent = SAVED_LABELS.filter(([field]) => field in body).map(([, label]) => label);
  const labels = sent.length || !Object.keys(body).length ? sent : ['Map pin'];
  const t = trip ? rec(trip) : null;
  const status = text(t?.status).toUpperCase();
  const driverTold =
    t !== null && status !== 'CANCELLED' && !(t.deliveredAt || status === 'DELIVERED');
  return (
    `Booking #${reference} updated — ${labels.join(', ')}. ` +
    (driverTold ? 'The customer and driver have been told.' : 'The customer has been told.')
  );
}

/* ---------------------------------------------------------- the papers */

/**
 * The papers filed against the booking itself, for Review Booking's
 * documents section — every one editable, since the office may correct the
 * booking's papers at any stage (`/bookings/:id/documents`). One with no name
 * is called by the booking's word for its type ("Other"), as on the web panel.
 */
export function bookingDocumentsOf(documents: unknown): TripDocumentRow[] {
  const named = new Map(
    (Array.isArray(documents) ? documents : []).map(row => [
      text(rec(row).id),
      text(rec(row).name).trim(),
    ]),
  );
  return tripDocumentsOf({ tripId: '', bookingDocuments: documents }).map(doc => ({
    ...doc,
    name: named.get(doc.id) || BOOKING_DOC_SET.meta[doc.kind].label,
    editable: true,
    origin: 'booking' as const,
  }));
}

/** The booking a trip came from — its id, else its reference — for Edit and history. */
export function bookingKeyOfTrip(trip: unknown): string {
  const t = rec(trip);
  const b = rec(t.booking);
  return tidy(t.bookingId) ?? tidy(b.id) ?? tidy(b.reference) ?? '';
}

/* ------------------------------------------------------ the change history */

export type BookingFieldChange = {
  field: string;
  label: string;
  from: string | null;
  to: string | null;
};

/** One save that changed something, as `GET /bookings/:id/changes` lists it. */
export type BookingChangeEntry = {
  id: string;
  actorRole: 'customer' | 'office';
  actorName: string | null;
  changes: BookingFieldChange[];
  summary: string;
  createdAt: string | null;
};

const asChange = (value: unknown): BookingFieldChange | null => {
  const c = rec(value);
  const label = tidy(c.label) ?? tidy(c.field);
  if (!label) {
    return null;
  }
  return { field: text(c.field), label, from: tidy(c.from), to: tidy(c.to) };
};

/**
 * The history as the API sent it, checked: a bare array or `{ items }`, rows
 * without an id dropped, newest first whatever order they came in.
 */
export function readBookingChanges(raw: unknown): BookingChangeEntry[] {
  const rows = Array.isArray(raw) ? raw : Array.isArray(rec(raw).items) ? (rec(raw).items as unknown[]) : [];
  const entries = rows
    .map(rec)
    .filter(row => row.id != null)
    .map<BookingChangeEntry>(row => ({
      id: String(row.id),
      actorRole: text(row.actorRole).toLowerCase() === 'customer' ? 'customer' : 'office',
      actorName: tidy(row.actorName),
      changes: (Array.isArray(row.changes) ? row.changes : [])
        .map(asChange)
        .filter((c): c is BookingFieldChange => c !== null),
      summary: text(row.summary).trim(),
      createdAt: typeof row.createdAt === 'string' ? row.createdAt : null,
    }));
  const at = (entry: BookingChangeEntry) => {
    const t = timeOf(entry.createdAt);
    return Number.isFinite(t) ? t : 0;
  };
  return entries.sort((a, b) => at(b) - at(a));
}

/** `Office · Ravi Kumar`, `Customer · Sri Sai Traders`, or just the side. */
export function changeWho(entry: Pick<BookingChangeEntry, 'actorRole' | 'actorName'>): string {
  const side = entry.actorRole === 'customer' ? 'Customer' : 'Office';
  return entry.actorName ? `${side} · ${entry.actorName}` : side;
}

export type ChangeLine = {
  key: string;
  label: string;
  from: string | null;
  to: string | null;
  /** The whole line in words — for screen readers and anywhere it is said at once. */
  sentence: string;
};

/** A stored value as people read it — a slot key becomes its window. */
const readable = (field: string, value: string | null): string | null =>
  value !== null && field === 'timeSlot' ? slotLabel(value) : value;

/**
 * Each field the save changed, from → to: `Weight: 3 t → 4.5 t`,
 * `Units: set to 25 bundles`, `Receiver phone: cleared (was 98480 22110)`.
 * A save that recorded no field list falls back to its one-line summary.
 */
export function changeLines(entry: Pick<BookingChangeEntry, 'id' | 'changes' | 'summary'>): ChangeLine[] {
  if (!entry.changes.length) {
    return entry.summary
      ? [{ key: `${entry.id}-summary`, label: entry.summary, from: null, to: null, sentence: entry.summary }]
      : [];
  }
  return entry.changes.map((change, index) => {
    const from = readable(change.field, change.from);
    const to = readable(change.field, change.to);
    const sentence =
      from && to
        ? `${change.label}: ${from} → ${to}`
        : to
          ? `${change.label}: set to ${to}`
          : from
            ? `${change.label}: cleared (was ${from})`
            : `${change.label}: cleared`;
    return { key: `${entry.id}-${change.field || index}-${index}`, label: change.label, from, to, sentence };
  });
}
