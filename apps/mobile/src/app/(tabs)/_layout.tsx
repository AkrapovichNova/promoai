import React from 'react';
import { Text, type ColorValue } from 'react-native';
import { Redirect, Tabs } from 'expo-router';
import { useAuth } from '@/lib/auth';
import { useT } from '@/lib/i18n';
import { colors } from '@/lib/theme';

function TabIcon({ icon, color }: { icon: string; color: ColorValue }) {
  return <Text style={{ fontSize: 18, color, lineHeight: 22 }}>{icon}</Text>;
}

export default function TabsLayout() {
  const { booting, user, hasProfile } = useAuth();
  const t = useT();
  if (booting) return null;
  if (!user) return <Redirect href="/sign-in" />;
  if (!hasProfile) return <Redirect href="/onboarding" />;

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.accent2,
        tabBarInactiveTintColor: colors.faint,
        tabBarStyle: {
          backgroundColor: colors.bgSoft,
          borderTopColor: colors.border,
          height: 62,
          paddingTop: 6,
          paddingBottom: 8,
        },
        tabBarLabelStyle: { fontSize: 11, fontWeight: '600' },
        sceneStyle: { backgroundColor: colors.bg },
      }}
    >
      <Tabs.Screen name="assistant" options={{ title: t('tabAssistant'), tabBarIcon: ({ color }) => <TabIcon icon="✦" color={color} /> }} />
      <Tabs.Screen name="ads" options={{ title: t('tabAds'), tabBarIcon: ({ color }) => <TabIcon icon="◎" color={color} /> }} />
      <Tabs.Screen name="content" options={{ title: t('tabContent'), tabBarIcon: ({ color }) => <TabIcon icon="✎" color={color} /> }} />
      <Tabs.Screen name="planner" options={{ title: t('tabPlanner'), tabBarIcon: ({ color }) => <TabIcon icon="▦" color={color} /> }} />
      <Tabs.Screen name="more" options={{ title: t('tabMore'), tabBarIcon: ({ color }) => <TabIcon icon="⋯" color={color} /> }} />
    </Tabs>
  );
}
