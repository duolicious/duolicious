import {
  StyleSheet,
  View,
} from 'react-native';
import { Pressable } from './pressable';
import { DefaultText } from './default-text';
import {
  IMAGES_URL,
} from '../env/env';
import Ionicons from '@expo/vector-icons/Ionicons';
import X from "react-native-feather/lib/X";
import { ImageBackground } from "expo-image";
import { FontAwesomeIcon } from '@fortawesome/react-native-fontawesome'
import { faLock } from '@fortawesome/free-solid-svg-icons/faLock'
import { OnlineIndicator } from './online-indicator';
import { useAppTheme } from '../app-theme/app-theme';
import { useProfileLink } from '../navigation/use-profile-link';

const Avatar = ({
  percentage,
  personUuid,
  urlSlug = null,
  photoUuid,
  photoBlurhash,
  isSkipped = false,
  verificationRequired = null,
  doUseOnline = true,
  disableProfileNavigation = false,
  size = 90,
}: {
  percentage: number
  personUuid: string
  urlSlug?: string | null
  photoUuid: string | null
  photoBlurhash: string | null
  isSkipped?: boolean
  verificationRequired?: 'basics' | 'photos' | null
  doUseOnline?: boolean
  disableProfileNavigation?: boolean
  size?: number
}) => {
  const { appTheme } = useAppTheme();

  const profileLink = useProfileLink(
    personUuid, urlSlug, photoBlurhash, verificationRequired);

  const isLinkToProfile = !verificationRequired && personUuid && !disableProfileNavigation;

  const imageStyle = [styles.imageStyle, { margin: Math.round(size / 22) }];
  const badgeSize = Math.max(22, size / 3);

  const style = { width: size, height: size };

  const content = (
    <>
      {!Boolean(photoUuid || photoBlurhash) &&
        <View
          style={[
            imageStyle,
            {
              backgroundColor: appTheme.avatarBackgroundColor,
            },
          ]}
        >
          <Ionicons
            style={{
              fontSize: size * 4 / 9,
              color: appTheme.avatarColor,
            }}
            name={'person'}
          />
        </View>
      }
      {Boolean(photoUuid || photoBlurhash) &&
        <ImageBackground
          source={photoUuid ? { uri: `${IMAGES_URL}/450-${photoUuid}.jpg` } : undefined}
          placeholder={photoBlurhash && { blurhash: photoBlurhash }}
          transition={!photoUuid ? { duration: 0, effect: null } : 150}
          style={imageStyle}
          contentFit="contain"
          placeholderContentFit="contain"
          recyclingKey={photoUuid}
        >
          {verificationRequired &&
            <View
              style={{
                ...StyleSheet.absoluteFill,
                zIndex: 999,
                backgroundColor: `${appTheme.primaryColor}B3`,
              }}
            />
          }
        </ImageBackground>
      }
      {doUseOnline &&
        <OnlineIndicator
          personUuid={personUuid}
          size={Math.round(size * 2 / 9)}
          borderWidth={2}
          style={{
            position: 'absolute',
            bottom: Math.round(size / 15),
            right: Math.round(size / 15),
          }}
        />
      }
      {percentage !== undefined &&
        <View
          style={{
            position: 'absolute',
            left: 0,
            bottom: 0,
            height: badgeSize,
            width: badgeSize,
            borderRadius: 999,
            borderColor: appTheme.primaryColor,
            borderWidth: 2,
            backgroundColor: '#70f',
            alignItems: 'center',
            justifyContent: 'center',
            overflow: 'hidden',
          }}
        >
          <DefaultText
            style={{
              color: 'white',
              textAlign: 'center',
              fontWeight: '700',
              fontSize: Math.max(8, size / 9),
            }}
          >
            {Math.round(percentage)}%
          </DefaultText>
          {verificationRequired &&
            <View
              style={{
                ...StyleSheet.absoluteFill,
                zIndex: 999,
                backgroundColor: `${appTheme.primaryColor}B3`,
              }}
            >
            </View>
          }
        </View>
      }
      {isSkipped &&
        <View
          style={{
            position: 'absolute',
            top: 0,
            bottom: 0,
            left: 0,
            right: 0,
            backgroundColor: appTheme.primaryColor,
            justifyContent: 'center',
            alignItems: 'center',
          }}
        >
          <X
            stroke="#70f"
            strokeWidth={3}
            height={size * 8 / 15}
            width={size * 8 / 15}
          />
        </View>
      }
      {verificationRequired &&
        <View
          style={{
            ...StyleSheet.absoluteFill,
            justifyContent: 'center',
            alignItems: 'center',
            gap: 5,
            borderRadius: 999,
          }}
        >
          <View role="img" aria-label="Locked">
            <FontAwesomeIcon
              icon={faLock}
              size={18}
              style={{color: appTheme.secondaryColor }}
            />
          </View>
          {size >= 90 &&
            <DefaultText
              style={{
                fontSize: 12,
                fontWeight: '900',
                textAlign: 'center',
              }}
            >
              Verify your {verificationRequired} to unlock
            </DefaultText>
          }
        </View>
      }
    </>
  );

  return isLinkToProfile
    ? <Pressable style={style} {...profileLink}>{content}</Pressable>
    : <View style={style}>{content}</View>;
};

const styles = StyleSheet.create({
  imageStyle: {
    flex: 1,
    aspectRatio: 1,
    borderRadius: 999,
    overflow: 'hidden',
    justifyContent: 'center',
    alignItems: 'center',
    margin: 4,
  },
});

export {
  Avatar,
};
