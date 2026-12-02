import { StyleSheet, Text, View } from 'react-native';
import { DefaultText } from '../default-text';
import { Logo16 } from '../logo';
import { ButtonWithCenteredText } from '../button/centered-text';
import { JOIN_FREE_LABEL, showSignUpFor } from '../modal/sign-up-modal';
import { useNumActiveUsers } from '../welcome-screen';
import { experimentVariant } from '../../api/experiments';
import Ionicons from '@expo/vector-icons/Ionicons';

const TRUST_POINTS = [
  'Free messaging',
  'Free advanced filters',
  'Open source',
] as const;

const JoinCard = ({ showTrustPoints }: { showTrustPoints: boolean }) => {
  const numActiveUsers = useNumActiveUsers(undefined);

  const hasTrustPoints = experimentVariant(
    'join-trust-points-desktop', ['control', 'points']) === 'points';

  return (
    <View style={styles.card}>
      <Text style={styles.heading} selectable={false}>
        Touch grass? No.{'\n'}Touch hearts.
      </Text>
      <View style={styles.members}>
        <Logo16 size={32} color="#7700ff" rectSize={0.3} />
        <DefaultText disableTheme style={styles.membersText}>
          {numActiveUsers === undefined ?
            '\xa0' :
            `${numActiveUsers.toLocaleString()} active members`}
        </DefaultText>
      </View>
      {hasTrustPoints && showTrustPoints &&
        <View style={styles.trustPoints}>
          {TRUST_POINTS.map((point) =>
            <View key={point} style={styles.trustPoint}>
              <Ionicons name="checkmark-circle" size={18} color="#7700ff" />
              <DefaultText disableTheme style={styles.trustPointText}>
                {point}
              </DefaultText>
            </View>
          )}
        </View>
      }
      <ButtonWithCenteredText
        onPress={() => showSignUpFor('join')}
        containerStyle={styles.joinButton}
        textStyle={styles.buttonText}
      >
        {JOIN_FREE_LABEL}
      </ButtonWithCenteredText>
      <ButtonWithCenteredText
        onPress={() => showSignUpFor('signIn')}
        backgroundColor="#ffffff"
        borderWidth={1}
        textColor="#000000"
        containerStyle={styles.signInButton}
        textStyle={styles.buttonText}
      >
        Sign in
      </ButtonWithCenteredText>
    </View>
  );
};

const styles = StyleSheet.create({
  card: {
    alignSelf: 'stretch',
    marginHorizontal: 4,
    padding: 18,
    borderRadius: 20,
    backgroundColor: '#ffffff',
  },
  heading: {
    fontFamily: 'TruenoBold',
    fontSize: 22,
    lineHeight: 26,
    color: '#000000',
  },
  members: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 4,
  },
  membersText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#444444',
  },
  trustPoints: {
    gap: 6,
    marginTop: 10,
    marginBottom: 4,
  },
  trustPoint: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  trustPointText: {
    fontSize: 14,
    fontWeight: '500',
    color: '#222222',
  },
  joinButton: {
    marginTop: 10,
    marginBottom: 0,
    height: 48,
  },
  signInButton: {
    marginTop: 8,
    marginBottom: 0,
    height: 48,
  },
  buttonText: {
    fontWeight: '700',
  },
});

export {
  JoinCard,
  TRUST_POINTS,
};
