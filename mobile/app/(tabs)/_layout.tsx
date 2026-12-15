import { Tabs } from 'expo-router/js-tabs';

import { LiquidTabBar } from '@/src/components/LiquidTabBar';
import { useTheme } from '@/src/theme';

export default function TabLayout() {
  const theme = useTheme();

  return (
    <Tabs
      tabBar={(props) => <LiquidTabBar {...props} />}
      screenOptions={{
        headerShown: false,
        sceneStyle: { backgroundColor: theme.background },
      }}
    >
      <Tabs.Screen name="index" options={{ title: 'Today' }} />
      <Tabs.Screen name="upcoming" options={{ title: 'Upcoming' }} />
      <Tabs.Screen name="done" options={{ title: 'Done' }} />
      <Tabs.Screen name="settings" options={{ title: 'Profile and settings' }} />
    </Tabs>
  );
}
