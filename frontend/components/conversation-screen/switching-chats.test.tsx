import {
  act,
  delayHistory,
  delayProspect,
  messages,
  open,
  reconnect,
  sendText,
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

test('messages you send after switching chats show', async () => {
  await open();
  await switchTo('ali');
  await sendText('m9');

  expect(messages()).toEqual(['m3', 'm9']);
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

test('a skip that lands as another chat is opened doesn’t close that one', async () => {
  await open();
  setSkipped('ali', { isSkipped: true });
  await act(async () => setSkipped('kai', { networkState: 'posting' }));

  delayProspect();
  await act(async () => {
    setSkipped('kai', { isSkipped: true, networkState: 'settled' });
    await switchTo('ali');
  });

  expect(text()).toContain('You skipped Ali');
  expect(text()).not.toContain('now in your archive');
});
