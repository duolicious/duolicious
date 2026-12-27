import { ComponentProps, ReactNode, useEffect } from 'react';
import { StyleSheet, View, useWindowDimensions } from 'react-native';
import Animated from 'react-native-reanimated';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useNavigation } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppTheme } from '../app-theme/app-theme';
import { usePressableAnimation } from '../animation/animation';
import type { Anchor } from '../club/club';
import {
  setHideRudeIntros,
  setInboxSettings,
  useInboxSettings,
} from '../chat/application-layer/hooks/conversations';
import { notify, useDerivedEvent } from '../events/events';
import { isMobile } from '../util/util';
import { useLatest } from '../util/use-latest';
import { useOnEscape } from '../util/use-on-escape';
import { DefaultText } from './default-text';
import { ModalBottomSheet, SheetScrollView } from './modal/modal-bottom-sheet';
import { POPOVER_EDGE, POPOVER_WIDTH, Popover } from './popover';
import { Pressable } from './pressable';
import { Toggle } from './toggle';

const ROW_HEIGHT = 52;
const SHEET_HEIGHT = 76 + 4 * ROW_HEIGHT;

type InboxFilterMenu = {
  anchor: Anchor
  onEditSearchFilters: () => void
  onEditHiddenWords: () => void
};

const EV_INBOX_FILTER_MENU = 'inbox-filter-menu';

const openInboxFilterMenu = (menu: InboxFilterMenu) =>
  notify<InboxFilterMenu | null>(EV_INBOX_FILTER_MENU, menu);

const closeInboxFilterMenu = () =>
  notify<InboxFilterMenu | null>(EV_INBOX_FILTER_MENU, null);

type RowProps = {
  iconName: ComponentProps<typeof Ionicons>['name']
  label: string
};

const RowContent = ({ iconName, label, children }: RowProps & {
  children: ReactNode
}) => {
  const { appTheme } = useAppTheme();

  return (
    <>
      <Ionicons
        name={iconName}
        style={[styles.icon, { color: appTheme.secondaryColor }]}
      />
      <DefaultText style={styles.label}>{label}</DefaultText>
      {children}
    </>
  );
};

const SwitchRow = ({ value, onValueChange, ...props }: RowProps & {
  value: boolean
  onValueChange: (value: boolean) => void
}) =>
  <View style={styles.row}>
    <RowContent {...props}>
      <Toggle value={value} onValueChange={onValueChange} label={props.label} />
    </RowContent>
  </View>;

const LinkRow = ({ value, onPress, ...props }: RowProps & {
  value?: string | number
  onPress: () => void
}) => {
  const { appTheme } = useAppTheme();
  const { backgroundStyle, pressProps, hoverProps } = usePressableAnimation();

  return (
    <Pressable role="button" onPress={onPress} {...pressProps} {...hoverProps}>
      <Animated.View style={[styles.row, backgroundStyle]}>
        <RowContent {...props}>
          <View style={styles.valueAndChevron}>
            <DefaultText style={styles.value}>{value}</DefaultText>
            <Ionicons
              name="chevron-forward"
              style={[styles.chevron, { color: appTheme.secondaryColor }]}
            />
          </View>
        </RowContent>
      </Animated.View>
    </Pressable>
  );
};

const MenuContent = ({
  onEditSearchFilters,
  onEditHiddenWords,
}: Omit<InboxFilterMenu, 'anchor'>) => {
  const {
    applySearchFilters,
    hideRudeIntros,
    hiddenWords,
  } = useInboxSettings();

  return (
    <View style={styles.content}>
      <DefaultText style={styles.title}>Filters</DefaultText>
      <SwitchRow
        iconName="funnel-outline"
        label="Use my search filters"
        value={applySearchFilters}
        onValueChange={(applySearchFilters) =>
          setInboxSettings({ applySearchFilters })}
      />
      <LinkRow
        iconName="options-outline"
        label="Edit search filters"
        onPress={() => {
          closeInboxFilterMenu();
          onEditSearchFilters();
        }}
      />
      <SwitchRow
        iconName="eye-off-outline"
        label="Hide rude intros"
        value={hideRudeIntros}
        onValueChange={setHideRudeIntros}
      />
      <LinkRow
        iconName="text-outline"
        label="Hidden words"
        value={hiddenWords.length || 'None'}
        onPress={() => {
          closeInboxFilterMenu();
          onEditHiddenWords();
        }}
      />
    </View>
  );
};

const InboxFilterMenuHost = () => {
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const menu = useDerivedEvent<InboxFilterMenu | null, InboxFilterMenu | null>(
    EV_INBOX_FILTER_MENU, (menu) => menu ?? null, []);
  const shown = useLatest(menu);

  useEffect(
    () => navigation.addListener('state', closeInboxFilterMenu),
    [navigation]);

  useOnEscape(closeInboxFilterMenu);

  if (shown === null) {
    return null;
  }

  const { anchor, ...callbacks } = shown;

  if (isMobile()) {
    return (
      <ModalBottomSheet
        visible={menu !== null}
        onRequestClose={closeInboxFilterMenu}
        heightFraction={1}
        top={height - SHEET_HEIGHT - insets.bottom}
      >
        <SheetScrollView>
          <MenuContent {...callbacks} />
        </SheetScrollView>
      </ModalBottomSheet>
    );
  }

  const rightAligned = anchor.x + anchor.width - POPOVER_WIDTH;

  return (
    <Popover
      visible={menu !== null}
      onRequestClose={closeInboxFilterMenu}
      left={rightAligned < POPOVER_EDGE ? anchor.x : rightAligned}
      top={anchor.y + anchor.height + 4}
    >
      <MenuContent {...callbacks} />
    </Popover>
  );
};

const styles = StyleSheet.create({
  content: {
    paddingBottom: 10,
  },
  title: {
    fontSize: 20,
    fontWeight: '700',
    paddingHorizontal: 20,
    paddingBottom: 6,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: ROW_HEIGHT,
    paddingVertical: 12,
    paddingHorizontal: 20,
  },
  icon: {
    width: 20,
    fontSize: 18,
    textAlign: 'center',
  },
  label: {
    flex: 1,
    fontSize: 16,
  },
  valueAndChevron: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  value: {
    color: 'grey',
  },
  chevron: {
    fontSize: 20,
  },
});

export {
  InboxFilterMenuHost,
  openInboxFilterMenu,
};
