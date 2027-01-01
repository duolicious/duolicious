import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { useCallback, useState } from 'react';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';
import Ionicons from '@expo/vector-icons/Ionicons';
import RotateCcw from 'react-native-feather/lib/RotateCcw';
import Flag from 'react-native-feather/lib/Flag';
import Trash2 from 'react-native-feather/lib/Trash2';
import X from 'react-native-feather/lib/X';
import { ImageBackground } from 'expo-image';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { POPOVER_FADE_MS, usePressableAnimation } from '../../animation/animation';
import { useAppTheme } from '../../app-theme/app-theme';
import { COLUMN_MAX_WIDTH } from '../../constants/constants';
import { IMAGES_URL } from '../../env/env';
import { notify } from '../../events/events';
import { postSkipped, useSkipped } from '../../hide-and-block/hide-and-block';
import type { RootParamList } from '../../navigation/linking';
import { setProspectHint } from '../../navigation/prospect-cache';
import { DefaultText } from '../default-text';
import { LogoActivityIndicator } from '../logo/logo-activity-indicator';
import { ReportModalInitialData } from '../modal/report-modal';
import { OnlineIndicator } from '../online-indicator';
import { Pressable } from '../pressable';
import { SomethingWentWrongToast } from '../toast';
import { TopNavBar } from '../top-nav-bar';
import { BackButton, TopNavBarButton } from '../top-nav-bar-button';
import { useHover } from '../hover';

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

const styles = StyleSheet.create({
  navBar: {
    maxWidth: COLUMN_MAX_WIDTH,
    alignSelf: 'center',
  },
});

export {
  ConversationScreenNavBar,
};
