/**
 * The office's replies to a customer's delivery report: reading the thread off
 * the API, where it stands (awaiting reply / customer replied / resolved), the
 * quick replies and the composer's limits, the IST clock, the bubble runs, and
 * which trips get a conversation at all.
 */
import {
  MAX_REPLY_CHARS,
  PROBLEM_MARK,
  applyQuickReply,
  authorLabel,
  confirmedByCustomer,
  counterOf,
  dayLabel,
  draftProblem,
  groupThread,
  isReportNotification,
  istClock,
  istDateTime,
  istFull,
  listNeedsThread,
  messageTime,
  problemMarkOf,
  quickRepliesFor,
  relativeTime,
  replyStatus,
  resolvedLine,
  showsConversation,
  statusPill,
  threadOf,
  threadResolution,
  tripResolution,
  type ReportReply,
  type ReportThread,
} from '../src/utils/reportReplies';

/** 30 Sep 2026, 12:00 IST (06:30 UTC). */
const NOW = Date.parse('2026-09-30T06:30:00.000Z');

const reply = (
  author: 'OFFICE' | 'CUSTOMER',
  createdAt: string,
  over: Partial<ReportReply> = {},
): ReportReply => ({
  id: `${author}-${createdAt}`,
  author,
  authorName: author === 'OFFICE' ? 'Ravi' : 'Sri Sai Traders',
  message: 'Hello',
  createdAt,
  ...over,
});

const thread = (
  replies: ReportReply[],
  resolvedAt: string | null = null,
  resolvedBy: string | null = null,
): ReportThread => ({ replies, resolvedAt, resolvedBy });

describe('threadOf', () => {
  it('reads the API thread, oldest first', () => {
    const t = threadOf({
      replies: [
        {
          id: 'b',
          author: 'CUSTOMER',
          authorName: 'Asha',
          message: ' Thanks ',
          createdAt: '2026-09-30T06:10:00.000Z',
        },
        {
          id: 'a',
          author: 'OFFICE',
          authorName: 'Ravi',
          message: 'Sorry about that',
          createdAt: '2026-09-30T06:00:00.000Z',
        },
      ],
      resolvedAt: '2026-09-30T06:20:00.000Z',
      resolvedBy: 'Ravi',
    });
    expect(t.replies.map(r => r.id)).toEqual(['a', 'b']);
    expect(t.replies[1].message).toBe('Thanks');
    expect(t.resolvedAt).toBe('2026-09-30T06:20:00.000Z');
    expect(t.resolvedBy).toBe('Ravi');
  });

  it('drops messages without text or a readable time, and survives junk', () => {
    const t = threadOf({
      replies: [
        {
          id: 'x',
          author: 'OFFICE',
          message: '   ',
          createdAt: '2026-09-30T06:00:00Z',
        },
        { id: 'y', author: 'OFFICE', message: 'Hi', createdAt: 'not a date' },
        null,
        { author: 'SOMEONE', message: 'Hi', createdAt: '2026-09-30T06:00:00Z' },
      ],
      resolvedAt: 'soon',
    });
    expect(t.replies).toHaveLength(1);
    // An unknown author is drawn as the office's; a missing id gets one.
    expect(t.replies[0].author).toBe('OFFICE');
    expect(t.replies[0].id).toBe('reply-3');
    expect(t.resolvedAt).toBeNull();
    expect(threadOf(null)).toEqual({
      replies: [],
      resolvedAt: null,
      resolvedBy: null,
    });
    expect(threadOf('nope').replies).toEqual([]);
  });
});

describe('resolution', () => {
  it('comes from the thread, or from the trip record before it loads', () => {
    expect(
      threadResolution(thread([], '2026-09-30T06:00:00Z', 'Ravi')),
    ).toEqual({
      at: '2026-09-30T06:00:00Z',
      by: 'Ravi',
    });
    expect(threadResolution(thread([]))).toBeNull();
    expect(threadResolution(null)).toBeNull();
    expect(
      tripResolution({
        customerReportResolvedAt: '2026-09-30T06:00:00Z',
        customerReportResolvedBy: 'Meena',
      }),
    ).toEqual({ at: '2026-09-30T06:00:00Z', by: 'Meena' });
    expect(tripResolution({ customerReportResolvedAt: null })).toBeNull();
    expect(tripResolution(null)).toBeNull();
  });

  it('says who resolved it and when, in IST', () => {
    expect(resolvedLine({ at: '2026-09-30T06:00:00Z', by: 'Ravi' }, NOW)).toBe(
      'Resolved by Ravi · 30 Sep, 11:30 am',
    );
    expect(resolvedLine({ at: '2026-09-30T06:00:00Z', by: null }, NOW)).toBe(
      'Resolved · 30 Sep, 11:30 am',
    );
    expect(resolvedLine(null, NOW)).toBe('Resolved');
  });
});

describe('replyStatus and the status pill', () => {
  const office = reply('OFFICE', '2026-09-30T05:00:00Z');
  const customer = reply('CUSTOMER', '2026-09-30T05:30:00Z');

  it('a problem nobody has answered is awaiting a reply — in red', () => {
    expect(replyStatus(true, thread([]))).toBe('awaiting');
    // The customer adding more before the office answers is still unanswered.
    expect(replyStatus(true, thread([customer]))).toBe('awaiting');
    expect(statusPill(true, thread([]), NOW)).toEqual({
      label: 'Open · awaiting reply',
      tone: 'bad',
    });
  });

  it('after the office replies it is open until resolved; the customer answering puts it back to the office', () => {
    expect(replyStatus(true, thread([office]))).toBe('replied');
    expect(statusPill(true, thread([office]), NOW)).toEqual({
      label: 'Open',
      tone: 'warn',
    });
    expect(replyStatus(true, thread([office, customer]))).toBe('customer');
    expect(statusPill(true, thread([office, customer]), NOW)).toEqual({
      label: 'Open · customer replied',
      tone: 'warn',
    });
  });

  it('resolved wins, with who and when, in green', () => {
    const t = thread([office], '2026-09-30T06:00:00Z', 'Ravi');
    expect(replyStatus(true, t)).toBe('resolved');
    expect(statusPill(true, t, NOW)).toEqual({
      label: 'Resolved by Ravi · 30 Sep, 11:30 am',
      tone: 'good',
    });
  });

  it('a clean report only says whether it has been answered', () => {
    expect(statusPill(false, thread([]), NOW)).toEqual({
      label: 'No reply yet',
      tone: 'neutral',
    });
    expect(statusPill(false, thread([office]), NOW)).toEqual({
      label: 'Replied',
      tone: 'good',
    });
    expect(statusPill(false, thread([customer]), NOW)).toEqual({
      label: 'Customer replied',
      tone: 'warn',
    });
  });
});

describe('the trips-list mark', () => {
  it('is nothing without a problem', () => {
    expect(
      problemMarkOf({ problem: false, resolvedAt: '2026-09-30T06:00:00Z' }),
    ).toBeNull();
  });

  it('reads resolved off the row, and the reply state off the thread when read', () => {
    expect(
      problemMarkOf({ problem: true, resolvedAt: '2026-09-30T06:00:00Z' }),
    ).toBe('resolved');
    expect(problemMarkOf({ problem: true, resolvedAt: null })).toBe('open');
    expect(problemMarkOf({ problem: true, thread: thread([]) })).toBe(
      'awaiting',
    );
    expect(
      problemMarkOf({
        problem: true,
        thread: thread([reply('OFFICE', '2026-09-30T05:00:00Z')]),
      }),
    ).toBe('replied');
    // A thread read after the row was fetched is the fresher word.
    expect(
      problemMarkOf({
        problem: true,
        resolvedAt: null,
        thread: thread([], '2026-09-30T06:00:00Z', 'Ravi'),
      }),
    ).toBe('resolved');
    expect(PROBLEM_MARK.awaiting.label).toBe(
      'Problem reported · Awaiting reply',
    );
    expect(PROBLEM_MARK.resolved.tone).toBe('good');
  });

  it('reads the thread only for an open problem', () => {
    expect(listNeedsThread(true, null)).toBe(true);
    expect(listNeedsThread(true, '2026-09-30T06:00:00Z')).toBe(false);
    expect(listNeedsThread(false, null)).toBe(false);
  });
});

describe('which trips get a conversation', () => {
  const confirmed = { customerConfirmedAt: '2026-09-30T05:00:00Z' };

  it('a customer report does', () => {
    expect(confirmedByCustomer({ ...confirmed, customerRating: 4 })).toBe(true);
    expect(
      confirmedByCustomer({ ...confirmed, customerCondition: 'DAMAGED' }),
    ).toBe(true);
  });

  it('an unconfirmed trip does not', () => {
    expect(confirmedByCustomer({ customerRating: 4 })).toBe(false);
    expect(confirmedByCustomer(null)).toBe(false);
  });

  it('a confirmation the office recorded for the customer does not', () => {
    expect(
      confirmedByCustomer({
        ...confirmed,
        customerConfirmNote: 'Ravi confirmed on a call',
        events: [
          {
            stage: 'CUSTOMER_CONFIRMED',
            label: 'Completion confirmed for the customer',
            note: "Recorded by the office on the customer's behalf — Ravi confirmed on a call",
          },
        ],
      }),
    ).toBe(false);
  });

  it('an older app’s confirmation with only a comment does', () => {
    expect(
      confirmedByCustomer({
        ...confirmed,
        customerConfirmNote: 'All good',
        events: [
          { stage: 'DELIVERED', label: 'Delivered' },
          {
            stage: 'CUSTOMER_CONFIRMED',
            label: 'Completion confirmed by customer',
          },
        ],
      }),
    ).toBe(true);
  });

  it('a conversation already under way always shows', () => {
    const t = thread([reply('CUSTOMER', '2026-09-30T05:00:00Z')]);
    expect(showsConversation({ ...confirmed }, t)).toBe(true);
    expect(showsConversation({ ...confirmed }, thread([]))).toBe(false);
    expect(showsConversation({ ...confirmed, customerRating: 5 }, null)).toBe(
      true,
    );
  });
});

describe('live notifications', () => {
  it('match this trip’s delivery-report notifications only', () => {
    const link = '/trips/abc-123';
    expect(
      isReportNotification(
        { title: 'Customer replied on their delivery report', link },
        'abc-123',
      ),
    ).toBe(true);
    expect(
      isReportNotification(
        { title: 'Customer reopened their delivery report', link: `${link}/` },
        'abc-123',
      ),
    ).toBe(true);
    expect(
      isReportNotification(
        { title: 'Customer replied on their delivery report', link },
        'other',
      ),
    ).toBe(false);
    expect(
      isReportNotification(
        { title: 'Vehicle engine started', link },
        'abc-123',
      ),
    ).toBe(false);
    expect(
      isReportNotification(
        { title: 'x delivery report', link: null },
        'abc-123',
      ),
    ).toBe(false);
    expect(isReportNotification(null, 'abc-123')).toBe(false);
  });
});

describe('quick replies', () => {
  it('offers credit and resolved only on a problem, and a happy note only on a clean report', () => {
    expect(quickRepliesFor(true).map(q => q.key)).toEqual([
      'thanks',
      'sorry',
      'credit',
      'resolved',
    ]);
    expect(quickRepliesFor(false).map(q => q.key)).toEqual([
      'thanks',
      'glad',
      'sorry',
    ]);
    expect(
      quickRepliesFor(true).find(q => q.key === 'resolved')?.resolves,
    ).toBe(true);
  });

  it('fills an empty box, adds to a written one, never twice, never past the limit', () => {
    const sorry =
      'We’re sorry — we’re looking into this and will update you shortly.';
    const credit = 'We’ve credited the amount on your next booking.';
    expect(applyQuickReply('', sorry)).toBe(sorry);
    expect(applyQuickReply('   ', sorry)).toBe(sorry);
    expect(applyQuickReply(`${sorry}  `, credit)).toBe(`${sorry} ${credit}`);
    expect(applyQuickReply(sorry, sorry)).toBe(sorry);
    expect(
      applyQuickReply('x'.repeat(MAX_REPLY_CHARS - 5), credit),
    ).toHaveLength(MAX_REPLY_CHARS);
  });
});

describe('the composer', () => {
  it('refuses an empty or over-long message with the server’s words', () => {
    expect(draftProblem('')).toBe('Write a message first');
    expect(draftProblem('   ')).toBe('Write a message first');
    expect(draftProblem('Thanks')).toBeNull();
    expect(draftProblem(`  ${'x'.repeat(MAX_REPLY_CHARS)}  `)).toBeNull();
    expect(draftProblem('x'.repeat(MAX_REPLY_CHARS + 1))).toBe(
      'Keep it under 1000 characters',
    );
  });

  it('counts to 1000, amber near the end and red over it', () => {
    expect(counterOf('Hello')).toEqual({ text: '5/1000', tone: 'neutral' });
    expect(counterOf('x'.repeat(950)).tone).toBe('warn');
    expect(counterOf('x'.repeat(1001)).tone).toBe('bad');
  });

  it('names the author, falling back by side', () => {
    expect(authorLabel(reply('OFFICE', '2026-09-30T05:00:00Z'))).toBe('Ravi');
    expect(
      authorLabel(
        reply('OFFICE', '2026-09-30T05:00:00Z', { authorName: null }),
      ),
    ).toBe('SMT office');
    expect(
      authorLabel(
        reply('CUSTOMER', '2026-09-30T05:00:00Z', { authorName: null }),
      ),
    ).toBe('Customer');
  });
});

describe('the IST clock', () => {
  it('prints IST whatever the device zone', () => {
    // 18:29 UTC is 23:59 IST the same day; 18:30 UTC is midnight IST the next.
    expect(istClock('2026-09-29T18:29:00Z')).toBe('11:59 pm');
    expect(istClock('2026-09-29T18:30:00Z')).toBe('12:00 am');
    expect(istClock('2026-09-30T06:30:00Z')).toBe('12:00 pm');
    expect(istDateTime('2026-09-29T18:30:00Z', NOW)).toBe('30 Sep, 12:00 am');
    expect(istDateTime('2025-12-31T10:00:00Z', NOW)).toBe(
      '31 Dec 2025, 3:30 pm',
    );
    expect(istFull('2026-09-30T06:00:00Z')).toBe('30 Sep 2026, 11:30 am IST');
  });

  it('names the day in IST', () => {
    expect(dayLabel('2026-09-29T18:30:00Z', NOW)).toBe('Today');
    expect(dayLabel('2026-09-29T18:29:00Z', NOW)).toBe('Yesterday');
    expect(dayLabel('2026-09-27T10:00:00Z', NOW)).toBe('27 Sep');
  });

  it('says how long ago, then when', () => {
    expect(relativeTime('2026-09-30T06:29:40Z', NOW)).toBe('just now');
    expect(relativeTime('2026-09-30T06:35:00Z', NOW)).toBe('just now');
    expect(relativeTime('2026-09-30T06:18:00Z', NOW)).toBe('12 min ago');
    expect(relativeTime('2026-09-30T03:00:00Z', NOW)).toBe('3 h ago');
    expect(relativeTime('2026-09-29T11:00:00Z', NOW)).toBe(
      'Yesterday, 4:30 pm',
    );
    expect(relativeTime('2026-09-20T11:00:00Z', NOW)).toBe('20 Sep, 4:30 pm');
    expect(messageTime('2026-09-30T06:18:00Z', NOW)).toBe('12 min ago');
    expect(messageTime('2026-09-30T03:00:00Z', NOW)).toBe('8:30 am');
  });
});

describe('groupThread', () => {
  it('heads each IST day and runs one person’s messages together', () => {
    const replies = [
      reply('CUSTOMER', '2026-09-29T10:00:00Z', { id: 'c1' }),
      reply('OFFICE', '2026-09-30T05:00:00Z', { id: 'o1' }),
      reply('OFFICE', '2026-09-30T05:05:00Z', { id: 'o2' }),
      // More than ten minutes later: a new run, even from the same person.
      reply('OFFICE', '2026-09-30T05:30:00Z', { id: 'o3' }),
      reply('CUSTOMER', '2026-09-30T05:31:00Z', { id: 'c2' }),
    ];
    const items = groupThread(replies, NOW);
    expect(
      items.map(i =>
        i.kind === 'day'
          ? `day:${i.label}`
          : `${i.reply.id}:${i.first ? 'F' : '-'}${i.last ? 'L' : '-'}`,
      ),
    ).toEqual([
      'day:Yesterday',
      'c1:FL',
      'day:Today',
      'o1:F-',
      'o2:-L',
      'o3:FL',
      'c2:FL',
    ]);
  });

  it('splits runs by author name too, and is empty for no messages', () => {
    const items = groupThread(
      [
        reply('OFFICE', '2026-09-30T05:00:00Z', {
          id: 'a',
          authorName: 'Ravi',
        }),
        reply('OFFICE', '2026-09-30T05:01:00Z', {
          id: 'b',
          authorName: 'Meena',
        }),
      ],
      NOW,
    );
    expect(items.filter(i => i.kind === 'message' && i.first)).toHaveLength(2);
    expect(groupThread([], NOW)).toEqual([]);
  });
});
