import React, { useState } from 'react';
import { Image, Text, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, errorMessage } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { colors, radius } from '@/lib/theme';
import { BackButton, Badge, Button, Card, ChipRow, ErrorBanner, H2, LoadingView, Muted, Screen, SectionTitle } from '@/components/ui';
import type { AdProject, AdVariant } from '@/lib/types';

const STYLES = ['photo', 'graphic', 'minimal', 'lifestyle'] as const;

export default function AdDetailScreen() {
  const t = useT();
  const qc = useQueryClient();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [style, setStyle] = useState<(typeof STYLES)[number]>('photo');
  const [pendingVariant, setPendingVariant] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const query = useQuery({
    queryKey: ['ad-project', id],
    queryFn: () => api<{ project: AdProject; variants: AdVariant[] }>(`/ad-projects/${id}`),
    enabled: Boolean(id),
  });

  const image = useMutation({
    mutationFn: (variantId: string) =>
      api(`/ad-projects/${id}/variants/${variantId}/image`, { method: 'POST', body: { variantId, style } }),
    onMutate: (variantId) => {
      setError(null);
      setPendingVariant(variantId);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['ad-project', id] });
      qc.invalidateQueries({ queryKey: ['ad-projects'] });
    },
    onError: (e) => {
      setError(errorMessage(e));
      qc.invalidateQueries({ queryKey: ['ad-project', id] });
    },
    onSettled: () => setPendingVariant(null),
  });

  const project = query.data?.project;
  const variants = query.data?.variants ?? [];

  return (
    <Screen>
      <BackButton label={t('back')} />
      {query.isLoading ? <LoadingView /> : null}
      {query.error ? <ErrorBanner message={errorMessage(query.error)} onRetry={() => query.refetch()} retryLabel={t('retry')} /> : null}
      {project ? (
        <>
          <H2>{project.title}</H2>
          <Muted style={{ marginTop: 4, marginBottom: 14 }}>
            {project.platform} · {project.goal} · {project.tone}
          </Muted>
          {error ? <ErrorBanner message={error} /> : null}
          <SectionTitle>{t('imageStyle')}</SectionTitle>
          <View style={{ marginBottom: 8 }}>
            <ChipRow options={STYLES} value={style} onChange={setStyle} labels={{ photo: 'Photo', graphic: 'Graphic', minimal: 'Minimal', lifestyle: 'Lifestyle' }} />
          </View>
          <SectionTitle>{t('variants')}</SectionTitle>
          {variants.map((v, idx) => {
            const isPending = pendingVariant === v.id || v.imageStatus === 'pending';
            return (
              <Card key={v.id}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 6 }}>
                  <Badge label={`#${idx + 1}`} tone="accent" />
                  {v.imageStatus === 'ready' ? <Badge label="image ✓" tone="success" /> : v.imageStatus === 'failed' ? <Badge label={t('imageFailed')} tone="danger" /> : null}
                </View>
                <Text style={{ color: colors.text, fontSize: 17, fontWeight: '800', marginBottom: 6 }}>{v.headline}</Text>
                <Text style={{ color: colors.text, fontSize: 14, lineHeight: 21, marginBottom: 8 }}>{v.body}</Text>
                <Text style={{ color: colors.accent2, fontWeight: '700', marginBottom: 12 }}>{`${t('cta')}: ${v.cta}`}</Text>
                {v.imageUrl ? (
                  <Image source={{ uri: v.imageUrl }} style={{ width: '100%', height: 220, borderRadius: radius.md, backgroundColor: colors.surface, marginBottom: 10 }} resizeMode="cover" />
                ) : null}
                <Button
                  title={isPending ? t('imagePending') : v.imageUrl ? t('regenerateImage') : t('generateImage')}
                  variant="secondary"
                  onPress={() => image.mutate(v.id)}
                  loading={isPending}
                  disabled={image.isPending}
                />
              </Card>
            );
          })}
        </>
      ) : null}
    </Screen>
  );
}
