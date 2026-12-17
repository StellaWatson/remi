import * as WebBrowser from 'expo-web-browser';

import { API_BASE_URL } from '@/src/api/baseUrl';

/** Public pages served by the backend (the stores need these URLs). */
export const PRIVACY_POLICY_URL = `${API_BASE_URL}/privacy`;
export const ACCOUNT_DELETION_URL = `${API_BASE_URL}/account/delete`;

/** Opens the privacy policy in an in-app browser (a new tab on web). */
export function openPrivacyPolicy(): void {
  void WebBrowser.openBrowserAsync(PRIVACY_POLICY_URL).catch(() => undefined);
}
