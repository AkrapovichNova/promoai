import React from 'react';
import { ActivityIndicator, View } from 'react-native';
import { Redirect } from 'expo-router';
import { useAuth } from '@/lib/auth';
import { colors } from '@/lib/theme';

export default function Index() {
  const { booting, user, hasProfile } = useAuth();
  if (booting) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bg }}>
        <ActivityIndicator color={colors.accent2} size="large" />
      </View>
    );
  }
  if (!user) return <Redirect href="/sign-in" />;
  if (!hasProfile) return <Redirect href="/onboarding" />;
  return <Redirect href="/(tabs)/assistant" />;
}
