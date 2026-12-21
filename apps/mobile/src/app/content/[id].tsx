import React, { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, errorMessage } from '@/lib/api';
import { useT, statusLabel } from '@/lib/i18n';
import { colors } from '@/lib/theme';
import { BackButton, Badge, Button, Card, ErrorBanner, Input, LoadingView, Muted, Screen, SectionTitle } from '@/components/ui';
import type { ContentItem, ContentVersion } from '@/lib/types';

export default function ContentDetailScreen() {
  const t = useT();
  const qc = useQueryClient();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [instructions, setInstructions] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const query = useQuery({
    queryKey: ['content-item', id],
    queryFn: () => api<{ item: ContentItem; versions: ContentVersion[] }>(`/content-items/${id}`),
    enabled: Boolean(id),
  });

  useEffect(() => {
    if (query.data?.item) {
      setTitle(query.data.item.title);
      setBody(query.data.item.body);
    }
  }, [query.data?.item?.id]);

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ['content-item', id] });
    qc.invalidateQueries({ queryKey: ['content-items'] });
  };

  const save = useMutation({
    mutationFn: (status?: string) =>
      api(`/content-items/${id}`, { method: 'PATCH', body: { title: title.trim(), body: body.trim(), ...(status ? { status } : {}) } }),
    onSuccess: () => {
      setError(null);
      setNotice(t('save') + ' ✓');
      invalidate();
    },
    onError: (e) => setError(errorMessage(e)),
  });

  const regenerate = useMutation({
    mutationFn: () => api(`/content-items/${id}/regenerate`, { method: 'POST', body: { instructions: instructions.trim() } }),
    onSuccess: () => {
      setError(null);
      setNotice('✓');
      invalidate();
    },
    onError: (e) => setError(errorMessage(e)),
  });

  const item = query.data?.item;
  const dirty = item ? title !== item.title || body !== item.body : false;

  return (
    <Screen>
      <BackButton label={t('back')} />
      {error ? <ErrorBanner message={error} /> : null}
      {notice && !error ? <Muted style={{ color: colors.success, marginBottom: 10 }}>{notice}</Muted> : null}
      {query.isLoading ? <LoadingView /> : null}
      {query.error ? <ErrorBanner message={errorMessage(query.error)} onRetry={() => query.refetch()} retryLabel={t('retry')} /> : null}
      {item ? (
        <>
          <View style={{ flexDirection: 'row', gap: 8, marginBottom: 12 }}>
            <Badge label={`${item.type.replace('_', ' ')} · ${item.channel}`} tone="accent" />
            <Badge label={statusLabel(t, item.status)} tone={item.status === 'ready' ? 'success' : 'muted'} />
          </View>
          <Input label={t('title')} value={title} onChangeText={setTitle} />
          <Input label={t('body')} value={body} onChangeText={setBody} multiline style={{ minHeight: 180 }} />
          {item.hashtags?.length ? <Muted style={{ marginBottom: 12 }}>{item.hashtags.join(' ')}</Muted> : null}
          <View style={{ flexDirection: 'row', gap: 10, marginBottom: 18 }}>
            <Button title={t('save')} onPress={() => save.mutate(undefined)} loading={save.isPending && dirty} disabled={!dirty} style={{ flex: 1 }} />
            <Button
              title={item.status === 'ready' ? t('markDraft') : t('markReady')}
              variant="secondary"
              onPress={() => save.mutate(item.status === 'ready' ? 'draft' : 'ready')}
              style={{ flex: 1 }}
            />
          </View>

          <Card>
            <Text style={{ color: colors.text, fontWeight: '700', marginBottom: 8 }}>{t('regenerate')}</Text>
            <Input value={instructions} onChangeText={setInstructions} placeholder={t('rewriteInstructions')} multiline />
            <Button title={regenerate.isPending ? t('generating') : t('regenerate')} onPress={() => regenerate.mutate()} loading={regenerate.isPending} variant="secondary" />
          </Card>

          {query.data?.versions && query.data.versions.length > 1 ? (
            <>
              <SectionTitle>{t('versions')}</SectionTitle>
              {query.data.versions.map((v) => (
                <Card key={v.id}>
                  <Muted style={{ marginBottom: 6 }}>{new Date(v.createdAt).toLocaleString()}</Muted>
                  <Text style={{ color: colors.text, fontSize: 14, lineHeight: 20 }} numberOfLines={4}>
                    {v.body}
                  </Text>
                </Card>
              ))}
            </>
          ) : null}
        </>
      ) : null}
    </Screen>
  );
}
