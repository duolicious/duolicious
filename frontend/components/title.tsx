import { TextStyle } from 'react-native';
import { DefaultText } from './default-text';

const Title = ({children, style}: {children?: React.ReactNode, style?: TextStyle}) => {
  return (
    <DefaultText
      role="heading"
      aria-level={2}
      style={{
        fontSize: 18,
        fontWeight: '700',
        letterSpacing: 0.2,
        marginBottom: 8,
        marginTop: 24,
        ...style,
      }}
    >
      {children}
    </DefaultText>
  );
};

const HiddenTitle = ({children, level}: {children: string, level: number}) => {
  return (
    <DefaultText
      role="heading"
      aria-level={level}
      style={{
        position: 'absolute',
        width: 1,
        height: 1,
        overflow: 'hidden',
        opacity: 0,
      }}
    >
      {children}
    </DefaultText>
  );
};

export {
  HiddenTitle,
  Title,
};
