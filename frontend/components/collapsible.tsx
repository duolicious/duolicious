import { ReactNode, useEffect, useState } from 'react';
import { StyleSheet } from 'react-native';
import Animated, {
  Easing,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

const DURATION = 250;

const Collapsible = ({ isOpen, height, children }: {
  isOpen: boolean
  height: number
  children: ReactNode
}) => {
  const progress = useSharedValue(isOpen ? 1 : 0);
  const [isMounted, setIsMounted] = useState(isOpen);

  if (isOpen && !isMounted) {
    setIsMounted(true);
  }

  useEffect(() => {
    progress.set(withTiming(
      isOpen ? 1 : 0,
      { duration: DURATION, easing: Easing.out(Easing.cubic) },
      (finished) => {
        if (finished && !isOpen) {
          runOnJS(setIsMounted)(false);
        }
      },
    ));
  }, [isOpen]);

  const animatedStyle = useAnimatedStyle(() => ({
    height: progress.get() * height,
    opacity: progress.get(),
  }));

  return (
    isMounted &&
    <Animated.View
      pointerEvents={isOpen ? 'auto' : 'none'}
      style={[styles.container, animatedStyle]}
    >
      {children}
    </Animated.View>
  );
};

const styles = StyleSheet.create({
  container: {
    justifyContent: 'flex-end',
    overflow: 'hidden',
  },
});

export {
  Collapsible,
};
