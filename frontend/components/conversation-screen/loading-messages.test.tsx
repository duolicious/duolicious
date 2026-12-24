import {
  act,
  delayHistory,
  messages,
  mockChat,
  navigation,
  open,
  receive,
  reconnect,
  scrollToTop,
  setUpEachTest,
  switchTo,
} from './test-harness';

setUpEachTest();

describe('loading a conversation', () => {
  test('keeps messages that arrive meanwhile', async () => {
    const respond = delayHistory('kai');
    await open();

    await receive('m2', 'm3', 'm4');
    await act(async () => respond(['m1', 'm2']));

    expect(messages()).toEqual(['m1', 'm2', 'm3', 'm4']);
  });

  test('has no effect after switching chats', async () => {
    const respond = delayHistory('kai');
    await open();

    await switchTo('ali');
    await act(async () => respond(['m1']));

    expect(messages()).toEqual(['m3']);
  });

  test('doesn’t fill an empty chat with the previous person’s messages', async () => {
    mockChat.history.ali = [];
    const respond = delayHistory('kai');
    await open();

    await switchTo('ali');
    await act(async () => respond(['m1']));

    expect(messages()).toEqual([]);
  });

  test('ignores what the previous person writes while switching chats', async () => {
    await open();

    navigation.setOptions.mockImplementationOnce(() =>
      mockChat.receive?.({ type: 'chat-text', id: 'm4' }));
    await switchTo('ali');

    expect(messages()).toEqual(['m3']);
  });
});

describe('loading a conversation again after a reconnect', () => {
  test('keeps the older messages that were loaded', async () => {
    await open();
    mockChat.history.kaim1 = ['m0'];
    await scrollToTop();
    await reconnect();

    expect(messages()).toEqual(['m0', 'm1', 'm2']);
  });

  test('adds messages that were missed', async () => {
    await open();
    await receive('m4');
    mockChat.history.kai = ['m1', 'm2', 'm3', 'm4'];
    await reconnect();

    expect(messages()).toEqual(['m1', 'm2', 'm3', 'm4']);
  });

  test('keeps a message that wasn’t sent', async () => {
    await open();
    mockChat.unsent = ['m2'];
    mockChat.history.kai = ['m1', 'm3'];
    await reconnect();

    expect(messages()).toEqual(['m1', 'm3', 'm2']);
  });

  test('keeps messages that are delivered meanwhile', async () => {
    mockChat.unsent = ['m2'];
    await open();
    const respond = delayHistory('kai');
    await reconnect();
    mockChat.unsent = [];
    await act(async () => respond(['m1', 'm3']));

    expect(messages()).toEqual(['m1', 'm3', 'm2']);
  });

  test('never puts older messages last', async () => {
    await open();
    const respond = delayHistory('kai');
    await reconnect();
    mockChat.history.kaim1 = ['m0'];
    await scrollToTop();
    await act(async () => respond(['m1', 'm2', 'm3']));

    expect(messages()).toEqual(['m1', 'm2', 'm3']);
  });
});
