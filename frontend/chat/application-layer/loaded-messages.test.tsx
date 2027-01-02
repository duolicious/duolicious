import * as _ from 'lodash';
import {
  LoadedMessages,
  NOTHING_LOADED,
  addNewestPage,
  addOlderPage,
  addSending,
  addStored,
  failSending,
  getMessageIds,
} from './loaded-messages';

type Change = (loaded: LoadedMessages) => LoadedMessages;

const rows = (ids: string, mamIds = ids) =>
  _.zipWith([...ids], [...mamIds], (id, mamId) => ({ id, mamId }));

const stored = (ids: string, mamIds?: string): Change => (loaded) =>
  addStored(loaded, rows(ids, mamIds));

const newest = (ids: string, mamIds?: string): Change => (loaded) =>
  addNewestPage(loaded, { messages: rows(ids, mamIds), isStart: false });

const whole = (ids: string): Change => (loaded) =>
  addNewestPage(loaded, { messages: rows(ids), isStart: true });

const older = (before: string, ids: string, isStart = false): Change =>
  (loaded) => addOlderPage(loaded, { messages: rows(ids), isStart }, before);

const sending = (id: string): Change => (loaded) => addSending(loaded, id);

const failed = (id: string): Change => (loaded) => failSending(loaded, id);

const deleted: Change = () => whole('')(NOTHING_LOADED);

const load = (changes: Change[]) =>
  changes.reduce((loaded, change) => change(loaded), NOTHING_LOADED);

const shown = (changes: Change[]) =>
  getMessageIds(load(changes))?.join('') ?? 'nothing yet';

test.each([
  ['nothing', [], 'nothing yet'],
  ['an empty chat', [whole('')], ''],
  ['a page', [newest('abc')], 'abc'],
  ['a page after a live message', [stored('d'), newest('bcd')], 'bcd'],
  ['a page before a live message', [stored('d'), newest('abc')], 'abcd'],
  ['a page with a message that’s stored twice', [newest('abac', 'abcd')], 'abc'],
  ['a deleted chat', [newest('abc'), deleted], ''],
])('loading %s', (_name, changes, expected) => {
  expect(shown(changes)).toBe(expected);
});

const scrolledUp = [newest('def'), older('d', 'abc')];

test.each([
  ['nothing is missing', [newest('def')], 'abcdef'],
  ['one before a live message is missing', [stored('h'), newest('fgh')], 'abcdefgh'],
  ['it’s empty', [whole('')], 'abcdef'],
])('a page keeps older messages if %s', (_name, changes, expected) => {
  expect(shown([...scrolledUp, ...changes])).toBe(expected);
});

test.each([
  ['all of it is missing', [newest('hij')], 'hij'],
  ['only its first message isn’t missing', [stored('h'), newest('hij')], 'hij'],
  ['it’s the whole chat', [whole('fg')], 'fg'],
])('a page replaces older messages if %s', (_name, changes, expected) => {
  expect(shown([...scrolledUp, ...changes])).toBe(expected);
});

test('older messages that no longer fit are ignored', () => {
  expect(shown([newest('def'), newest('hij'), older('d', 'abc')])).toBe('hij');
});

test.each([
  ['is last while it’s sending', [newest('ab'), sending('x'), stored('c')], 'abcx'],
  ['is last if it was sent before the page loads', [sending('x'), newest('ab'), newest('def')], 'defx'],
  ['goes where the server has it', [newest('ab'), sending('x'), stored('d'), stored('x', 'c')], 'abxd'],
  ['stays where it failed', [newest('ab'), sending('x'), failed('x'), newest('abcd')], 'abxcd'],
  ['stays where it failed even if the chat loads later', [sending('x'), failed('x'), newest('ab'), stored('c')], 'abxc'],
  ['stays below one that’s still sending when it fails', [newest('a'), sending('x'), sending('y'), failed('y'), stored('x', 'b'), stored('c')], 'axyc'],
  ['stays below one that’s still sending when a reply comes', [newest('a'), sending('x'), sending('y'), failed('y'), stored('c')], 'acxy'],
  ['stays below one that’s stored above a reply', [newest('a'), sending('x'), sending('y'), failed('y'), stored('c'), stored('x', 'b')], 'axyc'],
  ['stays below one you sent before it even if the chat loads later', [sending('x'), sending('y'), failed('y'), newest('axc', 'abc')], 'axyc'],
  ['stays below one that only seemed to fail', [newest('a'), sending('x'), sending('y'), failed('y'), failed('x'), newest('axc', 'abc')], 'axyc'],
  ['stays above one that you send after it fails', [newest('a'), sending('x'), sending('y'), failed('y'), sending('z'), newest('axz', 'abc')], 'axyz'],
  ['stays below a reply that came before it failed', [newest('a'), sending('x'), stored('c'), sending('y'), failed('y'), stored('x', 'b')], 'axcy'],
  ['is away if it failed above the messages that have loaded', [newest('a'), sending('x'), failed('x'), newest('hij'), older('h', 'efg')], 'efghij'],
  ['is back once the messages around it have loaded', [newest('a'), sending('x'), failed('x'), newest('hij'), older('h', 'efg'), older('e', 'abcd')], 'axbcdefghij'],
  ['stays at the start if it failed there', [whole(''), sending('x'), failed('x'), stored('a')], 'xa'],
  ['shows once if it turns out to be stored', [newest('ab'), sending('x'), failed('x'), newest('bcx')], 'abcx'],
  ['stays away if it fails after the chat is deleted', [sending('x'), deleted, failed('x')], ''],
])('a message you send %s', (_name, changes, expected) => {
  expect(shown(changes)).toBe(expected);
});

test.each([
  ['hasn’t loaded', [sending('x')], false],
  ['is empty', [whole('')], true],
  ['has older messages', [newest('abc')], false],
  ['has older messages and one that’s stored twice', [newest('aba', 'abc')], false],
  ['has loaded its first page', [newest('def'), older('d', 'abc', true)], true],
  ['has nothing before its only page', [newest('abc'), older('a', '', true)], true],
  ['loaded whole and then gained messages', [whole('abc'), stored('de'), newest('cde')], true],
  ['missed a page after it loaded whole', [whole('abc'), newest('efg')], false],
])('whether a chat is at its start if it %s', (_name, changes, expected) => {
  expect(load(changes).isAtStart).toBe(expected);
});
