import { ScrollView } from 'react-native';
import { open, root, setUpEachTest, switchTo } from './test-harness';

setUpEachTest();

test('each chat opens at its newest message without scrolling', async () => {
  await open();
  await switchTo('ali');

  const { scrollToEnd } = root().findByType(ScrollView).instance;

  expect(scrollToEnd.mock.calls).toEqual(
    [[{ animated: false }], [{ animated: false }]]);
});
