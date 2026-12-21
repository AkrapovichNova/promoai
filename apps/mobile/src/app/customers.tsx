import React, { useState } from 'react';
import { Text, View } from 'react-native';
import { router } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, errorMessage } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { colors } from '@/lib/theme';
import { BackButton, Button, Card, ErrorBanner, H2, Input, ListRow, LoadingView, Muted, Screen, SectionTitle } from '@/components/ui';
import type { Customer } from '@/lib/types';

type Segment = { segmentName: string; criteria: string; tags: string[]; messageDraft: string } | null;

export default function CustomersScreen() {
  const t = useT();
  const qc = useQueryClient();
  const [search, setSearch] = useState('');
  const [panel, setPanel] = useState<'none' | 'new' | 'segment'>('none');
  const [error, setError] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [contact, setContact] = useState('');
  const [channel, setChannel] = useState('');
  const [tags, setTags] = useState('');
  const [notes, setNotes] = useState('');

  const [segGoal, setSegGoal] = useState('');
  const [segChannel, setSegChannel] = useState('');
  const [segment, setSegment] = useState<Segment>(null);
  const [matching, setMatching] = useState<Array<{ id: string; name: string; contact: string }>>([]);

  const list = useQuery({
    queryKey: ['customers', search],
    queryFn: () => api<{ customers: Customer[] }>(`/customers${search.trim() ? `?search=${encodeURIComponent(search.trim())}` : ''}`),
  });

  const create = useMutation({
    mutationFn: () =>
      api('/customers', {
        method: 'POST',
        body: {
          name: name.trim(),
          contact: contact.trim(),
          channel: channel.trim(),
          tags: tags.split(',').map((s) => s.trim()).filter(Boolean),
          notes: notes.trim(),
        },
      }),
    onSuccess: () => {
      setError(null);
      setName('');
      setContact('');
      setChannel('');
      setTags('');
      setNotes('');
      setPanel('none');
      qc.invalidateQueries({ queryKey: ['customers'] });
    },
    onError: (e) => setError(errorMessage(e)),
  });

  const buildSegment = useMutation({
    mutationFn: () => api<{ segment: Segment; matching: Array<{ id: string; name: string; contact: string }> }>('/customers/segment', { method: 'POST', body: { goal: segGoal.trim(), channel: segChannel.trim() } }),
    onSuccess: (res) => {
      setError(null);
      setSegment(res.segment);
      setMatching(res.matching);
    },
    onError: (e) => setError(errorMessage(e)),
  });

  const remove = useMutation({
    mutationFn: (id: string) => api(`/customers/${id}`, { method: 'DELETE' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['customers'] }),
    onError: (e) => setError(errorMessage(e)),
  });

  return (
    <Screen>
      <BackButton label={t('back')} />
      <H2>{t('customersTitle')}</H2>
      <Muted style={{ marginTop: 4, marginBottom: 14 }}>{t('customersSub')}</Muted>
      {error ? <ErrorBanner message={error} /> : null}

      <View style={{ flexDirection: 'row', gap: 8, marginBottom: 12 }}>
        <Button title={t('addCustomer')} variant={panel === 'new' ? 'primary' : 'secondary'} onPress={() => setPanel(panel === 'new' ? 'none' : 'new')} style={{ flex: 1 }} />
        <Button title={t('segmentTitle')} variant={panel === 'segment' ? 'primary' : 'secondary'} onPress={() => setPanel(panel === 'segment' ? 'none' : 'segment')} style={{ flex: 1 }} />
      </View>

      {panel === 'new' ? (
        <Card>
          <Input label={t('customerName')} value={name} onChangeText={setName} placeholder="Ivan" />
          <Input label={t('contact')} value={contact} onChangeText={setContact} placeholder="@ivan / +49…" autoCapitalize="none" />
          <Input label={t('channel')} value={channel} onChangeText={setChannel} placeholder="telegram / instagram / phone" autoCapitalize="none" />
          <Input label={t('tags')} value={tags} onChangeText={setTags} placeholder="vip, active, coffee-lover" autoCapitalize="none" />
          <Input label={t('notes')} value={notes} onChangeText={setNotes} multiline />
          <Button
            title={t('save')}
            loading={create.isPending}
            onPress={() => {
              setError(null);
              if (!name.trim()) return setError('Enter the customer name');
              create.mutate();
            }}
          />
        </Card>
      ) : null}

      {panel === 'segment' ? (
        <Card>
          <Input label={t('segmentGoal')} value={segGoal} onChangeText={setSegGoal} placeholder="Bring back regulars, announce a sale…" />
          <Input label={t('segmentChannel')} value={segChannel} onChangeText={setSegChannel} placeholder="telegram" autoCapitalize="none" />
          <Button
            title={buildSegment.isPending ? t('generating') : t('buildSegment')}
            loading={buildSegment.isPending}
            onPress={() => {
              setError(null);
              if (!segGoal.trim()) return setError('Describe the goal');
              buildSegment.mutate();
            }}
          />
          {segment ? (
            <View style={{ marginTop: 14, borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 12 }}>
              <Text style={{ color: colors.accent2, fontWeight: '700' }}>{segment.segmentName}</Text>
              <Muted style={{ marginTop: 4 }}>{segment.criteria}</Muted>
              <SectionTitle>{t('messageDraft')}</SectionTitle>
              <Text style={{ color: colors.text, lineHeight: 22 }}>{segment.messageDraft}</Text>
              <SectionTitle>{`${t('matching')} (${matching.length})`}</SectionTitle>
              {matching.length ? (
                matching.map((m) => (
                  <Muted key={m.id}>
                    • {m.name} {m.contact ? `· ${m.contact}` : ''}
                  </Muted>
                ))
              ) : (
                <Muted>—</Muted>
              )}
            </View>
          ) : null}
        </Card>
      ) : null}

      <Input value={search} onChangeText={setSearch} placeholder="Search customers…" autoCapitalize="none" />

      {list.isLoading ? <LoadingView /> : null}
      {list.error ? <ErrorBanner message={errorMessage(list.error)} onRetry={() => list.refetch()} retryLabel={t('retry')} /> : null}
      {list.data && list.data.customers.length === 0 ? (
        <Muted style={{ textAlign: 'center', marginTop: 20 }}>{search ? t('empty') : `${t('noCustomers')}. ${t('noCustomersSub')}`}</Muted>
      ) : null}
      {list.data?.customers.map((c) => (
        <ListRow
          key={c.id}
          title={c.name}
          subtitle={[c.contact, c.channel, c.tags?.length ? c.tags.join(', ') : ''].filter(Boolean).join(' · ') || '—'}
          onPress={() => router.push(`/customer/${c.id}`)}
          onDelete={() => remove.mutate(c.id)}
          deleteLabel={t('delete')}
        />
      ))}
    </Screen>
  );
}
