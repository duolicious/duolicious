import {
  ActivityIndicator,
  BackHandler,
  FlatList,
  ListRenderItemInfo,
  NativeScrollEvent,
  NativeSyntheticEvent,
  Platform,
  StyleSheet,
  View,
  ViewStyle,
} from 'react-native';
import { LogoActivityIndicator } from './logo/logo-activity-indicator';
import {
  ReactNode,
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';
import { useConversation } from '../chat/application-layer/hooks/conversation';
import { TopNavBar } from './top-nav-bar';
import {
  ChatsItem,
  HiddenIntrosItem,
  HiddenWordTag,
  IntrosItem,
  RudeTag,
} from './inbox-item';
import {
  HiddenWords,
  HiddenWordsScreen,
  HiddenWordsTitle,
} from './hidden-words';
import { DefaultText } from './default-text';
import { ButtonGroup } from './button-group';
import { useInboxStats } from '../chat/application-layer/hooks/inbox-stats';
import {
  MIN_INTROS_TO_APPLY_SEARCH_FILTERS,
  setInboxSettings,
  useConversations,
  useInboxSettings,
} from '../chat/application-layer/hooks/conversations';
import {
  refreshStaleInbox,
  useIsRefreshingInbox,
} from '../chat/application-layer/hooks/inbox-refresh';
import { BackButton, TopNavBarButton } from './top-nav-bar-button';
import { listen } from '../events/events';
import { seenInboxFilterHint } from '../kv-storage/seen-hints/seen-inbox-filter-hint';
import { InboxFilterHint } from './hints/inbox-filter-hint';
import { useFocusEffect, useIsFocused } from '@react-navigation/native';
import {
  NativeStackScreenProps,
  createNativeStackNavigator,
} from '@react-navigation/native-stack';
import { offerNotificationsOnce } from './modal/notification-offer-modal';
import { useScrollbar } from './navigation/scroll-bar-hooks';
import { useAppTheme } from '../app-theme/app-theme';
import { openInboxFilterMenu } from './inbox-filter-menu';
import { InboxSearchFilterPanel } from './inbox-search-filter-panel';
import { SearchFilterScreen } from './search-filter-screen';
import { SidePanelCard } from './navigation/side-panel';
import { useHasRightPane } from './navigation/web-layout';
import type { InboxParamList } from '../navigation/linking';

const INBOX_PANEL_HEADER_HEIGHT = 48;

const IntrosItemMemo = memo(IntrosItem);
const ChatsItemMemo = memo(ChatsItem);

const hideHiddenIntros = () => setInboxSettings({ showHidden: false });

const useAndroidBackToInbox = () => {
  const { showArchive, showHidden } = useInboxSettings();
  const isInSubview = showArchive || showHidden;

  useFocusEffect(useCallback(() => {
    if (Platform.OS !== 'android' || !isInSubview) return;

    const subscription = BackHandler.addEventListener(
      'hardwareBackPress',
      () => {
        setInboxSettings({ showArchive: false, showHidden: false });
        return true;
      },
    );

    return () => subscription.remove();
  }, [isInSubview]));
};

type InboxListItem = string | { dividerKey: string, label: string };

const FadeWhileRefreshing = ({ style, children }: {
  style?: ViewStyle
  children: ReactNode
}) => {
  const isRefreshing = useIsRefreshingInbox();

  return (
    <Animated.View
      needsOffscreenAlphaCompositing={true}
      style={[
        style,
        {
          opacity: isRefreshing ? 0.35 : 1,
          transitionProperty: 'opacity',
          transitionDuration: 200,
          transitionDelay: isRefreshing ? 300 : 0,
        },
      ]}
    >
      {children}
    </Animated.View>
  );
};

const InboxDivider = ({ label }: { label: string }) => {
  const { appTheme } = useAppTheme();

  const lineStyle = [
    styles.dividerLine,
    { backgroundColor: appTheme.secondaryColor },
  ];

  return (
    <FadeWhileRefreshing style={styles.divider}>
      <View style={lineStyle} />
      <DefaultText role="heading" aria-level={2} style={styles.dividerText}>
        {label}
      </DefaultText>
      <View style={lineStyle} />
    </FadeWhileRefreshing>
  );
};

const RenderItem = ({ item, isOpen, onPressHiddenWord }: {
  item: string
  isOpen: boolean
  onPressHiddenWord: (word: string) => void
}) => {
  const conversation = useConversation(item);

  if (!conversation) {
    return <></>;
  } else if (conversation.location === 'intros') {
    return <FadeWhileRefreshing>
      <IntrosItemMemo
        wasRead={conversation.lastMessageRead}
        name={conversation.name}
        personUuid={conversation.personUuid}
        urlSlug={conversation.urlSlug}
        photoUuid={conversation.photoUuid}
        photoBlurhash={conversation.photoBlurhash}
        matchPercentage={conversation.matchPercentage}
        lastMessage={conversation.lastMessage}
        lastMessageTimestamp={conversation.lastMessageTimestamp}
        isAvailableUser={conversation.isAvailableUser}
        isVerified={conversation.isVerified}
        isOpen={isOpen}
        tag={conversation.hidden && (conversation.hiddenWord
          ? <HiddenWordTag
              word={conversation.hiddenWord}
              onPress={onPressHiddenWord}
            />
          : <RudeTag />
        )}
      />
    </FadeWhileRefreshing>
  } else {
    return <ChatsItemMemo
      wasRead={conversation.lastMessageRead}
      name={conversation.name}
      personUuid={conversation.personUuid}
      urlSlug={conversation.urlSlug}
      photoUuid={conversation.photoUuid}
      photoBlurhash={conversation.photoBlurhash}
      matchPercentage={conversation.matchPercentage}
      lastMessage={conversation.lastMessage}
      lastMessageTimestamp={conversation.lastMessageTimestamp}
      isAvailableUser={conversation.isAvailableUser}
      isVerified={conversation.isVerified}
      isOpen={isOpen}
    />
  }
};

const keyExtractor = (item: InboxListItem) =>
  typeof item === 'string' ? item : item.dividerKey;

const InboxList = ({ openPersonUuid, scrollbar, onEditHiddenWords }: {
  openPersonUuid?: string
  scrollbar?: ReturnType<typeof useScrollbar>
  onEditHiddenWords: (wordToFind: string) => void
}) => {
  const { appTheme } = useAppTheme();

  const {
    conversations,
    numIntrosWithinFilters,
    sectionIndex,
    sortOptions,
    sortByIndex,
    showArchive,
    showHidden,
    numHidden,
  } = useConversations();

  const stats = useInboxStats();

  const numUnreadIntros = stats?.numUnreadIntros ?? 0;
  const numUnreadChats  = stats?.numUnreadChats  ?? 0;

  const introsNumericalLabel = (
    numUnreadIntros ?
      ` (${numUnreadIntros})` :
      '');
  const chatsNumericalLabel = (
    numUnreadChats  ?
    ` (${numUnreadChats})` :
    '');

  const listData = useMemo<InboxListItem[] | null>(() => {
    if (conversations === null) {
      return null;
    }

    // Non-null exactly when the visible section is intros with search filters
    // applied, and marks where the sorted list's "outside" region begins.
    if (numIntrosWithinFilters === null) {
      return conversations;
    }

    const numWithin = numIntrosWithinFilters;
    const numOutside = conversations.length - numWithin;

    const items: InboxListItem[] = [];

    if (numWithin > 0) {
      items.push({
        dividerKey: 'divider-matching',
        label: `Within your search filters (${numWithin})`,
      });
      items.push(...conversations.slice(0, numWithin));
    }

    if (numOutside > 0) {
      items.push({
        dividerKey: 'divider-outside',
        label: `Outside your search filters (${numOutside})`,
      });
      items.push(...conversations.slice(numWithin));
    }

    return items;
  }, [conversations, numIntrosWithinFilters]);

  const emptyText = (() => {
    if (showHidden)
      return 'No hidden intros to show';
    if (!showArchive && sectionIndex === 0)
      return (
        'This is where you’ll see messages from people who’ve reached out ' +
        'to you first – Once you reply, they’ll move to your Chats\xa0💬'
      );
    if (!showArchive && sectionIndex === 1)
      return (
        'This is where you’ll see active conversations – Chats start once ' +
        'both people have exchanged messages\xa0💬'
      );
    if (showArchive)
      return 'No archived conversations to show';
    throw Error('Unhandled inbox section');
  })();

  const endText = (() => {
    if (showArchive) {
      return 'No more archived conversations to show';
    } else if (showHidden) {
      return 'No more hidden intros';
    } else {
      if (sectionIndex === 0) {
        return 'Those are all the intros you have for now';
      } else {
        return 'No more chats to show';
      }
    }
  })();

  const listRef = useRef<FlatList<InboxListItem> | null>(null);
  const unhiddenOffset = useRef(0);
  const pendingOffset = useRef<number | null>(null);

  const setListRef = useCallback((node: FlatList<InboxListItem> | null) => {
    listRef.current = node;
    scrollbar?.observeListRef(node);
  }, [scrollbar]);

  const onScroll = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      if (!showHidden) {
        unhiddenOffset.current = event.nativeEvent.contentOffset.y;
      }
      scrollbar?.onScroll(event);
    },
    [showHidden, scrollbar],
  );

  const onContentSizeChange = useCallback((width: number, height: number) => {
    if (pendingOffset.current !== null) {
      listRef.current?.scrollToOffset({
        offset: pendingOffset.current,
        animated: false,
      });
      pendingOffset.current = null;
    }
    scrollbar?.onContentSizeChange(width, height);
  }, [scrollbar]);

  useLayoutEffect(() => {
    pendingOffset.current = showHidden ? 0 : unhiddenOffset.current;
    listRef.current?.scrollToOffset({
      offset: pendingOffset.current,
      animated: false,
    });
  }, [showHidden]);

  const renderItem = useCallback(
    ({ item }: ListRenderItemInfo<InboxListItem>) =>
      typeof item === 'string'
        ? <RenderItem
            item={item}
            isOpen={item === openPersonUuid}
            onPressHiddenWord={onEditHiddenWords}
          />
        : <InboxDivider label={item.label} />,
    [openPersonUuid, onEditHiddenWords],
  );

  if (listData === null) {
    return (
      <View style={{height: '100%', justifyContent: 'center', alignItems: 'center'}}>
        <LogoActivityIndicator size="large" color={appTheme.brandColor} />
      </View>
    );
  }

  return (
    <View style={styles.flatListContainer} onLayout={scrollbar?.onLayout}>
      <Animated.FlatList<InboxListItem>
        ref={setListRef}
        data={listData}
        ListHeaderComponent={<>{
          !showArchive && !showHidden && <>
            <ButtonGroup
              buttons={[
                'Intros' + introsNumericalLabel,
                'Chats'  + chatsNumericalLabel
              ]}
              selectedIndex={sectionIndex}
              onPress={(sectionIndex) => setInboxSettings({ sectionIndex })}
              containerStyle={{
                marginTop: 5,
                marginLeft: 20,
                marginRight: 20,
              }}
            />
            <ButtonGroup
              buttons={sortOptions.map((option) => option.label)}
              selectedIndex={sortByIndex}
              onPress={(i) => setInboxSettings({ sortBy: sortOptions[i].order })}
              secondary={true}
              disabled={sectionIndex === 1}
              containerStyle={{
                flexGrow: 1,
                marginLeft: 20,
                marginRight: 20,
              }}
            />
          </>
        }</>}
        ListEmptyComponent={
          <DefaultText style={styles.emptyText}>
            {emptyText}
          </DefaultText>
        }
        ListFooterComponent={<>
          {!showArchive && !showHidden && sectionIndex === 0 && numHidden > 0 && <>
            {numIntrosWithinFilters !== null &&
              <InboxDivider label={`Hidden (${numHidden})`} />
            }
            <FadeWhileRefreshing>
              <HiddenIntrosItem count={numIntrosWithinFilters === null ? numHidden : null} />
            </FadeWhileRefreshing>
          </>}
          {listData.length > 0 &&
            <DefaultText style={styles.endText}>{endText}</DefaultText>
          }
        </>}
        renderItem={renderItem}
        keyExtractor={keyExtractor}
        onContentSizeChange={onContentSizeChange}
        onScroll={onScroll}
        showsVerticalScrollIndicator={scrollbar?.showsVerticalScrollIndicator}
        contentContainerStyle={styles.flatList}
      />
    </View>
  );
};

const InboxTitle = ({ showConnecting }: { showConnecting: boolean }) => {
  const { appTheme } = useAppTheme();
  const { showArchive, showHidden } = useInboxSettings();
  const [isOnline, setIsOnline] = useState(false);

  useLayoutEffect(() => {
    return listen<boolean>(
      'chat-is-online',
      (data) => setIsOnline(data ?? false),
      true,
    );
  }, []);

  return (
    <View>
      <DefaultText
        role="heading"
        aria-level={1}
        style={{
          fontWeight: '700',
          fontSize: 20,
        }}
      >
        {showHidden ? 'Hidden intros' : 'Inbox' + (showArchive ? ' (Archive)' : '')}
      </DefaultText>
      {showConnecting && !isOnline &&
        <ActivityIndicator
          size="small"
          color={appTheme.brandColor}
          style={{
            position: 'absolute',
            left: -40,
            top: 3,
          }}
        />
      }
    </View>
  );
};

const InboxNavBarButtons = ({
  style,
  filterHintShift = 0,
  isEditingSearchFilters = false,
  onEditSearchFilters,
  onEditHiddenWords,
}: {
  style: ViewStyle,
  filterHintShift?: number,
  isEditingSearchFilters?: boolean,
  onEditSearchFilters: () => void,
  onEditHiddenWords: (wordToFind: string) => void,
}) => {
  const { sectionIndex, showArchive, showHidden } = useInboxSettings();

  const stats = useInboxStats();
  const isRefreshing = useIsRefreshingInbox();
  const rowRef = useRef<View>(null);

  const numIntros = stats?.numIntros ?? 0;

  const canFilterIntros =
    sectionIndex === 0 &&
    numIntros >= MIN_INTROS_TO_APPLY_SEARCH_FILTERS;

  const [isFilterHintDismissed, setIsFilterHintDismissed] = useState(true);

  useEffect(() => {
    (async () => {
      if (!(await seenInboxFilterHint())) {
        setIsFilterHintDismissed(false);
      }
    })();
  }, []);

  const dismissFilterHint = useCallback(() => {
    setIsFilterHintDismissed(true);
    seenInboxFilterHint(true);
  }, []);

  const onPressFiltersButton = () => {
    dismissFilterHint();
    rowRef.current?.measureInWindow((x, y, width, height) =>
      openInboxFilterMenu({
        anchor: { x, y, width, height },
        onEditSearchFilters,
        onEditHiddenWords: () => onEditHiddenWords(''),
      }));
  };

  const onPressArchiveButton = useCallback(() => {
    setInboxSettings({ showArchive: !showArchive });
  }, [showArchive]);

  useFocusEffect(useCallback(() => { refreshStaleInbox(); }, []));

  if (showHidden) {
    return null;
  }

  return (
    <View ref={rowRef} style={style}>
      {!showArchive && canFilterIntros &&
        <Animated.View entering={FadeIn} exiting={FadeOut}>
          <TopNavBarButton
            onPress={onPressFiltersButton}
            iconName="options-outline"
            position={null}
            secondary={false}
            label="Filters"
            loading={isRefreshing && !isEditingSearchFilters}
          />
          {!isFilterHintDismissed &&
            <InboxFilterHint
              onDismiss={dismissFilterHint}
              shift={filterHintShift}
            />
          }
        </Animated.View>
      }
      <TopNavBarButton
        onPress={onPressArchiveButton}
        iconName={showArchive ? 'chatbubbles-outline' : 'file-tray-full-outline'}
        position={null}
        secondary={false}
        label={showArchive ? "Inbox" : "Archive"}
        style={styles.archiveButton}
      />
    </View>
  );
};

const InboxScreen = ({
  navigation,
}: NativeStackScreenProps<InboxParamList, 'Inbox Screen'>) => {
  const scrollbar = useScrollbar('inbox');
  const hasRightPane = useHasRightPane();
  const { showHidden, showSearchFilters } = useInboxSettings();
  const stats = useInboxStats();
  const isFocused = useIsFocused();
  useAndroidBackToInbox();
  const isInboxEmpty =
    stats !== null && stats.numChatsAndIntros + stats.numArchive === 0;

  useEffect(() => {
    if (isFocused && isInboxEmpty) {
      offerNotificationsOnce({
        title: 'Know when someone messages you',
        message: 'Intros can arrive at any time.',
      });
    }
  }, [isFocused, isInboxEmpty]);

  const onEditSearchFilters = () => hasRightPane
    ? setInboxSettings({ showSearchFilters: true })
    : navigation.navigate('Search Filter Screen', {
      screen: 'Search Filter Tab',
    });

  const onEditHiddenWords = useCallback((word: string) =>
    navigation.navigate('Hidden Words Screen', { word }), [navigation]);

  return (
    <View style={styles.safeAreaView}>
      <TopNavBar>
        {showHidden && <BackButton onPress={hideHiddenIntros} position="left" />}
        <InboxTitle showConnecting={true} />
        <InboxNavBarButtons
          style={styles.navBarButtons}
          isEditingSearchFilters={hasRightPane && showSearchFilters}
          onEditSearchFilters={onEditSearchFilters}
          onEditHiddenWords={onEditHiddenWords}
        />
      </TopNavBar>
      <InboxList scrollbar={scrollbar} onEditHiddenWords={onEditHiddenWords} />
    </View>
  );
};

const Stack = createNativeStackNavigator();

const InboxTab = () =>
  <Stack.Navigator
    screenOptions={{
      headerShown: false,
      presentation: 'card',
    }}
  >
    <Stack.Screen
      name="Inbox Screen"
      component={InboxScreen}
      options={{ title: 'Inbox' }}
    />
    <Stack.Screen name="Search Filter Screen" component={SearchFilterScreen} />
    <Stack.Screen
      name="Hidden Words Screen"
      component={HiddenWordsScreen}
      options={{ title: 'Hidden words' }}
    />
  </Stack.Navigator>;

const InboxPanel = memo(({ openPersonUuid }: { openPersonUuid?: string }) => {
  const { showHidden } = useInboxSettings();
  const [isEditingSearchFilters, setIsEditingSearchFilters] = useState(false);
  const [wordToFind, setWordToFind] = useState<string | null>(null);

  if (isEditingSearchFilters) {
    return (
      <InboxSearchFilterPanel
        onClose={() => setIsEditingSearchFilters(false)}
        isFullHeight={true}
      />
    );
  }

  if (wordToFind !== null) {
    return (
      <SidePanelCard style={styles.panel}>
        <View style={styles.panelHeader}>
          <View style={styles.panelTitle}>
            <BackButton onPress={() => setWordToFind(null)} position={null} />
            <HiddenWordsTitle />
          </View>
        </View>
        <HiddenWords wordToFind={wordToFind} />
      </SidePanelCard>
    );
  }

  return (
    <SidePanelCard style={styles.panel}>
      <View style={styles.panelHeader}>
        <View style={styles.panelTitle}>
          {showHidden && <BackButton onPress={hideHiddenIntros} position={null} />}
          <InboxTitle showConnecting={false} />
        </View>
        <InboxNavBarButtons
          style={styles.panelButtons}
          filterHintShift={116}
          onEditSearchFilters={() => setIsEditingSearchFilters(true)}
          onEditHiddenWords={setWordToFind}
        />
      </View>
      <InboxList
        openPersonUuid={openPersonUuid}
        onEditHiddenWords={setWordToFind}
      />
    </SidePanelCard>
  );
});

const styles = StyleSheet.create({
  safeAreaView: {
    flex: 1
  },
  flatList: {
    paddingTop: 10,
    alignItems: 'stretch',
    width: '100%',
    maxWidth: 600,
    alignSelf: 'center',
  },
  flatListContainer: {
    flex: 1,
  },
  emptyText: {
    fontFamily: 'Trueno',
    margin: '20%',
    textAlign: 'center',
  },
  divider: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 20,
    marginBottom: 10,
    marginLeft: 20,
    marginRight: 20,
  },
  dividerLine: {
    flex: 1,
    height: 1,
  },
  dividerText: {
    fontFamily: 'TruenoBold',
    fontSize: 13,
    textAlign: 'center',
    flexShrink: 1,
  },
  navBarButtons: {
    position: 'absolute',
    top: 0,
    height: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    right: 10,
  },
  panel: {
    flex: 1,
  },
  panelHeader: {
    height: INBOX_PANEL_HEADER_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingLeft: 20,
    paddingRight: 10,
    zIndex: 1,
  },
  panelTitle: {
    height: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  panelButtons: {
    height: '100%',
    flexDirection: 'row',
    alignItems: 'center',
  },
  // Spacing lives here rather than as `gap` on navBarButtons because
  // reanimated's exiting animation positions the leaving filter button as if
  // the row had no gap, making it jump flush against this button.
  archiveButton: {
    marginLeft: 14,
  },
  endText: {
    fontFamily: 'TruenoBold',
    fontSize: 16,
    textAlign: 'center',
    alignSelf: 'center',
    marginTop: 30,
    marginBottom: 30,
    marginLeft: '15%',
    marginRight: '15%',
  }
});

export { INBOX_PANEL_HEADER_HEIGHT, InboxList, InboxPanel, InboxTab };
