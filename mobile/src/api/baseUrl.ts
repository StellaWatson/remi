import { Platform } from 'react-native';

/**
 * Android emulators reach the host machine through 10.0.2.2, not localhost.
 * A physical device needs the computer's LAN IP: set EXPO_PUBLIC_API_URL in
 * mobile/.env.local (see .env.example).
 */
const defaultBaseUrl = Platform.OS === 'android' ? 'http://10.0.2.2:8000' : 'http://localhost:8000';

export const API_BASE_URL = (
  process.env.EXPO_PUBLIC_API_URL?.trim() || defaultBaseUrl
).replace(/\/+$/, '');
