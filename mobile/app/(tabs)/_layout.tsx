import { Tabs } from 'expo-router/js-tabs';

import { LiquidTabBar } from '@/src/components/LiquidTabBar';
import { useStrings } from '@/src/i18n';
import { useTheme } from '@/src/theme';

export default function TabLayout() {
  const theme = useTheme();
  const s = useStrings();

  return (
    <Tabs
      tabBar={(props) => <LiquidTabBar {...props} />}
      screenOptions={{
        headerShown: false,
        sceneStyle: { backgroundColor: theme.background },
      }}
    >
      <Tabs.Screen name="index" options={{ title: s.tabs.today }} />
      <Tabs.Screen name="upcoming" options={{ title: s.tabs.upcoming }} />
      <Tabs.Screen name="progress" options={{ title: s.tabs.progress }} />
      <Tabs.Screen name="settings" options={{ title: s.tabs.profileLong }} />
    </Tabs>
  );
}
