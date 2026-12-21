import React, { useEffect } from 'react';
import { router } from 'expo-router';
import { useAuth } from '@/lib/auth';
import { useT } from '@/lib/i18n';
import { H1, Muted, Screen } from '@/components/ui';
import { ProfileForm } from '@/components/ProfileForm';

export default function OnboardingScreen() {
  const { user, booting, markProfileSaved } = useAuth();
  const t = useT();

  useEffect(() => {
    if (!booting && !user) router.replace('/sign-in');
  }, [user, booting]);

  return (
    <Screen edges={['top', 'bottom']}>
      <H1>{t('onboardingTitle')}</H1>
      <Muted style={{ marginTop: 6, marginBottom: 20 }}>{t('onboardingSub')}</Muted>
      <ProfileForm
        submitLabel={t('continue')}
        onSaved={() => {
          markProfileSaved();
          router.replace('/');
        }}
      />
    </Screen>
  );
}
