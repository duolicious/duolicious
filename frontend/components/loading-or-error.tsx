import { View } from 'react-native';
import { useAppTheme } from '../app-theme/app-theme';
import { DefaultText } from './default-text';
import { LogoActivityIndicator } from './logo/logo-activity-indicator';
import { SOMETHING_WENT_WRONG } from './toast';

const LoadingOrError = ({ isError }: { isError: boolean }) => {
  const { appTheme } = useAppTheme();

  return (
    <View
      style={{
        alignItems: 'center',
        justifyContent: 'center',
        flexGrow: 1,
        padding: 20,
      }}
    >
      {isError
        ? <DefaultText style={{ fontFamily: 'Trueno' }}>
            {SOMETHING_WENT_WRONG}
          </DefaultText>
        : <LogoActivityIndicator size="large" color={appTheme.brandColor} />
      }
    </View>
  );
};

export { LoadingOrError };
