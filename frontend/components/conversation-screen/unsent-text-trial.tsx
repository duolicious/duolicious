import { Platform } from 'react-native';
import { memberVariant, reportMemberExposure } from '../../api/experiments';
import { getSignedInUser } from '../../events/signed-in-user';

const EXPERIMENT = 'unsent-message-text';

const VARIANTS = ['control', 'copy-back'] as const;

const exposeToUnsentTextTrial = (): typeof VARIANTS[number] => {
  const signedInUser = getSignedInUser();

  if (Platform.OS !== 'web' || signedInUser === undefined) {
    return 'control';
  }

  const variant = memberVariant(signedInUser.personId, EXPERIMENT, VARIANTS);

  reportMemberExposure(signedInUser.personUuid, EXPERIMENT, variant);

  return variant;
};

export {
  exposeToUnsentTextTrial,
};
