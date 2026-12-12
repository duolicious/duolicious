import {
  Fragment,
  ReactNode,
  RefObject,
  createContext,
  useCallback,
  useContext,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  StyleProp,
  StyleSheet,
  View,
  ViewStyle,
} from 'react-native';
import { isEqual } from 'lodash';

type Anchor = {
  left: number
  right: number
  height: number
};

type Host = {
  reference: RefObject<View | null>
  layout: number
  show: (id: string, overlay: ReactNode) => void
};

const HostContext = createContext<Host | null>(null);

const OverlayHost = ({ children }: { children: ReactNode }) => {
  const reference = useRef<View>(null);
  const [layout, setLayout] = useState(0);
  const [overlays, setOverlays] = useState<Record<string, ReactNode>>({});

  const show = useCallback((id: string, overlay: ReactNode) =>
    setOverlays((shown) => {
      if (overlay) {
        return { ...shown, [id]: overlay };
      }
      const { [id]: removed, ...rest } = shown;
      return removed === undefined ? shown : rest;
    }), []);

  const host = useMemo(() => ({ reference, layout, show }), [layout, show]);

  return (
    <HostContext.Provider value={host}>
      {children}
      <View
        ref={reference}
        pointerEvents="none"
        style={StyleSheet.absoluteFill}
        onLayout={() => setLayout((count) => count + 1)}
      />
      {Object.entries(overlays).map(([id, overlay]) =>
        <Fragment key={id}>{overlay}</Fragment>
      )}
    </HostContext.Provider>
  );
};

const OverlayAnchor = ({ overlay, style, children }: {
  overlay: (anchor: Anchor) => ReactNode
  style?: StyleProp<ViewStyle>
  children: ReactNode
}) => {
  const host = useContext(HostContext);
  const view = useRef<View>(null);
  const id = useId();
  const [anchor, setAnchor] = useState<Anchor & { top: number } | null>(null);

  const measure = () => host?.reference.current?.measureInWindow(
    (hostLeft, hostTop, hostWidth) =>
      view.current?.measureInWindow((left, top, width, height) => {
        const measured = {
          top: top - hostTop,
          left: left - hostLeft,
          right: hostLeft + hostWidth - left - width,
          height,
        };
        setAnchor((previous) =>
          isEqual(previous, measured) ? previous : measured);
      }));

  useLayoutEffect(measure);

  const content = anchor && overlay(anchor);
  const show = host?.show;

  useLayoutEffect(() => show?.(id, content &&
    <View pointerEvents="box-none" style={[styles.layer, { top: anchor.top }]}>
      {content}
    </View>
  ));
  useLayoutEffect(() => () => show?.(id, null), [show, id]);

  return (
    <View ref={view} style={style} onLayout={measure}>
      {children}
    </View>
  );
};

const styles = StyleSheet.create({
  layer: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 1000,
  },
});

export {
  Anchor,
  OverlayAnchor,
  OverlayHost,
};
