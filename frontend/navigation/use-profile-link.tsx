import { useCallback } from 'react';
import {
  CompositeNavigationProp,
  StackActions,
  useNavigation,
} from '@react-navigation/native';
import { BottomTabNavigationProp } from '@react-navigation/bottom-tabs';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { HomeParamList, RootParamList } from './linking';
import { setProspectHint } from './prospect-cache';
import { openVerification } from './open-verification';

const useProfileLink = (
  urlSlug: string | null,
  photoBlurhash: string | null,
  verificationRequired: string | null,
  onOpen?: () => void,
) => {
  const navigation = useNavigation<CompositeNavigationProp<
    BottomTabNavigationProp<HomeParamList>,
    NativeStackNavigationProp<RootParamList>
  >>();

  const onPress = useCallback(() => {
    if (verificationRequired) {
      return openVerification(navigation);
    } else if (urlSlug) {
      onOpen?.();
      setProspectHint(urlSlug, { photoBlurhash });
      return navigation.dispatch(StackActions.push(
        'Prospect Profile Screen',
        {
          screen: 'Prospect Profile',
          params: { personUuid: urlSlug },
        }
      ));
    }
  }, [navigation, urlSlug, photoBlurhash, verificationRequired, onOpen]);

  const link = verificationRequired || !urlSlug
    ? undefined
    : { href: `/${urlSlug}`, onOpenInNewTab: onOpen };

  return { onPress, link };
};

export {
  useProfileLink,
};
