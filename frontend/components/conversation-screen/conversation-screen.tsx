import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
} from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useIsFocused, useNavigationState } from '@react-navigation/native';
import { useAppTheme } from '../../app-theme/app-theme';
import { useConversation } from '../../chat/application-layer/hooks/conversation';
import { useDraftMessage } from '../../chat/application-layer/hooks/draft-message';
import { COLUMN_MAX_WIDTH } from '../../constants/constants';
import { listen, notify, useDerivedEvent } from '../../events/events';
import { getTopRouteName } from '../../navigation/linking';
import type { RootParamList } from '../../navigation/linking';
import { dismissConversationNotificationsOnMobile } from '../../notifications/mobile';
import { useIsActive } from '../../util/use-is-active';
import { delay, possessive } from '../../util/util';
import { INBOX_PANEL_HEADER_HEIGHT, InboxPanel } from '../inbox-tab';
import { LoadingOrError } from '../loading-or-error';
import { openDeleteConversationModal } from '../modal/delete-conversation-modal';
import { GifPickedEvent } from '../modal/gif-picker-modal';
import {
  SIDE_PANEL_TOP,
  SIDE_PANEL_WIDTH,
  SidePanelLayout,
  useFitsSidePanels,
} from '../navigation/side-panel';
import {
  ProspectProfilePanel,
  useProspectProfile,
} from '../prospect-profile-screen/prospect-profile-screen';
import { STATUS_BAR_SPACER_EXTRA_HEIGHT } from '../status-bar-spacer';
import { TOP_NAV_BAR_HEIGHT, TopNavBar } from '../top-nav-bar';
import { BackButton } from '../top-nav-bar-button';
import { ClosedConversationNotice } from './closed-conversation-notice';
import {
  offerNotificationsAfterSending,
  useOfferNotificationsOnReceivedMessage,
  usePromptsOnLeaving,
} from './conversation-prompts';
import { ConversationScreenNavBar } from './conversation-screen-nav-bar';
import { Input } from './input';
import { MessageList, useScrollState } from './message-list';
import { QuoteCard } from './quote';
import { SkippedBar } from './skipped-bar';
import { useClosedConversation } from './use-closed-conversation';
import { useMessages } from './use-messages';
import { useProspect } from './use-prospect';

const useOpenedFromInboxOrUrl = (routeKey: string): boolean =>
  useNavigationState((state) => {
    const home = state.routes
      .slice(0, state.routes.findIndex((r) => r.key === routeKey))
      .reverse()
      .find((r) => r.name === 'Home');

    return !home || getTopRouteName(home.state) === 'Inbox';
  });

const ConversationScreen = ({navigation, route}: NativeStackScreenProps<RootParamList, 'Conversation Screen'>) => {
  const handle = route.params.personUuid;

  const { appTheme } = useAppTheme();
  const openedFromInboxOrUrl = useOpenedFromInboxOrUrl(route.key);
  const fitsInboxPanel = useFitsSidePanels(1, SIDE_PANEL_WIDTH);
  const showInboxPanel = openedFromInboxOrUrl && fitsInboxPanel;
  const showProfilePanel =
    useFitsSidePanels(showInboxPanel ? 2 : 1, SIDE_PANEL_WIDTH);
  const profile = useProspectProfile(
    showProfilePanel ? handle : undefined, { preferCache: true });

  const isActive = useIsActive();
  const isScreenFocused = useIsFocused();
  const isOnline = useDerivedEvent<boolean, boolean>(
    'chat-is-online', (isOnline) => isOnline ?? false, []);

  const prospect = useProspect(handle);
  const { personUuid, name, photoUuid, photoBlurhash, isAvailableUser } =
    prospect;

  const conversation = useConversation(personUuid ?? '');
  const [draft, saveDraft, clearDraft] = useDraftMessage(personUuid);
  const {
    messageIds,
    messageIdsRef,
    hasSentMessage,
    wasEmpty,
    isAtStart,
    send,
    sendTyping,
    loadOlder,
  } = useMessages(personUuid, isActive && isOnline);

  const { isSkipped, isJustDeleted, closedOutcome, onUndoSkip } =
    useClosedConversation({
      handle,
      personUuid,
      hasMessages: !!messageIds?.length,
      showInboxPanel,
      navigation,
      clearDraft,
    });

  useOfferNotificationsOnReceivedMessage(personUuid, messageIds);
  usePromptsOnLeaving(personUuid, messageIdsRef);

  // Surface the other person's name in the browser tab. App.tsx's
  // `documentTitle.formatter` reads `options.title` from the focused screen
  // and prepends it to "Duolicious". `name` is already seeded optimistically
  // from prospect-cache and refined once the API resolves, so we just track
  // whatever it currently holds.
  useLayoutEffect(() => {
    navigation.setOptions({
      title: name ? `${possessive(name)} chat` : undefined,
    });
  }, [navigation, name]);

  // Clear this conversation's notifications from the tray when the
  // conversation is opened, and again when the app returns to the foreground
  // while it's still open (a notification might've arrived in the background)
  useEffect(() => {
    if (isActive && personUuid) {
      dismissConversationNotificationsOnMobile(personUuid);
    }
  }, [personUuid, isActive]);

  const onPressSend = useCallback(async (
    text: string,
    questionCard?: QuoteCard,
  ): Promise<boolean> => {
    const status = send({ type: 'chat-text', text, questionCard });

    if (!status) return false;

    offerNotificationsAfterSending(name);

    return await status === 'sent';
  }, [send, name]);

  const onAudioComplete = useCallback((audioBase64: string) => {
    if (!send({ type: 'chat-audio', audioBase64 }, { timeoutMs: 2 * 60 * 1000 })) return;

    offerNotificationsAfterSending(name);
  }, [send, name]);

  const onPressGif = useCallback(() => notify('show-gif-picker'), []);

  useEffect(() => {
    if (!isScreenFocused) return;

    return listen<GifPickedEvent>('gif-picked', onPressSend);
  }, [onPressSend, isScreenFocused]);

  const listRef = useRef<ScrollView>(null);
  const scrollStateRef = useScrollState();

  const onFocus = useCallback(async () => {
    if (!messageIds?.length) return;

    await delay(200);
    listRef.current?.scrollToEnd({ animated: true });
  }, [messageIds]);

  const onPressDelete = personUuid && (conversation || hasSentMessage)
    ? () => openDeleteConversationModal({
      personUuid,
      name,
      isAvailableUser,
      isSkipped,
    })
    : undefined;

  const isLoading =
    messageIds === null ||
    draft === null ||
    messageIds.length === 0 && !prospect.details && isAvailableUser;

  return (
    <SidePanelLayout
      style={styles.layout}
      left={showInboxPanel && <InboxPanel openPersonUuid={personUuid} />}
      right={showProfilePanel && !profile.notFound && !profile.isError && !closedOutcome &&
        <ProspectProfilePanel
          handle={handle}
          data={profile.data}
          style={styles.sidePanel}
        />
      }
    >
      <SafeAreaView
        edges={['bottom', 'left', 'right']}
        style={[
          styles.safeAreaView,
          (showInboxPanel || showProfilePanel) && styles.besidePanels,
        ]}
      >
        <ConversationScreenNavBar
          navigation={navigation}
          handle={handle}
          personUuid={personUuid}
          urlSlug={prospect.details?.url_slug ?? null}
          isAvailableUser={isAvailableUser}
          photoUuid={photoUuid}
          photoBlurhash={photoBlurhash}
          name={name}
          isOnline={isOnline}
          onPressDelete={onPressDelete}
        />
        {isLoading && <LoadingOrError isError={prospect.isError} />}
        {!isLoading && personUuid &&
          <MessageList
            listRef={listRef}
            scrollStateRef={scrollStateRef}
            messageIds={messageIds}
            personUuid={personUuid}
            prospect={prospect}
            isAtStart={isAtStart}
            wasEmpty={wasEmpty}
            loadOlder={loadOlder}
          />
        }
        {isAvailableUser && !isSkipped && !isJustDeleted && draft !== null &&
          <Input
            initialValue={draft}
            onPressSend={onPressSend}
            onType={sendTyping}
            saveDraft={saveDraft}
            onPressGif={onPressGif}
            onAudioComplete={onAudioComplete}
            onFocus={onFocus}
          />
        }
        {(isSkipped || !isAvailableUser) &&
          <SkippedBar
            personUuid={personUuid}
            name={name}
            isAvailableUser={isAvailableUser}
            onUndoSkip={onUndoSkip}
            onPressDelete={onPressDelete}
          />
        }
        {closedOutcome && personUuid &&
          <View
            style={[
              styles.noticeOverlay,
              styles.besidePanels,
              { backgroundColor: appTheme.primaryColor },
            ]}
          >
            <TopNavBar containerStyle={styles.navBar}>
              <BackButton onPress={() => navigation.goBack()} position="left" />
            </TopNavBar>
            <ClosedConversationNotice
              outcome={closedOutcome}
              personUuid={personUuid}
              name={name}
              isAvailableUser={isAvailableUser}
              onUndoSkip={onUndoSkip}
            />
          </View>
        }
      </SafeAreaView>
    </SidePanelLayout>
  );
};

const styles = StyleSheet.create({
  layout: {
    flex: 1,
  },
  safeAreaView: {
    flex: 1,
  },
  navBar: {
    maxWidth: COLUMN_MAX_WIDTH,
    alignSelf: 'center',
  },
  besidePanels: {
    paddingTop:
      SIDE_PANEL_TOP + INBOX_PANEL_HEADER_HEIGHT / 2
      - STATUS_BAR_SPACER_EXTRA_HEIGHT - TOP_NAV_BAR_HEIGHT / 2,
  },
  sidePanel: {
    flex: 1,
  },
  noticeOverlay: {
    ...StyleSheet.absoluteFill,
    zIndex: 1000,
  },
});

export {
  ConversationScreen
};
