import { amountOf } from './money';

/**
 * A customer account's business with the office — its shipments, what it has
 * been billed, and the bills and delivery photos it holds — as the customer
 * screens read it from `customers/:id/stats`, `/bookings` and `/wallet`.
 */

export type CustomerStats = {
  totalShipments: number;
  activeShipments: number;
  completedShipments: number;
  pendingShipments: number;
  /** Trips still running — scheduled, or delivered and awaiting sign-off. */
  liveTrips?: number;
};

export type ShipmentStatus = 'PENDING' | 'APPROVED' | 'COMPLETED' | 'REJECTED' | 'CANCELLED';

/** One row of `GET customers/:id/bookings`. */
export type CustomerShipment = {
  id: string;
  reference: string;
  pickupPlace: string;
  dropPlace: string;
  material?: string | null;
  weightTons?: string | number | null;
  status: ShipmentStatus | string;
  fareEstimate?: string | number | null;
  createdAt: string;
  pickupAt?: string | null;
  trip?: { id: string; reference: string; status: string } | null;
};

export type CustomerShipments = { items: CustomerShipment[]; totalBilled: number };

export const EMPTY_SHIPMENTS: CustomerShipments = { items: [], totalBilled: 0 };

/** How a booking's state reads on a shipment row. */
export function shipmentTone(status: string | null | undefined): 'green' | 'gold' | 'red' | 'navy' {
  switch (String(status ?? '').toUpperCase()) {
    case 'COMPLETED':
      return 'green';
    case 'APPROVED':
      return 'gold';
    case 'REJECTED':
    case 'CANCELLED':
      return 'red';
    default:
      return 'navy';
  }
}

/** `Granite · 12 t` — the load line under a shipment's route. */
export function loadLine(shipment: Pick<CustomerShipment, 'material' | 'weightTons'>): string {
  const weight = amountOf(shipment.weightTons);
  return [shipment.material?.trim() || null, weight > 0 ? `${weight} t` : null]
    .filter(Boolean)
    .join(' · ');
}

/** The stats strip, never undefined — every figure defaults to zero. */
export function statsOf(stats: Partial<CustomerStats> | null | undefined, fallbackTotal = 0): CustomerStats {
  return {
    totalShipments: amountOf(stats?.totalShipments ?? fallbackTotal),
    activeShipments: amountOf(stats?.activeShipments),
    completedShipments: amountOf(stats?.completedShipments),
    pendingShipments: amountOf(stats?.pendingShipments),
  };
}

// ------------------------------------------------------------------ wallet

export type WalletBill = {
  id: string;
  name: string;
  kind: string;
  thumbUrl: string | null;
  filedAt: string;
};

export type WalletPhoto = {
  id: string;
  name: string;
  thumbUrl: string | null;
  capturedAt: string;
};

export type WalletShipment = {
  reference: string;
  route?: { from: string; to: string } | null;
  bills: WalletBill[];
  photos: WalletPhoto[];
};

export type CustomerWallet = {
  totals: { documents: number; shipments: number; photos: number; bills: number };
  shipments: WalletShipment[];
};

/** A bill or photo with the shipment it came from, ready for a flat list. */
export type WalletItem = {
  id: string;
  name: string;
  /** `INVOICE`, `LR`… for a bill; `POD` for a delivery photo. */
  kind: string;
  reference: string;
  url: string | null;
  at: string;
  isImage: boolean;
};

const IMAGE_NAME = /\.(jpg|jpeg|png|webp|gif|heic|heif|bmp)(\?|$)/i;

/**
 * The wallet as two flat lists — the bills the customer uploaded and the
 * delivery photos they hold — each tagged with its shipment, newest first as
 * the server sent them.
 */
export function flattenWallet(wallet: CustomerWallet | null | undefined): {
  bills: WalletItem[];
  photos: WalletItem[];
} {
  const bills: WalletItem[] = [];
  const photos: WalletItem[] = [];
  for (const ship of wallet?.shipments ?? []) {
    for (const bill of ship.bills ?? []) {
      bills.push({
        id: bill.id,
        name: bill.name,
        kind: bill.kind,
        reference: ship.reference,
        url: bill.thumbUrl,
        at: bill.filedAt,
        isImage: IMAGE_NAME.test(`${bill.name} ${bill.thumbUrl ?? ''}`),
      });
    }
    for (const photo of ship.photos ?? []) {
      photos.push({
        id: photo.id,
        name: photo.name,
        kind: 'POD',
        reference: ship.reference,
        url: photo.thumbUrl,
        at: photo.capturedAt,
        // A delivery photo is a photograph whatever its name says.
        isImage: true,
      });
    }
  }
  return { bills, photos };
}
