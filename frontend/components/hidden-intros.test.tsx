import { afterEach, describe, expect, jest, test } from '@jest/globals';
import { Text } from 'react-native';
import { HiddenIntrosItem, HiddenReasonTag, IntrosItem } from './inbox-item';
import { InboxList } from './inbox-tab';
import { notify } from '../events/events';
import { Conversation, Inbox } from '../chat/application-layer';
import {
  resetInboxSettings,
  setInboxSettings,
} from '../chat/application-layer/hooks/conversations';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { act, create } = require('react-test-renderer');

jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual<object>('@react-navigation/native'),
  useNavigation: () => ({}),
}));

jest.mock('./avatar', () => ({ Avatar: () => null }));
jest.mock('./top-nav-bar', () => ({ TopNavBar: () => null }));
jest.mock('../chat/websocket-layer', () => ({
  EV_CHAT_WS_CLOSE: 'chat-ws-close',
  EV_CHAT_WS_OPEN: 'chat-ws-open',
  EV_CHAT_WS_RECEIVE: 'chat-ws-receive',
  EV_CHAT_WS_SEND_CLOSE: 'chat-ws-send-close',
  send: jest.fn(),
}));
jest.mock('../notifications/notifications', () => ({
  getAndRegisterPushToken: jest.fn(),
}));
jest.mock('./logo/logo-activity-indicator', () => ({ LogoActivityIndicator: () => null }));
jest.mock('./search-filter-screen', () => ({ SearchFilterScreen: () => null }));
jest.mock('./inbox-search-filter-panel', () => ({ InboxSearchFilterPanel: () => null }));
jest.mock('./inbox-filter-menu', () => ({ openInboxFilterMenu: jest.fn() }));

const intro = (
  personUuid: string,
  lastMessage: string,
  isRude: boolean,
  lastMessageRead = isRude,
): Conversation => ({
  personUuid,
  urlSlug: null,
  name: personUuid,
  matchPercentage: 50,
  matchScore: 0,
  photoUuid: null,
  photoBlurhash: null,
  lastMessage,
  lastMessageRead,
  lastMessageTimestamp: new Date(),
  isAvailableUser: true,
  isVerified: false,
  location: 'intros',
  isRude,
  introScore: null,
  matchesSearchFilters: true,
});

const inboxOf = (intros: Conversation[]): Inbox => ({
  chats: { conversations: [], conversationsMap: {} },
  intros: {
    conversations: intros,
    conversationsMap: Object.fromEntries(intros.map((c) => [c.personUuid, c])),
  },
  archive: { conversations: [], conversationsMap: {} },
  endTimestamp: null,
});

const textOf = (renderer: ReturnType<typeof create>): string =>
  renderer.root
    .findAllByType(Text)
    .flatMap((node: { props: { children: unknown } }) => [node.props.children].flat())
    .filter((child: unknown) => typeof child === 'string' || typeof child === 'number')
    .join('\n');

const onEditHiddenWords = jest.fn();

let renderer: ReturnType<typeof create>;

const renderInbox = async (
  intros: Conversation[],
): Promise<ReturnType<typeof create>> => {
  await act(async () => {
    notify<Inbox>('inbox', inboxOf(intros));
    renderer = create(<InboxList onEditHiddenWords={onEditHiddenWords} />);
  });

  return renderer;
};

const receiveSettings = (hideRudeIntros: boolean, hiddenWords: string[]) =>
  act(() => notify('chat-ws-receive', {
    duo_inbox_settings: {
      hide_rude_intros: hideRudeIntros,
      hidden_words: hiddenWords,
    },
  }));

const press = (node: ReturnType<typeof create>['root']) => act(() => {
  node
    .findAll(({ props }: { props: { onPress?: unknown } }) =>
      typeof props.onPress === 'function')[0]
    .props.onPress();
});

describe('hidden intros', () => {
  afterEach(() => {
    act(() => {
      renderer.unmount();
      setInboxSettings({ sectionIndex: 0, applySearchFilters: false });
      resetInboxSettings();
      notify<Inbox | null>('inbox', null);
    });
  });

  const polite = intro('polite', 'Hey, I loved your answer about cats!', false);
  const rude1 = intro('rude1', 'first rude message', true);
  const rude2 = intro('rude2', 'second rude message', true);

  test('are summarised by one row at the bottom of Intros', async () => {
    const renderer = await renderInbox([polite, rude1, rude2]);
    const text = textOf(renderer);

    expect(text).toContain('Hey, I loved your answer about cats!');
    expect(text).toContain('Hidden intros');
    expect(renderer.root.findByType(HiddenIntrosItem).props.count).toBe(2);
    expect(text).toContain('Might be rude');
    expect(text).not.toContain('first rude message');
    expect(text).not.toContain('second rude message');
  });

  test('get their own heading when search filters group the intros', async () => {
    const renderer = await renderInbox([polite, rude1, rude2]);

    expect(textOf(renderer)).not.toContain('Hidden (2)');

    act(() => { setInboxSettings({ applySearchFilters: true }); });

    const text = textOf(renderer);

    expect(text).toContain('Within your search filters (1)');
    expect(text).toContain('Hidden (2)');
    expect(renderer.root.findByType(HiddenIntrosItem).props.showCount).toBe(false);
  });

  test('leave no row when there are none', async () => {
    expect(textOf(await renderInbox([polite]))).not.toContain('Hidden intros');
  });

  test('join the rest when rude intros aren’t hidden', async () => {
    const renderer = await renderInbox([polite, rude1, rude2]);

    receiveSettings(false, []);

    const text = textOf(renderer);

    expect(text).toContain('first rude message');
    expect(text).toContain('second rude message');
    expect(text).not.toContain('Hidden intros');
  });

  test('never look unread', async () => {
    const renderer = await renderInbox([
      intro('unreadPolite', 'How was your weekend?', false, false),
      intro('unreadRude', 'first rude message', true, false),
      intro('unreadWord', 'Add me on Telegram!', false, false),
    ]);

    receiveSettings(true, ['telegram']);

    const wasRead = () => renderer.root
      .findAllByType(IntrosItem)
      .map((item: { props: { wasRead: boolean } }) => item.props.wasRead);

    expect(wasRead()).toEqual([false]);

    act(() => { setInboxSettings({ showHidden: true }); });

    expect(wasRead()).toEqual([true, true]);
  });

  test('stay out of Chats', async () => {
    const renderer = await renderInbox([polite, rude1]);

    act(() => { setInboxSettings({ sectionIndex: 1 }); });

    expect(textOf(renderer)).not.toContain('Hidden intros');
  });

  test('open in their own list, which a back button leaves', async () => {
    const renderer = await renderInbox([polite, rude1, rude2]);

    press(renderer.root.findByType(HiddenIntrosItem));

    let text = textOf(renderer);

    expect(text.match(/Might be rude/g)).toHaveLength(2);
    expect(text).toContain('first rude message');
    expect(text).toContain('second rude message');
    expect(text).toContain('No more hidden intros');
    expect(text).not.toContain('Hey, I loved your answer about cats!');
    expect(renderer.root.findAllByType(HiddenIntrosItem)).toHaveLength(0);

    act(() => { setInboxSettings({ showHidden: false }); });

    text = textOf(renderer);

    expect(text).toContain('Hey, I loved your answer about cats!');
    expect(text).not.toContain('first rude message');
  });

  test('say why they’re hidden', async () => {
    const word = intro('word', 'Add me on Telegram!', false);
    const both = intro('both', 'You’re dumb if you don’t buy crypto', true);

    const renderer = await renderInbox([polite, word]);

    receiveSettings(true, ['telegram', 'crypto']);

    expect(textOf(renderer)).toContain('Has a word you hide');

    act(() => { notify<Inbox>('inbox', inboxOf([polite, word, both])); });

    expect(textOf(renderer)).toContain('Might be rude, or has a word you hide');

    press(renderer.root.findByType(HiddenIntrosItem));

    const tags = renderer.root.findAllByType(HiddenReasonTag);

    expect(tags.map((tag: { props: { conversation: Conversation } }) =>
      tag.props.conversation.name)).toEqual(['word', 'both']);
    expect(textOf(renderer).match(/Might be rude/g)).toHaveLength(1);

    press(tags[0]);

    expect(onEditHiddenWords.mock.calls).toEqual([['telegram']]);
  });
});
