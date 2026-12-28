import { Appearance, StatusBar } from 'react-native';
import { useEffect } from 'react';
import { lastEvent, listen, notify, useDerivedEvent } from '../events/events';
import { appThemePreference as kvAppThemePreference } from '../kv-storage/app-theme';
import {
  getSignedInUser,
  listenSignedInUser,
  useHasGold,
} from '../events/signed-in-user';
import { assertNever } from '../util/util';
import { RED } from '../constants/constants';

type AppThemeName = 'light' | 'dark';

type AppThemePreference = AppThemeName | 'system';

// A translucent panel layered over content (basics, stats, the "looking for"
// card, the profile audio player, ...). See ./surface for how it's resolved.
type Surface = {
  backgroundColor: string
  borderColor: string
};

type AppTheme = {
  primaryColor: string
  secondaryColor: string
  errorColor: string
  hintColor: string
  inputColor: string
  card: {
    borderTopColor: string
    borderLeftColor: string
    borderRightColor: string
    borderBottomColor: string
  },
  surface: Surface
  interactiveBorderColor: string
  hoverColor: string
  hoverOverlayColor: string
  brandHoverColor: string
  purpleHoverTint: string
  quizCardColor: string
  quizCardBackgroundColor: string
  speechBubbleOtherUserBackgroundColor: string
  speechBubbleOtherUserColor: string
  reactionBarBackgroundColor: string
  reactionBarBorderColor: string
  reactionSelectedBackgroundColor: string
  brandColor: string
  avatarBackgroundColor: string
  avatarColor: string
  timestampFontSize: number
};

type AppThemes = Record<AppThemeName, AppTheme>;

const APP_THEME: AppThemes = {
  light: {
    primaryColor: '#ffffff',
    secondaryColor: '#000000',
    errorColor: RED,
    hintColor: '#999999',
    inputColor: '#eeeeee',
    card: {
      borderTopColor: '#eeeeee',
      borderLeftColor: '#dddddd',
      borderRightColor: '#dddddd',
      borderBottomColor: '#dddddd',
    },
    surface: {
      backgroundColor: 'rgba(255, 255, 255, 0.5)',
      borderColor: 'rgba(0, 0, 0, 0.12)',
    },
    interactiveBorderColor: '#dddddd',
    hoverColor: '#f6f6f6',
    hoverOverlayColor: 'rgba(0, 0, 0, 0.06)',
    brandHoverColor: '#6400d6',
    purpleHoverTint: 'rgba(119, 0, 255, 0.15)',
    quizCardBackgroundColor: '#ffffff',
    quizCardColor: '#7700ff',
    speechBubbleOtherUserBackgroundColor: '#eeeeee',
    speechBubbleOtherUserColor: '#000000',
    reactionBarBackgroundColor: '#ffffff',
    reactionBarBorderColor: '#cccccc',
    reactionSelectedBackgroundColor: '#ebd9ff',
    brandColor: '#7700ff',
    avatarBackgroundColor: '#f1e5ff',
    avatarColor: 'rgba(119, 0, 255, 0.2)',
    timestampFontSize: 13,
  },
  dark: {
    primaryColor: '#1a1a1e',
    secondaryColor: '#ffffff',
    errorColor: '#ffffff',
    hintColor: '#999999',
    inputColor: '#222327',
    card: {
      borderTopColor: '#000000',
      borderLeftColor: '#000000',
      borderRightColor: '#000000',
      borderBottomColor: '#000000',
    },
    surface: {
      backgroundColor: 'rgba(255, 255, 255, 0.07)',
      borderColor: 'rgba(255, 255, 255, 0.16)',
    },
    interactiveBorderColor: '#000000',
    hoverColor: '#25252a',
    hoverOverlayColor: 'rgba(255, 255, 255, 0.1)',
    brandHoverColor: '#e6e6e6',
    purpleHoverTint: 'rgba(119, 0, 255, 0.3)',
    quizCardBackgroundColor: '#2c2c33',
    quizCardColor: '#000000',
    speechBubbleOtherUserBackgroundColor: '#2a2b35',
    speechBubbleOtherUserColor: '#ffffff',
    reactionBarBackgroundColor: '#3a3b45',
    reactionBarBorderColor: '#54555f',
    reactionSelectedBackgroundColor: '#5d5e66',
    brandColor: '#ffffff',
    avatarBackgroundColor: '#2a2b35',
    avatarColor: '#ffffff',
    timestampFontSize: 13,
  }
};

const EVENT_KEY = 'updated-theme';

const PREFERENCE_EVENT_KEY = 'updated-theme-preference';

const setAppBarStyle = (appThemeName: AppThemeName) => {
  if (appThemeName === 'dark') {
    StatusBar.setBarStyle('light-content');
  } else if (appThemeName === 'light') {
    StatusBar.setBarStyle('dark-content');
  } else {
    assertNever(appThemeName);
  }

  StatusBar.setTranslucent(true);

  StatusBar.setBackgroundColor('transparent');
};

const goldAppThemePreference = (
  hasGold: boolean,
  preference: AppThemePreference | undefined,
): AppThemePreference => hasGold ? preference ?? 'light' : 'light';

const publishAppThemeName = () => {
  const preference = goldAppThemePreference(
    getSignedInUser()?.hasGold ?? false,
    lastEvent<AppThemePreference>(PREFERENCE_EVENT_KEY),
  );

  const appThemeName = preference !== 'system'
    ? preference
    : Appearance.getColorScheme() === 'dark' ? 'dark' : 'light';

  notify<AppThemeName>(EVENT_KEY, appThemeName);

  setAppBarStyle(appThemeName);
};

const useAppTheme = (): { appThemeName: AppThemeName, appTheme: AppTheme } => {
  const appThemeName = useDerivedEvent<AppThemeName, AppThemeName>(
    EVENT_KEY,
    (v) => v ?? 'light',
    [],
  );

  return { appThemeName, appTheme: APP_THEME[appThemeName] };
};

const useAppThemePreference = (): AppThemePreference => {
  const hasGold = useHasGold();

  const preference = useDerivedEvent<
    AppThemePreference,
    AppThemePreference | undefined
  >(PREFERENCE_EVENT_KEY, (v) => v, []);

  return goldAppThemePreference(hasGold, preference);
};

const setAppThemePreference = (preference: AppThemePreference) => {
  kvAppThemePreference(preference);

  notify<AppThemePreference>(PREFERENCE_EVENT_KEY, preference);
};

const useAppThemeLoader = () => {
  useEffect(() => {
    const deviceSubscription = Appearance.addChangeListener(publishAppThemeName);

    const unlisteners = [
      listen(PREFERENCE_EVENT_KEY, publishAppThemeName),
      listenSignedInUser(publishAppThemeName),
      () => deviceSubscription.remove(),
    ];

    kvAppThemePreference().then((p) =>
      notify<AppThemePreference>(PREFERENCE_EVENT_KEY, p));

    publishAppThemeName();

    return () => unlisteners.forEach((unlisten) => unlisten());
  }, []);
};

export {
  AppTheme,
  AppThemeName,
  AppThemePreference,
  AppThemes,
  Surface,
  setAppThemePreference,
  useAppTheme,
  useAppThemeLoader,
  useAppThemePreference,
};
