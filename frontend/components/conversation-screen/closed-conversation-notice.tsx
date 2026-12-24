import { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import Flag from 'react-native-feather/lib/Flag';
import Trash2 from 'react-native-feather/lib/Trash2';
import X from 'react-native-feather/lib/X';
import { useAppTheme } from '../../app-theme/app-theme';
import { DefaultText } from '../default-text';

type ClosedConversationOutcome =
  | 'skipped'
  | 'reported'
  | 'deleted'
  | 'deleted and skipped'
  | 'deleted and reported';

const getClosedConversationOutcome = ({ isDeleted, isSkipped, justSkipped }: {
  isDeleted: boolean
  isSkipped: boolean
  justSkipped: 'skipped' | 'reported' | null
}): ClosedConversationOutcome | null => {
  if (!isSkipped) return isDeleted ? 'deleted' : null;
  if (!isDeleted) return justSkipped;

  return justSkipped === 'reported'
    ? 'deleted and reported'
    : 'deleted and skipped';
};

const getContent = (
  outcome: ClosedConversationOutcome,
  name: string | undefined,
  isAvailableUser: boolean,
) => {
  const thanks = 'Thanks for telling us. Our moderators will look into it.';
  const blocked = `${name ?? 'They'} can’t see your profile or message you.`;
  const archived = 'Your conversation with them is now in your archive.';

  switch (outcome) {
    case 'skipped':
      return {
        Icon: X,
        title: `You skipped ${name ?? 'them'}`,
        body: `${blocked} ${archived}`,
      };
    case 'reported':
      return {
        Icon: Flag,
        title: `You reported ${name ?? 'them'}`,
        body: `${thanks} ${blocked} ${archived}`,
      };
    case 'deleted':
      return {
        Icon: Trash2,
        title: 'Conversation deleted',
        body: isAvailableUser
          ? `If ${name ?? 'this person'} messages you again, a new conversation will start.`
          : '',
      };
    case 'deleted and skipped':
      return {
        Icon: Trash2,
        title: 'Conversation deleted',
        body: `You skipped ${name ?? 'them'}, so they can’t see your profile or message you.`,
      };
    case 'deleted and reported':
      return {
        Icon: Trash2,
        title: 'Conversation deleted',
        body: `${thanks} ${blocked}`,
      };
  }
};

const ClosedConversationNotice = ({
  outcome,
  name,
  isAvailableUser,
  undoSkipButton,
}: {
  outcome: ClosedConversationOutcome
  name: string | undefined
  isAvailableUser: boolean
  undoSkipButton: ReactNode
}) => {
  const { appTheme } = useAppTheme();
  const { Icon, title, body } = getContent(outcome, name, isAvailableUser);
  const canUndoSkip = isAvailableUser &&
    (outcome === 'skipped' || outcome === 'deleted and skipped');

  return (
    <View style={styles.notice}>
      <Icon
        stroke={appTheme.brandColor}
        strokeWidth={3}
        height={48}
        width={48}
      />
      <DefaultText style={styles.title}>{title}</DefaultText>
      <DefaultText style={{ textAlign: 'center', color: appTheme.hintColor }}>
        {body}
      </DefaultText>
      {canUndoSkip && undoSkipButton}
    </View>
  );
};

const styles = StyleSheet.create({
  notice: {
    flex: 1,
    maxWidth: 400,
    alignSelf: 'center',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 14,
    paddingBottom: 100,
  },
  title: {
    fontSize: 20,
    fontWeight: '700',
  },
});

export {
  ClosedConversationNotice,
  getClosedConversationOutcome,
};
