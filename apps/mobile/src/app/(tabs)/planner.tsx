import React, { useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, errorMessage } from '@/lib/api';
import { useT, statusLabel } from '@/lib/i18n';
import { colors, plannerChannels, radius } from '@/lib/theme';
import { Badge, Button, Card, Chip, EmptyState, ErrorBanner, H1, Input, LoadingView, Muted, Screen, SectionTitle } from '@/components/ui';
import type { Publication } from '@/lib/types';

function iso(d: Date) {
  return d.toISOString().slice(0, 10);
}

export default function PlannerScreen() {
  const t = useT();
  const qc = useQueryClient();
  const today = iso(new Date());
  const inTwoWeeks = iso(new Date(Date.now() + 13 * 86400000));
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(inTwoWeeks);
  const [channels, setChannels] = useState<string[]>(['instagram']);
  const [goal, setGoal] = useState('');
  const [postsPerWeek, setPostsPerWeek] = useState('3');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(true);

  const list = useQuery({
    queryKey: ['publications'],
    queryFn: () => api<{ publications: Publication[] }>('/publications'),
  });

  const generate = useMutation({
    mutationFn: () =>
      api('/planner/generate', {
        method: 'POST',
        body: { from, to, channels, goal: goal.trim(), postsPerWeek: Number(postsPerWeek) || 3, notes: notes.trim() },
      }),
    onSuccess: () => {
      setError(null);
      qc.invalidateQueries({ queryKey: ['publications'] });
      setFormOpen(false);
    },
    onError: (e) => setError(errorMessage(e)),
  });

  const update = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) => api(`/publications/${id}`, { method: 'PATCH', body: { status } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['publications'] }),
    onError: (e) => setError(errorMessage(e)),
  });

  const remove = useMutation({
    mutationFn: (id: string) => api(`/publications/${id}`, { method: 'DELETE' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['publications'] }),
    onError: (e) => setError(errorMessage(e)),
  });

  const grouped = useMemo(() => {
    const map = new Map<string, Publication[]>();
    for (const p of list.data?.publications ?? []) {
      const key = p.plannedAt.slice(0, 10);
      const arr = map.get(key) ?? [];
      arr.push(p);
      map.set(key, arr);
    }
    return [...map.entries()];
  }, [list.data]);

  const toggleChannel = (c: string) =>
    setChannels((prev) => (prev.includes(c) ? prev.filter((x) => x !== c) : [...prev, c]));

  const submit = () => {
    setError(null);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) return setError('Use the date format YYYY-MM-DD');
    if (channels.length === 0) return setError('Pick at least one channel');
    if (!goal.trim()) return setError('Describe the goal');
    generate.mutate();
  };

  return (
    <Screen>
      <H1>{t('plannerTitle')}</H1>
      <Muted style={{ marginTop: 6, marginBottom: 14 }}>{t('plannerSub')}</Muted>
      {error ? <ErrorBanner message={error} /> : null}

      <Button title={formOpen ? t('cancel') : `+ ${t('buildPlan')}`} variant="secondary" onPress={() => setFormOpen((v) => !v)} style={{ marginBottom: 14 }} />

      {formOpen ? (
        <Card>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <View style={{ flex: 1 }}>
              <Input label={t('planFrom')} value={from} onChangeText={setFrom} placeholder="2026-01-05" autoCapitalize="none" />
            </View>
            <View style={{ flex: 1 }}>
              <Input label={t('planTo')} value={to} onChangeText={setTo} placeholder="2026-01-18" autoCapitalize="none" />
            </View>
          </View>
          <Text style={{ color: colors.muted, fontSize: 13, fontWeight: '600', marginBottom: 6 }}>{t('planChannels')}</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
            {plannerChannels.map((c) => (
              <Chip key={c} label={c} selected={channels.includes(c)} onPress={() => toggleChannel(c)} />
            ))}
          </View>
          <Input label={t('planGoal')} value={goal} onChangeText={setGoal} placeholder="More bookings, launch a new menu…" />
          <Input label={t('postsPerWeek')} value={postsPerWeek} onChangeText={setPostsPerWeek} keyboardType="number-pad" />
          <Input label={t('planNotes')} value={notes} onChangeText={setNotes} multiline placeholder="Promote the weekend brunch, mention the loyalty card…" />
          <Button title={generate.isPending ? t('buildingPlan') : t('buildPlan')} onPress={submit} loading={generate.isPending} />
        </Card>
      ) : null}

      <SectionTitle>{t('tabPlanner')}</SectionTitle>
      {list.isLoading ? <LoadingView /> : null}
      {list.error ? <ErrorBanner message={errorMessage(list.error)} onRetry={() => list.refetch()} retryLabel={t('retry')} /> : null}
      {list.data && list.data.publications.length === 0 ? (
        <EmptyState title={t('noPublications')} subtitle={t('noPublicationsSub')} actionLabel={t('buildPlan')} onAction={() => setFormOpen(true)} />
      ) : null}

      {grouped.map(([date, pubs]) => (
        <View key={date} style={{ marginBottom: 6 }}>
          <Text style={{ color: colors.accent2, fontWeight: '800', fontSize: 14, marginBottom: 8, marginTop: 6 }}>
            {new Date(`${date}T12:00:00Z`).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })}
          </Text>
          {pubs.map((p) => (
            <View
              key={p.id}
              style={{
                backgroundColor: colors.card,
                borderColor: colors.border,
                borderWidth: 1,
                borderRadius: radius.md,
                padding: 14,
                marginBottom: 8,
                opacity: p.status === 'skipped' ? 0.6 : 1,
              }}
            >
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                <Text style={{ color: colors.accent2, fontSize: 12, fontWeight: '700', textTransform: 'uppercase' }}>{p.channel}</Text>
                <Badge label={statusLabel(t, p.status)} tone={p.status === 'published' ? 'success' : p.status === 'planned' ? 'accent' : 'muted'} />
              </View>
              <Text style={{ color: colors.text, fontSize: 15, fontWeight: '600', lineHeight: 21 }}>{p.topic}</Text>
              {p.format ? <Muted style={{ marginTop: 2, fontSize: 12 }}>{p.format}</Muted> : null}
              <View style={{ flexDirection: 'row', gap: 8, marginTop: 10, alignItems: 'center', flexWrap: 'wrap' }}>
                {p.status !== 'published' ? (
                  <Pressable onPress={() => update.mutate({ id: p.id, status: 'published' })} style={{ backgroundColor: 'rgba(52,211,153,0.15)', paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8 }}>
                    <Text style={{ color: colors.success, fontSize: 12, fontWeight: '700' }}>{t('markPublished')}</Text>
                  </Pressable>
                ) : null}
                {p.status !== 'skipped' ? (
                  <Pressable onPress={() => update.mutate({ id: p.id, status: 'skipped' })} style={{ backgroundColor: colors.surface, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8 }}>
                    <Text style={{ color: colors.muted, fontSize: 12, fontWeight: '700' }}>{t('markSkipped')}</Text>
                  </Pressable>
                ) : (
                  <Pressable onPress={() => update.mutate({ id: p.id, status: 'planned' })} style={{ backgroundColor: colors.surface, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8 }}>
                    <Text style={{ color: colors.muted, fontSize: 12, fontWeight: '700' }}>{t('restorePlanned')}</Text>
                  </Pressable>
                )}
                <Pressable onPress={() => remove.mutate(p.id)} style={{ marginLeft: 'auto' }}>
                  <Text style={{ color: colors.danger, fontSize: 12 }}>{t('delete')}</Text>
                </Pressable>
              </View>
            </View>
          ))}
        </View>
      ))}
    </Screen>
  );
}
