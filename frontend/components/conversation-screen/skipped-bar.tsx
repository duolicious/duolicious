import { StyleSheet, View } from 'react-native';
import { useAppTheme } from '../../app-theme/app-theme';
import { RED } from '../../constants/constants';
import { notify } from '../../events/events';
import { postSkipped, useSkipped } from '../../hide-and-block/hide-and-block';
import { ButtonWithCenteredText } from '../button/centered-text';
import { DefaultText } from '../default-text';
import { SomethingWentWrongToast } from '../toast';

const UndoSkipButton = ({ personUuid, onUndoSkip }: {
  personUuid: string
  onUndoSkip: () => void
}) => {
  const { appTheme } = useAppTheme();
  const { isPosting } = useSkipped(personUuid);

  const onPress = async () => {
    if (await postSkipped(personUuid, false)) {
      onUndoSkip();
    } else {
      notify<React.FC>('toast', SomethingWentWrongToast);
    }
  };

  return (
    <ButtonWithCenteredText
      secondary={true}
      borderColor={appTheme.secondaryColor}
      loading={isPosting}
      containerStyle={styles.button}
      onPress={onPress}
    >
      Undo skip
    </ButtonWithCenteredText>
  );
};

const SkippedBar = ({
  personUuid,
  name,
  isAvailableUser,
  onUndoSkip,
  onPressDelete,
}: {
  personUuid: string | undefined
  name: string | undefined
  isAvailableUser: boolean
  onUndoSkip: () => void
  onPressDelete: (() => void) | undefined
}) => {
  const { appTheme } = useAppTheme();

  return (
    <View
      style={[styles.bar, { backgroundColor: appTheme.interactiveBorderColor }]}
    >
      <DefaultText style={styles.text}>
        {isAvailableUser
          ? `You skipped ${name ?? 'this person'}, so you can’t message each other.`
          : 'This person isn’t available right now. This often means their account is inactive or was deleted.'
        }
      </DefaultText>
      <View style={styles.buttons}>
        {isAvailableUser && personUuid &&
          <UndoSkipButton personUuid={personUuid} onUndoSkip={onUndoSkip} />
        }
        {onPressDelete &&
          <ButtonWithCenteredText
            secondary={true}
            borderColor={RED}
            textColor={RED}
            containerStyle={styles.button}
            onPress={onPressDelete}
          >
            Delete
          </ButtonWithCenteredText>
        }
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  bar: {
    maxWidth: 600,
    width: '100%',
    alignSelf: 'center',
    alignItems: 'center',
    paddingTop: 10,
  },
  text: {
    fontFamily: 'Trueno',
    textAlign: 'center',
    paddingHorizontal: 20,
  },
  buttons: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    columnGap: 10,
    minHeight: 10,
  },
  button: {
    width: 160,
    height: 40,
  },
});

export {
  SkippedBar,
  UndoSkipButton,
};
