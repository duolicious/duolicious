import {
  ActivityIndicator,
  AppState,
  AppStateStatus,
  NativeScrollEvent,
  NativeSyntheticEvent,
  Platform,
  ScrollView,
  StyleSheet,
  View,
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
import { LoadingOrError } from '../loading-or-error';
import { LogoActivityIndicator } from '../logo/logo-activity-indicator';
import { ChatMessage, TypingIndicator } from './chat-message';
import {
  ClosedConversationNotice,
  getClosedConversationOutcome,
} from './closed-conversation-notice';
import { DefaultText } from '../default-text';
import {
  DeletedConversation,
  EV_CONVERSATION_DELETED,
  MESSAGES_PER_PAGE,
  Message,
  markDisplayed,
} from '../../chat/application-layer';
import {
  fetchConversationAndNotify,
  getMessage,
  messageEventKey,
  onReceiveMessageAndNotify,
  sendMessageAndNotify,
} from '../../chat/application-layer/hooks/message'
import { useConversation } from '../../chat/application-layer/hooks/conversation';
import { offerNotificationsOnce } from '../modal/notification-offer-modal';
import {
  IMAGES_URL,
} from '../../env/env';
import { api } from '../../api/api';
import { BackButton, TopNavBarButton } from '../top-nav-bar-button';
import RotateCcw from "react-native-feather/lib/RotateCcw";
import Flag from "react-native-feather/lib/Flag";
import Trash2 from "react-native-feather/lib/Trash2";
import X from "react-native-feather/lib/X";
import { getIsSkipped, postSkipped, setSkipped, useSkipped } from '../../hide-and-block/hide-and-block';
import { isUuid, possessive } from '../../util/util';
import { ReportModalInitialData } from '../modal/report-modal';
import { openDeleteConversationModal } from '../modal/delete-conversation-modal';
import { listen, notify, useDerivedEvent } from '../../events/events';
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
import { ConversationStart, IS_SHORT_SCREEN } from './conversation-start';
import { GifPickedEvent } from '../../components/modal/gif-picker-modal';
import { ButtonWithCenteredText } from '../button/centered-text';
import { SomethingWentWrongToast, notifyIconToast } from '../toast';
import { OnlineIndicator } from '../online-indicator';
import { useAppTheme } from '../../app-theme/app-theme';
import { useHover } from '../hover';
import { POPOVER_FADE_MS, usePressableAnimation } from '../../animation/animation';
import { getProspectHint, setProspectHint } from '../../navigation/prospect-cache';
import { dismissConversationNotificationsOnMobile } from '../../notifications/mobile';
import { COLUMN_MAX_WIDTH, RED } from '../../constants/constants';
import { INBOX_PANEL_HEADER_HEIGHT, InboxPanel } from '../inbox-tab';
import {
  ProspectProfilePanel,
  useProspectProfile,
} from '../prospect-profile-screen/prospect-profile-screen';
import {
  SIDE_PANEL_TOP,
  SIDE_PANEL_WIDTH,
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
  viewer_photo_uuid?: string | null,
  viewer_photo_blurhash?: string | null,
  match_percentage?: number | null,
};

const firstMamId = (messageIds: string[] | null): string => {
  for (const id of messageIds ?? []) {
    const message = getMessage(id)?.message;

    if (message && message.type !== 'typing' && message.mamId) {
      return message.mamId;
    }
  }

  return '';
};

const MenuItem = ({
  Icon,
  strokeWidth,
  label,
  description,
  isLoading,
  onPress,
}: {
  Icon: typeof X,
  strokeWidth: number,
  label: string,
  description: string,
  isLoading: boolean,
  onPress: () => void,
}) => {
  const { appTheme } = useAppTheme();
  const { backgroundStyle, pressProps, hoverProps } = usePressableAnimation();

  const skeletonStyle = isLoading && {
    color: '#ddd',
    backgroundColor: '#ddd',
    borderRadius: 3,
  };

  return (
    <Pressable
      role="button"
      disabled={isLoading}
      onPress={onPress}
      {...pressProps}
      {...hoverProps}
    >
      <Animated.View
        style={[
          { flexDirection: 'row', gap: 10, padding: 20, borderRadius: 5 },
          backgroundStyle,
        ]}
      >
        <Icon
          style={[{ flexShrink: 0 }, skeletonStyle]}
          stroke={isLoading ? '#ddd' : appTheme.secondaryColor}
          strokeWidth={strokeWidth}
          height={18}
          width={18}
        />
        <View style={{ gap: 5, flexShrink: 1 }}>
          <DefaultText
            style={[
              { fontSize: 16, fontWeight: '600', color: '#777' },
              skeletonStyle,
            ]}
          >
            {label}
          </DefaultText>
          <DefaultText style={[{ color: '#aaa' }, skeletonStyle]}>
            {description}
          </DefaultText>
        </View>
      </Animated.View>
    </Pressable>
  );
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

  return (
    <Animated.View
      entering={FadeIn.duration(POPOVER_FADE_MS)}
      exiting={FadeOut.duration(POPOVER_FADE_MS)}
      style={{
        position: 'absolute',
        top: 45,
        right: 5,
        padding: 5,
        backgroundColor: appTheme.primaryColor,
        borderRadius: 10,
        borderWidth: 1,
        borderColor: '#999',
        zIndex: 999,
        overflow: 'visible',
        maxWidth: 350,
      }}
    >
      <MenuItem
        Icon={isSkipped ? RotateCcw : X}
        strokeWidth={4}
        label={isSkipped ? 'Undo skip' : 'Skip'}
        description={isSkipped ?
          'Unblocks them and moves the conversation out of your archive' :
          'Blocks them from seeing your profile or messaging you, and ' +
          'moves the conversation to your archive'
        }
        isLoading={isLoading}
        onPress={onPressSkip}
      />
      {!isSkipped &&
        <MenuItem
          Icon={Flag}
          strokeWidth={3}
          label="Report"
          description={
            'Blocks them, moves the conversation to your archive, and ' +
            'notifies moderators'
          }
          isLoading={isLoading}
          onPress={onPressReport}
        />
      }
      {onPressDelete &&
        <MenuItem
          Icon={Trash2}
          strokeWidth={3}
          label="Delete"
          description={isSkipped ?
            'Removes the conversation for good' :
            'Removes the conversation for good, and blocks them if you want'
          }
          isLoading={isLoading}
          onPress={() => { closeFn(); onPressDelete(); }}
        />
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
      <BackButton onPress={() => navigation.goBack()} position="left" />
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
            recyclingKey={photoUuid}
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

const useHasSentMessage = (messageIds: string[] | null): boolean =>
  useDerivedEvent(
    messageEventKey(_.last(messageIds) ?? ''),
    () => (messageIds ?? []).some((id) => getMessage(id)?.status === 'sent'),
    [messageIds],
  );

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
  const [oldestMessageId, setOldestMessageId] = useState<string>();
  const hasFinishedFirstLoad = useRef(false);
  const isFetchingNextPage = useRef(false);
  const [isFocused, setIsFocused] = useState(true);
  const [lookAgain, setLookAgain] = useState<{ follow: () => void }>();

  const isFollowingRef = useRef(true);
  const changedAtRef = useRef(0);
  const lastScrollRef = useRef({ y: 0, width: 0, height: 0 });
  const viewportHeightRef = useRef(0);
  const contentHeightRef = useRef(0);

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
  const [prospect, setProspect] =
    useState<ConversationProspectResponse | null>(null);
  const [isError, setIsError] = useState(false);
  const [justSkipped, setJustSkipped] =
    useState<'skipped' | 'reported' | null>(null);
  const [isDeleted, setIsDeleted] = useState(false);
  const justDeleted = isDeleted && !messageIds?.length;

  // If the user navigates to the conversation screen via a deep link, but the
  // conversation screen was already open on a conversation with a different
  // person, then the screen should be cleared.
  const [messagesPersonUuid, setMessagesPersonUuid] = useState(personUuid);
  const [wasEmpty, setWasEmpty] = useState(false);
  if (messagesPersonUuid !== personUuid) {
    setMessagesPersonUuid(personUuid);
    setMessageIds(null);
    setWasEmpty(false);
  }

  if (messageIds?.length === 0 && !wasEmpty) {
    setWasEmpty(true);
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
    setProspect(j);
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
    setIsDeleted(false);
    setName(hint.name);
    setPhotoUuid(hint.photoUuid);
    setPhotoBlurhash(hint.photoBlurhash);
    setIsAvailableUser(hint.isAvailableUser ?? true);
    setUrlSlug(null);
    setProspect(null);
    setIsError(false);

    let cancelled = false;
    (async () => {
      const response = await api<ConversationProspectResponse>('get', `/conversation-prospect/${handle}`);
      if (cancelled) return;
      if (response.clientError) {
        // Hard-deleted prospects 404 here. Mark them unavailable so the
        // "this user is no longer reachable" UI renders on a cold-start
        // deep-link to `/chat/<handle>` (where there's no inbox-item
        // hint to seed `isAvailableUser` from).
        markUnavailable();
        return;
      }
      if (!response.ok) {
        setIsError(true);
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
  const [draft, saveDraft, clearDraft] = useDraftMessage(personUuid);

  const listRef = useRef<ScrollView>(null);

  const isNearBottom = (viewportHeight: number) =>
    contentHeightRef.current - lastScrollRef.current.y - viewportHeight < 100;

  const scrollToNewest = ({ animated }: { animated: boolean }) => {
    changedAtRef.current = Infinity;
    listRef.current?.scrollToEnd({ animated });
  };

  const followNewest = () => {
    if (!isNearBottom(viewportHeightRef.current)) {
      lastScrollRef.current.height = 0;
    }
    isFollowingRef.current = true;
    scrollToNewest({ animated: true });
  };

  const followSentMessage = () => {
    const isMoving = Math.abs(Date.now() - changedAtRef.current) < 500;

    if (isMoving) {
      setLookAgain({ follow: followNewest });
    } else {
      followNewest();
    }
  };

  const followReceivedMessage = () => {
    const heightToShowNewest =
      contentHeightRef.current - lastScrollRef.current.y;

    isFollowingRef.current ||= isNearBottom(viewportHeightRef.current);
    if (isFollowingRef.current) return;

    setLookAgain({
      follow: () => {
        if (heightToShowNewest - viewportHeightRef.current < 100) followNewest();
      },
    });
  };

  useEffect(() => {
    if (lookAgain) setTimeout(lookAgain.follow, 500);
  }, [lookAgain]);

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
    followSentMessage();

    offerNotificationsAfterSending(name);

    return await status === 'sent';
  }, [personUuid, name]);

  const personUuidRef = useRef(personUuid);

  useLayoutEffect(() => {
    personUuidRef.current = personUuid;
  }, [personUuid]);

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
    followSentMessage();

    offerNotificationsAfterSending(name);
  }, [personUuid, name]);

  const maybeLoadNextPage = useCallback(async () => {
    if (
      !personUuid ||
      !messageIds?.length ||
      messageIds[0] === oldestMessageId
    ) {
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

    if (
      fetchedMessageIds !== 'timeout' &&
      messageIdsRef.current?.[0] === messageIds[0]
    ) {
      // Prevents the list from moving up to the newly added speech bubbles and
      // triggering another fetch
      if (lastScrollRef.current.y < 2) {
        listRef.current?.scrollTo({ y: 2, animated: false });
      }

      setMessageIds((current) => current?.[0] === messageIds[0] ?
        [...fetchedMessageIds, ...current] :
        current);

      if (!fetchedMessageIds.length) setOldestMessageId(messageIds[0]);
    }
  }, [messageIds, oldestMessageId]);

  const isCloseToTop = ({contentOffset}: NativeScrollEvent) => contentOffset.y < 1;

  const isAtBottom = ({layoutMeasurement, contentOffset, contentSize}: NativeScrollEvent) => {
    const epsilon = 1;

    return Math.abs(
      layoutMeasurement.height + contentOffset.y -
      contentSize.height
    ) >= epsilon;
  };

  const measureIfStill = () => {
    if (viewportHeightRef.current && Date.now() - changedAtRef.current > 500) {
      isFollowingRef.current = isNearBottom(viewportHeightRef.current);
    }
    changedAtRef.current = Date.now();
  };

  const onScroll = useCallback(({nativeEvent}: NativeSyntheticEvent<NativeScrollEvent>) => {
    const {
      contentOffset: { y },
      contentSize: { width, height },
      layoutMeasurement,
    } = nativeEvent;

    if (!layoutMeasurement.height) return;

    const last = lastScrollRef.current;
    const hasGotTallerAtRest =
      layoutMeasurement.height > viewportHeightRef.current + 1 &&
      Date.now() - changedAtRef.current > 500;
    const hasScrolledUp =
      y < last.y && width === last.width && height === last.height &&
      !hasGotTallerAtRest;

    lastScrollRef.current = { y, width, height };
    changedAtRef.current = Date.now();
    contentHeightRef.current = height;
    isFollowingRef.current =
      isNearBottom(layoutMeasurement.height) ||
      isFollowingRef.current && !hasScrolledUp;

    if (hasGotTallerAtRest && isFollowingRef.current) {
      scrollToNewest({ animated: true });
    }

    if (isCloseToTop(nativeEvent) && hasFinishedFirstLoad.current) {
      maybeLoadNextPage();
    }

    if (messageIds !== null && isAtBottom(nativeEvent)) {
      hasFinishedFirstLoad.current = true;
    }
  }, [maybeLoadNextPage]);

  const stayAtBottom = ({ animated }: { animated: boolean }) => {
    const scroll = () => {
      if (isFollowingRef.current) scrollToNewest({ animated });
    };

    scroll();
    requestAnimationFrame(scroll);
  };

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

  useLayoutEffect(() => listen<DeletedConversation>(
    EV_CONVERSATION_DELETED,
    (deleted) => {
      if (!deleted || deleted.personUuid !== personUuid) return;

      messageIdsRef.current = [];
      setMessageIds([]);
      clearDraft();

      if (showInboxPanel) {
        setIsDeleted(true);
        setJustSkipped(deleted.justSkipped ?? null);
      } else if (navigation.isFocused()) {
        notifyIconToast(
          'Conversation deleted',
          (color) => <Trash2 stroke={color} height={20} width={20} />,
        );
        navigation.popToTop();
      }
    },
  ), [personUuid, showInboxPanel, navigation, clearDraft]);

  const onPostSkip = useCallback((wasReported: boolean) => {
    if (showInboxPanel) {
      setJustSkipped(wasReported ? 'reported' : 'skipped');
    } else if (navigation.isFocused()) {
      navigation.popToTop();
    }
  }, [showInboxPanel, navigation]);

  const { isSkipped, isPosting } = useSkipped(personUuid, onPostSkip);

  const hasSentMessage = useHasSentMessage(messageIds);

  const onPressDelete = personUuid && (conversation || hasSentMessage)
    ? () => openDeleteConversationModal({
      personUuid,
      name,
      isAvailableUser,
      isSkipped,
    })
    : undefined;

  const closedOutcome = getClosedConversationOutcome({
    isDeleted: justDeleted,
    isSkipped,
    justSkipped,
  });

  const undoSkipButton = (
    <ButtonWithCenteredText
      secondary={true}
      borderColor={appTheme.secondaryColor}
      loading={isPosting}
      containerStyle={styles.barButton}
      onPress={async () => {
        if (personUuid && !await postSkipped(personUuid, false)) {
          notify<React.FC>('toast', SomethingWentWrongToast);
        } else {
          setIsDeleted(false);
        }
      }}
    >
      Undo skip
    </ButtonWithCenteredText>
  );

  // Fetch the first page of messages when the conversation is first opened
  // while online
  useEffect(() => {
    if (!isActive || !isOnline || !personUuid) return;

    const deliveredIds = _.filter(
      messageIdsRef.current,
      (id) => getMessage(id)?.status === 'sent',
    );

    fetchConversationAndNotify(personUuid).then((fetchedMessageIds) => {
      if (
        personUuid !== personUuidRef.current ||
        fetchedMessageIds === 'timeout'
      ) {
        return;
      }

      const firstOwnId = fetchedMessageIds.find((id) => {
        const message = getMessage(id)?.message;
        return message?.type !== 'typing' && message?.fromCurrentUser;
      });

      setMessageIds((messageIds) => {
        const lastSharedId = _.last(_.takeWhile(
          fetchedMessageIds,
          (id) => messageIds?.includes(id),
        ));

        const lacksOwnMessage = firstOwnId && !messageIds?.includes(firstOwnId);

        if (fetchedMessageIds.length && (!lastSharedId || lacksOwnMessage)) {
          return [
            ...fetchedMessageIds,
            ..._.difference(messageIds, deliveredIds, fetchedMessageIds),
          ];
        }

        const older = _.takeWhile(messageIds, (id) => id !== lastSharedId);
        const merged = [
          ...older,
          ..._.difference(fetchedMessageIds, older),
          ..._.difference(messageIds, older, fetchedMessageIds),
        ];

        return _.isEqual(merged, messageIds) ? messageIds : merged;
      });
    });
  }, [personUuid, isActive && isOnline]);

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

  // Clear this conversation's notifications from the tray when the
  // conversation is opened, and again when the app returns to the foreground
  // while it's still open (a notification might've arrived in the background)
  useEffect(() => {
    if (isActive && personUuid) {
      dismissConversationNotificationsOnMobile(personUuid);
    }
  }, [personUuid, isActive]);

  const hasLoadedMessages = messageIds !== null;
  const firstMessageId = _.first(messageIds);
  const previousFirstIdRef = useRef(firstMessageId);

  useLayoutEffect(() => {
    if (!_.includes(messageIds, previousFirstIdRef.current)) {
      isFollowingRef.current = true;
      lastScrollRef.current.height = 0;
    }
    previousFirstIdRef.current = firstMessageId;
    stayAtBottom({ animated: false });
  }, [hasLoadedMessages, firstMessageId]);

  // Listen for new messages
  useLayoutEffect(() => {
    if (!personUuid) return;

    return onReceiveMessageAndNotify(
      (message: Message) => {
        if (message.type === 'chat-text' || message.type === 'chat-audio') {
          followReceivedMessage();
          setMessageIds(messageIds => [...(messageIds ?? []), message.id]);
        }
      },
      personUuid,
      isFocused
    );
  }, [personUuid, isFocused]);

  const hasMessages = !!messageIds?.length;

  const isLoading =
    messageIds === null ||
    messageIds.length === 0 && !prospect && isAvailableUser;

  const isAtStart =
    messageIds !== null &&
    (messageIds.length < MESSAGES_PER_PAGE ||
      messageIds[0] === oldestMessageId);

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
          urlSlug={urlSlug}
          isAvailableUser={isAvailableUser}
          photoUuid={photoUuid}
          photoBlurhash={photoBlurhash}
          name={name}
          isOnline={isOnline}
          onPressDelete={onPressDelete}
        />
        {isLoading && <LoadingOrError isError={isError} />}
        {!isLoading && personUuid &&
          <ScrollView
            ref={listRef}
            onScroll={onScroll}
            onLayout={({ nativeEvent: { layout: { height } } }) => {
              if (height) measureIfStill();
              if (hasMessages && height < viewportHeightRef.current) {
                stayAtBottom({ animated: false });
              }
              viewportHeightRef.current = height;
            }}
            onContentSizeChange={(_, height) => {
              if (!height) return;

              measureIfStill();
              contentHeightRef.current = height;
              if (hasMessages) stayAtBottom({ animated: true });
            }}
            scrollEventThrottle={1}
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
            {isAtStart && (prospect || isAvailableUser) &&
              <View style={hasMessages ? styles.smallStart : styles.start}>
                {name && prospect &&
                  <Animated.View
                    entering={FadeIn.duration(220)}
                    needsOffscreenAlphaCompositing={true}
                    style={styles.start}
                  >
                    <ConversationStart
                      name={name}
                      photoUuid={photoUuid ?? null}
                      photoBlurhash={photoBlurhash ?? null}
                      viewerPhotoUuid={prospect.viewer_photo_uuid ?? null}
                      viewerPhotoBlurhash={prospect.viewer_photo_blurhash ?? null}
                      matchPercentage={prospect.match_percentage ?? null}
                      hasMessages={hasMessages}
                    />
                  </Animated.View>
                }
              </View>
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
                    doRiseIn={wasEmpty && i === 0}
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
        {isAvailableUser && !isSkipped && !justDeleted && draft !== null &&
          <Input
            initialValue={draft}
            onPressSend={onPressSend}
            onType={sendTypingMessage}
            saveDraft={saveDraft}
            onPressGif={onPressGif}
            onAudioComplete={onAudioComplete}
          />
        }
        {(isSkipped || !isAvailableUser) &&
          <View
            style={[
              styles.skippedBar,
              { backgroundColor: appTheme.interactiveBorderColor },
            ]}
          >
            <DefaultText style={styles.skippedBarText}>
              {isAvailableUser
                ? `You skipped ${name ?? 'this person'}, so you can’t message each other.`
                : 'This person isn’t available right now. This often means their account is inactive or was deleted.'
              }
            </DefaultText>
            <View style={styles.barButtons}>
              {isAvailableUser && undoSkipButton}
              {onPressDelete &&
                <ButtonWithCenteredText
                  secondary={true}
                  borderColor={RED}
                  textColor={RED}
                  containerStyle={styles.barButton}
                  onPress={onPressDelete}
                >
                  Delete
                </ButtonWithCenteredText>
              }
            </View>
          </View>
        }
        {closedOutcome &&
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
              name={name}
              isAvailableUser={isAvailableUser}
              undoSkipButton={undoSkipButton}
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
  start: {
    flexGrow: 1,
    width: '100%',
    alignItems: 'center',
  },
  smallStart: {
    minHeight: IS_SHORT_SCREEN ? 108 : 150,
    width: '100%',
    paddingBottom: IS_SHORT_SCREEN ? 0 : 20,
    alignItems: 'center',
  },
  skippedBar: {
    maxWidth: 600,
    width: '100%',
    alignSelf: 'center',
    alignItems: 'center',
    paddingTop: 10,
  },
  skippedBarText: {
    fontFamily: 'Trueno',
    textAlign: 'center',
    paddingHorizontal: 20,
  },
  barButtons: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    columnGap: 10,
    minHeight: 10,
  },
  barButton: {
    width: 160,
    height: 40,
  },
});

export {
  ConversationScreen
};
