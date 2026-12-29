import { ReactNode } from 'react';
import { View } from 'react-native';
import { DefaultText } from '../default-text';
import { DefaultModal } from './default-modal';
import { backgroundColors } from './background-colors';
import { ButtonWithCenteredText } from '../button/centered-text';
import { useAppTheme } from '../../app-theme/app-theme';

const ChoiceModal = ({
  visible,
  title,
  message,
  primaryLabel,
  primaryColor,
  isPrimaryLoading,
  onPressPrimary,
  secondaryLabel,
  onPressSecondary,
  children,
}: {
  visible: boolean
  title: string
  message: string
  primaryLabel: string
  primaryColor?: string
  isPrimaryLoading?: boolean
  onPressPrimary: () => void
  secondaryLabel: string
  onPressSecondary: () => void
  children?: ReactNode
}) => {
  const { appTheme } = useAppTheme();

  const onDismiss = isPrimaryLoading ? undefined : onPressSecondary;

  return (
    <DefaultModal
      transparent={true}
      visible={visible}
      onRequestClose={onDismiss}
    >
      <View
        style={{
          width: '100%',
          height: '100%',
          justifyContent: 'center',
          alignItems: 'center',
          padding: 20,
          ...backgroundColors.dark,
        }}
      >
        <View
          style={{
            width: '100%',
            maxWidth: 400,
            backgroundColor: appTheme.primaryColor,
            borderRadius: 10,
            padding: 20,
            gap: 15,
          }}
        >
          <DefaultText
            style={{
              fontSize: 22,
              fontWeight: 900,
              textAlign: 'center',
            }}
          >
            {title}
          </DefaultText>
          <DefaultText
            style={{
              fontSize: 15,
              textAlign: 'center',
            }}
          >
            {message}
          </DefaultText>
          {children}
          <ButtonWithCenteredText
            onPress={onPressPrimary}
            backgroundColor={primaryColor ?? appTheme.brandColor}
            loading={isPrimaryLoading}
            containerStyle={{ marginTop: 10, marginBottom: 0 }}
            textStyle={{
              color: primaryColor ? 'white' : appTheme.primaryColor,
              fontWeight: '700',
            }}
          >
            {primaryLabel}
          </ButtonWithCenteredText>
          <ButtonWithCenteredText
            onPress={onDismiss}
            secondary={true}
            containerStyle={{ marginTop: 0, marginBottom: 0 }}
            textStyle={{ fontWeight: '700' }}
          >
            {secondaryLabel}
          </ButtonWithCenteredText>
        </View>
      </View>
    </DefaultModal>
  );
};

export {
  ChoiceModal,
};
