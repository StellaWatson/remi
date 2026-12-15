import { ApiClient } from '@/src/api/client';
import { API_BASE_URL } from '@/src/api/baseUrl';
import { tokenStore } from '@/src/auth/tokenStore';

export const apiClient = new ApiClient({
  baseUrl: API_BASE_URL,
  tokenStore,
});
