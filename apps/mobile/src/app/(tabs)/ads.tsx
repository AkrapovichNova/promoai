import React, { useState } from 'react';
import { router } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, errorMessage } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { colors } from '@/lib/theme';
import { Badge, Button, EmptyState, ErrorBanner, H1, ListRow, LoadingView, Muted, Screen } from '@/components/ui';
import type { AdProject } from '@/lib/types';

export default function AdsScreen() {
  const t = useT();
  const qc = useQueryClient();
  const [error, setError] = useState<string | null>(null);

  const list = useQuery({
    queryKey: ['ad-projects'],
    queryFn: () => api<{ projects: AdProject[] }>('/ad-projects'),
  });

  const remove = useMutation({
    mutationFn: (id: string) => api(`/ad-projects/${id}`, { method: 'DELETE' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['ad-projects'] }),
    onError: (e) => setError(errorMessage(e)),
  });

  return (
    <Screen>
      <H1>{t('adsTitle')}</H1>
      <Muted style={{ marginTop: 6, marginBottom: 16 }}>{t('adsSub')}</Muted>
      {error ? <ErrorBanner message={error} /> : null}
      <Button title={`+ ${t('newAd')}`} onPress={() => router.push('/ad-new')} style={{ marginBottom: 18 }} />

      {list.isLoading ? <LoadingView /> : null}
      {list.error ? <ErrorBanner message={errorMessage(list.error)} onRetry={() => list.refetch()} retryLabel={t('retry')} /> : null}
      {list.data && list.data.projects.length === 0 ? (
        <EmptyState title={t('adsEmpty')} subtitle={t('adsEmptySub')} actionLabel={t('newAd')} onAction={() => router.push('/ad-new')} />
      ) : null}
      {list.data?.projects.map((p) => (
        <ListRow
          key={p.id}
          title={p.title}
          subtitle={`${p.platform} · ${p.goal} · ${p.variants.length} ${t('variants').toLowerCase()}`}
          right={<Badge label={p.variants.some((v) => v.imageStatus === 'ready') ? '🖼' : '✎'} tone="accent" />}
          onPress={() => router.push(`/ad/${p.id}`)}
          onDelete={() => remove.mutate(p.id)}
          deleteLabel={t('delete')}
        />
      ))}
    </Screen>
  );
}
