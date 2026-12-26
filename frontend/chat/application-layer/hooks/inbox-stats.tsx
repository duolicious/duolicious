import { useLayoutEffect, useState } from 'react';
import { getInbox, inboxStats } from '../index';
import { listen } from '../../../events/events';
import { EV_INBOX_SETTINGS, getInboxSettings } from './conversations';
import * as _ from 'lodash';

// Derive the stats type from the existing helper function
type InboxStats = ReturnType<typeof inboxStats>;

const getInboxStats = (): InboxStats | null => {
  const inbox = getInbox();

  return inbox && inboxStats(inbox, getInboxSettings());
};

/**
 * React hook that returns memoized statistics about the current inbox.
 *
 * It recalculates the stats when the inbox or its settings change. Components
 * that consume this hook re-render only when the statistics themselves change.
 */
const useInboxStats = (shouldSubscribe: boolean = true): InboxStats | null => {
  const [stats, setStats] = useState(getInboxStats);

  useLayoutEffect(() => {
    if (!shouldSubscribe) {
      return;
    }

    const update = () => setStats((prevStats) => {
      const newStats = getInboxStats();

      return _.isEqual(prevStats, newStats) ? prevStats : newStats;
    });

    update();

    const unlistenInbox = listen('inbox', update);
    const unlistenSettings = listen(EV_INBOX_SETTINGS, update);

    return () => {
      unlistenInbox();
      unlistenSettings();
    };
  }, [shouldSubscribe]);

  return stats;
};

export {
  useInboxStats,
};
