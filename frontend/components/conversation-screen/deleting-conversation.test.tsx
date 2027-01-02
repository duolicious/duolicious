import {
  act,
  delayHistory,
  delayReceipt,
  messages,
  mockChat,
  navigation,
  open,
  receive,
  reconnect,
  root,
  scrollToTop,
  sendText,
  setUpEachTest,
  switchTo,
  text,
} from './test-harness';
import { removeConversation } from '../../chat/application-layer';
import { notify } from '../../events/events';
import {
  deleteConversation,
  postSkipped,
  setSkipped,
} from '../../hide-and-block/hide-and-block';
import { setDraftMessage } from '../../kv-storage/draft-messages';
import { ButtonWithCenteredText } from '../button/centered-text';

const mockNotifyIconToast = jest.fn();

jest.mock('../toast', () => ({
  notifyIconToast: (text: string) => mockNotifyIconToast(text),
}));

setUpEachTest();

describe('deleting a conversation that’s open', () => {
  test('replaces it with a notice beside the inbox until the skip is undone', async () => {
    await open();
    expect(text()).toMatch(/m1.*m2.*half-typed/);

    await act(() => postSkipped('kai', true, { alsoDelete: true }));

    expect(text()).toMatch(/Conversation deleted.*You skipped Kai/);
    expect(text()).not.toMatch(/m1|m2|composer/);
    expect(navigation.popToTop).not.toHaveBeenCalled();

    const [undoSkip] = root().findAllByType(ButtonWithCenteredText);
    await act(() => undoSkip.props.onPress());

    expect(text()).not.toMatch(/Conversation deleted|half-typed/);
    expect(text()).toContain('composer');

    jest.runOnlyPendingTimers();
    expect(setDraftMessage).toHaveBeenLastCalledWith('me', 'kai', '');
  });

  test('thanks for the report even if it turns out they were skipped already', async () => {
    await open();
    await act(async () => setSkipped('kai', { isSkipped: true }));

    await act(() => postSkipped('kai', true, { reportReason: 'rude', alsoDelete: true }));

    expect(text()).toMatch(/Conversation deleted.*Thanks for telling us/);
  });

  test('leaves the chat on phones', async () => {
    mockChat.hasInboxPanel = false;
    await open();

    await act(() => postSkipped('kai', true, { reportReason: 'rude', alsoDelete: true }));

    expect(mockNotifyIconToast.mock.calls).toEqual([['Conversation deleted']]);
    expect(navigation.popToTop).toHaveBeenCalledTimes(1);
  });

  test('empties a chat that’s behind another screen', async () => {
    mockChat.hasInboxPanel = false;
    navigation.isFocused.mockReturnValue(false);
    await open();

    await act(() => deleteConversation('kai'));

    expect(messages()).toEqual([]);
    expect(mockNotifyIconToast).not.toHaveBeenCalled();
    expect(navigation.popToTop).not.toHaveBeenCalled();
  });

  test('leaves other people’s chats alone', async () => {
    mockChat.history.ali = [];
    await open();
    const before = text();

    await act(() => deleteConversation('ali'));
    expect(text()).toBe(before);

    await act(() => deleteConversation('kai'));
    navigation.setOptions.mockImplementationOnce(() =>
      removeConversation({ personUuid: 'kai' }));
    await switchTo('ali');
    expect(text()).not.toContain('Conversation deleted');
  });

  test('a message loaded after a reconnect replaces the notice', async () => {
    await open();
    await act(() => deleteConversation('kai'));
    expect(text()).toContain('Conversation deleted');
    expect(text()).not.toContain('composer');

    mockChat.history.kai = ['m4'];
    await reconnect();

    expect(text()).toMatch(/m4.*composer/);
    expect(text()).not.toContain('Conversation deleted');
  });

  test('keeps messages that reach the server after it', async () => {
    await open();
    const respond = delayHistory('kai');
    await reconnect();

    await act(() => deleteConversation('kai'));
    await act(async () => respond(['m2']));

    expect(messages()).toEqual(['m2']);
  });

  test.each([
    ['drops', 'before', []],
    ['keeps', 'after', ['m9']],
  ])('%s a message that was stored %s it, whose receipt comes later', async (
    _, __, history,
  ) => {
    const respond = delayReceipt('m9');
    await open();
    await sendText('m9');

    await act(() => deleteConversation('kai'));
    await act(() => deleteConversation('ali'));
    mockChat.history.kai = history;
    await act(async () => respond());

    expect(messages()).toEqual(history);
  });

  test('doesn’t delay receipts in other chats', async () => {
    const respond = delayReceipt('m5');
    await open();
    await sendText('m5');

    await act(() => deleteConversation('ali'));
    await act(async () => respond());
    await receive('m9');

    expect(messages()).toEqual(['m1', 'm2', 'm5', 'm9']);
  });

  test('drops pages that were still loading', async () => {
    const respond = delayHistory('kaim1');
    await open();
    await scrollToTop();

    await act(() => deleteConversation('kai'));
    await act(async () => respond(['m0']));

    expect(messages()).toEqual([]);
  });

  test('doesn’t stop the next chat from loading older messages', async () => {
    mockChat.history.kaim1 = [];
    await open();
    await scrollToTop();
    await act(() => deleteConversation('kai'));
    await scrollToTop();

    mockChat.history.alim3 = ['m2'];
    await switchTo('ali');
    await scrollToTop();

    expect(messages()).toEqual(['m2', 'm3']);
  });

  test.each([
    ['an empty chat that’s in the inbox', true, [], [], { kai: {} }],
    ['a chat that isn’t in the inbox', true, ['m1'], [], {}],
    ['a chat whose only message was refused', false, [], ['m9'], {}],
  ])('for %s, is offered: %s', async (
    _, isOffered, messageIds, unsent, conversationsMap,
  ) => {
    mockChat.history.kai = messageIds;
    mockChat.unsent = unsent;
    const none = { conversationsMap: {} };
    notify('inbox', { chats: { conversationsMap }, intros: none, archive: none });

    await open();
    await Promise.all(unsent.map(sendText));
    await act(async () => setSkipped('kai', { isSkipped: true }));

    expect(text().includes('"Delete"')).toBe(isOffered);
  });
});
