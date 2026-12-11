import { NavigationProp, ParamListBase } from '@react-navigation/native';
import { verificationOptionGroups } from '../data/option-groups';
import { setOptionScreenPayload } from './option-screen-store';

const openVerification = (navigation: NavigationProp<ParamListBase>) => {
  setOptionScreenPayload('Verification Screen', {
    optionGroups: verificationOptionGroups,
    showSkipButton: false,
  });
  navigation.navigate('Verification Screen');
};

export {
  openVerification,
};
