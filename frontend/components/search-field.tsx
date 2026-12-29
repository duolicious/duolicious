import { ComponentProps } from 'react';
import { View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useAppTheme } from '../app-theme/app-theme';
import { IconButton } from './button/icon-button';
import { DefaultTextInput } from './default-text-input';

const SearchField = ({ value, onChangeText, ...props }: Omit<
  ComponentProps<typeof DefaultTextInput>,
  'value' | 'onChangeText' | 'style'
> & {
  value: string
  onChangeText: (value: string) => void
}) => {
  const { appTheme } = useAppTheme();

  return (
    <View style={{ justifyContent: 'center' }}>
      <Ionicons
        name="search"
        style={{
          position: 'absolute',
          left: 14,
          fontSize: 18,
          color: appTheme.hintColor,
          zIndex: 1,
        }}
      />
      <DefaultTextInput
        {...props}
        value={value}
        onChangeText={onChangeText}
        style={{
          marginLeft: 0,
          marginRight: 0,
          height: 44,
          paddingLeft: 42,
          paddingRight: 40,
        }}
      />
      {value !== '' &&
        <IconButton
          label="Clear search"
          onPress={() => onChangeText('')}
          padding={8}
          style={{
            position: 'absolute',
            right: 4,
            top: 5,
          }}
        >
          <Ionicons
            name="close"
            style={{
              fontSize: 20,
              lineHeight: 20,
              color: appTheme.secondaryColor,
            }}
          />
        </IconButton>
      }
    </View>
  );
};

export {
  SearchField,
};
