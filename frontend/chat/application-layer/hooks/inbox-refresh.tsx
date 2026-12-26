import { refreshInbox } from '../index';
import { notify, useDerivedEvent } from '../../../events/events';
import { flushSearchFilterWrites } from '../../../events/search-filters';
import { consumeStaleInbox, markInboxStale } from '../../../events/stale-inbox';
import { notifyErrorToast } from '../../../components/toast';

const EV_IS_REFRESHING_INBOX = 'is-refreshing-inbox';

const refreshUntilFresh = async (): Promise<boolean> => {
  while (consumeStaleInbox()) {
    notify<boolean>(EV_IS_REFRESHING_INBOX, true);

    await flushSearchFilterWrites();

    if (!await refreshInbox()) {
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
