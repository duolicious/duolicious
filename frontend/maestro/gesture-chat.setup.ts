import { test as setup } from '@playwright/test';
import { signIn } from '../playwright-tests/backend';
import { createGestureChat } from '../playwright-tests/gesture-chat';

setup('create the conversation the gesture flow uses', async () => {
  if ((await signIn('gestures-kit-android@example.com')).onboarded) return;

  await createGestureChat('android');
});
