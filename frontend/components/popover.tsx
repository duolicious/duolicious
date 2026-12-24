import { ReactNode } from 'react';
import {
  StyleSheet,
  View,
  useWindowDimensions,
} from 'react-native';
import Animated, { FadeIn, FadeOut, runOnJS } from 'react-native-reanimated';
import { Pressable } from './pressable';
import { useAppTheme } from '../app-theme/app-theme';
import { POPOVER_FADE_MS } from '../animation/animation';

const POPOVER_WIDTH = 360;
const POPOVER_EDGE = 8;

const Popover = ({
  visible,
  onRequestClose,
  onOpened,
  onClosed,
  left,
  top,
  height,
  maxHeight,
  children,
}: {
  visible: boolean,
  onRequestClose: () => void,
  onOpened?: () => void,
  onClosed?: () => void,
  left: number,
  top: number,
  height?: number,
  maxHeight?: number,
  children: ReactNode,
}) => {
  const { appTheme } = useAppTheme();
  const { width, height: windowHeight } = useWindowDimensions();

  return (
    visible &&
    <Animated.View
      entering={FadeIn.duration(POPOVER_FADE_MS).withCallback((finished) => {
        'worklet';
        if (finished && onOpened) {
          runOnJS(onOpened)();
        }
      })}
      exiting={FadeOut.duration(POPOVER_FADE_MS).withCallback((finished) => {
        'worklet';
        if (finished && onClosed) {
          runOnJS(onClosed)();
        }
      })}
      style={StyleSheet.absoluteFill}
    >
      <Pressable onPress={onRequestClose} style={StyleSheet.absoluteFill} />
      <View
        style={{
          position: 'absolute',
          left: Math.max(POPOVER_EDGE, Math.min(left, width - POPOVER_WIDTH - POPOVER_EDGE)),
          top: Math.max(POPOVER_EDGE, Math.min(top, windowHeight - (height ?? 0) - POPOVER_EDGE)),
          height,
          maxHeight,
          width: POPOVER_WIDTH,
          paddingTop: 16,
          backgroundColor: appTheme.primaryColor,
          borderRadius: 10,
          borderWidth: 1,
          borderColor: appTheme.reactionBarBorderColor,
          overflow: 'hidden',
        }}
      >
        {children}
      </View>
    </Animated.View>
  );
};

export {
  POPOVER_EDGE,
  POPOVER_WIDTH,
  Popover,
};
