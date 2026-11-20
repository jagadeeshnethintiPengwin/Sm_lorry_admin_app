import { apiClient } from './api.client';
import type { FyMonth, TripMonth } from '@utils/financialYear';

/**
 * `GET /reports/dashboard` — the counts the dashboard is built from.
 *
 * The screen carried these as literals: 42 vehicles, 38 drivers, 124
 * customers, 1,284 delivered, "+3 this month", "98% on-time". They were the
 * design mock's numbers, so every owner opening the app saw the same fleet,
 * whatever they actually owned — and the figures never moved.
 */
export type DashboardSummary = {
  totalVehicles: number;
  totalDrivers: number;
  totalCustomers: number;
  activeTrips: number;
  completedTrips: number;
  pendingBookings: number;
  fleet: { inTrip: number; available: number; maintenance: number };
  drivers: { online: number; onTrip: number; offline: number };
};

/** One bar of the THIS WEEK chart. */
export type TripsPerDay = {
  date: string;
  completed: number;
  active: number;
};

export type TopCustomer = {
  id: string;
  company: string;
  trips: number;
};

/** The financial-year dashboard — the same figures the web admin summarises. */
export type FinancialYear = {
  fy: { startYear: number; label: string; from: string; to: string };
  availableFYs: Array<{ startYear: number; label: string }>;
  kpis: {
    totalRevenue: number;
    totalExpenses: number;
    netProfit: number;
    marginPct: number;
    tripsCompleted: number;
    tripsCancelled: number;
    totalTrips: number;
    bookings: number;
    activeCustomers: number;
    avgFare: number;
    totalDistanceKm: number;
  };
  /*
   * The rest of the same answer, which this type used to drop on the floor:
   * the month-by-month P&L behind the chart and table, the customers the
   * revenue came from, and where the expenses went. Optional because an older
   * API build answered without them.
   */
  months?: FyMonth[];
  topCustomers?: Array<{
    id: string;
    company: string;
    revenue: number;
    trips: number;
  }>;
  expenseByCategory?: Array<{ category: string; amount: number }>;
};

/** One month of `GET /reports/trips-per-month` — the last six, oldest first. */
export type { TripMonth } from '@utils/financialYear';

/** A report table row — shape varies by kind, read by path where drawn. */
export type ReportRow = Record<string, unknown>;

export const reportService = {
  async dashboard(): Promise<DashboardSummary> {
    const { data } = await apiClient.get<DashboardSummary>('/reports/dashboard');
    return data;
  },

  async tripsPerDay(): Promise<TripsPerDay[]> {
    const { data } = await apiClient.get<TripsPerDay[]>('/reports/trips-per-day');
    return Array.isArray(data) ? data : [];
  },

  async topCustomers(): Promise<TopCustomer[]> {
    const { data } = await apiClient.get<TopCustomer[]>('/reports/top-customers');
    /* `trips` is a SQL count, which can arrive as a string; the bars need a number. */
    return Array.isArray(data)
      ? data.map(row => ({ ...row, trips: Number(row.trips) || 0 }))
      : [];
  },

  /** `GET /reports/trips-per-month` — trips raised per month, the last six. */
  async tripsPerMonth(): Promise<TripMonth[]> {
    const { data } = await apiClient.get<TripMonth[]>('/reports/trips-per-month');
    return Array.isArray(data) ? data : [];
  },

  /**
   * The financial-year dashboard; `fy` is a start year, else the current one.
   * Read through `financialYearOf`, so a missing figure is a zero and a
   * missing list is empty rather than a crash on the Reports screen.
   */
  async financialYear(fy?: number): Promise<FinancialYear> {
    const { data } = await apiClient.get<unknown>(
      `/reports/financial-year${fy ? `?fy=${fy}` : ''}`,
    );
    return financialYearOf(data);
  },

  /** Rows for one report — trips, invoice, vehicles, drivers, customers. */
  async table(kind: string): Promise<ReportRow[]> {
    const { data } = await apiClient.get<unknown>(`/reports/table/${kind}`);
    if (Array.isArray(data)) {
      return data as ReportRow[];
    }
    const items = (data as { items?: unknown })?.items;
    return Array.isArray(items) ? (items as ReportRow[]) : [];
  },
};

/** A finite number, or 0 — SQL sums can arrive as strings or nulls. */
const num = (value: unknown): number => {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
};

const objectOf = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};

const rowsOf = (value: unknown): Array<Record<string, unknown>> =>
  Array.isArray(value)
    ? value.filter((row): row is Record<string, unknown> => Boolean(row) && typeof row === 'object')
    : [];

/**
 * The financial-year answer, checked.
 *
 * It was returned as it came, and the Reports screen read `kpis.totalRevenue`,
 * `fy.label` and `months.map` straight off it — an error body or an older
 * build's shape threw on the first of them. Every figure is a number (0 when
 * missing or unreadable), every list a list, every label a string.
 */
export function financialYearOf(data: unknown): FinancialYear {
  const row = objectOf(data);
  const fy = objectOf(row.fy);
  const kpis = objectOf(row.kpis);
  return {
    fy: {
      startYear: num(fy.startYear),
      label: String(fy.label ?? ''),
      from: String(fy.from ?? ''),
      to: String(fy.to ?? ''),
    },
    availableFYs: rowsOf(row.availableFYs).map(item => ({
      startYear: num(item.startYear),
      label: String(item.label ?? ''),
    })),
    kpis: {
      totalRevenue: num(kpis.totalRevenue),
      totalExpenses: num(kpis.totalExpenses),
      netProfit: num(kpis.netProfit),
      marginPct: num(kpis.marginPct),
      tripsCompleted: num(kpis.tripsCompleted),
      tripsCancelled: num(kpis.tripsCancelled),
      totalTrips: num(kpis.totalTrips),
      bookings: num(kpis.bookings),
      activeCustomers: num(kpis.activeCustomers),
      avgFare: num(kpis.avgFare),
      totalDistanceKm: num(kpis.totalDistanceKm),
    },
    months: rowsOf(row.months).map(m => ({
      key: String(m.key ?? ''),
      label: String(m.label ?? ''),
      revenue: num(m.revenue),
      expenses: num(m.expenses),
      profit: num(m.profit),
      completed: num(m.completed),
      cancelled: num(m.cancelled),
    })),
    topCustomers: rowsOf(row.topCustomers).map(c => ({
      id: String(c.id ?? ''),
      company: String(c.company ?? ''),
      revenue: num(c.revenue),
      trips: num(c.trips),
    })),
    expenseByCategory: rowsOf(row.expenseByCategory).map(e => ({
      category: String(e.category ?? ''),
      amount: num(e.amount),
    })),
  };
}
