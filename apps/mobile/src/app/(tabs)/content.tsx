import React, { useState } from 'react';
import { Text, View } from 'react-native';
import { router } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, errorMessage } from '@/lib/api';
import { useT, statusLabel } from '@/lib/i18n';
import { Badge, Button, EmptyState, ErrorBanner, H1, ListRow, LoadingView, Muted, Screen } from '@/components/ui';
import type { ContentItem } from '@/lib/types';

export default function ContentScreen() {
  const t = useT();
  const qc = useQueryClient();
  const [error, setError] = useState<string | null>(null);

  const list = useQuery({
    queryKey: ['content-items'],
    queryFn: () => api<{ items: ContentItem[] }>('/content-items'),
  });

  const remove = useMutation({
    mutationFn: (id: string) => api(`/content-items/${id}`, { method: 'DELETE' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['content-items'] }),
    onError: (e) => setError(errorMessage(e)),
  });

  const tone = (s: string) => (s === 'ready' ? 'success' : s === 'archived' ? 'muted' : 'accent');

  return (
    <Screen>
      <H1>{t('contentTitle')}</H1>
      <Muted style={{ marginTop: 6, marginBottom: 16 }}>{t('contentSub')}</Muted>
      {error ? <ErrorBanner message={error} /> : null}
      <Button title={`+ ${t('newContent')}`} onPress={() => router.push('/content-new')} style={{ marginBottom: 18 }} />

      {list.isLoading ? <LoadingView /> : null}
      {list.error ? <ErrorBanner message={errorMessage(list.error)} onRetry={() => list.refetch()} retryLabel={t('retry')} /> : null}
      {list.data && list.data.items.length === 0 ? <EmptyState title={t('contentEmpty')} subtitle={t('contentEmptySub')} actionLabel={t('newContent')} onAction={() => router.push('/content-new')} /> : null}
      {list.data?.items.map((item) => (
        <ListRow
          key={item.id}
          title={item.title}
          subtitle={`${item.type.replace('_', ' ')} · ${item.channel}`}
          right={<Badge label={statusLabel(t, item.status)} tone={tone(item.status)} />}
          onPress={() => router.push(`/content/${item.id}`)}
          onDelete={() => remove.mutate(item.id)}
          deleteLabel={t('delete')}
        />
      ))}
      <View style={{ height: 8 }} />
    </Screen>
  );
}
