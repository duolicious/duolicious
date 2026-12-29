import { beforeEach, describe, expect, jest, test } from '@jest/globals';
import { InboxSearchFilterPanel } from './inbox-search-filter-panel';
import { FilterPanel } from './search-filter-panel';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { act, create } = require('react-test-renderer');

const mockRefresh = jest.fn<() => Promise<boolean>>();

jest.mock('./search-filter-panel', () => ({ FilterPanel: () => null }));
jest.mock('../chat/application-layer/hooks/inbox-refresh', () => ({
  refreshStaleInbox: () => mockRefresh(),
  useIsRefreshingInbox: () => false,
}));

const renderPanel = (onClose: () => void): ReturnType<typeof create> => {
  let renderer: ReturnType<typeof create>;
  act(() => { renderer = create(<InboxSearchFilterPanel onClose={onClose} />); });
  return renderer;
};

const panelProps = (renderer: ReturnType<typeof create>) =>
  renderer.root.findByType(FilterPanel).props;

describe('editing search filters from the inbox', () => {
  const onClose = jest.fn();

  beforeEach(() => {
    onClose.mockReset();
    mockRefresh.mockReset();
  });

  test('Apply closes the pane once the inbox has loaded', async () => {
    let finishLoading = (_: boolean) => {};
    mockRefresh.mockReturnValue(
      new Promise((resolve) => { finishLoading = resolve; }));

    const applied = panelProps(renderPanel(onClose)).onSubmit();

    expect(onClose).not.toHaveBeenCalled();

    finishLoading(true);
    await applied;

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  test('Apply keeps the pane open when the inbox fails to load', async () => {
    mockRefresh.mockResolvedValue(false);

    await panelProps(renderPanel(onClose)).onSubmit();

    expect(onClose).not.toHaveBeenCalled();
  });

  test('Apply leaves a pane that was closed and reopened alone', async () => {
    mockRefresh.mockResolvedValue(true);
    const renderer = renderPanel(onClose);

    const applied = panelProps(renderer).onSubmit();
    act(() => { renderer.unmount(); });
    await applied;

    expect(onClose).not.toHaveBeenCalled();
  });

  test('Back closes the pane straight away and reloads the inbox', () => {
    mockRefresh.mockReturnValue(new Promise(() => {}));

    panelProps(renderPanel(onClose)).onClose();

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(mockRefresh).toHaveBeenCalledTimes(1);
  });
});
