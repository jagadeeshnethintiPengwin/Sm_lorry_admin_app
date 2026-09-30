import React from 'react';

import { NewTripScreen } from './NewTripScreen';

/**
 * NEW BOOKING — a request raised on a customer's behalf (a phone call, a
 * walk-in), saved as pending for Review & Assign. The web panel's
 * `/bookings/new`.
 *
 * New Trip's form in its booking mode: the customer (found, or added inline
 * through "Other"), the route with its geocoded points, the load and the
 * pickup date — without the vehicle and driver, which Review & Assign asks
 * for. Saving opens that review, where the booking can be dispatched at once
 * or left for later.
 */
export const NewBookingScreen: React.FC = () => <NewTripScreen mode="booking" />;
