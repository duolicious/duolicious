declare module 'react-native-feather/lib/*' {
  import type { ReactElement } from 'react';
  import type { SvgProps } from 'react-native-svg';

  const Icon: (props: SvgProps) => ReactElement;
  export default Icon;
}
