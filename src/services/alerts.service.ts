import { apiClient } from './api.client';
import type { OpenDeviation, OpenReplacement } from '@utils/alertOffers';
import type { Separation } from '@utils/separations';

/**
 * The office's open alerts — the lists that decide which notifications still
 * need an answer, and the driver-away alarm.
 *
 * Kept out of `fleet.service` on purpose: these are read on a timer from more
 * than one place, and a file of their own keeps that polling surface small and
 * obvious.
 */

/** One notification as the feed and the dashboard read it. */
export type FeedNotification = {
  id: string;
  category: string;
  title: string;
  detail: string;
  link: string | null;
  imageUrl?: string | null;
  readAt: string | null;
  createdAt: string;
};

const listOf = <T>(data: unknown): T[] => {
  if (Array.isArray(data)) {
    return data as T[];
  }
  const items = (data as { items?: unknown } | null)?.items;
  return Array.isArray(items) ? (items as T[]) : [];
};

export const alertsService = {
  /** `GET /trips/route-deviations` — trips off route, still waiting on a ruling. */
  async openDeviations(): Promise<OpenDeviation[]> {
    const { data } = await apiClient.get<unknown>('/trips/route-deviations');
    return listOf<OpenDeviation>(data);
  },

  /** `GET /trips/replacement-requests` — handovers a driver asked for, unanswered. */
  async openReplacements(): Promise<OpenReplacement[]> {
    const { data } = await apiClient.get<unknown>(
      '/trips/replacement-requests',
    );
    return listOf<OpenReplacement>(data);
  },

  /** `GET /trips/separations` — live trips whose driver is away from the lorry. */
  async separations(): Promise<Separation[]> {
    const { data } = await apiClient.get<unknown>('/trips/separations');
    return listOf<Separation>(data);
  },

  /**
   * `GET /notifications?limit=` — the newest few, for the dashboard's card.
   *
   * The server clamps whatever it parses, so a small limit is a cheap read.
   */
  async recent(limit: number): Promise<FeedNotification[]> {
    const { data } = await apiClient.get<unknown>('/notifications', {
      params: { limit },
    });
    return listOf<FeedNotification>(data).slice(0, limit);
  },

  /** `GET /notifications/unread-count`. */
  async unreadCount(): Promise<number> {
    const { data } = await apiClient.get<{ count?: number }>(
      '/notifications/unread-count',
    );
    return Number(data?.count) || 0;
  },

  /**
   * `POST /notifications/:id/read`, and never a failure the caller has to
   * handle.
   *
   * Marking read rides along with opening the notification — a row tap, the
   * in-app banner, a push. The operator asked to see the trip, not to mark
   * anything, so a failed mark must never stand between them and it; the
   * unread dot simply stays until the next try.
   */
  async markReadQuietly(id: string | null | undefined): Promise<boolean> {
    if (!id) {
      return false;
    }
    try {
      await apiClient.post(`/notifications/${encodeURIComponent(id)}/read`, {});
      return true;
    } catch {
      return false;
    }
  },
};
