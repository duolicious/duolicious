import { View } from 'react-native';
import { ReactNode, useCallback, useRef, useState } from 'react';
import { DefaultText } from './../default-text';
import { Title } from './../title';
import { DefaultLongTextInput } from './../default-long-text-input';
import { ButtonWithCenteredText } from './../button/centered-text';
import { KeyboardDismissingView } from '../keyboard-dismissing-view';
import { DefaultModal } from './default-modal';
import { backgroundColors } from './background-colors';
import { HeaderWithClose } from '../button/close';
import { useAppTheme } from '../../app-theme/app-theme';
import { ErrorText } from '../error-text';

const MIN_CHARS = 5;
const MAX_CHARS = 2000;

const TextFormModal = ({
  visible,
  title,
  description,
  submitColor,
  onClose,
  onSubmit,
  children,
}: {
  visible: boolean
  title: string
  description: string
  submitColor?: string
  onClose: () => void
  onSubmit: (text: string) => Promise<string | undefined>
  children?: ReactNode
}) => {
  const { appThemeName, appTheme } = useAppTheme();
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [wasVisible, setWasVisible] = useState(visible);
  const closeCount = useRef(0);

  if (visible && !wasVisible) {
    setText('');
    setError('');
  }
  if (visible !== wasVisible) {
    setWasVisible(visible);
  }

  const onChangeText = useCallback((s: string) => {
    setError('');

    if (s.length <= MAX_CHARS)
      setText(s);
  }, []);

  const close = useCallback(() => {
    closeCount.current++;
    setLoading(false);
    onClose();
  }, [onClose]);

  const submit = useCallback(async () => {
    if (text.trim().length < MIN_CHARS) {
      setError(`Must be at least ${MIN_CHARS} characters`);
      return;
    }

    const closeCountAtSubmit = closeCount.current;
    setError('');
    setLoading(true);
    const submitError = await onSubmit(text);

    if (closeCountAtSubmit !== closeCount.current) {
      return;
    }

    setLoading(false);

    if (submitError) {
      setError(submitError);
    } else {
      close();
    }
  }, [text, onSubmit, close]);

  return (
    <DefaultModal visible={visible} transparent={false} onRequestClose={close}>
      <KeyboardDismissingView
        style={{
          width: '100%',
          height: '100%',
          justifyContent: 'center',
          alignItems: 'center',
          flexDirection: 'row',
          ...(
            appThemeName === 'dark'
              ? backgroundColors.dark
              : backgroundColors.light
          ),
        }}
      >
        <View
          style={{
            flex: 1,
            maxWidth: 600,
            margin: 10,
            backgroundColor: appTheme.primaryColor,
            borderRadius: 5,
            padding: 10,
            flexDirection: 'column',
            gap: 10,
          }}
        >
          <HeaderWithClose onPress={close}>
            <Title style={{
              marginTop: 10,
              textAlign: 'center',
            }}>
              {title}
            </Title>
          </HeaderWithClose>
          <DefaultText
            style={{
              color: 'grey',
              fontSize: 14,
              alignSelf: 'center',
              textAlign: 'center',
            }}
          >
            {description}
          </DefaultText>
          <View>
            <DefaultLongTextInput
              value={text}
              onChangeText={onChangeText}
              numberOfLines={6}
              style={{
                height: 200,
              }}
            />
            <View
              style={{
                flexDirection: 'row',
                justifyContent: 'space-between',
                marginTop: 5,
              }}
            >
              <ErrorText
                backgroundColor={appTheme.primaryColor}
                visible={!!error}
                style={{ textAlign: 'left' }}
              >
                {error}
              </ErrorText>
              <DefaultText style={{color: 'grey', textAlign: 'right'}}>
                {text.length} of {MAX_CHARS}
              </DefaultText>
            </View>
          </View>
          {children}
          <View
            style={{
              flexDirection: 'row',
            }}
          >
            <ButtonWithCenteredText
              onPress={close}
              containerStyle={{flex: 1}}
              backgroundColor={appTheme.primaryColor}
              textStyle={{
                color: '#555',
                fontWeight: '700',
              }}
            >
              Cancel
            </ButtonWithCenteredText>
            <ButtonWithCenteredText
              onPress={submit}
              containerStyle={{flex: 1}}
              backgroundColor={submitColor}
              textStyle={{
                color: '#fff',
                fontWeight: '700',
              }}
              loading={loading}
            >
              Submit
            </ButtonWithCenteredText>
          </View>
        </View>
      </KeyboardDismissingView>
    </DefaultModal>
  );
};

export {
  TextFormModal,
};
