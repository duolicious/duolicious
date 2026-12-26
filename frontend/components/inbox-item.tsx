import {
  StyleSheet,
  View,
} from 'react-native';
import { Pressable } from './pressable';
import Ionicons from '@expo/vector-icons/Ionicons';
import {
  ReactNode,
  useCallback,
} from 'react';
import { DefaultText } from './default-text';
import { Avatar } from './avatar';
import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { RootParamList } from '../navigation/linking';
import { friendlyTimestamp, isMobile } from '../util/util';
import { VerificationBadge } from './verification-badge';
import { usePressableAnimation } from '../animation/animation';
import { setProspectHint } from '../navigation/prospect-cache';
import { navigateToConversation } from '../navigation/use-navigation-to-conversation';
import {
  setInboxSettings,
  useInboxSettings,
} from '../chat/application-layer/hooks/conversations';
import type { Conversation } from '../chat/application-layer';
import {
  findHiddenWord,
  isHiddenAsRude,
} from '../chat/application-layer/hidden-intros';
import { useAppTheme } from '../app-theme/app-theme';
import { HoverCircle, useHover } from './hover';
import Animated from 'react-native-reanimated';

const IntrosItem = ({
  wasRead,
  name,
  personUuid,
  urlSlug,
  photoUuid,
  photoBlurhash,
  matchPercentage,
  lastMessage,
  lastMessageTimestamp,
  isAvailableUser,
  isVerified,
  isOpen = false,
  tag,
}: {
  wasRead: boolean
  name: string
  personUuid: string
  urlSlug: string | null
  photoUuid: string | null
  photoBlurhash: string | null
  matchPercentage: number
  lastMessage: string
  lastMessageTimestamp: Date
  isAvailableUser: boolean
  isVerified: boolean
  isOpen?: boolean
  tag?: ReactNode
}) => {
  const navigation = useNavigation<NativeStackNavigationProp<RootParamList>>();

  const { backgroundStyle, pressProps, hoverProps } = usePressableAnimation(isOpen);

  const onPress = useCallback(() => {
    if (!isMobile() || !urlSlug) {
      navigateToConversation(
        navigation,
        { personUuid, urlSlug, name, photoUuid, photoBlurhash, isAvailableUser },
      );
      return;
    }
    setProspectHint(urlSlug, { name, photoUuid, photoBlurhash });
    navigation.navigate(
      'Prospect Profile Screen',
      {
        screen: 'Prospect Profile',
        params: { personUuid: urlSlug },
      }
    );
  }, [personUuid, urlSlug, name, photoUuid, photoBlurhash, isAvailableUser]);

  return (
    <Pressable
      role={tag ? undefined : 'button'}
      onPress={onPress}
      {...pressProps}
      {...hoverProps}
    >
      <Animated.View style={[styles.row, backgroundStyle]}>
        <Avatar
          percentage={matchPercentage}
          photoUuid={photoUuid}
          photoBlurhash={photoBlurhash}
          personUuid={personUuid}
          disableProfileNavigation={true}
        />
        <View style={styles.textColumn}>
          <View style={styles.titleRow}>
            <View style={styles.nameRow}>
              <DefaultText style={styles.name}>
                {name}
              </DefaultText>
              {isVerified &&
                <VerificationBadge size={18} />
              }
            </View>
            <DefaultText style={styles.grey}>
              {friendlyTimestamp(lastMessageTimestamp)}
            </DefaultText>
          </View>
          <DefaultText
            numberOfLines={1}
            style={wasRead ? styles.grey : styles.unread}
          >
            {lastMessage}
          </DefaultText>
          {tag}
        </View>
      </Animated.View>
    </Pressable>
  );
};

const RudeTag = () => {
  const { appTheme } = useAppTheme();

  return (
    <View style={styles.tagTarget}>
      <View style={[styles.tag, { backgroundColor: appTheme.hoverOverlayColor }]}>
        <DefaultText style={[styles.tagText, styles.rudeTagText]}>
          Might be rude
        </DefaultText>
      </View>
    </View>
  );
};

const HiddenWordTag = ({ word, onPress }: {
  word: string
  onPress: () => void
}) => {
  const { appTheme } = useAppTheme();
  const { hovered, hoverProps } = useHover();

  return (
    <Pressable
      role="button"
      onPress={onPress}
      style={styles.tagTarget}
      {...hoverProps}
    >
      <View style={[styles.tag, styles.wordTag]}>
        <HoverCircle
          visible={hovered}
          inset={0}
          color={appTheme.purpleHoverTint}
        />
        <DefaultText
          numberOfLines={1}
          style={[styles.tagText, styles.wordTagText]}
        >
          “{word}”
        </DefaultText>
        <Ionicons name="chevron-forward" style={styles.wordTagChevron} />
      </View>
    </Pressable>
  );
};

const HiddenReasonTag = ({ conversation, onPressWord }: {
  conversation: Conversation
  onPressWord: (word: string) => void
}) => {
  const settings = useInboxSettings();

  if (isHiddenAsRude(conversation, settings)) {
    return <RudeTag />;
  }

  const word = findHiddenWord(conversation.lastMessage, settings.hiddenWords);

  return word === null
    ? null
    : <HiddenWordTag word={word} onPress={() => onPressWord(word)} />;
};

const ChatsItem = ({
  wasRead,
  name,
  personUuid,
  urlSlug,
  photoUuid,
  photoBlurhash,
  matchPercentage,
  lastMessage,
  lastMessageTimestamp,
  isAvailableUser,
  isVerified,
  isOpen = false,
}: {
  wasRead: boolean
  name: string
  personUuid: string
  urlSlug: string | null
  photoUuid: string | null
  photoBlurhash: string | null
  matchPercentage: number
  lastMessage: string
  lastMessageTimestamp: Date
  isAvailableUser: boolean
  isVerified: boolean
  isOpen?: boolean
}) => {
  const navigation = useNavigation<NativeStackNavigationProp<RootParamList>>();

  const { backgroundStyle, pressProps, hoverProps } = usePressableAnimation(isOpen);

  const onPress = useCallback(() => {
    navigateToConversation(
      navigation,
      { personUuid, urlSlug, name, photoUuid, photoBlurhash, isAvailableUser },
    );
  }, [personUuid, urlSlug, name, photoUuid, photoBlurhash, isAvailableUser]);

  return (
    <Pressable role="button" onPress={onPress} {...pressProps} {...hoverProps}>
      <Animated.View style={[styles.row, backgroundStyle]}>
        <Avatar
          percentage={matchPercentage}
          photoUuid={photoUuid}
          photoBlurhash={photoBlurhash}
          personUuid={personUuid}
          disableProfileNavigation={true}
        />
        <View style={styles.textColumn}>
          <View style={styles.titleRow}>
            <View style={styles.nameRow}>
              <DefaultText style={styles.name}>
                {name}
              </DefaultText>
              {isVerified &&
                <VerificationBadge size={18} />
              }
            </View>
            <DefaultText style={styles.grey}>
              {friendlyTimestamp(lastMessageTimestamp)}
            </DefaultText>
          </View>
          <DefaultText
            numberOfLines={1}
            style={wasRead ? styles.grey : styles.unread}
          >
            {lastMessage}
          </DefaultText>
        </View>
      </Animated.View>
    </Pressable>
  );
};

const showHiddenIntros = () => setInboxSettings({ showHidden: true });

const HiddenIntrosItem = ({ count, showCount, countAsRude }: {
  count: number
  showCount: boolean
  countAsRude: number
}) => {
  const { appTheme } = useAppTheme();

  const reason = (() => {
    if (countAsRude === 0) return 'Has a word you hide';
    if (countAsRude === count) return 'Might be rude';
    return 'Might be rude, or has a word you hide';
  })();

  const { backgroundStyle, pressProps, hoverProps } = usePressableAnimation();

  return (
    <Pressable
      role="button"
      onPress={showHiddenIntros}
      {...pressProps}
      {...hoverProps}
    >
      <Animated.View style={[styles.row, backgroundStyle]}>
        <View style={styles.hiddenIconBox}>
          <View
            style={[
              styles.hiddenIconCircle,
              { backgroundColor: appTheme.inputColor },
            ]}
          >
            <Ionicons
              style={{ fontSize: 36, color: appTheme.hintColor }}
              name="eye-off-outline"
            />
          </View>
        </View>
        <View style={styles.textColumn}>
          <View style={styles.titleRow}>
            <View style={styles.nameRow}>
              <DefaultText style={styles.name}>
                Hidden intros
              </DefaultText>
            </View>
            <View style={styles.countRow}>
              {showCount &&
                <DefaultText style={styles.grey}>
                  {count}
                </DefaultText>
              }
              <Ionicons style={styles.chevron} name="chevron-forward" />
            </View>
          </View>
          <DefaultText style={styles.grey}>
            {reason}
          </DefaultText>
        </View>
      </Animated.View>
    </Pressable>
  );
};

const styles = StyleSheet.create({
  row: {
    borderRadius: 15,
    flexDirection: 'row',
    alignItems: 'center',
    paddingTop: 5,
    paddingBottom: 5,
    paddingLeft: 10,
    marginLeft: 5,
    marginRight: 5,
  },
  textColumn: {
    paddingLeft: 10,
    paddingRight: 20,
    flexDirection: 'column',
    flex: 1,
    flexGrow: 1,
  },
  titleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 5,
  },
  nameRow: {
    flexDirection: 'row',
    flexShrink: 1,
    gap: 5,
    alignItems: 'center',
    paddingBottom: 5,
  },
  name: {
    fontSize: 16,
    fontWeight: '700',
    overflow: 'hidden',
    flexWrap: 'wrap',
    flexShrink: 1,
  },
  grey: {
    fontWeight: '400',
    color: 'grey',
  },
  unread: {
    fontWeight: '600',
  },
  tagTarget: {
    height: 32,
    maxWidth: '100%',
    alignSelf: 'flex-start',
    justifyContent: 'center',
  },
  tag: {
    height: 24,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    borderRadius: 999,
  },
  tagText: {
    flexShrink: 1,
    fontSize: 12,
    fontWeight: '600',
  },
  rudeTagText: {
    opacity: 0.65,
  },
  wordTag: {
    backgroundColor: 'rgb(228, 204, 255)',
  },
  wordTagText: {
    color: '#70f',
  },
  wordTagChevron: {
    fontSize: 13,
    color: '#70f',
  },
  countRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  chevron: {
    fontSize: 20,
    color: 'grey',
  },
  hiddenIconBox: {
    width: 90,
    height: 90,
    alignItems: 'center',
    justifyContent: 'center',
  },
  hiddenIconCircle: {
    width: 82,
    height: 82,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
  },
});

export {
  ChatsItem,
  HiddenIntrosItem,
  HiddenReasonTag,
  IntrosItem,
}
