import { env } from '../../config/env';
import { consolePushProvider } from './console';
import { createExpoPushProvider } from './expo';

export const pushProvider =
  env.PUSH_PROVIDER === 'expo'
    ? createExpoPushProvider(env.EXPO_ACCESS_TOKEN)
    : consolePushProvider;
