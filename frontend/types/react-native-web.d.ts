import 'react-native';

declare module 'react-native' {
  interface TextStyle {
    textWrap?: 'wrap' | 'nowrap' | 'balance' | 'pretty' | 'stable';
    whiteSpace?: 'normal' | 'nowrap';
    textOverflow?: 'clip' | 'ellipsis';
    wordBreak?: 'normal' | 'break-all' | 'break-word' | 'keep-all';
  }

  interface ViewProps {
    onKeyDown?: (event: { key: string, preventDefault: () => void }) => void;
    onWheel?: (event: { deltaY: number, preventDefault: () => void }) => void;
  }
}
