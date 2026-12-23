import {
  ActivityIndicator,
  AppState,
  AppStateStatus,
  NativeScrollEvent,
  NativeSyntheticEvent,
  Platform,
  ScrollView,
  StyleSheet,
  TextStyle,
  View,
  ViewStyle,
} from 'react-native';
import { Pressable } from '../pressable';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  Fragment,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';
import Ionicons from '@expo/vector-icons/Ionicons';
import { TOP_NAV_BAR_HEIGHT, TopNavBar } from '../top-nav-bar';
import { STATUS_BAR_SPACER_EXTRA_HEIGHT } from '../status-bar-spacer';
import { LogoActivityIndicator } from '../logo/logo-activity-indicator';
import { ChatMessage, TypingIndicator } from './chat-message';
import { DefaultText } from '../default-text';
import {
  MESSAGES_PER_PAGE,
  Message,
  markDisplayed,
} from '../../chat/application-layer';
import {
  fetchConversationAndNotify,
  getMessage,
  onReceiveMessageAndNotify,
  sendMessageAndNotify,
} from '../../chat/application-layer/hooks/message'
import { useConversation } from '../../chat/application-layer/hooks/conversation';
import { offerNotificationsOnce } from '../modal/notification-offer-modal';
import {
  IMAGES_URL,
} from '../../env/env';
import { api } from '../../api/api';
import { TopNavBarButton } from '../top-nav-bar-button';
import RotateCcw from "react-native-feather/lib/RotateCcw";
import Flag from "react-native-feather/lib/Flag";
import Trash2 from "react-native-feather/lib/Trash2";
import X from "react-native-feather/lib/X";
import {
  DeletionOutcome,
  getIsSkipped,
  postSkipped,
  setSkipped,
  useSkipped,
} from '../../hide-and-block/hide-and-block';
import { delay, isUuid, possessive } from '../../util/util';
import { ReportModalInitialData } from '../modal/report-modal';
import { openDeleteConversationModal } from '../modal/delete-conversation-modal';
import { listen, notify } from '../../events/events';
import { ImageBackground } from 'expo-image';
import { isMutualConversation, maybeRequestReview } from '../../store-review/store-review';
import { maybeShowSatisfactionSurvey } from '../modal/satisfaction-survey-modal';
import { MessageDivider }  from './message-divider';
import * as _ from 'lodash';
import { Input } from './input';
import {
  NativeStackNavigationProp,
  NativeStackScreenProps,
} from '@react-navigation/native-stack';
import { useIsFocused, useNavigationState } from '@react-navigation/native';
import { getTopRouteName } from '../../navigation/linking';
import type { RootParamList } from '../../navigation/linking';
import { useDraftMessage } from '../../chat/application-layer/hooks/draft-message';
import { QuoteCard } from './quote';
import { GifPickedEvent } from '../../components/modal/gif-picker-modal';
import { ButtonWithCenteredText } from '../button/centered-text';
import { SomethingWentWrongToast, notifyIconToast } from '../toast';
import { OnlineIndicator } from '../online-indicator';
import { useAppTheme } from '../../app-theme/app-theme';
import { useHover } from '../hover';
import { POPOVER_FADE_MS } from '../../animation/animation';
import { getProspectHint, setProspectHint } from '../../navigation/prospect-cache';
import { dismissConversationNotificationsOnMobile } from '../../notifications/mobile';
import { COLUMN_MAX_WIDTH } from '../../constants/constants';
import { INBOX_PANEL_HEADER_HEIGHT, InboxPanel } from '../inbox-tab';
import {
  ProspectProfilePanel,
  useProspectProfile,
} from '../prospect-profile-screen/prospect-profile-screen';
import {
  SIDE_PANEL_TOP,
  SIDE_PANEL_WIDTH,
  SidePanelCard,
  SidePanelLayout,
  useFitsSidePanels,
} from '../navigation/side-panel';

type ConversationProspectResponse = {
  person_uuid?: string,
  name?: string,
  photo_uuid?: string | null,
  photo_blurhash?: string | null,
  is_available?: boolean,
  is_skipped?: boolean,
  url_slug?: string | null,
};

const firstMamId = (messageIds: string[] | null): string => {
  if (!messageIds) {
    return ''
  }

  if (!messageIds.length) {
    return ''
  }

  const firstMessageId = messageIds[0];

  const message = getMessage(firstMessageId);

  if (!message) {
    return '';
  }

  if (message.message.type === 'chat-text') {
    return message.message.mamId ?? '';
  } else if (message.message.type === 'chat-audio') {
    return message.message.mamId ?? '';
  }

  return '';
};

const Menu = ({
  name,
  personUuid,
  onPressDelete,
  closeFn,
}: {
  name: string | undefined,
  personUuid: string,
  onPressDelete: (() => void) | undefined,
  closeFn: () => void,
}) => {
  const [isUpdating, setIsUpdating] = useState(false);
  const { appTheme } = useAppTheme();
  const { isSkipped, isLoading: isSkipLoading } = useSkipped(personUuid);

  const isLoading = isSkipLoading || name === undefined;

  const onPressSkip = useCallback(async () => {
    setIsUpdating(true);
    if (await postSkipped(personUuid, !isSkipped)) {
      closeFn();
    } else {
      notify<React.FC>('toast', SomethingWentWrongToast);
    }
    setIsUpdating(false);
  }, [isSkipped, closeFn, personUuid]);

  const onPressReport = useCallback(async () => {
    if (name === undefined) {
      return;
    }

    closeFn();

    const data: ReportModalInitialData = {
      name,
      personUuid,
      context: 'Conversation Screen',
      canDeleteConversation: onPressDelete !== undefined,
    };

    notify('open-report-modal', data);
  }, [name, personUuid, onPressDelete, closeFn]);

  const pressableStyle: ViewStyle = {
    flexDirection: 'row',
    gap: 10,
  };

  const iconContainerStyle: ViewStyle = {
    flexGrow: 1,
  };

  const iconStyle = {
    backgroundColor: isLoading ? '#ddd' : 'transparent',
    borderRadius: 3,
  };

  const labelContainerStyle: ViewStyle = {
    gap: 5,
    flexShrink: 1,
  };

  const labelStyle: TextStyle = {
    fontSize: 16,
    fontWeight: '600',
    color: isLoading ? '#ddd' : '#777',
    backgroundColor: isLoading ? '#ddd' : undefined,
    borderRadius: 3,
  };

  const subLabelStyle: TextStyle = {
    color: isLoading ? '#ddd' : '#aaa',
    backgroundColor: isLoading ? '#ddd' : undefined,
    borderRadius: 3,
  };

  const iconStroke = isLoading ? "transparent" : appTheme.secondaryColor;

  const borderRadius = 10;

  return (
    <Animated.View
      entering={FadeIn.duration(POPOVER_FADE_MS)}
      exiting={FadeOut.duration(POPOVER_FADE_MS)}
      style={{
        position: 'absolute',
        top: 45,
        right: 5,
        padding: 25,
        gap: 40,
        flexDirection: 'column',
        backgroundColor: appTheme.primaryColor,
        borderRadius: borderRadius,
        borderWidth: 1,
        borderColor: '#999',
        zIndex: 999,
        overflow: 'visible',
        maxWidth: 350,
      }}
    >
      <Pressable role="button" style={pressableStyle} onPress={isLoading ? undefined : onPressSkip}>
        {isSkipped &&
          <View style={iconContainerStyle}>
            <RotateCcw
              style={iconStyle}
              stroke={iconStroke}
              strokeWidth={4}
              height={18}
              width={18}
            />
          </View>
        }
        {!isSkipped &&
          <View style={iconContainerStyle}>
            <X
              style={iconStyle}
              stroke={iconStroke}
              strokeWidth={4}
              height={18}
              width={18}
            />
          </View>
        }
        <View style={labelContainerStyle}>
          <DefaultText style={labelStyle}>
            {isSkipped ? 'Undo skip' : 'Skip'}
          </DefaultText>
          <DefaultText style={subLabelStyle}>
            {isSkipped ?
              'Unblocks them and moves the conversation out of your archive' :
              'Blocks them from seeing your profile or messaging you, and ' +
              'moves the conversation to your archive'
            }
          </DefaultText>
        </View>
      </Pressable>
      {!isSkipped &&
        <Pressable role="button" style={pressableStyle} onPress={isLoading ? undefined : onPressReport}>
          <View style={iconContainerStyle}>
            <Flag
              style={iconStyle}
              stroke={iconStroke}
              strokeWidth={3}
              height={18}
              width={18}
            />
          </View>
          <View style={labelContainerStyle}>
            <DefaultText style={labelStyle}>
              Report
            </DefaultText>
            <DefaultText style={subLabelStyle}>
              Blocks them, moves the conversation to your archive, and
              notifies moderators
            </DefaultText>
          </View>
        </Pressable>
      }
      {onPressDelete &&
        <Pressable
          role="button"
          style={pressableStyle}
          onPress={isLoading ? undefined : () => { closeFn(); onPressDelete(); }}
        >
          <View style={iconContainerStyle}>
            <Trash2
              style={iconStyle}
              stroke={iconStroke}
              strokeWidth={3}
              height={18}
              width={18}
            />
          </View>
          <View style={labelContainerStyle}>
            <DefaultText style={labelStyle}>
              Delete
            </DefaultText>
            <DefaultText style={subLabelStyle}>
              Removes the conversation for good, and blocks them if you want
            </DefaultText>
          </View>
        </Pressable>
      }
      {isUpdating &&
        <View
          style={{
            position: 'absolute',
            top: 0,
            bottom: 0,
            left: 0,
            right: 0,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: appTheme.primaryColor,
            borderRadius: 10,
          }}
        >
          <LogoActivityIndicator size="large" color={appTheme.brandColor} />
        </View>
      }
    </Animated.View>
  );
};

const ConversationScreenNavBar = ({
  navigation,
  handle,
  personUuid,
  urlSlug,
  isAvailableUser,
  photoUuid,
  photoBlurhash,
  name,
  isOnline,
  onPressDelete,
}: {
  navigation: NativeStackNavigationProp<RootParamList>,
  handle: string,
  personUuid: string | undefined,
  urlSlug: string | null,
  isAvailableUser: boolean,
  photoUuid: string | null | undefined,
  photoBlurhash: string | null | undefined,
  name: string | undefined,
  isOnline: boolean,
  onPressDelete: (() => void) | undefined,
}) => {
  const { appTheme } = useAppTheme();
  const [showMenu, setShowMenu] = useState(false);
  const { hovered: isNameHovered, hoverProps: nameHoverProps } = useHover();

  // Profile links prefer the username (url_slug), falling back to the handle.
  const profileHandle = urlSlug || handle;

  const onPressName = useCallback(() => {
    if (isAvailableUser) {
      // The user is already in this conversation, so the prospect's bottom
      // "send intro" buttons would be redundant.
      setProspectHint(profileHandle, {
        name,
        photoBlurhash,
        hideBottomButtons: true,
      });
      navigation.navigate(
        'Prospect Profile Screen',
        {
          screen: 'Prospect Profile',
          params: { personUuid: profileHandle },
        }
      );
    }
  }, [isAvailableUser, name, profileHandle, photoBlurhash]);

  const toggleMenu = useCallback(() => {
    setShowMenu(x => !x);
  }, []);

  return (
    <TopNavBar containerStyle={styles.navBar}>
      <TopNavBarButton
        onPress={() => navigation.goBack()}
        iconName="arrow-back"
        accessibilityLabel="Back"
        position="left"
        secondary={true}
      />
      <Pressable
        onPress={onPressName}
        link={isAvailableUser ? { href: `/${profileHandle}` } : undefined}
        {...nameHoverProps}
        style={{
          justifyContent: 'center',
          alignItems: 'center',
          maxWidth: 220,
          overflow: 'visible',
          flexDirection: 'row',
          gap: 10,
        }}
      >
        <View
          style={{
            width: 30,
            height: 30,
          }}
        >
          <ImageBackground
            source={photoUuid && { uri: `${IMAGES_URL}/450-${photoUuid}.jpg` }}
            placeholder={photoBlurhash && { blurhash: photoBlurhash }}
            transition={150}
            style={{
              width: 30,
              height: 30,
              borderRadius: 9999,
              backgroundColor: photoUuid ? 'white' : appTheme.avatarBackgroundColor,
              justifyContent: 'center',
              alignItems: 'center',
              overflow: 'hidden',
            }}
          >
            {!photoUuid &&
              <Ionicons
                style={{
                  fontSize: 14,
                  color: appTheme.avatarColor,
                }}
                name={'person'}
              />
            }
          </ImageBackground>
          <OnlineIndicator
            personUuid={personUuid}
            size={16}
            borderWidth={2}
            style={{
              position: 'absolute',
              bottom: -4,
              right: -4,
            }}
          />
        </View>
        <DefaultText
          style={{
            fontWeight: '700',
            fontSize: 20,
            textDecorationLine: isNameHovered && isAvailableUser ? 'underline' : 'none',
          }}
          numberOfLines={1}
        >
          {name ?? '...'}
        </DefaultText>
        <ActivityIndicator
          size="small"
          color={appTheme.brandColor}
          style={{
            opacity: isOnline ? 0 : 1,
          }}
        />
      </Pressable>
      {isAvailableUser && personUuid &&
        <TopNavBarButton
          onPress={toggleMenu}
          iconName="ellipsis-vertical"
          accessibilityLabel="More options"
          position="right"
          secondary={true}
        />
      }
      {showMenu && personUuid &&
        <Menu
          name={name}
          personUuid={personUuid}
          onPressDelete={onPressDelete}
          closeFn={() => setShowMenu(false)}
        />
      }
    </TopNavBar>
  );
};

const useOpenedFromInboxOrUrl = (routeKey: string): boolean =>
  useNavigationState((state) => {
    const home = state.routes
      .slice(0, state.routes.findIndex((r) => r.key === routeKey))
      .reverse()
      .find((r) => r.name === 'Home');

    return !home || getTopRouteName(home.state) === 'Inbox';
  });

const offerNotificationsAfterSending = (name: string | undefined) =>
  offerNotificationsOnce({
    title: name ? `Know when ${name} replies` : 'Know when they reply',
    message: `${name ?? 'They'} might reply while you’re away.`,
  });

const useOfferNotificationsOnReceivedMessage = (
  personUuid: string | undefined,
  messageIds: string[] | null,
) => {
  const isFocused = useIsFocused();
  const conversation = useConversation(personUuid ?? '');
  const name = conversation && !conversation.hidden ? conversation.name : null;

  const hasReceivedMessage = (messageIds ?? []).some((id) => {
    const message = getMessage(id)?.message;
    return message !== undefined &&
      message.type !== 'typing' &&
      !message.fromCurrentUser;
  });

  useEffect(() => {
    if (isFocused && hasReceivedMessage && name) {
      offerNotificationsOnce({
        title: `Don’t miss ${possessive(name)} next message`,
        message: `${name} might message you again while you’re away.`,
      });
    }
  }, [isFocused, hasReceivedMessage, name]);
};

const MAX_MS_SINCE_INTRO_REPLY = 24 * 60 * 60 * 1000;

const MIN_HIGH_MATCH_PERCENTAGE = 80;

const MIN_MESSAGES_IN_LONG_SITTING = 10;

const hintedPersonUuid = (handle: string): string | undefined =>
  isUuid(handle) ? handle : getProspectHint(handle)?.personUuid;

const ConversationScreen = ({navigation, route}: NativeStackScreenProps<RootParamList, 'Conversation Screen'>) => {
  const { appTheme } = useAppTheme();
  const openedFromInboxOrUrl = useOpenedFromInboxOrUrl(route.key);
  const fitsInboxPanel = useFitsSidePanels(1, SIDE_PANEL_WIDTH);
  const showInboxPanel = openedFromInboxOrUrl && fitsInboxPanel;
  const showProfilePanel =
    useFitsSidePanels(showInboxPanel ? 2 : 1, SIDE_PANEL_WIDTH);
  const [isActive, setIsActive] = useState(AppState.currentState === 'active');
  const [isOnline, setIsOnline] = useState(false);

  const [messageIds, setMessageIds] = useState<string[] | null>(null);
  const hasFetchedAll = useRef(false);
  const hasFinishedFirstLoad = useRef(false);
  const isFetchingNextPage = useRef(false);
  const [isFocused, setIsFocused] = useState(true);

  const scrollOffsetRef = useRef(0);
  const layoutMeasurementRef = useRef({ height: 0 });

  // Descriptive details (name, photo, availability, skipped state) are not
  // passed through route params (URL-safe). They are populated from an
  // in-memory hint cache for an optimistic render, and confirmed / filled in
  // via a single `/conversation-prospect/:uuid` request shared with the nav
  // bar's overflow menu. We use that endpoint rather than `/prospect-profile`
  // because the latter records the request as a profile visit — opening a
  // chat shouldn't surface the user in the prospect's "Visitors" tab.
  const handle = route.params.personUuid;

  const initialHint = getProspectHint(handle) ?? {};
  const [personUuid, setPersonUuid] = useState(() => hintedPersonUuid(handle));
  const [name, setName] = useState<string | undefined>(initialHint.name);
  const [photoUuid, setPhotoUuid] = useState<string | null | undefined>(
    initialHint.photoUuid);
  const [photoBlurhash, setPhotoBlurhash] = useState<string | null | undefined>(
    initialHint.photoBlurhash);
  const [isAvailableUser, setIsAvailableUser] = useState<boolean>(
    initialHint.isAvailableUser ?? true);
  // The prospect's url_slug, resolved from /conversation-prospect; used to link
  // to their profile by username rather than uuid.
  const [urlSlug, setUrlSlug] = useState<string | null>(null);
  const [justSkipped, setJustSkipped] =
    useState<'skipped' | 'reported' | null>(null);
  const [justDeleted, setJustDeleted] = useState(false);

  // If the user navigates to the conversation screen via a deep link, but the
  // conversation screen was already open on a conversation with a different
  // person, then the screen should be cleared.
  const [messagesPersonUuid, setMessagesPersonUuid] = useState(personUuid);
  if (messagesPersonUuid !== personUuid) {
    setMessagesPersonUuid(personUuid);
    setMessageIds(null);
  }

  const markUnavailable = useCallback(() => {
    setIsAvailableUser(false);
    setProspectHint(handle, { isAvailableUser: false });
  }, [handle]);

  const applyProspect = useCallback((j: ConversationProspectResponse) => {
    const hint = {
      name: j.name ?? undefined,
      photoUuid: j.photo_uuid ?? null,
      photoBlurhash: j.photo_blurhash ?? null,
      isAvailableUser: !!j.is_available,
      personUuid: j.person_uuid,
    };
    setName(hint.name);
    setPhotoUuid(hint.photoUuid);
    setPhotoBlurhash(hint.photoBlurhash);
    setIsAvailableUser(hint.isAvailableUser);
    if (j.person_uuid) {
      setSkipped(j.person_uuid, { isSkipped: !!j.is_skipped, networkState: 'settled' });
    }
    setUrlSlug(j.url_slug ?? null);
    setPersonUuid(j.person_uuid ?? hintedPersonUuid(handle));
    setProspectHint(handle, hint);
  }, [handle]);

  const profile = useProspectProfile(
    showProfilePanel ? handle : undefined, { preferCache: true });

  /* eslint-disable react-hooks/set-state-in-effect */
  useEffect(() => {
    // Re-seed from the (possibly newly populated) hint on every handle
    // change. `useState` initializers only run on first mount, so when the
    // screen instance is reused with a different handle we'd otherwise show
    // the previous prospect's name and photo until the API resolves.
    const hint = getProspectHint(handle) ?? {};
    setPersonUuid(hintedPersonUuid(handle));
    setJustSkipped(null);
    setJustDeleted(false);
    setName(hint.name);
    setPhotoUuid(hint.photoUuid);
    setPhotoBlurhash(hint.photoBlurhash);
    setIsAvailableUser(hint.isAvailableUser ?? true);
    setUrlSlug(null);

    let cancelled = false;
    (async () => {
      const response = await api<ConversationProspectResponse>('get', `/conversation-prospect/${handle}`);
      if (cancelled) return;
      if (!response.ok) {
        // Hard-deleted prospects 404 here. Mark them unavailable so the
        // "this user is no longer reachable" UI renders on a cold-start
        // deep-link to `/chat/<handle>` (where there's no inbox-item
        // hint to seed `isAvailableUser` from).
        markUnavailable();
        return;
      }
      applyProspect(response.json ?? {});
    })();
    return () => { cancelled = true; };
  }, [handle]);
  /* eslint-enable react-hooks/set-state-in-effect */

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

  // Load & persist draft message for this conversation (after personUuid available)
  const [draft, saveDraft] = useDraftMessage(personUuid);

  const listRef = useRef<ScrollView>(null);

  const onPressSend = useCallback(async (
    text: string,
    questionCard?: QuoteCard,
  ): Promise<boolean> => {
    if (!personUuid) return false;

    const { id, status } = sendMessageAndNotify(
      personUuid,
      { type: 'chat-text', text, questionCard }
    );

    setMessageIds(messageIds => [...(messageIds ?? []), id]);

    offerNotificationsAfterSending(name);

    return await status === 'sent';
  }, [personUuid, name]);

  const messageIdsRef = useRef(messageIds);

  useEffect(() => {
    messageIdsRef.current = messageIds;
  }, [messageIds]);

  const conversation = useConversation(personUuid ?? '');

  const matchPercentageRef = useRef(0);

  useEffect(() => {
    matchPercentageRef.current = conversation?.matchPercentage ?? 0;
  }, [conversation]);

  useEffect(() => {
    const openedAt = Date.now();

    return () => {
      if (getIsSkipped(personUuid)) return;

      const messages = (messageIdsRef.current ?? []).flatMap((id) => {
        const m = getMessage(id);
        return m?.status === 'sent' && m.message.type !== 'typing'
          ? [m.message]
          : [];
      });

      const sent = messages.filter((m) => m.fromCurrentUser);

      const isHighMatchIntroReply =
        messages.length < MESSAGES_PER_PAGE &&
        messages[0]?.fromCurrentUser === false &&
        sent.length > 0 &&
        Date.now() - sent[0].timestamp.getTime() < MAX_MS_SINCE_INTRO_REPLY &&
        matchPercentageRef.current >= MIN_HIGH_MATCH_PERCENTAGE;

      const isLongSitting = sent
        .filter((m) => m.timestamp.getTime() >= openedAt)
        .length >= MIN_MESSAGES_IN_LONG_SITTING;

      if (isMutualConversation(messages)) {
        maybeRequestReview(1000);
        maybeShowSatisfactionSurvey('mutual conversation');
        maybeShowSatisfactionSurvey('new member mutual conversation');
      }
      if (isHighMatchIntroReply) {
        maybeShowSatisfactionSurvey('high match intro reply');
      }
      if (isLongSitting) {
        maybeShowSatisfactionSurvey('long sitting');
      }
    };
  }, [personUuid]);

  const sendTypingMessage = useMemo(
    () => _.debounce(
      () => personUuid && sendMessageAndNotify(personUuid, { type: 'typing' }),
      1000,
      {
        leading: true,
        trailing: false,
        maxWait: 1000,
      },
    ),
    [personUuid]
  );

  const onPressGif = useCallback(() => {
    notify('show-gif-picker');
  }, []);

  const isScreenFocused = useIsFocused();

  useOfferNotificationsOnReceivedMessage(personUuid, messageIds);

  useEffect(() => {
    if (!isScreenFocused) return;

    return listen<GifPickedEvent>('gif-picked', onPressSend);
  }, [onPressSend, isScreenFocused]);

  const onAudioComplete = useCallback((audioBase64: string) => {
    if (!personUuid) return;

    const { id } = sendMessageAndNotify(
      personUuid,
      { type: 'chat-audio', audioBase64 },
      { timeoutMs: 2 * 60 * 1000 }
    );

    setMessageIds(messageIds => [...(messageIds ?? []), id]);

    offerNotificationsAfterSending(name);
  }, [personUuid, name]);

  const onFocus = useCallback(async () => {
    if (listRef.current && (messageIds ?? []).length !== 0) {
      await delay(200);
      listRef.current.scrollToEnd({ animated: true });
    }
  }, [messageIds]);

  const maybeLoadNextPage = useCallback(async () => {
    if (hasFetchedAll.current || !personUuid) {
      return;
    }

    if (isFetchingNextPage.current) {
      return;
    }
    isFetchingNextPage.current = true;

    const fetchedMessageIds = await fetchConversationAndNotify(
      personUuid,
      firstMamId(messageIds),
    );

    isFetchingNextPage.current = false;

    if (fetchedMessageIds !== 'timeout') {
      // Prevents the list from moving up to the newly added speech bubbles and
      // triggering another fetch
      if (listRef.current) listRef.current.scrollTo({ y: 2, animated: false });

      setMessageIds([...(fetchedMessageIds ?? []), ...(messageIds ?? [])]);

      hasFetchedAll.current = !(fetchedMessageIds && fetchedMessageIds.length);
    }
  }, [messageIds]);

  const isCloseToTop = ({contentOffset}: NativeScrollEvent) => contentOffset.y < 1;

  const isAtBottom = ({layoutMeasurement, contentOffset, contentSize}: NativeScrollEvent) => {
    const epsilon = 1;

    return Math.abs(
      layoutMeasurement.height + contentOffset.y -
      contentSize.height
    ) >= epsilon;
  };

  const onScroll = useCallback(({nativeEvent}: NativeSyntheticEvent<NativeScrollEvent>) => {
    scrollOffsetRef.current = nativeEvent.contentOffset.y;
    layoutMeasurementRef.current = nativeEvent.layoutMeasurement;

    if (isCloseToTop(nativeEvent) && hasFinishedFirstLoad.current) {
      maybeLoadNextPage();
    }

    if (messageIds !== null && isAtBottom(nativeEvent)) {
      hasFinishedFirstLoad.current = true;
    }
  }, [maybeLoadNextPage]);

  const lastMessageId = _.last(messageIds);

  const markLastMessageRead = useCallback(async () => {
    if (!lastMessageId) {
      return;
    }

    const lastMessage = getMessage(lastMessageId);

    if (!lastMessage) {
      return;
    }

    if (lastMessage.message.type === 'typing') {
      return;
    }

    if (
      Platform.OS !== 'web' &&
      ['background', 'inactive'].includes(AppState.currentState)
    ) {
      return;
    }

    if (personUuid) {
      await markDisplayed(personUuid, lastMessage.message.id, null);
    }
  }, [lastMessageId, personUuid]);

  const afterDelete = useCallback((toastSuffix: string = '') => {
    messageIdsRef.current = [];
    setMessageIds([]);
    saveDraft('');

    if (showInboxPanel) {
      setJustDeleted(true);
    } else {
      notifyIconToast(
        `Conversation deleted${toastSuffix}`,
        (color) => <Trash2 stroke={color} height={20} width={20} />,
      );
    }
  }, [showInboxPanel, saveDraft]);

  const onDeleted = useCallback(() => {
    afterDelete();

    if (!showInboxPanel) {
      navigation.popToTop();
    }
  }, [afterDelete, showInboxPanel, navigation]);

  const onPostSkip = useCallback((
    wasReported: boolean,
    deletion: DeletionOutcome,
  ) => {
    const verb = wasReported ? 'reported' : 'skipped';

    if (deletion === 'deleted') {
      afterDelete(name && `, ${name} ${verb}`);
    }

    if (deletion === 'failed') {
      notify<React.FC>('toast', SomethingWentWrongToast);
    }

    if (showInboxPanel) {
      setJustSkipped(verb);
    } else {
      navigation.popToTop();
    }
  }, [afterDelete, name, showInboxPanel, navigation]);

  const { isSkipped, isPosting } = useSkipped(personUuid, onPostSkip);

  const openDeleteModal = useCallback(() => {
    if (personUuid) {
      openDeleteConversationModal({
        personUuid,
        name,
        isAvailableUser,
        onDeleted,
      });
    }
  }, [personUuid, name, isAvailableUser, onDeleted]);

  const canDelete = !!messageIds?.length;

  const skippedNotice = isSkipped && justSkipped;
  const NoticeIcon =
    justDeleted ? Trash2 :
    skippedNotice === 'reported' ? Flag :
    X;

  const undoSkipButton = (
    <ButtonWithCenteredText
      secondary={true}
      borderColor={appTheme.secondaryColor}
      loading={isPosting}
      containerStyle={styles.barButton}
      onPress={async () => {
        if (!personUuid) {
          return;
        }

        if (await postSkipped(personUuid, false)) {
          setJustDeleted(false);
        } else {
          notify<React.FC>('toast', SomethingWentWrongToast);
        }
      }}
    >
      Undo skip
    </ButtonWithCenteredText>
  );

  const deleteButton = canDelete && (
    <ButtonWithCenteredText
      secondary={true}
      borderColor="#e91010"
      textColor="#e91010"
      containerStyle={styles.barButton}
      onPress={openDeleteModal}
    >
      Delete
    </ButtonWithCenteredText>
  );

  // Fetch the first page of messages when the conversation is first opened
  // while online
  const fetchFirstPage = useCallback((personUuid: string) =>
    fetchConversationAndNotify(personUuid).then((fetchedMessageIds) => {
      if (fetchedMessageIds === 'timeout') {
        return;
      }

      setMessageIds((messageIds) => {
        const lastIdOfPage = _.last(fetchedMessageIds);

        if (
          messageIds === null ||
          lastIdOfPage && !messageIds.includes(lastIdOfPage)
        ) {
          return fetchedMessageIds;
        } else {
          return messageIds;
        }
      });
    }), []);

  useEffect(() => {
    const onChangeAppState = (state: AppStateStatus) => {
      setIsActive(state === 'active');
    };

    const subscription = AppState.addEventListener('change', onChangeAppState);

    return () => subscription.remove();
  }, []);

  useLayoutEffect(() => {
    return listen<boolean>(
      'chat-is-online',
      (data) => setIsOnline(data ?? false),
      true,
    );
  }, []);

  useEffect(() => {
    if (isActive && isOnline && personUuid) {
      fetchFirstPage(personUuid)
    }
  }, [personUuid, isActive && isOnline]);

  // Clear this conversation's notifications from the tray when the
  // conversation is opened, and again when the app returns to the foreground
  // while it's still open (a notification might've arrived in the background)
  useEffect(() => {
    if (isActive && personUuid) {
      dismissConversationNotificationsOnMobile(personUuid);
    }
  }, [personUuid, isActive]);

  // Scroll to end when last message changes
  useEffect(() => {
    (async () => {
      await delay(500);
      if (listRef.current) {
        listRef.current.scrollToEnd({ animated: true });
      }
    })();
  }, [_.last(messageIds)]);


  // Listen for new messages
  useEffect(() => {
    if (!personUuid) return;

    return onReceiveMessageAndNotify(
      (message: Message) => {
        if (message.type === 'chat-text' || message.type === 'chat-audio') {
          setMessageIds(messageIds => [...(messageIds ?? []), message.id]);
          setJustDeleted(false);
        }
      },
      personUuid,
      isFocused
    );
  }, [personUuid, isFocused]);

  const deletedNotice =
    isSkipped && skippedNotice !== 'reported' ?
      `You skipped ${name ?? 'them'}, so they can’t see your profile or message you.` :
    isSkipped ?
      `${name ?? 'They'} can’t see your profile or message you.` :
    isAvailableUser ?
      `If ${name ?? 'this person'} messages you again, a new conversation will start.` :
      '';

  if (Platform.OS === 'web') {
    // eslint-disable-next-line react-hooks/rules-of-hooks
    useEffect(() => {
      const handleFocus = () => {
        markLastMessageRead();
        setIsFocused(true);
      };

      const handleBlur = () => {
        setIsFocused(false);
      };

      // Add event listeners
      window.addEventListener('focus', handleFocus);
      window.addEventListener('blur', handleBlur);

      // Clean up
      return () => {
        window.removeEventListener('focus', handleFocus);
        window.removeEventListener('blur', handleBlur);
      };
    }, [markLastMessageRead]);
  }

  return (
    <SidePanelLayout
      style={styles.layout}
      left={showInboxPanel &&
        <SidePanelCard style={styles.sidePanel}>
          <InboxPanel openPersonUuid={personUuid} />
        </SidePanelCard>
      }
      right={showProfilePanel && !profile.notFound && !skippedNotice && !justDeleted &&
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
          urlSlug={urlSlug}
          isAvailableUser={isAvailableUser}
          photoUuid={photoUuid}
          photoBlurhash={photoBlurhash}
          name={name}
          isOnline={isOnline}
          onPressDelete={canDelete ? openDeleteModal : undefined}
        />
        {messageIds === null &&
          <View style={{flexGrow: 1, justifyContent: 'center', alignItems: 'center'}}>
            <LogoActivityIndicator size="large" color={appTheme.brandColor} />
          </View>
        }
        {messageIds !== null && personUuid &&
          <ScrollView
            ref={listRef}
            onScroll={onScroll}
            onContentSizeChange={(_, contentHeight) => {
              const distanceToBottom = (
                contentHeight - (
                  scrollOffsetRef.current + layoutMeasurementRef.current.height
                )
              );

              if (listRef.current && distanceToBottom < 100) {
                listRef.current.scrollToEnd({ animated: true });
              }
            }}
            scrollEventThrottle={0}
            maintainVisibleContentPosition={{
              minIndexForVisible: 0
            }}
            contentContainerStyle={{
              paddingTop: 10,
              maxWidth: 600,
              width: '100%',
              alignSelf: 'center',
              ...(messageIds.length === 0 ? {
                justifyContent: 'center',
                alignItems: 'center',
                flexGrow: 1,
              } : {}),
              gap: 10,
            }}
          >
            {messageIds.length === 0 &&
              <>
                <ImageBackground
                  source={photoUuid && { uri: `${IMAGES_URL}/450-${photoUuid}.jpg` }}
                  placeholder={photoBlurhash && { blurhash: photoBlurhash }}
                  transition={150}
                  style={{
                    height: 200,
                    width: 200,
                    margin: 2,
                    borderRadius: 999,
                    borderColor: 'white',
                    backgroundColor: photoUuid ? 'white' : appTheme.avatarBackgroundColor,
                    overflow: 'hidden',
                    justifyContent: 'center',
                    alignItems: 'center',
                    alignSelf: 'center',
                  }}
                >
                  {!photoUuid &&
                    <Ionicons
                      style={{
                        fontSize: 40,
                        color: appTheme.avatarColor,
                      }}
                      name={'person'}
                    />
                  }
                </ImageBackground>
                {name &&
                  <>
                    <DefaultText
                      style={{
                        marginTop: 20,
                        marginBottom: 10,
                        fontFamily: 'Trueno',
                        textAlign: 'center',
                        marginLeft: '15%',
                        marginRight: '15%',
                      }}
                    >
                      This is the start of your conversation with {name}
                    </DefaultText>
                    <DefaultText
                      style={{
                        textAlign: 'center',
                        marginLeft: '10%',
                        marginRight: '10%',
                      }}
                    >
                      Intros on Duolicious have to be totally unique! Try
                      asking {name} about something interesting on their profile...
                    </DefaultText>
                  </>
                }
              </>
            }
            {messageIds.length > 0 && [... new Set(messageIds)].map((messageId, i, uniqueMessageIds) => {
              const [previousMessage, message] = [
                getMessage(uniqueMessageIds[i - 1]),
                getMessage(messageId)];

              return (
                <Fragment key={messageId}>
                  {previousMessage && message &&
                    <MessageDivider
                      previousMessage={previousMessage.message}
                      message={message.message}
                    />
                  }
                  <ChatMessage
                    messageId={messageId}
                    personUuid={personUuid}
                    name={name}
                    avatarUuid={photoUuid}
                    isLastMessage={i === uniqueMessageIds.length - 1}
                  />
                </Fragment>
              );
            })}
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'flex-start',
              }}
            >
              <TypingIndicator
                personUuid={personUuid}
                avatarUuid={photoUuid}
              />
            </View>
          </ScrollView>
        }
        {isAvailableUser && !isSkipped && draft !== null &&
          <Input
            initialValue={draft}
            onPressSend={onPressSend}
            onType={sendTypingMessage}
            saveDraft={saveDraft}
            onPressGif={onPressGif}
            onAudioComplete={onAudioComplete}
            onFocus={onFocus}
          />
        }
        {isAvailableUser && isSkipped &&
          <View
            style={[
              styles.skippedBar,
              { backgroundColor: appTheme.interactiveBorderColor },
            ]}
          >
            <DefaultText style={styles.skippedBarText}>
              You skipped {name ?? 'this person'}, so you can’t message each
              other.
            </DefaultText>
            <View style={styles.barButtons}>
              {undoSkipButton}
              {deleteButton}
            </View>
          </View>
        }
        {(justDeleted || skippedNotice) &&
          <View
            style={[
              styles.skippedNoticeOverlay,
              styles.besidePanels,
              { backgroundColor: appTheme.primaryColor },
            ]}
          >
            <TopNavBar containerStyle={styles.navBar}>
              <TopNavBarButton
                onPress={() => navigation.goBack()}
                iconName="arrow-back"
                accessibilityLabel="Back"
                position="left"
                secondary={true}
              />
            </TopNavBar>
            <View style={styles.skippedNotice}>
              <NoticeIcon
                stroke={appTheme.brandColor}
                strokeWidth={3}
                height={48}
                width={48}
              />
              <DefaultText style={styles.skippedNoticeTitle}>
                {justDeleted
                  ? 'Conversation deleted'
                  : `You ${skippedNotice} ${name ?? 'them'}`
                }
              </DefaultText>
              <DefaultText style={{ textAlign: 'center', color: appTheme.hintColor }}>
                {skippedNotice === 'reported' &&
                  'Thanks for telling us. Our moderators will look into it. '}
                {justDeleted
                  ? deletedNotice
                  : `${name ?? 'They'} can’t see your profile or message you. ` +
                    'Your conversation with them is now in your archive.'
                }
              </DefaultText>
              {isSkipped && isAvailableUser && justSkipped !== 'reported' &&
                undoSkipButton
              }
            </View>
          </View>
        }
        {!isAvailableUser &&
          <View
            style={[
              styles.skippedBar,
              { backgroundColor: appTheme.interactiveBorderColor },
            ]}
          >
            <DefaultText style={styles.skippedBarText}>
              This person isn’t available right now. This often means their
              account is inactive or was deleted.
            </DefaultText>
            {deleteButton}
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
  skippedNoticeOverlay: {
    ...StyleSheet.absoluteFill,
    zIndex: 1000,
  },
  skippedNotice: {
    flex: 1,
    maxWidth: 400,
    alignSelf: 'center',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 14,
    paddingBottom: 100,
  },
  skippedNoticeTitle: {
    fontSize: 20,
    fontWeight: '700',
  },
  skippedBar: {
    maxWidth: 600,
    width: '100%',
    alignSelf: 'center',
    alignItems: 'center',
    paddingTop: 10,
    paddingHorizontal: 20,
  },
  skippedBarText: {
    fontFamily: 'Trueno',
    textAlign: 'center',
  },
  barButtons: {
    flexDirection: 'row',
    gap: 10,
  },
  barButton: {
    width: 160,
    height: 40,
  },
});

export {
  ConversationScreen
};
