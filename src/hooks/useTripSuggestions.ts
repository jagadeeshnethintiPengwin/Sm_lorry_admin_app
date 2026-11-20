import { useEffect, useMemo, useState } from 'react';

import { tripOpsService } from '@services/tripOps.service';
import {
  NO_SUGGESTIONS,
  SUGGEST_MIN,
  SUGGEST_SETTLE_MS,
  flatSuggestions,
  suggestionGroups,
  type TripSuggestions,
} from '@utils/tripSuggest';

/**
 * The Trips search's suggestions for what is typed — asked for once typing
 * rests, two characters or more, never while `enabled` is off (a customer,
 * driver or vehicle already picked). Each answer is filed under the text it
 * answers, so a slow early one cannot pass for a later one, and the rows from
 * the last answer stay up while the next is out. An API without the endpoint
 * answers nothing and the list never shows.
 */
export function useTripSuggestions(value: string, enabled: boolean) {
  const q = value.trim();
  const wanted = enabled && q.length >= SUGGEST_MIN ? q : '';
  const [answer, setAnswer] = useState<{ q: string; data: TripSuggestions }>({
    q: '',
    data: NO_SUGGESTIONS,
  });

  useEffect(() => {
    if (!wanted) {
      return;
    }
    let active = true;
    const timer = setTimeout(() => {
      tripOpsService
        .suggest(wanted)
        .then(data => {
          if (active) {
            setAnswer({ q: wanted, data });
          }
        })
        .catch(() => {
          if (active) {
            setAnswer({ q: wanted, data: NO_SUGGESTIONS });
          }
        });
    }, SUGGEST_SETTLE_MS);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [wanted]);

  const groups = useMemo(
    () => (wanted && answer.q ? suggestionGroups(answer.data) : []),
    [answer, wanted],
  );
  const flat = useMemo(() => flatSuggestions(groups), [groups]);
  return {
    groups,
    flat,
    /** The text the rows answer. */
    term: answer.q,
    /** The text the next answer is for — empty when nothing is being asked. */
    wanted,
  };
}
