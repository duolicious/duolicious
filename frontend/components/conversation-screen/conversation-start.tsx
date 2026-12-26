import { StyleSheet, View } from 'react-native';
import { Avatar } from '../avatar';
import { DefaultText } from '../default-text';
import { useAppTheme } from '../../app-theme/app-theme';
import { useWindowWidthCheck } from '../navigation/web-layout';

const OUTLINE_WIDTH = 4;

const isLargeWindow = (windowWidth: number): boolean => windowWidth >= 1600;

const ConversationStart = ({
  name,
  photoUuid,
  photoBlurhash,
  viewerPhotoUuid,
  viewerPhotoBlurhash,
  matchPercentage,
}: {
  name: string
  photoUuid: string | null
  photoBlurhash: string | null
  viewerPhotoUuid: string | null
  viewerPhotoBlurhash: string | null
  matchPercentage: number | null
}) => {
  const { appTheme } = useAppTheme();

  const isLarge = useWindowWidthCheck(isLargeWindow);
  const avatarSize = isLarge ? 176 : 140;
  const badgeSize = isLarge ? 80 : 64;

  return (
    <View style={styles.container}>
      <View style={styles.spaceAbove} />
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
        Intros on Duolicious have to be totally unique! Try asking {name} about
        something interesting on their profile...
      </DefaultText>
      <View style={styles.spaceBelow} />
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flexGrow: 1,
    alignItems: 'center',
  },
  spaceAbove: {
    flexGrow: 3,
  },
  spaceBelow: {
    flexGrow: 4,
  },
  avatars: {
    flexDirection: 'row',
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
  largeAdvice: {
    maxWidth: 510,
    marginTop: 14,
    fontSize: 16,
  },
});

export {
  ConversationStart,
};
