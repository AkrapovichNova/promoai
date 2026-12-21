import React, { useState } from 'react';
import { Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, errorMessage } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { colors } from '@/lib/theme';
import { BackButton, Badge, Button, Card, ChipRow, ErrorBanner, H2, Input, LoadingView, Muted, Screen, SectionTitle } from '@/components/ui';
import type { Customer, CustomerEvent } from '@/lib/types';

const EVENT_TYPES = ['note', 'call', 'message', 'meeting', 'purchase', 'other'] as const;

export default function CustomerDetailScreen() {
  const t = useT();
  const qc = useQueryClient();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [eventType, setEventType] = useState<(typeof EVENT_TYPES)[number]>('note');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);

  const query = useQuery({
    queryKey: ['customer', id],
    queryFn: () => api<{ customer: Customer; events: CustomerEvent[] }>(`/customers/${id}`),
    enabled: Boolean(id),
  });

  const addEvent = useMutation({
    mutationFn: () => api(`/customers/${id}/events`, { method: 'POST', body: { type: eventType, note: note.trim() } }),
    onSuccess: () => {
      setError(null);
      setNote('');
      qc.invalidateQueries({ queryKey: ['customer', id] });
    },
    onError: (e) => setError(errorMessage(e)),
  });

  const remove = useMutation({
    mutationFn: () => api(`/customers/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['customers'] });
      router.back();
    },
    onError: (e) => setError(errorMessage(e)),
  });

  const c = query.data?.customer;

  return (
    <Screen>
      <BackButton label={t('back')} />
      {error ? <ErrorBanner message={error} /> : null}
      {query.isLoading ? <LoadingView /> : null}
      {query.error ? <ErrorBanner message={errorMessage(query.error)} onRetry={() => query.refetch()} retryLabel={t('retry')} /> : null}
      {c ? (
        <>
          <H2>{c.name}</H2>
          <Muted style={{ marginTop: 4, marginBottom: 10 }}>{[c.contact, c.channel].filter(Boolean).join(' · ') || '—'}</Muted>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 12 }}>
            {(c.tags ?? []).map((tag) => (
              <Badge key={tag} label={tag} tone="accent" />
            ))}
          </View>
          {c.notes ? (
            <Card>
              <Muted>{c.notes}</Muted>
            </Card>
          ) : null}

          <Card>
            <Text style={{ color: colors.text, fontWeight: '700', marginBottom: 8 }}>{t('addEvent')}</Text>
            <ChipRow options={EVENT_TYPES} value={eventType} onChange={setEventType} labels={{ other: 'Other' }} />
            <View style={{ height: 10 }} />
            <Input label={t('eventNote')} value={note} onChangeText={setNote} multiline placeholder="Called about the weekend order…" />
            <Button
              title={t('save')}
              loading={addEvent.isPending}
              onPress={() => {
                setError(null);
                if (!note.trim()) return setError('Write a note');
                addEvent.mutate();
              }}
            />
          </Card>

          <Button title={t('delete')} variant="danger" onPress={() => remove.mutate()} loading={remove.isPending} />

          <SectionTitle>{t('timeline')}</SectionTitle>
          {query.data?.events.length === 0 ? <Muted>{t('noEvents')}</Muted> : null}
          {query.data?.events.map((e) => (
            <Card key={e.id} style={{ paddingVertical: 12 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 4 }}>
                <Badge label={e.type} tone="accent" />
                <Muted style={{ fontSize: 12 }}>{new Date(e.createdAt).toLocaleString()}</Muted>
              </View>
              <Text style={{ color: colors.text, lineHeight: 21 }}>{e.note}</Text>
            </Card>
          ))}
        </>
      ) : null}
    </Screen>
  );
}
