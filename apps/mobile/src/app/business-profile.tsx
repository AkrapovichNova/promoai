import React from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { api, errorMessage } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useT } from '@/lib/i18n';
import { BackButton, ErrorBanner, LoadingView, Muted, Screen } from '@/components/ui';
import { ProfileForm } from '@/components/ProfileForm';
import type { BusinessProfile } from '@/lib/types';

export default function BusinessProfileScreen() {
  const t = useT();
  const qc = useQueryClient();
  const { markProfileSaved } = useAuth();
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['business-profile'],
    queryFn: () => api<{ profile: BusinessProfile | null }>('/business-profile'),
  });

  return (
    <Screen>
      <BackButton label={t('back')} />
      <Muted style={{ marginBottom: 16 }}>{t('onboardingSub')}</Muted>
      {isLoading ? <LoadingView /> : null}
      {error ? <ErrorBanner message={errorMessage(error)} onRetry={() => refetch()} retryLabel={t('retry')} /> : null}
      {data ? (
        <ProfileForm
          initial={data.profile}
          submitLabel={t('save')}
          onSaved={() => {
            qc.invalidateQueries({ queryKey: ['business-profile'] });
            markProfileSaved();
            router.back();
          }}
        />
      ) : null}
    </Screen>
  );
}
