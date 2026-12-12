import { AppThemePreference } from '../app-theme/app-theme';
import { storeKv } from './kv-storage';

const valueToAppThemePreference = (x: unknown): AppThemePreference => {
  if (x === 'dark' || x === 'system') {
    return x;
  } else {
    return 'light';
  }
}

const appThemePreference = async (
  value?: AppThemePreference,
): Promise<AppThemePreference> => {
  return valueToAppThemePreference(await storeKv('app_theme_name', value));
};

export {
  appThemePreference,
}
