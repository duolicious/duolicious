import type { AppThemeName } from '../app-theme/app-theme';

type AgeCheckSession = {
  country_code: string
  subdivision_code: string | null
  date_of_birth: string
  email: string
  challenge_id: string | null
};

type AgeCheckMessage =
  | { type: 'claim', claimToken: string }
  | { type: 'done' };

type AgeCheckViewProps = {
  session: AgeCheckSession
  themeName: AppThemeName
  onMessage: (message: AgeCheckMessage) => void
};

export {
  AgeCheckMessage,
  AgeCheckSession,
  AgeCheckViewProps,
};
