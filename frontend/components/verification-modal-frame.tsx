import { ReactNode } from 'react';
import { Modal, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useAppTheme } from '../app-theme/app-theme';
import { IconButton } from './button/icon-button';

const VerificationModalFrame = ({
  onPressClose,
  children,
}: {
  onPressClose: () => void
  children: ReactNode
}) => {
  const insets = useSafeAreaInsets();
  const { appTheme } = useAppTheme();

  return (
    <Modal
      animationType="slide"
      onRequestClose={onPressClose}
    >
      <View
        style={{
          flex: 1,
          backgroundColor: appTheme.primaryColor,
          paddingTop: insets.top,
          paddingBottom: insets.bottom,
        }}
      >
        <View style={{ flex: 1, zIndex: 0, overflow: 'hidden' }}>
          {children}
        </View>
        <IconButton
          label="Close"
          onPress={onPressClose}
          padding={10}
          style={{ position: 'absolute', top: insets.top + 1, right: 0 }}
        >
          <Ionicons
            style={{
              fontSize: 30,
              lineHeight: 30,
              color: appTheme.secondaryColor,
            }}
            name="close"
          />
        </IconButton>
      </View>
    </Modal>
  );
};

export {
  VerificationModalFrame,
};
