import { useEffect, useState } from 'react';
import { Platform } from 'react-native';
import { compareArrays } from '../../../util/util';
import { japi } from '../../../api/api';
import { reportMemberExposure } from '../../../api/experiments';
import { inboxSettingsQueue } from '../../../api/queue';
import { notifyErrorToast } from '../../../components/toast';
import { EV_CHAT_WS_RECEIVE } from '../../websocket-layer';
import { Inbox, Conversation, getInbox } from '../index';
import {
  lastEvent,
  listen,
  notify,
  useDerivedEvent,
} from '../../../events/events';
import { getSignedInUser } from '../../../events/signed-in-user';
import {
  InboxOrder,
  inboxApplySearchFilters,
  inboxOrder,
  inboxSection,
} from '../../../kv-storage/inbox';
import {
  HidingSettings,
  defaultHidingSettings,
  isHiddenAsRude,
  isHiddenIntro,
} from '../hidden-intros';
import * as _ from 'lodash';


const MIN_INTROS_TO_APPLY_SEARCH_FILTERS = 1;

type Section = 'intros' | 'chats' | 'archive' | 'hidden';

const shouldApplySearchFilters = (
  conversations: Conversation[],
  section: Section,
  applySearchFilters: boolean,
): boolean =>
  section === 'intros' &&
  applySearchFilters &&
  conversations.length >= MIN_INTROS_TO_APPLY_SEARCH_FILTERS;

const getSection = (
  sectionIndex: number,
  showArchive: boolean,
  showHidden: boolean,
): Section => {
  if (showArchive) {
    return 'archive';
  } else if (showHidden) {
    return 'hidden';
  } else if (sectionIndex === 0) {
    return 'intros';
  } else {
    return 'chats';
  }
};

const LAST_PERSON_ID_BEFORE_INTRO_TEST = 402440;

const LAST_PERSON_ID_IN_INTRO_TEST = 408449;

type SortOption = { order: InboxOrder, label: string };

const UNTREATED_SORT_OPTIONS: SortOption[] = [
  { order: 'match', label: 'Best Matches First' },
  { order: 'latest', label: 'Latest First' },
];

const INTRO_TEST_EXPERIMENT = 'inbox-sort';

// Exposures weren't reported when the test began. Members who joined before
// they were are left out, because they'd only be reported if they came back,
// which those the test drove away wouldn't.
const LAST_PERSON_ID_BEFORE_INTRO_TEST_EXPOSURES = 405279;

type IntroTestVariant = 'control' | 'intros-matches-newest' | 'intros-newest';

const INTRO_TEST_VARIANTS: IntroTestVariant[] = [
  'intros-matches-newest',
  'control',
  'intros-newest',
  'control',
];

const INTRO_TEST_SORT_OPTIONS: Record<IntroTestVariant, SortOption[]> = {
  'control': UNTREATED_SORT_OPTIONS,
  'intros-matches-newest': [
    { order: 'intro', label: 'Top Intros' },
    { order: 'match', label: 'Top Matches' },
    { order: 'latest', label: 'Newest' },
  ],
  'intros-newest': [
    { order: 'intro', label: 'Top Intros' },
    { order: 'latest', label: 'Newest' },
  ],
};

// The variant of whoever is signed in, or null if they aren't in the test
const getIntroTestVariant = (): IntroTestVariant | null => {
  const personId = getSignedInUser()?.personId ?? 1;

  const isInIntroTest =
    Platform.OS === 'web' &&
    personId > LAST_PERSON_ID_BEFORE_INTRO_TEST &&
    personId <= LAST_PERSON_ID_IN_INTRO_TEST;

  return isInIntroTest
    ? INTRO_TEST_VARIANTS[personId % INTRO_TEST_VARIANTS.length]
    : null;
};

const getSortOptions = (): SortOption[] => {
  const variant = getIntroTestVariant();

  return variant ? INTRO_TEST_SORT_OPTIONS[variant] : UNTREATED_SORT_OPTIONS;
};

// Someone is exposed to the test once they're shown the inbox's sort options,
// whichever group they're in and whether or not they have any intros to sort:
// the options alone might put them off. The options are shown above intros
// and chats once the inbox has loaded. Counting everyone who signs up instead
// would dilute the test with people who never opened their inbox.
const reportIntroTestExposure = (
  section: Section,
  conversations: string[] | null,
): void => {
  const signedInUser = getSignedInUser();
  const variant = getIntroTestVariant();

  if (signedInUser === undefined || variant === null) return;
  if (signedInUser.personId <= LAST_PERSON_ID_BEFORE_INTRO_TEST_EXPOSURES) return;
  if (section !== 'intros' && section !== 'chats') return;
  if (conversations === null) return;

  reportMemberExposure(signedInUser.personUuid, INTRO_TEST_EXPERIMENT, variant);
};

/**
 * React hook that returns the list of `personUuid`s for the conversations
 * that belong to the requested inbox section. The list is memoised so that
 * the reference will only change when the ordering or membership actually
 * changes – this helps to minimise re-renders of parent components that pass
 * the list directly to a `FlatList`.
 *
 * @param section   Which sub-section of the inbox to return ("intros",
 *                  "chats" or "archive").
 * @param sortBy    Sorting preference index; mirrors the logic from the
 *                  original implementation in `components/inbox-tab.tsx`.
 */
const getSectionConversations = (
  inbox: Inbox | null,
  section: Section,
  settings: HidingSettings,
): Conversation[] => {
  if (!inbox) return [];

  const isHidden = (c: Conversation) => isHiddenIntro(c, settings);

  switch (section) {
    case 'intros':  return inbox.intros.conversations.filter((c) => !isHidden(c));
    case 'chats':   return inbox.chats.conversations;
    case 'archive': return inbox.archive.conversations;
    case 'hidden':  return inbox.intros.conversations.filter(isHidden);
    default:        return [];
  }
};

const sortConversations = (
  conversations: Conversation[],
  section: Section,
  sortBy: InboxOrder,
  applySearchFilters: boolean,
): Conversation[] => {
  if (conversations.length === 0) return conversations;

  const applySearchFilters_ =
    shouldApplySearchFilters(conversations, section, applySearchFilters);

  // When the user applies their search filters to intros, intros from outside
  // the filters sink below the rest, keeping their relative order otherwise.
  const filterRank = (c: Conversation) =>
    applySearchFilters_ && !c.matchesSearchFilters
      ? 0
      : 1;

  return [...conversations].sort((a, b) => {
    if (section === 'archive' || section === 'hidden') {
      return compareArrays([
        +b.lastMessageTimestamp,
      ], [
        +a.lastMessageTimestamp,
      ]);
    } else if (section === 'intros' && sortBy === 'intro') {
      return compareArrays(
        [filterRank(b), b.introScore ?? -1, b.matchPercentage, b.matchScore, +b.lastMessageTimestamp],
        [filterRank(a), a.introScore ?? -1, a.matchPercentage, a.matchScore, +a.lastMessageTimestamp],
      );
    } else if (section === 'intros' && sortBy === 'match') {
      return compareArrays(
        [filterRank(b), b.matchPercentage, b.matchScore, +b.lastMessageTimestamp],
        [filterRank(a), a.matchPercentage, a.matchScore, +a.lastMessageTimestamp],
      );
    } else {
      return compareArrays(
        [filterRank(b), +b.lastMessageTimestamp, b.matchPercentage, b.matchScore],
        [filterRank(a), +a.lastMessageTimestamp, a.matchPercentage, a.matchScore],
      );
    }
  });
};

type ConversationIds = {
  ids: string[]
  numIntrosWithinFilters: number | null
};

const computeConversationIds = (
  inbox: Inbox | null,
  section: Section,
  sortBy: InboxOrder,
  applySearchFilters: boolean,
  settings: HidingSettings,
): ConversationIds | null => {
  if (inbox === null) {
    return null;
  }

  const conversations = getSectionConversations(inbox, section, settings);
  const sorted = sortConversations(
    conversations, section, sortBy, applySearchFilters);

  // The sort sank every intro from outside the filters below those within
  // them, so the count of intros within is also the boundary's index.
  const numIntrosWithinFilters =
    shouldApplySearchFilters(sorted, section, applySearchFilters)
      ? sorted.filter((c) => c.matchesSearchFilters).length
      : null;

  return {
    ids: sorted.map((c) => c.personUuid),
    numIntrosWithinFilters,
  };
};

type DeviceSettings = {
  sectionIndex: number
  sortBy: InboxOrder | null
  showArchive: boolean
  showHidden: boolean
  applySearchFilters: boolean
  showSearchFilters: boolean
};

type InboxSettings = DeviceSettings & HidingSettings;

const EV_INBOX_SETTINGS = 'inbox-settings';

const defaultInboxSettings: InboxSettings = {
  sectionIndex: 0,
  sortBy: null,
  showArchive: false,
  showHidden: false,
  applySearchFilters: false,
  showSearchFilters: false,
  ...defaultHidingSettings,
};

const getInboxSettings = (): InboxSettings =>
  lastEvent<InboxSettings>(EV_INBOX_SETTINGS) ?? defaultInboxSettings;

const updateInboxSettings = (patch: Partial<InboxSettings>) => {
  const settings = { ...getInboxSettings(), ...patch };

  if (!_.isEqual(settings, getInboxSettings())) {
    notify<InboxSettings>(EV_INBOX_SETTINGS, settings);
  }
};

type Change = (settings: HidingSettings) => HidingSettings;

let savedSettings = defaultHidingSettings;
let unsavedChanges: Change[] = [];

const applyUnsavedChanges = () => updateInboxSettings(
  unsavedChanges.reduce((settings, change) => change(settings), savedSettings));

const onReceiveInboxSettings = (doc: any) => { // eslint-disable-line @typescript-eslint/no-explicit-any
  if (!doc?.duo_inbox && !doc?.duo_inbox_settings) return;

  const settings = doc.duo_inbox_settings ?? doc.duo_inbox.settings;

  savedSettings = {
    hideRudeIntros: settings?.hide_rude_intros ?? true,
    hiddenWords: settings?.hidden_words ?? [],
  };
  applyUnsavedChanges();
};

listen(EV_CHAT_WS_RECEIVE, onReceiveInboxSettings);

const saveChange = async (
  change: Change,
  patch: Record<string, string | string[]>,
) => {
  unsavedChanges = [...unsavedChanges, change];
  applyUnsavedChanges();

  const { ok } = await inboxSettingsQueue.addTask(
    () => japi('patch', '/profile-info', patch));

  if (ok) {
    savedSettings = change(savedSettings);
  } else {
    notifyErrorToast('Couldn’t save your filters. Try again later.');
  }

  unsavedChanges = _.without(unsavedChanges, change);
  applyUnsavedChanges();
};

const setHideRudeIntros = (hideRudeIntros: boolean) => saveChange(
  (settings) => ({ ...settings, hideRudeIntros }),
  { hide_rude_intros: hideRudeIntros ? 'Yes' : 'No' },
);

const addHiddenWords = (words: string[]) => saveChange(
  ({ hiddenWords, ...rest }) => ({
    ...rest,
    hiddenWords: [...words, ..._.difference(hiddenWords, words)],
  }),
  { add_hidden_words: words },
);

const removeHiddenWords = (words: string[]) => saveChange(
  ({ hiddenWords, ...rest }) => ({
    ...rest,
    hiddenWords: _.difference(hiddenWords, words),
  }),
  { remove_hidden_words: words },
);

let hasLoadedInboxSettings = false;

const loadInboxSettings = async () => {
  if (hasLoadedInboxSettings) return;
  hasLoadedInboxSettings = true;

  const [sortBy, sectionIndex, applySearchFilters] = await Promise.all([
    inboxOrder(),
    inboxSection(),
    inboxApplySearchFilters(),
  ]);

  updateInboxSettings({
    sortBy,
    sectionIndex,
    applySearchFilters: !!applySearchFilters,
  });
};

const resetInboxSettings = () => {
  hasLoadedInboxSettings = false;
  savedSettings = defaultHidingSettings;
  unsavedChanges = [];
  notify<InboxSettings>(EV_INBOX_SETTINGS, defaultInboxSettings);
};

const setInboxSettings = (patch: Partial<DeviceSettings>) => {
  updateInboxSettings(patch);
  if (patch.sectionIndex !== undefined) inboxSection(patch.sectionIndex);
  if (patch.sortBy) inboxOrder(patch.sortBy);
  if (patch.applySearchFilters !== undefined) {
    inboxApplySearchFilters(patch.applySearchFilters ? 1 : 0);
  }
};

const useInboxSettings = (): InboxSettings => {
  useEffect(() => { loadInboxSettings(); }, []);

  return useDerivedEvent(EV_INBOX_SETTINGS, getInboxSettings, []);
};

const useIsHiddenIntro = (conversation: Conversation | null): boolean =>
  useDerivedEvent(
    EV_INBOX_SETTINGS,
    () => !!conversation && isHiddenIntro(conversation, getInboxSettings()),
    [conversation],
  );

type ConversationsState = InboxSettings & {
  sortOptions: SortOption[]
  sortByIndex: number
  conversations: string[] | null
  numIntrosWithinFilters: number | null
  numHidden: number
  numHiddenAsRude: number
};

const withComputedConversations = (
  settings: InboxSettings,
  inbox: Inbox | null,
): ConversationsState => {
  const section = getSection(
    settings.sectionIndex, settings.showArchive, settings.showHidden);
  const sortOptions = getSortOptions();
  const sortByIndex = Math.max(
    0, sortOptions.findIndex((option) => option.order === settings.sortBy));

  const computed = computeConversationIds(
    inbox,
    section,
    sortOptions[sortByIndex].order,
    settings.applySearchFilters,
    settings);

  const hidden = getSectionConversations(inbox, 'hidden', settings);

  return {
    ...settings,
    sortOptions,
    sortByIndex,
    conversations: computed?.ids ?? null,
    numIntrosWithinFilters: computed?.numIntrosWithinFilters ?? null,
    numHidden: hidden.length,
    numHiddenAsRude: hidden.filter((c) => isHiddenAsRude(c, settings)).length,
  };
};

const useConversations = (): ConversationsState => {
  const settings = useInboxSettings();

  const [state, setState] = useState(
    () => withComputedConversations(settings, getInbox()));

  useEffect(() => {
    const update = () => setState((oldState) => {
      const newState = withComputedConversations(settings, getInbox());

      return _.isEqual(oldState, newState) ? oldState : newState;
    });

    update();

    return listen<Inbox | null>('inbox', update);
  }, [settings]);

  useEffect(() => {
    reportIntroTestExposure(
      getSection(state.sectionIndex, state.showArchive, state.showHidden),
      state.conversations);
  }, [state]);

  return state;
};

export {
  EV_INBOX_SETTINGS,
  MIN_INTROS_TO_APPLY_SEARCH_FILTERS,
  addHiddenWords,
  computeConversationIds,
  getInboxSettings,
  getSortOptions,
  removeHiddenWords,
  reportIntroTestExposure,
  resetInboxSettings,
  setHideRudeIntros,
  setInboxSettings,
  sortConversations,
  useConversations,
  useInboxSettings,
  useIsHiddenIntro,
};
