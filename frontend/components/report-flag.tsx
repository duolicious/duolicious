import { ViewStyle } from 'react-native';
import { Pressable } from './pressable';
import Flag from 'react-native-feather/lib/Flag';
import { useAppTheme } from '../app-theme/app-theme';
import { HoverCircle, useHover } from './hover';

const ReportFlag = ({ onPress, style }: {
  onPress: () => void
  style?: ViewStyle
}) => {
  const { appTheme } = useAppTheme();
  const { hovered, hoverProps } = useHover();

  return (
    <Pressable
      role="button"
      aria-label="Report"
      hitSlop={20}
      onPress={onPress}
      style={style}
      {...hoverProps}
    >
      <HoverCircle visible={hovered} />
      <Flag
        stroke={hovered ? appTheme.secondaryColor : `${appTheme.secondaryColor}80`}
        strokeWidth={2}
        height={18}
        width={18}
      />
    </Pressable>
  );
};

export {
  ReportFlag,
};
