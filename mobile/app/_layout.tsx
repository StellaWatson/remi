import { Provider as AntProvider } from '@ant-design/react-native';
import { Nunito_300Light, Nunito_400Regular, Nunito_700Bold } from '@expo-google-fonts/nunito';
import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client';
import { useFonts } from 'expo-font';
import { DefaultTheme, Stack, ThemeProvider, useRouter, type Href } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect } from 'react';
import { ActivityIndicator, AppState, StyleSheet, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import 'react-native-reanimated';

import { apiClient } from '@/src/api';
import { useAuthStore } from '@/src/auth/authStore';
import { ReminderBanner } from '@/src/components/ReminderBanner';
import { useLanguage } from '@/src/i18n';
import { useReminderListener } from '@/src/notifications/reminderInbox';
import { refreshReminders, registerServiceWorker } from '@/src/notifications/webPush';
import { configureOnlineManager } from '@/src/offline/network';
import { useSyncEngine } from '@/src/offline/useSyncEngine';
import {
  CACHE_MAX_AGE_MS,
  persister,
  queryClient,
} from '@/src/query/client';
import { antTheme, fonts, useTheme } from '@/src/theme';
import { loadVoices } from '@/src/voice/remiVoice';

void SplashScreen.preventAutoHideAsync();
configureOnlineManager();
// Web app: the service worker shows reminders and makes Remi installable.
registerServiceWorker();

export const unstable_settings = {
  anchor: '(tabs)',
};

export default function RootLayout() {
  const status = useAuthStore((state) => state.status);
  const hydrate = useAuthStore((state) => state.hydrate);
  const theme = useTheme();
  // Nunito for all text (see `fonts` in the theme). Ant Design's built-in icons
  // (list arrows, checkmarks) render from the antoutline font.
  const [fontsLoaded, fontError] = useFonts({
    Nunito_300Light,
    Nunito_400Regular,
    Nunito_700Bold,
    antoutline: require('@ant-design/icons-react-native/fonts/antoutline.ttf'),
  });
  const fontsReady = fontsLoaded || fontError !== null;

  useEffect(() => {
    void hydrate();
  }, [hydrate]);

  useEffect(() => {
    // The free server sleeps when idle: wake it now and whenever the app comes back.
    void apiClient.wakeServer();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void apiClient.wakeServer();
    });
    return () => subscription.remove();
  }, []);

  useEffect(() => {
    // Find Remi's voices early so the first reply already uses the chosen one.
    void loadVoices();
  }, []);

  useEffect(() => {
    apiClient.setSessionExpiredHandler(() => {
      useAuthStore.getState().sessionExpired();
    });
    return () => apiClient.setSessionExpiredHandler(null);
  }, []);

  useEffect(() => {
    if (status !== 'loading' && fontsReady) {
      void SplashScreen.hideAsync();
    }
  }, [status, fontsReady]);

  if (status === 'loading' || !fontsReady) {
    return (
      <View
        style={{
          flex: 1,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: theme.background,
        }}
      >
        <ActivityIndicator size="large" color={theme.primary} />
      </View>
    );
  }

  return (
    <PersistQueryClientProvider
      client={queryClient}
      persistOptions={{ persister, maxAge: CACHE_MAX_AGE_MS }}
    >
      <GestureHandlerRootView style={styles.root}>
        <SafeAreaProvider>
          <AntProvider theme={antTheme}>
            <StatusBar style="dark" />
            <RootNavigator />
          </AntProvider>
        </SafeAreaProvider>
      </GestureHandlerRootView>
    </PersistQueryClientProvider>
  );
}

function RootNavigator() {
  const theme = useTheme();
  const status = useAuthStore((state) => state.status);
  // Accounts made before sign-up asked for a birth date answer once, online.
  const needsBirthDate = useAuthStore(
    (state) => state.status === 'signedIn' && state.profileChecked && !state.user?.birth_date,
  );
  useSyncEngine();

  const router = useRouter();
  const language = useLanguage((state) => state.language);
  const signedIn = status === 'signedIn';
  const navigate = useCallback((url: string) => router.push(url as Href), [router]);
  // A tapped reminder notification: Remi says it (web app).
  useReminderListener(signedIn, navigate);
  useEffect(() => {
    // Reminders go to whoever is signed in here, in the app's language.
    if (signedIn) void refreshReminders(language);
  }, [signedIn, language]);

  const navigationTheme = {
    ...DefaultTheme,
    colors: {
      ...DefaultTheme.colors,
      primary: theme.primary,
      background: theme.background,
      card: theme.surfaceElevated,
      text: theme.text,
      border: theme.border,
      notification: theme.danger,
    },
  };

  return (
    <ThemeProvider value={navigationTheme}>
      <Stack
        screenOptions={{
          contentStyle: { backgroundColor: theme.background },
          headerStyle: { backgroundColor: theme.surfaceElevated },
          headerTintColor: theme.text,
          headerShadowVisible: false,
          headerTitleAlign: 'center',
          headerTitleStyle: { fontFamily: fonts.bold, fontSize: 18 },
        }}
      >
        <Stack.Protected guard={needsBirthDate}>
          <Stack.Screen name="birth-date" options={{ headerShown: false }} />
        </Stack.Protected>

        <Stack.Protected guard={status === 'signedIn' && !needsBirthDate}>
          <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
          <Stack.Screen
            name="task/new"
            options={{ presentation: 'modal', title: 'New reminder' }}
          />
          <Stack.Screen name="task/[id]" options={{ title: 'Edit reminder' }} />
          <Stack.Screen name="profile" options={{ title: 'Edit profile' }} />
          <Stack.Screen name="change-password" options={{ title: 'Change password' }} />
          <Stack.Screen name="delete-account" options={{ title: 'Delete account' }} />
          <Stack.Screen name="completed" options={{ title: 'Completed' }} />
          <Stack.Screen name="growth" options={{ title: 'How Remi grows' }} />
          <Stack.Screen name="wardrobe" options={{ title: 'Remi’s wardrobe' }} />
          <Stack.Screen name="birthdays" options={{ title: 'Birthdays' }} />
          <Stack.Screen name="birthday/[id]" options={{ title: 'Surprise' }} />
          <Stack.Screen name="payment-done" options={{ headerShown: false, animation: 'none' }} />
          <Stack.Screen
            name="listening"
            options={{ headerShown: false, animation: 'fade', presentation: 'transparentModal' }}
          />
        </Stack.Protected>

        <Stack.Protected guard={status !== 'signedIn'}>
          <Stack.Screen name="(auth)" options={{ headerShown: false }} />
        </Stack.Protected>
      </Stack>
      {signedIn ? <ReminderBanner /> : null}
    </ThemeProvider>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
});
