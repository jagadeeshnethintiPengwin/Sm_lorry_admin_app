/**
 * The document archive (per-kind chip counts, grouping by shipment, search by
 * trip number, the delete confirm's wording) and a customer's records (the
 * wallet flattened into bills and photos, shipment rows, the stats strip).
 */
import {
  deleteTitle,
  formatSize,
  groupByShipment,
  kindCounts,
  kindLabel,
  matchesArchiveSearch,
  type ArchiveDocument,
} from '../src/utils/documentsArchive';
import {
  flattenWallet,
  loadLine,
  shipmentTone,
  statsOf,
} from '../src/utils/customerRecords';

const docs: ArchiveDocument[] = [
  { id: '1', name: 'LR-2231.pdf', kind: 'LR', fileUrl: 'https://x/lr.pdf', trip: { reference: 'TR-88', booking: { reference: 'BK-10' } } },
  { id: '2', name: 'pod.jpg', kind: 'POD', fileUrl: 'https://x/pod.jpg', trip: { reference: 'TR-88' } },
  { id: '3', name: 'invoice.pdf', kind: 'INVOICE', fileUrl: null, booking: { reference: 'BK-11' } },
  { id: '4', name: 'misc.png', kind: 'OTHER', fileUrl: 'https://x/m.png' },
];

describe('the archive', () => {
  it('counts every kind, and the whole', () => {
    const counts = kindCounts({ LR: 2, POD: 5, BOGUS: 9 });
    expect(counts.all).toBe(7);
    expect(counts.WAYBILL).toBe(0);
    expect(counts).not.toHaveProperty('BOGUS');
  });

  it('groups by the shipment a paper is filed under, named for what it is', () => {
    const groups = groupByShipment(docs);
    expect(groups.map(g => [g.title, g.filing, g.docs.length, g.attached])).toEqual([
      ['#TR-88', 'TRIP', 2, 2],
      ['#BK-11', 'BOOKING', 1, 0],
      ['Not filed against a trip', 'UNFILED', 1, 1],
    ]);
  });

  it('finds a paper by its trip or booking number as well as its name', () => {
    expect(matchesArchiveSearch(docs[0], '#tr-88')).toBe(true);
    expect(matchesArchiveSearch(docs[0], 'bk-10')).toBe(true);
    expect(matchesArchiveSearch(docs[2], 'invoice')).toBe(true);
    expect(matchesArchiveSearch(docs[3], 'tr-88')).toBe(false);
    expect(matchesArchiveSearch(docs[3], '  ')).toBe(true);
  });

  it('labels, sizes and confirms in the office’s words', () => {
    expect(kindLabel('EWAY')).toBe('E-Way Bill');
    expect(kindLabel('?')).toBe('Document');
    expect(formatSize(240 * 1024)).toBe('240 KB');
    expect(formatSize(1.4 * 1024 * 1024)).toBe('1.4 MB');
    expect(formatSize(null)).toBe('Unknown size');
    expect(deleteTitle(['LR-2231.pdf'])).toBe('Delete "LR-2231.pdf"?');
    expect(deleteTitle(['a', 'b', 'c'])).toBe('Delete 3 documents?');
  });
});

describe('a customer’s records', () => {
  it('flattens the wallet into bills and photos, each with its shipment', () => {
    const { bills, photos } = flattenWallet({
      totals: { documents: 3, shipments: 1, photos: 1, bills: 2 },
      shipments: [
        {
          reference: 'BK-10',
          bills: [
            { id: 'b1', name: 'invoice.jpg', kind: 'INVOICE', thumbUrl: 'https://x/i.jpg', filedAt: '2026-09-01' },
            { id: 'b2', name: 'invoice.pdf', kind: 'INVOICE', thumbUrl: 'https://x/i.pdf', filedAt: '2026-09-02' },
          ],
          photos: [{ id: 'p1', name: 'drop', thumbUrl: 'https://x/p', capturedAt: '2026-09-03' }],
        },
      ],
    });
    expect(bills.map(b => [b.id, b.reference, b.isImage])).toEqual([
      ['b1', 'BK-10', true],
      ['b2', 'BK-10', false],
    ]);
    expect(photos[0]).toMatchObject({ id: 'p1', kind: 'POD', isImage: true });
    expect(flattenWallet(null)).toEqual({ bills: [], photos: [] });
  });

  it('describes a shipment row', () => {
    expect(loadLine({ material: 'Granite', weightTons: '12.00' })).toBe('Granite · 12 t');
    expect(loadLine({ material: null, weightTons: 0 })).toBe('');
    expect(shipmentTone('COMPLETED')).toBe('green');
    expect(shipmentTone('APPROVED')).toBe('gold');
    expect(shipmentTone('CANCELLED')).toBe('red');
    expect(shipmentTone('PENDING')).toBe('navy');
  });

  it('never leaves the stats strip undefined', () => {
    expect(statsOf(null, 4)).toEqual({
      totalShipments: 4,
      activeShipments: 0,
      completedShipments: 0,
      pendingShipments: 0,
    });
    expect(statsOf({ totalShipments: 9, completedShipments: 7 }).completedShipments).toBe(7);
  });
});
