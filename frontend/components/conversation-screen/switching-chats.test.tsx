import {
  act,
  delayHistory,
  delayProspect,
  messages,
  open,
  reconnect,
  setUpEachTest,
  switchTo,
  text,
} from './test-harness';
import { notify } from '../../events/events';
import { setSkipped } from '../../hide-and-block/hide-and-block';

setUpEachTest();

const refreshInbox = () => act(async () => notify('inbox', null));

test('messages that were fetched again don’t show up in the next chat', async () => {
  await open();
  const respond = delayHistory('kai');
  await reconnect();
  await refreshInbox();
  await act(async () => respond(['m1', 'm2']));

  delayHistory('ali');
  await switchTo('ali');

  expect(messages()).toEqual([]);
});

test('skipping someone doesn’t close the next chat', async () => {
  await open();
  await act(async () => setSkipped('kai', { isSkipped: true }));
  await refreshInbox();
  await act(async () => setSkipped('kai', { isSkipped: true }));

  delayProspect();
  await switchTo('ali');

  expect(text()).toContain('composer');
});
