import React, { useState } from 'react';
import { Text, View } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, errorMessage } from '@/lib/api';
import { useT, statusLabel } from '@/lib/i18n';
import { colors } from '@/lib/theme';
import { BackButton, Badge, Button, Card, ErrorBanner, H2, LoadingView, Muted, Screen, SectionTitle } from '@/components/ui';
import type { Plan, SubscriptionInfo } from '@/lib/types';

export default function SubscriptionScreen() {
  const t = useT();
  const qc = useQueryClient();
  const [busy, setBusy] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const info = useQuery({
    queryKey: ['billing'],
    queryFn: () => api<SubscriptionInfo>('/billing/me'),
  });
  const plans = useQuery({
    queryKey: ['plans'],
    queryFn: () => api<{ plans: Plan[]; trialDays: number }>('/plans'),
  });

  const activate = async (planCode: string) => {
    setActionError(null);
    setBusy(planCode);
    if (planCode === 'free') return;
    try {
      await api('/billing/dev-activate', { method: 'POST', body: { planCode, period: 'month' } });
      await qc.invalidateQueries({ queryKey: ['billing'] });
    } catch (e) {
      setActionError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  const startTrial = async () => {
    setActionError(null);
    setBusy('trial');
    try {
      await api('/billing/start-trial', { method: 'POST', body: {} });
      await qc.invalidateQueries({ queryKey: ['billing'] });
    } catch (e) {
      setActionError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  const ent = info.data?.entitlement;
  const tone = ent?.status === 'active' || ent?.status === 'trial' ? 'success' : ent?.status === 'grace' ? 'warning' : 'muted';

  return (
    <Screen>
      <BackButton label={t('back')} />
      <Muted style={{ marginBottom: 16 }}>{t('subscription')}</Muted>
      {info.isLoading ? <LoadingView /> : null}
      {info.error ? <ErrorBanner message={errorMessage(info.error)} onRetry={() => info.refetch()} retryLabel={t('retry')} /> : null}
      {actionError ? <ErrorBanner message={actionError} /> : null}

      {ent ? (
        <Card>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <View>
              <Text style={{ color: colors.muted, fontSize: 12, fontWeight: '700' }}>{t('plan')}</Text>
              <H2>{ent.planName}</H2>
            </View>
            <Badge label={statusLabel(t, ent.status)} tone={tone} />
          </View>
          {ent.expiresAt ? (
            <Muted style={{ marginTop: 10 }}>
              {ent.status === 'active' ? `${t('renews')}: ` : `${t('expires')}: `}
              {new Date(ent.expiresAt).toLocaleDateString()}
            </Muted>
          ) : null}
          {ent.trialAvailable ? (
            <Button title={t('startTrial')} onPress={startTrial} loading={busy === 'trial'} style={{ marginTop: 12 }} />
          ) : null}
        </Card>
      ) : null}

      {info.data ? (
        <>
          <SectionTitle>{t('usage')}</SectionTitle>
          <Card>
            {info.data.usage.items.map((it) => (
              <View key={it.key} style={{ marginBottom: 12 }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                  <Text style={{ color: colors.text, fontSize: 14 }}>{it.label}</Text>
                  <Text style={{ color: colors.muted, fontSize: 13 }}>
                    {it.used} / {it.limit}
                  </Text>
                </View>
                <View style={{ height: 6, borderRadius: 3, backgroundColor: colors.surface, marginTop: 6, overflow: 'hidden' }}>
                  <View
                    style={{
                      width: `${Math.min(100, it.limit > 0 ? (it.used / it.limit) * 100 : 0)}%`,
                      height: 6,
                      backgroundColor: it.used >= it.limit ? colors.danger : colors.accent2,
                    }}
                  />
                </View>
              </View>
            ))}
          </Card>
        </>
      ) : null}

      <SectionTitle>{t('plans')}</SectionTitle>
      {plans.data?.plans.map((p) => {
        const current = ent?.planCode === p.code;
        return (
          <Card key={p.code}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <H2>{p.name}</H2>
              <Text style={{ color: colors.accent2, fontWeight: '800', fontSize: 16 }}>
                {p.priceMonthUsd === 0 ? '0' : `$${p.priceMonthUsd}`}
                <Text style={{ color: colors.muted, fontSize: 12, fontWeight: '500' }}>{t('perMonth')}</Text>
              </Text>
            </View>
            <Muted style={{ marginTop: 6 }}>
              {p.limits.aiRequests} AI · {p.limits.imagesPerMonth} images · {p.limits.contentItems} content · {p.limits.customers} customers
            </Muted>
            {current ? (
              <Badge label={t('currentPlan')} tone="accent" />
            ) : p.code !== 'free' ? (
              <Button
                title={info.data?.billingMode === 'dev' ? t('activateDev') : `${t('upgradeTo')} ${p.name}`}
                variant="secondary"
                loading={busy === p.code}
                onPress={() => activate(p.code)}
                style={{ marginTop: 10 }}
              />
            ) : null}
          </Card>
        );
      })}
      {info.data?.billingMode === 'store' ? (
        <Muted style={{ marginTop: 4 }}>
          Purchases are handled by the App Store / Google Play through RevenueCat. The server verifies every purchase through its webhook.
        </Muted>
      ) : null}
    </Screen>
  );
}
