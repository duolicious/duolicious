import {
  ImageBackground as RNImageBackground,
  ImageResizeMode,
  ImageSourcePropType,
  Platform,
  StyleProp,
  View,
  ViewStyle,
} from 'react-native';
import { Pressable } from './pressable';
import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { LinearGradient } from 'expo-linear-gradient';
import { DefaultText } from './default-text';
import { noSelect } from '../styles';
import { photoUri } from '../util/photos';
import Ionicons from '@expo/vector-icons/Ionicons';
import { listen } from '../events/events';
import { X } from "react-native-feather";
import { PageItem } from './search-tab';
import {
  ImageBackground as ExpoImageBackground,
  ImageBackgroundProps,
} from 'expo-image';
import { VerificationBadge } from './verification-badge';
import { FontAwesomeIcon } from '@fortawesome/react-native-fontawesome'
import { faLock } from '@fortawesome/free-solid-svg-icons/faLock'
import { useOnline } from '../chat/application-layer/hooks/online';
import { useSkipped } from '../hide-and-block/hide-and-block';
import { OnlineIndicator } from './online-indicator';
import * as _ from 'lodash';
import { useAppTheme } from '../app-theme/app-theme';
import { useProfileLink } from '../navigation/use-profile-link';
import { useIsWebLoggedOut } from '../events/signed-in-user';
import { anonymousAnswers } from '../events/anonymous-answers';
import { experimentVariant } from '../api/experiments';
import { isMobile } from '../util/util';

// This component wouldn't need to exist if expo-image (and expo itself (and the
// JS eco system generally)) wasn't buggy trash. This fixes an issue on
// in expo on Android where the images flicker when being loaded in a flat list.
// The React Native ImageBackground implementation doesn't have that issue, but
// it also doesn't support blurhashes, so we need to combine them if we want to
// have blurhashes and (the appearance of) bug-free operation
const ImageBackground = (
  props: Omit<ImageBackgroundProps, 'onLoad'> & { onLoad?: () => void },
) => {
  if (Platform.OS !== 'android') {
    return <ExpoImageBackground {...props} />;
  }

  const {
    children,
    placeholder,
    source,
    style,
    transition,
    contentFit,
    onLoad,
  } = props;

  const resizeMode: ImageResizeMode =
    contentFit === 'cover' ? 'cover' :
    contentFit === 'fill' ? 'stretch' :
    'contain';

  const fadeDuration =
    typeof transition === 'number' ? transition : transition?.duration;

  const rnSource: ImageSourcePropType | undefined =
    typeof source === 'number' ? source :
    (!!source && typeof source === 'object' && 'uri' in source &&
      typeof source.uri === 'string') ? { uri: source.uri } :
    undefined;

  return (
    <ExpoImageBackground
      placeholder={placeholder}
      transition={transition}
      style={style}
      contentFit={contentFit}
      placeholderContentFit={contentFit}
    >
      <RNImageBackground
        source={rnSource}
        style={{
          width: '100%',
          height: '100%',
        }}
        resizeMode={resizeMode}
        fadeDuration={fadeDuration}
        onLoad={onLoad}
      >
        {children}
      </RNImageBackground>
    </ExpoImageBackground>
  );
};

const PhotoOrSkeleton_ = ({
  resolution,
  photoUuid,
  photoBlurhash,
  forceExpoImage = false,
  onLoad,
  ...rest
}: {
  resolution: number,
  photoUuid: string | undefined | null,
  photoBlurhash: string | undefined | null,
  photoExtraExts?: string[] | null,
  showGradient?: boolean,
  forceExpoImage?: boolean,
  style?: StyleProp<ViewStyle>,
  onLoad?: () => void,
}) => {
  const {
    photoExtraExts = [],
    showGradient = true,
  } = rest;

  const { appTheme } = useAppTheme();

  const uri = photoUri(photoUuid, resolution, photoExtraExts);

  // This is a workaround for an issue where images that are only blurhashes
  // appear as blank. I'm guessing the root cause is another issue I vaguely
  // remember in React Native, where animations can be blocked by the rendering
  // of a flat list.
  const transition = !photoUuid ? { duration: 0, effect: null } : 150;

  // `ImageBackground` is a workaround that breaks gifs on prospect profiles in
  // order to fix flickering while scrolling through the search tab. That
  // workaround is to avoid using `ImageBackground` from `expo-image`
  // (AKA `ExpoImageBackground`) `expo-image` is one of the buggiest pieces of
  // software I've used in my life, though it comes with more features than
  // vanilla React Native.
  const ImageBackground_ = useMemo(
    () => forceExpoImage ? ExpoImageBackground : ImageBackground,
    [forceExpoImage]
  );

  return (
    <ImageBackground_
      source={uri && { uri: uri }}
      placeholder={photoBlurhash && { blurhash: photoBlurhash }}
      transition={transition}
      style={{
          width: '100%',
          aspectRatio: 1,
          backgroundColor: photoUuid ? undefined : appTheme.avatarBackgroundColor,
          ...noSelect,
      }}
      contentFit="contain"
      placeholderContentFit="contain"
      onLoad={onLoad}
      recyclingKey={photoUuid}
    >
      <LinearGradient
        colors={showGradient ? [
          'transparent',
          'rgba(0, 0, 0, 0.5)',
        ] : [
          'transparent',
          'transparent',
        ]}
        locations={[
          0.7,
          1.0,
        ]}
        style={{
          height: '100%',
          justifyContent: 'center',
          alignItems: 'center',
          ...noSelect,
        }}
        dither={false}
      >
        {photoUuid === null && photoBlurhash === null &&
          <Ionicons
            style={{ fontSize: 100, color: appTheme.avatarColor }}
            name={'person'}
          />
        }
      </LinearGradient>
    </ImageBackground_>
  );
};

const PhotoOrSkeleton = memo(PhotoOrSkeleton_);

const DETAILS_PADDING = 5;
const ONLINE_INDICATOR_SIZE = 24;
const ONLINE_INDICATOR_OFFSET = DETAILS_PADDING + 4;

const hasMatchPercentage = (isPublic: boolean): boolean =>
  !isPublic ||
  anonymousAnswers.length > 0 ||
  experimentVariant(
    isMobile()
      ? 'default-match-percentage-mobile'
      : 'default-match-percentage-desktop',
    ['control', 'hidden']) === 'control';

const ProfileCard = ({
  item,
  numColumns,
  cardWidth,
  surfaceColor,
}: {
  item: PageItem,
  numColumns: number,
  cardWidth: number,
  surfaceColor?: string,
}) => {
  const {
    name: name,
    age: age,
    match_percentage: matchPercentage,
    profile_photo_uuid: photoUuid,
    profile_photo_blurhash: photoBlurhash,
    prospect_uuid: personUuid,
    url_slug: urlSlug,
    person_messaged_prospect: personMessagedProspect,
    prospect_messaged_person: prospectMessagedPerson,
    verified: verified,
    verification_required_to_view: verificationRequired,
  } = item;

  const { appTheme } = useAppTheme();

  const isPublic = useIsWebLoggedOut();

  const { isSkipped, wasPostSkipFiredInThisSession } = useSkipped(personUuid);

  const { status: onlineStatus } = useOnline(personUuid);

  const [
    personMessagedProspectState,
    setPersonMessagedProspectState,
  ] = useState(personMessagedProspect);
  const [
    prospectMessagedPersonState,
    setProspectMessagedPersonState,
  ] = useState(prospectMessagedPerson);

  const profileLink = useProfileLink(
    personUuid, urlSlug, photoBlurhash, verificationRequired);

  const onMessageFrom = useCallback(
    () => {
      setProspectMessagedPersonState(true);
      // eslint-disable-next-line react-hooks/immutability
      item.prospect_messaged_person = true;
    },
    [setProspectMessagedPersonState, item]
  );

  const onMessageTo = useCallback(
    () => {
      setPersonMessagedProspectState(true);
      // eslint-disable-next-line react-hooks/immutability
      item.person_messaged_prospect = true;
    },
    [setPersonMessagedProspectState, item]
  );

  useEffect(
    () => listen(`message-from-${personUuid}`, onMessageFrom),
    [personUuid, onMessageFrom]
  );

  useEffect(
    () => listen(`message-to-${personUuid}`, onMessageTo),
    [personUuid, onMessageTo]
  );

  return (
    <Pressable
      style={{ flex: 1 / numColumns, aspectRatio: 1, overflow: 'hidden', borderRadius: 5 }}
      {...profileLink}
    >
      <View
        style={{
          width: '100%',
          height: '100%',
          overflow: 'hidden',
        }}
      >
        <PhotoOrSkeleton
          resolution={450}
          photoUuid={photoUuid}
          photoBlurhash={photoBlurhash}
        />
        <UserDetails
          personUuid={personUuid}
          name={name}
          age={age}
          matchPercentage={hasMatchPercentage(isPublic) ? matchPercentage : null}
          verified={verified}
          cardWidth={cardWidth}
          surfaceColor={surfaceColor}
        />
        {onlineStatus === 'offline' && prospectMessagedPersonState &&
          <View
            style={{
              position: 'absolute',
              bottom: 6,
              right: 26,
              width: 18,
              height: 18,
            }}
          >
            <Ionicons
              style={{ fontSize: 18, color: 'white' }}
              name="chatbubble"
            />
          </View>
        }
        {onlineStatus === 'offline' && personMessagedProspectState &&
          <View
            style={{
              transform: [ { scaleX: -1 } ],
              position: 'absolute',
              bottom: 6,
              right: 6,
              width: 18,
              height: 18,
            }}
          >
            <Ionicons
              style={{ fontSize: 18, color: 'white' }}
              name="chatbubble"
            />
          </View>
        }
      </View>
      {isSkipped && wasPostSkipFiredInThisSession &&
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
            height={48}
            width={48}
          />
        </View>
      }
      {verificationRequired &&
        <View
          style={{
            position: 'absolute',
            top: 0,
            bottom: 0,
            left: 0,
            right: 0,
            backgroundColor: 'rgba(0, 0, 0, 0.6)',
            justifyContent: 'center',
            alignItems: 'center',
          }}
        >
          <View role="img" aria-label="Locked">
            <FontAwesomeIcon
              icon={faLock}
              size={sizeForCardWidth(cardWidth, 18, 30)}
              style={{color: 'white'}}
            />
          </View>
          <DefaultText
            style={{
              color: 'white',
              fontWeight: '900',
              fontSize: sizeForCardWidth(cardWidth, 14, 22),
              textAlign: 'center',
              padding: sizeForCardWidth(cardWidth, 4, 10),
            }}
          >
            Verification Required
          </DefaultText>
          <DefaultText
            style={{
              fontSize: sizeForCardWidth(cardWidth, 10, 12),
              color: '#fff',
              textAlign: 'center',
              paddingHorizontal: sizeForCardWidth(cardWidth, 4, 10),
            }}
          >
            This person only lets people with
            verified {verificationRequired} see them
          </DefaultText>
        </View>
      }
    </Pressable>
  );
};

const sizeForCardWidth = (cardWidth: number, min: number, max: number) =>
  min + (max - min) * _.clamp((cardWidth - 140) / (180 - 140), 0, 1);

const UserDetails = ({
  personUuid,
  name,
  age,
  matchPercentage,
  verified,
  cardWidth,
  surfaceColor,
  ...rest
}: {
  personUuid: string,
  name: string,
  age: number,
  matchPercentage: number | null,
  verified: boolean,
  cardWidth: number,
  surfaceColor?: string,
  containerStyle?: ViewStyle,
}) => {
  const {
    containerStyle,
  } = rest;

  const nameRow = (
    <View
      style={{
        flexDirection: 'row',
        gap: sizeForCardWidth(cardWidth, 5, 7),
        alignItems: 'flex-end',
      }}
    >
      <DefaultText style={{
        fontSize: sizeForCardWidth(cardWidth, 14, 18),
        fontWeight: '700',
        color: 'white',
        overflow: 'hidden',
        flexShrink: 1,
      }}>
        {name}{age && `, ${age}`}
      </DefaultText>
      {verified &&
        <VerificationBadge
          size={sizeForCardWidth(cardWidth, 14, 18)}
          style={{
            marginBottom: 2,
          }}
        />
      }
    </View>
  );

  return (
    <View
      style={{
        position: 'absolute',
        bottom: 0,
        left: 0,
        width: '100%',
        padding: DETAILS_PADDING,
        gap: 2,
        ...containerStyle,
      }}
    >
      {matchPercentage !== null && nameRow}
      <View style={{ flexDirection: 'row', alignItems: 'flex-end' }}>
        <View style={{ flex: 1 }}>
          {matchPercentage === null ? nameRow :
            <DefaultText
              style={{
                fontSize: sizeForCardWidth(cardWidth, 12, 14),
                fontWeight: '500',
                color: 'white',
                alignSelf: 'flex-start',
              }}
            >
              {matchPercentage}% Match
            </DefaultText>
          }
        </View>
        <OnlineIndicator
          personUuid={personUuid}
          size={ONLINE_INDICATOR_SIZE}
          borderWidth={4}
          ringColor={surfaceColor}
          style={matchPercentage === null ? {
            marginLeft: 5,
            marginTop: ONLINE_INDICATOR_OFFSET - ONLINE_INDICATOR_SIZE,
            marginRight: -ONLINE_INDICATOR_OFFSET,
            marginBottom: -ONLINE_INDICATOR_OFFSET,
          } : {
            position: 'absolute',
            right: -ONLINE_INDICATOR_OFFSET,
            bottom: -ONLINE_INDICATOR_OFFSET,
          }}
        />
      </View>
    </View>
  );
};

export {
  PhotoOrSkeleton,
  ProfileCard,
};
