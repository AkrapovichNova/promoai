import React, { useState } from 'react';
import { Text, View } from 'react-native';
import { router } from 'expo-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api, errorMessage } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { adPlatforms, colors, goals } from '@/lib/theme';
import { BackButton, Button, ChipRow, ErrorBanner, Input, Screen } from '@/components/ui';
import type { AdProject, AdVariant } from '@/lib/types';

export default function AdNewScreen() {
  const t = useT();
  const qc = useQueryClient();
  const [title, setTitle] = useState('');
  const [platform, setPlatform] = useState<(typeof adPlatforms)[number]>('instagram');
  const [goal, setGoal] = useState<(typeof goals)[number]>('sales');
  const [product, setProduct] = useState('');
  const [audience, setAudience] = useState('');
  const [offer, setOffer] = useState('');
  const [error, setError] = useState<string | null>(null);

  const create = useMutation({
    mutationFn: () =>
      api<{ project: AdProject; variants: AdVariant[] }>('/ad-projects', {
        method: 'POST',
        body: { title: title.trim(), platform, goal, product: product.trim(), audience: audience.trim(), offer: offer.trim() },
      }),
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ['ad-projects'] });
      router.replace(`/ad/${res.project.id}`);
    },
    onError: (e) => setError(errorMessage(e)),
  });

  const submit = () => {
    setError(null);
    if (!title.trim()) return setError('Enter a campaign title');
    if (!product.trim()) return setError('Describe the product or service');
    if (!audience.trim()) return setError('Describe the audience');
    create.mutate();
  };

  return (
    <Screen>
      <BackButton label={t('back')} />
      {error ? <ErrorBanner message={error} /> : null}
      <Input label={t('adTitle')} value={title} onChangeText={setTitle} placeholder="Summer iced coffee promo" />
      <Text style={{ color: colors.muted, fontSize: 13, fontWeight: '600', marginBottom: 6 }}>{t('platform')}</Text>
      <ChipRow options={adPlatforms} value={platform} onChange={setPlatform} labels={{ other: 'Other' }} />
      <View style={{ height: 10 }} />
      <Text style={{ color: colors.muted, fontSize: 13, fontWeight: '600', marginBottom: 6 }}>{t('goal')}</Text>
      <ChipRow options={goals} value={goal} onChange={setGoal} labels={{ awareness: 'Awareness', traffic: 'Traffic', leads: 'Leads', sales: 'Sales' }} />
      <View style={{ height: 14 }} />
      <Input label={t('product')} value={product} onChangeText={setProduct} multiline placeholder="Iced latte with seasonal syrup" />
      <Input label={t('audience')} value={audience} onChangeText={setAudience} multiline placeholder="Office workers in the city center, 25–40" />
      <Input label={t('offer')} value={offer} onChangeText={setOffer} placeholder="2 for 1 before noon" />
      <Button title={create.isPending ? t('creatingAd') : t('createAd')} onPress={submit} loading={create.isPending} />
    </Screen>
  );
}
