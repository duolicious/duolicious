import { ReactNode } from 'react';
import { TextStyle } from 'react-native';
import { BackgroundColor } from '../app-theme/app-theme';
import { RED } from '../constants/constants';
import { DefaultText } from './default-text';

const ERROR_COLOR: Record<BackgroundColor, string> = {
  '#ffffff': RED,
  '#1a1a1e': 'white',
  '#7700ff': 'white',
};

const ErrorText = ({ backgroundColor, visible = true, style, children }: {
  backgroundColor: BackgroundColor
  visible?: boolean
  style?: Omit<TextStyle, 'color' | 'opacity'>
  children: ReactNode
}) => (
  <DefaultText
    role="alert"
    aria-hidden={!visible}
    style={{
      textAlign: 'center',
      ...style,
      color: ERROR_COLOR[backgroundColor],
      opacity: visible ? 1 : 0,
    }}
  >
    {children}
  </DefaultText>
);

export {
  ERROR_COLOR,
  ErrorText,
};
