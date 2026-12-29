import { useEffect, useRef } from 'react';
import { FilterPanel } from './search-filter-panel';
import {
  refreshStaleInbox,
  useIsRefreshingInbox,
} from '../chat/application-layer/hooks/inbox-refresh';

const InboxSearchFilterPanel = ({ onClose, isFullHeight }: {
  onClose: () => void
  isFullHeight?: boolean
}) => {
  const isRefreshing = useIsRefreshingInbox();
  const isMounted = useRef(true);

  useEffect(() => {
    isMounted.current = true;
    return () => { isMounted.current = false; };
  }, []);

  const apply = async () => {
    const isRefreshed = await refreshStaleInbox();
    if (isRefreshed && isMounted.current) onClose();
  };

  const close = () => {
    onClose();
    refreshStaleInbox();
  };

  return (
    <FilterPanel
      submitLabel="Apply"
      onSubmit={apply}
      isSubmitting={isRefreshing}
      onClose={close}
      isFullHeight={isFullHeight}
    />
  );
};

export {
  InboxSearchFilterPanel,
};
