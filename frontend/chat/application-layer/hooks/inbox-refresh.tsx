import { inboxSettingsQueue } from '../../../api/queue';
import { awaitEarlierInboxRefresh, refreshInbox } from '../index';
import {
  lastEvent,
  nextEvent,
  notify,
  useDerivedEvent,
} from '../../../events/events';
import { flushSearchFilterWrites } from '../../../events/search-filters';
import { consumeStaleInbox, markInboxStale } from '../../../events/stale-inbox';
import { notifyErrorToast } from '../../../components/toast';

const EV_IS_REFRESHING_INBOX = 'is-refreshing-inbox';

const reconnectTimeout = 30000;

const awaitChatOnline = async (): Promise<boolean> => {
  const deadline = Date.now() + reconnectTimeout;

  while (!lastEvent<boolean>('chat-is-online')) {
    const timeLeft = deadline - Date.now();

    if (timeLeft <= 0) {
      return false;
    }

    await nextEvent<boolean>('chat-is-online', timeLeft);
  }

  return true;
};

const refreshUntilFresh = async (): Promise<boolean> => {
  while (consumeStaleInbox()) {
    notify<boolean>(EV_IS_REFRESHING_INBOX, true);

    await flushSearchFilterWrites();
    await inboxSettingsQueue.addTask(async () => {});
    await awaitEarlierInboxRefresh();

    if (!await awaitChatOnline() || !await refreshInbox()) {
      markInboxStale();
      notifyErrorToast('Couldn’t update your inbox. Try again later.');
      return false;
    }
  }

  return true;
};

let refresh: Promise<boolean> | null = null;

const refreshStaleInbox = (): Promise<boolean> =>
  refresh ??= refreshUntilFresh().finally(() => {
    refresh = null;
    notify<boolean>(EV_IS_REFRESHING_INBOX, false);
  });

const useIsRefreshingInbox = () =>
  useDerivedEvent<boolean, boolean>(EV_IS_REFRESHING_INBOX, (x) => x ?? false, []);

export {
  refreshStaleInbox,
  useIsRefreshingInbox,
};
