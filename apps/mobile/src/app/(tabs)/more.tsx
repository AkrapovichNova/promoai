import React from 'react';
import { Pressable, Text, View } from 'react-native';
import { router } from 'expo-router';
import { useAuth } from '@/lib/auth';
import { useT } from '@/lib/i18n';
import { colors } from '@/lib/theme';
import { Badge, Button, Card, H1, H2, ListRow, Muted, Screen, SectionTitle } from '@/components/ui';

export default function MoreScreen() {
  const { user, signOut, locale, setLocale, hasProfile } = useAuth();
  const t = useT();

  return (
    <Screen>
      <H1>{t('moreTitle')}</H1>
      <Muted style={{ marginTop: 6, marginBottom: 18 }}>{user?.email}</Muted>

      {!hasProfile ? (
        <Card style={{ borderColor: 'rgba(251,191,36,0.4)' }}>
          <Text style={{ color: colors.warning, fontWeight: '700', marginBottom: 4 }}>{t('profileNotFilled')}</Text>
          <Button title={t('fillProfile')} variant="secondary" onPress={() => router.push('/business-profile')} />
        </Card>
      ) : null}

      <SectionTitle>{t('tabMore')}</SectionTitle>
      <ListRow title={t('businessProfile')} subtitle={user?.name} onPress={() => router.push('/business-profile')} />
      <ListRow title={t('subscription')} subtitle={t('plan')} onPress={() => router.push('/subscription')} />
      <ListRow title={t('analyticsTitle')} subtitle={t('analyticsSub')} onPress={() => router.push('/analytics')} />
      <ListRow title={t('customersTitle')} subtitle={t('customersSub')} onPress={() => router.push('/customers')} />

      <SectionTitle>{t('language')}</SectionTitle>
      <View style={{ flexDirection: 'row', gap: 10, marginBottom: 18 }}>
        {(['en', 'ru'] as const).map((l) => (
          <Pressable
            key={l}
            onPress={() => setLocale(l)}
            style={{
              flex: 1,
              paddingVertical: 12,
              borderRadius: 12,
              alignItems: 'center',
              backgroundColor: locale === l ? colors.accent : colors.surface,
              borderWidth: 1,
              borderColor: locale === l ? colors.accent : colors.border,
            }}
          >
            <Text style={{ color: locale === l ? colors.white : colors.muted, fontWeight: '700' }}>{l === 'en' ? t('english') : t('russian')}</Text>
          </Pressable>
        ))}
      </View>

      <Card>
        <H2>{t('appName')}</H2>
        <Muted style={{ marginTop: 4 }}>{t('tagline')}</Muted>
        <View style={{ marginTop: 10 }}>
          <Badge label="v0.1.0" />
        </View>
      </Card>

      <Button title={t('signOut')} variant="danger" onPress={signOut} />
    </Screen>
  );
}
