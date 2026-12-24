import { StyleSheet, View } from 'react-native';
import { Avatar } from '../avatar';
import { DefaultText } from '../default-text';
import { useAppTheme } from '../../app-theme/app-theme';
import { isMobile } from '../../util/util';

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

  const avatarSize = isMobile() ? 154 : 194;
  const badgeSize = Math.round(avatarSize * 0.56);

  return (
    <View style={styles.container}>
      <View style={styles.avatars}>
        <Avatar
          photoUuid={photoUuid}
          photoBlurhash={photoBlurhash}
          doUseOnline={false}
          size={avatarSize}
        />
        <Avatar
          photoUuid={viewerPhotoUuid}
          photoBlurhash={viewerPhotoBlurhash}
          doUseOnline={false}
          size={avatarSize}
        />
        {matchPercentage !== null &&
          <View style={styles.badgeContainer}>
            <View
              style={[
                styles.badge,
                {
                  width: badgeSize,
                  height: badgeSize,
                  borderColor: appTheme.primaryColor,
                },
              ]}
            >
              <DefaultText
                style={[styles.badgeText, { fontSize: badgeSize * 0.29 }]}
              >
                {matchPercentage}%
              </DefaultText>
              <DefaultText
                style={[
                  styles.badgeText,
                  { fontSize: badgeSize * 0.13, letterSpacing: 0.4 },
                ]}
              >
                MATCH
              </DefaultText>
            </View>
          </View>
        }
      </View>
      <DefaultText style={styles.title}>
        This is the start of your conversation with {name}
      </DefaultText>
      <DefaultText style={styles.advice}>
        Intros on Duolicious have to be totally unique! Try asking {name} about
        something interesting on their profile...
      </DefaultText>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
  },
  avatars: {
    flexDirection: 'row',
    gap: 4,
  },
  badgeContainer: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badge: {
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 999,
    borderWidth: 5,
    backgroundColor: '#70f',
  },
  badgeText: {
    fontFamily: 'TruenoBold',
    color: 'white',
  },
  title: {
    maxWidth: 320,
    marginTop: 20,
    paddingHorizontal: 20,
    fontFamily: 'TruenoBold',
    fontSize: 20,
    textAlign: 'center',
  },
  advice: {
    maxWidth: 460,
    marginTop: 12,
    paddingHorizontal: 20,
    textAlign: 'center',
  },
});

export {
  ConversationStart,
};
