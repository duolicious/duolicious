import { useEffect, useState } from 'react';
import { Dimensions, StyleSheet, View } from 'react-native';
import Animated, {
  FadeIn,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import { Avatar } from '../avatar';
import { DefaultText } from '../default-text';
import { useAppTheme } from '../../app-theme/app-theme';
import { useWindowWidthCheck } from '../navigation/web-layout';
import { Prospect } from './use-prospect';

const OUTLINE_WIDTH = 4;

const IS_SHORT_SCREEN = Dimensions.get('screen').height < 700;

const SMALL_AVATAR_SIZE = IS_SHORT_SCREEN ? 62 : 82;

const SHRINK_MS = 700;

const isLargeWindow = (windowWidth: number): boolean => windowWidth >= 1600;

const Introduction = ({
  name,
  photoUuid,
  photoBlurhash,
  viewerPhotoUuid,
  viewerPhotoBlurhash,
  matchPercentage,
  hasMessages,
}: {
  name: string
  photoUuid: string | null
  photoBlurhash: string | null
  viewerPhotoUuid: string | null
  viewerPhotoBlurhash: string | null
  matchPercentage: number | null
  hasMessages: boolean
}) => {
  const { appTheme } = useAppTheme();

  const isLarge = useWindowWidthCheck(isLargeWindow);
  const avatarSize = isLarge ? 176 : 140;
  const badgeSize = isLarge ? 80 : 64;
  const smallScale = SMALL_AVATAR_SIZE / avatarSize;

  const [emptyTop, setEmptyTop] = useState(0);
  const [isSmall, setIsSmall] = useState(hasMessages);
  const shrink = useSharedValue(hasMessages ? 1 : 0);

  if (isSmall && !hasMessages) {
    setIsSmall(false);
  }

  useEffect(() => {
    if (!hasMessages) {
      shrink.set(0);
      return;
    }

    shrink.set(withSpring(1, { mass: 1, stiffness: 174, damping: 20.6 }));

    const timeout = setTimeout(() => setIsSmall(true), SHRINK_MS);

    return () => clearTimeout(timeout);
  }, [hasMessages]);

  const shrinkStyle = useAnimatedStyle(() => ({
    transform: [
      { translateY: -emptyTop * shrink.value },
      { scale: interpolate(shrink.value, [0, 1], [1, smallScale]) },
    ],
  }), [emptyTop, smallScale]);

  const fadeStyle = useAnimatedStyle(() => ({
    opacity: interpolate(shrink.value, [0, 0.7], [1, 0], 'clamp'),
  }));

  return (
    <>
      {!hasMessages &&
        <View
          onLayout={({ nativeEvent }) => {
            setEmptyTop(nativeEvent.layout.height);
          }}
          style={styles.spaceAbove}
        />
      }
      <Animated.View
        style={[
          styles.content,
          hasMessages && [styles.contentAboveMessages, { top: emptyTop }],
          isSmall
            ? { transform: [{ translateY: -emptyTop }, { scale: smallScale }] }
            : shrinkStyle,
        ]}
      >
        <View style={styles.avatars}>
          <Avatar
            photoUuid={viewerPhotoUuid}
            photoBlurhash={viewerPhotoBlurhash}
            doUseOnline={false}
            size={avatarSize}
          />
          <View style={{ marginLeft: -avatarSize / 4 }}>
            <View
              style={[
                styles.avatarOutline,
                {
                  margin: Math.round(avatarSize / 22) - OUTLINE_WIDTH,
                  backgroundColor: appTheme.primaryColor,
                },
              ]}
            />
            <Avatar
              photoUuid={photoUuid}
              photoBlurhash={photoBlurhash}
              doUseOnline={false}
              size={avatarSize}
            />
          </View>
        </View>
        {!isSmall &&
          <Animated.View style={[styles.words, fadeStyle]}>
            {matchPercentage !== null &&
              <View
                style={[
                  styles.badge,
                  {
                    width: badgeSize,
                    height: badgeSize,
                    marginTop: -avatarSize * 0.385,
                    borderColor: appTheme.primaryColor,
                  },
                ]}
              >
                <DefaultText
                  style={[styles.badgeText, { fontSize: badgeSize * 0.29 }]}
                >
                  {matchPercentage}%
                </DefaultText>
                <DefaultText style={[styles.badgeText, styles.badgeLabel]}>
                  MATCH
                </DefaultText>
              </View>
            }
            <DefaultText style={[styles.title, isLarge && styles.largeTitle]}>
              This is the start of your conversation with {name}
            </DefaultText>
            <DefaultText style={[styles.advice, isLarge && styles.largeAdvice]}>
              Intros on Duolicious have to be totally unique! Try
              asking {name} about something interesting on their profile...
            </DefaultText>
          </Animated.View>
        }
      </Animated.View>
      {hasMessages &&
        <Animated.View
          entering={isSmall ? undefined : FadeIn.delay(330).duration(230)}
          style={styles.caption}
        >
          <DefaultText style={styles.captionTitle}>
            {`You and ${name}`}
          </DefaultText>
          {matchPercentage !== null &&
            <DefaultText style={{ color: appTheme.hintColor }}>
              {`${matchPercentage}% match`}
            </DefaultText>
          }
        </Animated.View>
      }
      <View style={styles.spaceBelow} />
    </>
  );
};

const ConversationStart = ({ prospect, hasMessages }: {
  prospect: Prospect
  hasMessages: boolean
}) => {
  const { name, photoUuid, photoBlurhash, isAvailableUser, details } = prospect;

  if (!details && !isAvailableUser) return null;

  return (
    <View style={hasMessages ? styles.smallStart : styles.start}>
      {name && details &&
        <Animated.View
          entering={FadeIn.duration(220)}
          needsOffscreenAlphaCompositing={true}
          style={styles.start}
        >
          <Introduction
            name={name}
            photoUuid={photoUuid ?? null}
            photoBlurhash={photoBlurhash ?? null}
            viewerPhotoUuid={details.viewer_photo_uuid ?? null}
            viewerPhotoBlurhash={details.viewer_photo_blurhash ?? null}
            matchPercentage={details.match_percentage ?? null}
            hasMessages={hasMessages}
          />
        </Animated.View>
      }
    </View>
  );
};

const styles = StyleSheet.create({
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
  spaceAbove: {
    flexGrow: 3,
  },
  spaceBelow: {
    flexGrow: 4,
  },
  content: {
    width: '100%',
    alignItems: 'center',
    transformOrigin: 'top',
  },
  contentAboveMessages: {
    position: 'absolute',
    pointerEvents: 'none',
  },
  avatars: {
    flexDirection: 'row',
  },
  words: {
    alignItems: 'center',
  },
  avatarOutline: {
    ...StyleSheet.absoluteFill,
    borderRadius: 999,
  },
  badge: {
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 999,
    borderWidth: OUTLINE_WIDTH,
    backgroundColor: '#70f',
  },
  badgeText: {
    fontFamily: 'TruenoBold',
    color: 'white',
  },
  badgeLabel: {
    fontSize: 10,
    letterSpacing: 0.3,
  },
  title: {
    maxWidth: 320,
    marginTop: 16,
    paddingHorizontal: 20,
    fontFamily: 'TruenoBold',
    fontSize: 20,
    textAlign: 'center',
  },
  largeTitle: {
    maxWidth: 384,
    marginTop: 20,
    fontSize: 24,
  },
  advice: {
    maxWidth: 460,
    marginTop: 12,
    paddingHorizontal: 20,
    textAlign: 'center',
  },
  caption: {
    marginTop: SMALL_AVATAR_SIZE + (IS_SHORT_SCREEN ? 2 : 6),
    paddingHorizontal: 20,
    alignItems: 'center',
  },
  captionTitle: {
    fontFamily: 'TruenoBold',
    fontSize: 17,
    textAlign: 'center',
  },
  largeAdvice: {
    maxWidth: 510,
    marginTop: 14,
    fontSize: 16,
  },
});

export {
  ConversationStart,
};
