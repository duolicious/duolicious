import { jest } from '@jest/globals';

// `./conversations` transitively imports `../index`, whose imports have side
// effects that don't survive in the jest environment: `../../websocket-layer`
// opens a real websocket at import time (and reconnects forever, outliving
// the test), and `../../../notifications/notifications` pulls in
// expo-notifications. Neither is exercised here, so stub them out.
jest.mock('../../websocket-layer', () => ({
  EV_CHAT_WS_CLOSE: 'chat-ws-close',
  EV_CHAT_WS_OPEN: 'chat-ws-open',
  EV_CHAT_WS_RECEIVE: 'chat-ws-receive',
  EV_CHAT_WS_SEND_CLOSE: 'chat-ws-send-close',
  send: jest.fn(),
}));

jest.mock('../../../notifications/notifications', () => ({
  getAndRegisterPushToken: jest.fn(),
}));

jest.mock('../../../api/experiments', () => ({
  ...jest.requireActual<typeof import('../../../api/experiments')>(
    '../../../api/experiments'),
  reportMemberExposure: jest.fn(async () => undefined),
}));

import { Platform } from 'react-native';
import {
  computeConversationIds,
  getSortOptions,
  reportIntroTestExposure,
  sortConversations,
} from './conversations';
import { reportMemberExposure } from '../../../api/experiments';
import { Conversation, Inbox, getInbox, inboxStats } from '../index';
import { notify } from '../../../events/events';
import { setSignedInUser } from '../../../events/signed-in-user';

const conversation = (
  personUuid: string,
  matchPercentage: number,
  lastMessageTimestamp: Date,
  matchesSearchFilters: boolean,
  isRude = false,
  introScore: number | null = null,
  matchScore = 0,
): Conversation => ({
  personUuid,
  urlSlug: null,
  name: personUuid,
  matchPercentage,
  matchScore,
  photoUuid: null,
  photoBlurhash: null,
  lastMessage: 'hi',
  lastMessageRead: false,
  lastMessageTimestamp,
  isAvailableUser: true,
  isVerified: false,
  location: 'intros',
  isRude,
  introScore,
  matchesSearchFilters,
});

// Names encode the sort keys so the expected orderings below are readable:
// match percentage, recency, and whether the sender matches search filters.
const match90old      = conversation('match90old',      90, new Date(1000), true);
const match50new      = conversation('match50new',      50, new Date(3000), true);
const match99filtered = conversation('match99filtered', 99, new Date(2000), false);
const match10filtered = conversation('match10filtered', 10, new Date(4000), false);

const intros = [match90old, match50new, match99filtered, match10filtered];

const ids = (cs: Conversation[]) => cs.map((c) => c.personUuid);

const defaults = { hideRudeIntros: true, hiddenWords: [] };

const conversationsOf = (cs: Conversation[]) => ({
  conversations: cs,
  conversationsMap: Object.fromEntries(cs.map((c) => [c.personUuid, c])),
});

const inboxOf = (intros: Conversation[]): Inbox => ({
  chats: conversationsOf([]),
  intros: conversationsOf(intros),
  archive: { conversations: [], conversationsMap: {} },
  endTimestamp: null,
});

describe('sortConversations', () => {
  it('ignores search filters when not applying them', () => {
    expect(ids(sortConversations(intros, 'intros', 'match', false))).toEqual(
      ['match99filtered', 'match90old', 'match50new', 'match10filtered']);

    expect(ids(sortConversations(intros, 'intros', 'latest', false))).toEqual(
      ['match10filtered', 'match50new', 'match99filtered', 'match90old']);
  });

  it('sinks intros from outside search filters when applying them', () => {
    expect(ids(sortConversations(intros, 'intros', 'match', true))).toEqual(
      ['match90old', 'match50new', 'match99filtered', 'match10filtered']);

    expect(ids(sortConversations(intros, 'intros', 'latest', true))).toEqual(
      ['match50new', 'match90old', 'match10filtered', 'match99filtered']);
  });

  it('puts the best-scored intros first and unscored ones last', () => {
    const scored = (name: string, score: number | null, match: number) =>
      conversation(name, match, new Date(1000), name !== 'filtered', false, score);

    const scoredIntros = [
      scored('unscored50', null, 50),
      scored('low', 0.1, 99),
      scored('filtered', 0.99, 99),
      scored('high', 0.9, 10),
      scored('unscored90', null, 90),
    ];

    expect(ids(sortConversations(scoredIntros, 'intros', 'intro', false)))
      .toEqual(['filtered', 'high', 'low', 'unscored90', 'unscored50']);

    expect(ids(sortConversations(scoredIntros, 'intros', 'intro', true)))
      .toEqual(['high', 'low', 'unscored90', 'unscored50', 'filtered']);
  });

  it('orders intros by their match percentage, then by their match score', () => {
    const matched = (
      name: string,
      percentage: number,
      score: number,
      timestamp: number,
    ) => conversation(
      name, percentage, new Date(timestamp), true, false, null, score);

    const matchedIntros = [
      matched('dissimilar', 48, -0.06, 4000),
      matched('match51', 51, 0.01, 3500),
      matched('match53', 53, 0.01, 3250),
      matched('unanswered', 50, 0, 3000),
      matched('good', 97, 0.6, 2000),
      matched('better', 97, 0.61, 1000),
    ];
    const best = [
      'better', 'good', 'match53', 'match51', 'unanswered', 'dissimilar'];

    expect(ids(sortConversations(matchedIntros, 'intros', 'match', false)))
      .toEqual(best);
    expect(ids(sortConversations(matchedIntros, 'intros', 'intro', false)))
      .toEqual(best);
  });

  it('never sinks chats or archived conversations', () => {
    expect(ids(sortConversations(intros, 'chats', 'latest', true))).toEqual(
      ids(sortConversations(intros, 'chats', 'latest', false)));

    expect(ids(sortConversations(intros, 'archive', 'latest', true))).toEqual(
      ids(sortConversations(intros, 'archive', 'latest', false)));
  });
});

describe('intros from the server', () => {
  const receive = (
    personUuid: string,
    matchPercentage: number,
    matchScore?: number,
  ) => notify('chat-ws-receive', {
    duo_inbox_entry: {
      person_uuid: personUuid,
      match_percentage: matchPercentage,
      match_score: matchScore,
      last_message_timestamp: '2026-07-14T10:30:00.000Z',
      location: 'intros',
    },
  });

  const bestFirst = () =>
    computeConversationIds(getInbox(), 'intros', 'match', false, defaults)?.ids;

  beforeEach(() => notify<Inbox>('inbox', inboxOf([])));

  afterEach(() => notify<Inbox | null>('inbox', null));

  it('are ordered by match percentage, then by match score', () => {
    receive('better', 97, 0.61);
    receive('dissimilar', 48, -0.06);
    receive('good', 97, 0.6);
    receive('match53', 53, 0.01);
    receive('match51', 51, 0.01);
    receive('unanswered', 50, 0);

    expect(bestFirst()).toEqual([
      'better', 'good', 'match53', 'match51', 'unanswered', 'dissimilar']);
  });

  it('are ordered by match percentage if the server sends no score', () => {
    receive('match50', 50);
    receive('match97', 97);
    receive('match0', 0);

    expect(bestFirst()).toEqual(['match97', 'match50', 'match0']);
  });
});

describe('getSortOptions', () => {
  const signIn = (personId: number) => setSignedInUser({
    personId,
    personUuid: '',
    units: 'Metric',
    sessionToken: '',
    pendingClub: null,
    name: null,
    hasGold: false,
  });

  const untreated = [
    { order: 'match', label: 'Best Matches First' },
    { order: 'latest', label: 'Latest First' },
  ];

  afterEach(() => {
    jest.restoreAllMocks();
    setSignedInUser(undefined);
  });

  it('splits new web users into three groups by id', () => {
    jest.replaceProperty(Platform, 'OS', 'web');

    signIn(402444);
    expect(getSortOptions()).toEqual([
      { order: 'intro', label: 'Top Intros' },
      { order: 'match', label: 'Top Matches' },
      { order: 'latest', label: 'Newest' },
    ]);

    signIn(402442);
    expect(getSortOptions()).toEqual([
      { order: 'intro', label: 'Top Intros' },
      { order: 'latest', label: 'Newest' },
    ]);

    signIn(402441);
    expect(getSortOptions()).toEqual(untreated);

    signIn(402443);
    expect(getSortOptions()).toEqual(untreated);
  });

  it('keeps the intro order from earlier accounts', () => {
    jest.replaceProperty(Platform, 'OS', 'web');

    signIn(402440);
    expect(getSortOptions()).toEqual(untreated);
  });

  it('keeps the intro order from later accounts', () => {
    jest.replaceProperty(Platform, 'OS', 'web');

    signIn(408446);
    expect(getSortOptions()).toEqual([
      { order: 'intro', label: 'Top Intros' },
      { order: 'latest', label: 'Newest' },
    ]);

    signIn(408450);
    expect(getSortOptions()).toEqual(untreated);

    signIn(408452);
    expect(getSortOptions()).toEqual(untreated);
  });

  it('keeps the intro order from native apps', () => {
    signIn(402444);
    expect(getSortOptions()).toEqual(untreated);
  });
});

describe('reportIntroTestExposure', () => {
  const signIn = (personId: number) => setSignedInUser({
    personId,
    personUuid: `uuid-${personId}`,
    units: 'Metric',
    sessionToken: '',
    pendingClub: null,
    name: null,
    hasGold: false,
  });

  afterEach(() => {
    jest.restoreAllMocks();
    jest.mocked(reportMemberExposure).mockClear();
    setSignedInUser(undefined);
  });

  it('reports each group once it is shown the sort options', () => {
    jest.replaceProperty(Platform, 'OS', 'web');

    signIn(405280);
    reportIntroTestExposure('intros', ['a']);

    signIn(405281);
    reportIntroTestExposure('intros', ['a']);

    signIn(405282);
    reportIntroTestExposure('intros', ['a']);

    signIn(405283);
    reportIntroTestExposure('intros', ['a']);

    expect(jest.mocked(reportMemberExposure).mock.calls).toEqual([
      ['uuid-405280', 'inbox-sort', 'intros-matches-newest'],
      ['uuid-405281', 'inbox-sort', 'control'],
      ['uuid-405282', 'inbox-sort', 'intros-newest'],
      ['uuid-405283', 'inbox-sort', 'control'],
    ]);
  });

  it('waits until the sort options are shown', () => {
    jest.replaceProperty(Platform, 'OS', 'web');

    signIn(405284);
    reportIntroTestExposure('intros', null);
    reportIntroTestExposure('chats', null);
    reportIntroTestExposure('archive', ['a']);
    reportIntroTestExposure('hidden', ['a']);

    expect(reportMemberExposure).not.toHaveBeenCalled();
  });

  it('reports members who have no intros', () => {
    jest.replaceProperty(Platform, 'OS', 'web');

    signIn(405284);
    reportIntroTestExposure('intros', []);

    expect(reportMemberExposure).toHaveBeenCalledTimes(1);

    reportIntroTestExposure('chats', []);

    expect(reportMemberExposure).toHaveBeenCalledTimes(2);
  });

  it('reports nothing for people outside the test', () => {
    signIn(405288);
    reportIntroTestExposure('intros', ['a']);

    jest.replaceProperty(Platform, 'OS', 'web');

    signIn(402440);
    reportIntroTestExposure('intros', ['a']);

    // In the test, but joined before exposures were reported
    signIn(405279);
    reportIntroTestExposure('intros', ['a']);

    signIn(408451);
    reportIntroTestExposure('intros', ['a']);

    setSignedInUser(undefined);
    reportIntroTestExposure('intros', ['a']);

    expect(reportMemberExposure).not.toHaveBeenCalled();
  });
});

describe('computeConversationIds', () => {
  it('splits the list exactly where the sunk intros begin', () => {
    const computed = computeConversationIds(
      inboxOf(intros), 'intros', 'match', true, defaults);

    expect(computed?.numIntrosWithinFilters).toBe(2);
    expect(computed?.ids.slice(2)).toEqual(
      ['match99filtered', 'match10filtered']);
  });

  it('splits a section holding a single intro', () => {
    const computed = computeConversationIds(
      inboxOf([match99filtered]), 'intros', 'match', true, defaults);

    expect(computed?.numIntrosWithinFilters).toBe(0);
  });

  it('reports no split when the intros aren\'t sunk', () => {
    const noSplit = [
      // Filters not applied
      computeConversationIds(inboxOf(intros), 'intros', 'match', false, defaults),
      // No intros to triage
      computeConversationIds(inboxOf([]), 'intros', 'match', true, defaults),
      // Not the intros section
      computeConversationIds(inboxOf(intros), 'chats', 'latest', true, defaults),
    ];

    noSplit.forEach((computed) =>
      expect(computed?.numIntrosWithinFilters).toBeNull());
  });
});

describe('hidden intros', () => {
  const hiddenOld = conversation('hiddenOld', 99, new Date(1500), true, true);
  const hiddenNew = conversation('hiddenNew', 10, new Date(5000), true, true);

  const inbox = inboxOf([...intros, hiddenOld, hiddenNew]);

  it('leaves hidden intros out of the intros section', () => {
    expect(computeConversationIds(inbox, 'intros', 'match', false, defaults)?.ids)
      .toEqual(['match99filtered', 'match90old', 'match50new', 'match10filtered']);
  });

  it('lists only hidden intros in the hidden section, newest first', () => {
    const computed = computeConversationIds(
      inbox, 'hidden', 'match', true, defaults);

    expect(computed?.ids).toEqual(['hiddenNew', 'hiddenOld']);
    expect(computed?.numIntrosWithinFilters).toBeNull();
  });

  it('sorts rude intros among the rest once they aren\'t hidden', () => {
    const settings = { ...defaults, hideRudeIntros: false };

    expect(computeConversationIds(inbox, 'intros', 'match', false, settings)?.ids)
      .toEqual([
        'match99filtered',
        'hiddenOld',
        'match90old',
        'match50new',
        'hiddenNew',
        'match10filtered',
      ]);
    expect(computeConversationIds(inbox, 'hidden', 'match', false, settings)?.ids)
      .toEqual([]);
  });

  it('hides intros which have a hidden word', () => {
    const spam = {
      ...conversation('spam', 99, new Date(2500), true),
      lastMessage: 'Add me on Telegram',
    };
    const inbox = inboxOf([...intros, spam, hiddenOld]);
    const settings = { hideRudeIntros: false, hiddenWords: ['telegram'] };

    expect(computeConversationIds(inbox, 'intros', 'latest', false, settings)?.ids)
      .toEqual([
        'match10filtered',
        'match50new',
        'match99filtered',
        'hiddenOld',
        'match90old',
      ]);
    expect(computeConversationIds(inbox, 'hidden', 'latest', false, settings)?.ids)
      .toEqual(['spam']);
  });

  it('don\'t count towards unread intros', () => {
    const stats = inboxStats(inboxOf([
      { ...match90old, lastMessage: 'Add me on Telegram' },
      match50new,
      hiddenNew,
    ]), { ...defaults, hiddenWords: ['telegram'] });

    expect(stats.numIntros).toBe(3);
    expect(stats.numUnreadIntros).toBe(1);
  });
});
