import { describe, expect, jest, test } from '@jest/globals';
import { createRef } from 'react';
import { FlatList, ScrollView, Text } from 'react-native';
import { DefaultFlatList, FetchPageError } from './default-flat-list';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { act, create } = require('react-test-renderer');

jest.mock('./logo/logo-activity-indicator', () => ({
  LogoActivityIndicator: () => null,
}));

type Renderer = ReturnType<typeof create>;

type Answer = string[] | FetchPageError | null;

const renderList = (
  pages: (string[] | Promise<Answer>)[][],
  fetchAheadScreens?: number,
) => {
  let generation = -1;
  const requested: number[] = [];
  const fetchPage = async (pageNumber: number) => {
    requested.push(pageNumber);
    if (pageNumber === 1) generation++;
    return pages[generation]?.[pageNumber - 1] ?? [];
  };

  const ref = createRef<{ refresh: () => Promise<void> }>();
  let renderer: Renderer;

  act(() => {
    renderer = create(
      <DefaultFlatList<string>
        ref={ref}
        fetchPage={fetchPage}
        fetchAheadScreens={fetchAheadScreens}
        renderItem={({ item }) => <Text>{item}</Text>}
      />
    );
  });

  return { renderer: renderer!, ref, requested };
};

const makeSlowPages = () => {
  const answers: ((answer: Answer) => void)[] = [];
  const slowPage = () =>
    new Promise<Answer>((resolve) => { answers.push(resolve); });

  return { answers, slowPage };
};

const flatList = (renderer: Renderer) =>
  renderer.root.findByType(FlatList).props;

const shownItems = (renderer: Renderer): string[] =>
  flatList(renderer).data.flat();

const layOut = async (renderer: Renderer) => {
  await act(async () => {
    flatList(renderer).onLayout({ nativeEvent: { layout: { height: 500 } } });
  });
};

describe('DefaultFlatList', () => {
  test('shows the next page', async () => {
    const { renderer } = renderList([[['a', 'b'], ['c']]]);

    await layOut(renderer);
    expect(shownItems(renderer)).toEqual(['a', 'b']);

    await act(async () => { await flatList(renderer).onEndReached(); });
    expect(shownItems(renderer)).toEqual(['a', 'b', 'c']);
  });

  test('shows the next page after a one-row page taller than the screen', async () => {
    const { renderer, requested } = renderList([[['a']]]);
    const scrollView = renderer.root.findByType(ScrollView).props;

    await act(async () => {
      scrollView.onLayout({ nativeEvent: { layout: { height: 500 } } });
    });
    expect(shownItems(renderer)).toEqual(['a']);

    await act(async () => { scrollView.onContentSizeChange(300, 600); });
    act(() => renderer.unmount());
    expect(requested).toEqual([1, 2]);
  });

  test('fetches ahead from the last visible row', async () => {
    const { renderer } = renderList([[['a', 'b', 'c'], ['d']]], 1);

    await layOut(renderer);
    expect(flatList(renderer).onEndReached).toBeUndefined();

    await act(async () => {
      await flatList(renderer).onViewableItemsChanged({
        viewableItems: [{ index: 0 }],
      });
    });
    expect(shownItems(renderer)).toEqual(['a', 'b', 'c']);

    await act(async () => {
      await flatList(renderer).onViewableItemsChanged({
        viewableItems: [{ index: 2 }],
      });
    });
    expect(shownItems(renderer)).toEqual(['a', 'b', 'c', 'd']);
  });

  test('shows refreshed results', async () => {
    const { renderer, ref } = renderList([[['a', 'b']], [['c']]]);

    await layOut(renderer);
    expect(shownItems(renderer)).toEqual(['a', 'b']);

    await act(async () => { await ref.current?.refresh(); });
    expect(shownItems(renderer)).toEqual(['c']);
  });

  test('refreshes although an earlier refresh couldn’t start', async () => {
    const { renderer, ref } = renderList([[['a']]]);

    act(() => { ref.current?.refresh(); });
    act(() => { flatList(renderer).onContentSizeChange(300, 600); });
    await layOut(renderer);
    expect(shownItems(renderer)).toEqual([]);

    await act(async () => { ref.current?.refresh(); });
    expect(shownItems(renderer)).toEqual(['a']);

    act(() => renderer.unmount());
  });

  test('shows an error until a refresh succeeds', async () => {
    const failure = Promise.resolve(null);
    const { renderer, ref } = renderList([[failure], [failure], [['a']]]);
    const isError = () => flatList(renderer).ListEmptyComponent.props.isError;

    await layOut(renderer);
    expect(isError()).toBe(true);

    await act(async () => { await ref.current?.refresh(); });
    expect(isError()).toBe(true);

    await act(async () => { await ref.current?.refresh(); });
    expect(shownItems(renderer)).toEqual(['a']);

    act(() => renderer.unmount());
  });

  test.each([
    [1, ['old']],
    [2, []],
  ])('while refreshing, an old page %d shows %j', async (pageNumber, shown) => {
    const { answers, slowPage } = makeSlowPages();
    const loaded = pageNumber === 1 ? [] : [['a']];
    const { renderer, ref } = renderList([[...loaded, slowPage()], [slowPage()]]);

    await layOut(renderer);
    await act(async () => { flatList(renderer).onEndReached(); });
    act(() => { ref.current?.refresh(); });
    expect(shownItems(renderer)).toEqual([]);

    await act(async () => answers[0](['old']));
    expect(shownItems(renderer)).toEqual(shown);

    await act(async () => answers[1](['b']));
    expect(shownItems(renderer)).toEqual(['b']);

    act(() => renderer.unmount());
  });

  test.each([
    [[]],
    [[['a']]],
  ])('ignores failures from before a refresh, with %j loaded', async (loaded: string[][]) => {
    const { answers, slowPage } = makeSlowPages();
    const { renderer, ref } = renderList(
      [[...loaded, slowPage()], [slowPage()], [slowPage()]]);
    const onRefreshed = jest.fn();

    await layOut(renderer);
    await act(async () => { flatList(renderer).onEndReached(); });
    act(() => { ref.current?.refresh().then(onRefreshed); });
    act(() => { ref.current?.refresh().then(onRefreshed); });

    await act(async () => answers[0](null));
    expect(onRefreshed).not.toHaveBeenCalled();

    await act(async () => answers[2](['b']));
    await act(async () => answers[1]({ errorText: 'Too fast' }));
    expect(shownItems(renderer)).toEqual(['b']);
    expect(onRefreshed).toHaveBeenCalledTimes(2);

    act(() => renderer.unmount());
  });
});
