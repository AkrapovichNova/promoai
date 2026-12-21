import React, { useState } from 'react';
import { View } from 'react-native';
import { router } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, errorMessage } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { Button, EmptyState, ErrorBanner, H1, ListRow, LoadingView, Muted, Screen } from '@/components/ui';
import type { Conversation } from '@/lib/types';

export default function AssistantScreen() {
  const t = useT();
  const qc = useQueryClient();
  const [error, setError] = useState<string | null>(null);

  const list = useQuery({
    queryKey: ['conversations'],
    queryFn: () => api<{ conversations: Conversation[] }>('/conversations'),
  });

  const create = useMutation({
    mutationFn: () => api<{ conversation: Conversation }>('/conversations', { method: 'POST', body: {} }),
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ['conversations'] });
      router.push(`/chat/${res.conversation.id}`);
    },
    onError: (e) => setError(errorMessage(e)),
  });

  const remove = useMutation({
    mutationFn: (id: string) => api(`/conversations/${id}`, { method: 'DELETE' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['conversations'] }),
    onError: (e) => setError(errorMessage(e)),
  });

  return (
    <Screen>
      <H1>{t('assistantTitle')}</H1>
      <Muted style={{ marginTop: 6, marginBottom: 16 }}>{t('assistantSub')}</Muted>
      {error ? <ErrorBanner message={error} /> : null}
      <Button title={`+ ${t('newChat')}`} onPress={() => { setError(null); create.mutate(); }} loading={create.isPending} style={{ marginBottom: 18 }} />

      {list.isLoading ? <LoadingView /> : null}
      {list.error ? <ErrorBanner message={errorMessage(list.error)} onRetry={() => list.refetch()} retryLabel={t('retry')} /> : null}
      {list.data && list.data.conversations.length === 0 ? (
        <EmptyState title={t('noConversations')} subtitle={t('noConversationsSub')} />
      ) : null}
      {list.data?.conversations.map((c) => (
        <ListRow
          key={c.id}
          title={c.title}
          subtitle={new Date(c.updatedAt).toLocaleString()}
          onPress={() => router.push(`/chat/${c.id}`)}
          onDelete={() => remove.mutate(c.id)}
          deleteLabel={t('delete')}
        />
      ))}
    </Screen>
  );
}
