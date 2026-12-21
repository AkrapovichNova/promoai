import React, { useMemo, useState } from 'react';
import { Text, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, errorMessage } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { colors, metricChannels, radius } from '@/lib/theme';
import { BackButton, Button, Card, ChipRow, ErrorBanner, H2, Input, LoadingView, Muted, Screen, SectionTitle } from '@/components/ui';
import type { AnalyticsSummary, Insight, Metric } from '@/lib/types';

function iso(d: Date) {
  return d.toISOString().slice(0, 10);
}

export default function AnalyticsScreen() {
  const t = useT();
  const qc = useQueryClient();
  const now = new Date();
  const monthStart = iso(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)));
  const [from, setFrom] = useState(monthStart);
  const [to, setTo] = useState(iso(now));
  const [panel, setPanel] = useState<'none' | 'metric' | 'csv' | 'insight'>('none');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // manual metric form
  const [channel, setChannel] = useState<(typeof metricChannels)[number]>('instagram');
  const [date, setDate] = useState(iso(now));
  const [impressions, setImpressions] = useState('');
  const [clicks, setClicks] = useState('');
  const [spend, setSpend] = useState('');
  const [conversions, setConversions] = useState('');
  const [revenue, setRevenue] = useState('');
  const [csv, setCsv] = useState('');
  const [focus, setFocus] = useState('');

  const validPeriod = /^\d{4}-\d{2}-\d{2}$/.test(from) && /^\d{4}-\d{2}-\d{2}$/.test(to);

  const summary = useQuery({
    queryKey: ['analytics-summary', from, to],
    queryFn: () => api<AnalyticsSummary>(`/analytics/summary?from=${from}&to=${to}`),
    enabled: validPeriod,
  });
  const metrics = useQuery({
    queryKey: ['metrics', from, to],
    queryFn: () => api<{ metrics: Metric[] }>(`/metrics?from=${from}&to=${to}`),
    enabled: validPeriod,
  });
  const insights = useQuery({
    queryKey: ['insights'],
    queryFn: () => api<{ insights: Insight[] }>('/analytics/insights'),
  });

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ['analytics-summary'] });
    qc.invalidateQueries({ queryKey: ['metrics'] });
  };

  const addMetric = useMutation({
    mutationFn: () =>
      api('/metrics', {
        method: 'POST',
        body: {
          channel,
          date,
          impressions: Number(impressions) || 0,
          clicks: Number(clicks) || 0,
          spend: Number(spend) || 0,
          conversions: Number(conversions) || 0,
          revenue: Number(revenue) || 0,
        },
      }),
    onSuccess: () => {
      setError(null);
      setImpressions('');
      setClicks('');
      setSpend('');
      setConversions('');
      setRevenue('');
      setPanel('none');
      invalidate();
    },
    onError: (e) => setError(errorMessage(e)),
  });

  const importCsv = useMutation({
    mutationFn: () => api<{ imported: number; errors: string[] }>('/metrics/import', { method: 'POST', body: { csv } }),
    onSuccess: (res) => {
      setError(null);
      setNotice(`${t('importedRows')}: ${res.imported}${res.errors.length ? ` · ⚠ ${res.errors.length}` : ''}`);
      setCsv('');
      setPanel('none');
      invalidate();
    },
    onError: (e) => setError(errorMessage(e)),
  });

  const getInsight = useMutation({
    mutationFn: () => api<{ insight: Insight }>('/analytics/insights', { method: 'POST', body: { from, to, focus: focus.trim() } }),
    onSuccess: () => {
      setError(null);
      setFocus('');
      setPanel('none');
      qc.invalidateQueries({ queryKey: ['insights'] });
    },
    onError: (e) => setError(errorMessage(e)),
  });

  const removeMetric = useMutation({
    mutationFn: (id: string) => api(`/metrics/${id}`, { method: 'DELETE' }),
    onSuccess: invalidate,
    onError: (e) => setError(errorMessage(e)),
  });

  const totals = summary.data?.totals;
  const kpis = useMemo(
    () =>
      totals
        ? [
            { label: t('impressions'), value: totals.impressions.toLocaleString() },
            { label: t('clicks'), value: totals.clicks.toLocaleString() },
            { label: t('spend'), value: `$${totals.spend.toFixed(2)}` },
            { label: t('revenue'), value: `$${totals.revenue.toFixed(2)}` },
            { label: t('ctr'), value: totals.ctr === null ? '—' : `${totals.ctr}%` },
            { label: t('roas'), value: totals.roas === null ? '—' : `${totals.roas}x` },
          ]
        : [],
    [totals, t],
  );

  return (
    <Screen>
      <BackButton label={t('back')} />
      <H2>{t('analyticsTitle')}</H2>
      <Muted style={{ marginTop: 4, marginBottom: 14 }}>{t('analyticsSub')}</Muted>
      {error ? <ErrorBanner message={error} /> : null}
      {notice ? <Muted style={{ color: colors.success, marginBottom: 10 }}>{notice}</Muted> : null}

      <View style={{ flexDirection: 'row', gap: 10 }}>
        <View style={{ flex: 1 }}>
          <Input label={t('periodFrom')} value={from} onChangeText={setFrom} autoCapitalize="none" />
        </View>
        <View style={{ flex: 1 }}>
          <Input label={t('periodTo')} value={to} onChangeText={setTo} autoCapitalize="none" />
        </View>
      </View>
      {!validPeriod ? <ErrorBanner message="Use the date format YYYY-MM-DD" /> : null}

      {summary.isLoading ? <LoadingView /> : null}
      {summary.error ? <ErrorBanner message={errorMessage(summary.error)} onRetry={() => summary.refetch()} retryLabel={t('retry')} /> : null}

      {totals ? (
        <>
          <SectionTitle>{t('summary')}</SectionTitle>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginBottom: 8 }}>
            {kpis.map((k) => (
              <View key={k.label} style={{ width: '47.5%', backgroundColor: colors.card, borderColor: colors.border, borderWidth: 1, borderRadius: radius.md, padding: 14 }}>
                <Text style={{ color: colors.muted, fontSize: 12, fontWeight: '600' }}>{k.label}</Text>
                <Text style={{ color: colors.text, fontSize: 20, fontWeight: '800', marginTop: 4 }}>{k.value}</Text>
              </View>
            ))}
          </View>
          {summary.data?.byChannel.map((c) => (
            <Card key={c.channel}>
              <Text style={{ color: colors.text, fontWeight: '700', marginBottom: 4, textTransform: 'capitalize' }}>{c.channel}</Text>
              <Muted>
                {c.impressions.toLocaleString()} {t('impressions').toLowerCase()} · {c.clicks.toLocaleString()} {t('clicks').toLowerCase()} · ${c.spend.toFixed(2)} · ROAS {c.roas === null ? '—' : `${c.roas}x`}
              </Muted>
            </Card>
          ))}
        </>
      ) : null}

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginVertical: 8 }}>
        <Button title={t('addMetric')} variant={panel === 'metric' ? 'primary' : 'secondary'} onPress={() => setPanel(panel === 'metric' ? 'none' : 'metric')} />
        <Button title={t('importCsv')} variant={panel === 'csv' ? 'primary' : 'secondary'} onPress={() => setPanel(panel === 'csv' ? 'none' : 'csv')} />
        <Button title={getInsight.isPending ? t('generating') : t('getInsights')} onPress={() => { setPanel('insight'); setError(null); }} loading={getInsight.isPending} />
      </View>

      {panel === 'metric' ? (
        <Card>
          <Text style={{ color: colors.muted, fontSize: 13, fontWeight: '600', marginBottom: 6 }}>{t('channel')}</Text>
          <ChipRow options={metricChannels} value={channel} onChange={setChannel} />
          <View style={{ height: 10 }} />
          <Input label="Date (YYYY-MM-DD)" value={date} onChangeText={setDate} autoCapitalize="none" />
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <View style={{ flex: 1 }}>
              <Input label={t('impressions')} value={impressions} onChangeText={setImpressions} keyboardType="number-pad" />
            </View>
            <View style={{ flex: 1 }}>
              <Input label={t('clicks')} value={clicks} onChangeText={setClicks} keyboardType="number-pad" />
            </View>
          </View>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <View style={{ flex: 1 }}>
              <Input label={t('spend')} value={spend} onChangeText={setSpend} keyboardType="decimal-pad" />
            </View>
            <View style={{ flex: 1 }}>
              <Input label={t('revenue')} value={revenue} onChangeText={setRevenue} keyboardType="decimal-pad" />
            </View>
          </View>
          <Input label={t('conversions')} value={conversions} onChangeText={setConversions} keyboardType="number-pad" />
          <Button title={t('save')} onPress={() => addMetric.mutate()} loading={addMetric.isPending} />
        </Card>
      ) : null}

      {panel === 'csv' ? (
        <Card>
          <Input label={t('csvPlaceholder')} value={csv} onChangeText={setCsv} multiline style={{ minHeight: 120 }} autoCapitalize="none" />
          <Button title={t('import')} onPress={() => importCsv.mutate()} loading={importCsv.isPending} />
        </Card>
      ) : null}

      {panel === 'insight' ? (
        <Card>
          <Input label={t('instructions')} value={focus} onChangeText={setFocus} placeholder="Focus on Instagram, compare channels…" />
          <Button title={getInsight.isPending ? t('generating') : t('getInsights')} onPress={() => getInsight.mutate()} loading={getInsight.isPending} />
        </Card>
      ) : null}

      {insights.data?.insights.length ? (
        <>
          <SectionTitle>{t('insights')}</SectionTitle>
          {insights.data.insights.slice(0, 3).map((ins) => (
            <Card key={ins.id}>
              <Muted style={{ marginBottom: 8 }}>
                {ins.fromDate} — {ins.toDate}
              </Muted>
              <Text style={{ color: colors.text, fontSize: 15, lineHeight: 22 }}>{ins.summary}</Text>
              {ins.strengths.length ? (
                <View style={{ marginTop: 10 }}>
                  <Text style={{ color: colors.success, fontWeight: '700', marginBottom: 4 }}>{t('strengths')}</Text>
                  {ins.strengths.map((s, i) => (
                    <Text key={i} style={{ color: colors.text, lineHeight: 20 }}>• {s}</Text>
                  ))}
                </View>
              ) : null}
              {ins.problems.length ? (
                <View style={{ marginTop: 10 }}>
                  <Text style={{ color: colors.warning, fontWeight: '700', marginBottom: 4 }}>{t('problems')}</Text>
                  {ins.problems.map((s, i) => (
                    <Text key={i} style={{ color: colors.text, lineHeight: 20 }}>• {s}</Text>
                  ))}
                </View>
              ) : null}
              {ins.recommendations.length ? (
                <View style={{ marginTop: 10 }}>
                  <Text style={{ color: colors.accent2, fontWeight: '700', marginBottom: 4 }}>{t('recommendations')}</Text>
                  {ins.recommendations.map((s, i) => (
                    <Text key={i} style={{ color: colors.text, lineHeight: 20 }}>• {s}</Text>
                  ))}
                </View>
              ) : null}
            </Card>
          ))}
        </>
      ) : null}

      {metrics.data?.metrics.length ? (
        <>
          <SectionTitle>{t('tabMore')} · {metrics.data.metrics.length}</SectionTitle>
          {metrics.data.metrics.slice(0, 20).map((m) => (
            <Card key={m.id} style={{ paddingVertical: 12 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <View style={{ flex: 1 }}>
                  <Text style={{ color: colors.text, fontWeight: '600', textTransform: 'capitalize' }}>
                    {m.channel} · {m.date}
                  </Text>
                  <Muted style={{ fontSize: 12, marginTop: 2 }}>
                    {m.impressions} imp · {m.clicks} clk · ${m.spend.toFixed(2)} · {m.conversions} conv · ${m.revenue.toFixed(2)}
                  </Muted>
                </View>
                <Text onPress={() => removeMetric.mutate(m.id)} style={{ color: colors.danger, fontSize: 12, marginLeft: 10 }}>
                  {t('delete')}
                </Text>
              </View>
            </Card>
          ))}
        </>
      ) : !summary.isLoading && metrics.data && metrics.data.metrics.length === 0 ? (
        <Muted style={{ marginTop: 10, textAlign: 'center' }}>{t('noMetrics')}</Muted>
      ) : null}
    </Screen>
  );
}
