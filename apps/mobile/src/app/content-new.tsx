import React, { useState } from 'react';
import { Text, View } from 'react-native';
import { router } from 'expo-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api, errorMessage } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { colors, contentTypes, plannerChannels } from '@/lib/theme';
import { BackButton, Button, ChipRow, ErrorBanner, Input, Screen } from '@/components/ui';
import type { ContentItem } from '@/lib/types';

export default function ContentNewScreen() {
  const t = useT();
  const qc = useQueryClient();
  const [type, setType] = useState<(typeof contentTypes)[number]>('post');
  const [channel, setChannel] = useState<(typeof plannerChannels)[number]>('instagram');
  const [topic, setTopic] = useState('');
  const [instructions, setInstructions] = useState('');
  const [error, setError] = useState<string | null>(null);

  const generate = useMutation({
    mutationFn: () =>
      api<{ item: ContentItem }>('/content-items/generate', {
        method: 'POST',
        body: { type, channel, topic: topic.trim(), instructions: instructions.trim() },
      }),
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ['content-items'] });
      router.replace(`/content/${res.item.id}`);
    },
    onError: (e) => setError(errorMessage(e)),
  });

  const submit = () => {
    setError(null);
    if (!topic.trim()) return setError('Enter a topic');
    generate.mutate();
  };

  return (
    <Screen>
      <BackButton label={t('back')} />
      {error ? <ErrorBanner message={error} /> : null}
      <Text style={{ color: colors.muted, fontSize: 13, fontWeight: '600', marginBottom: 6 }}>{t('contentType')}</Text>
      <ChipRow options={contentTypes} value={type} onChange={setType} labels={{ post: 'Post', story: 'Story', email: 'Email', video_script: 'Video script' }} />
      <View style={{ height: 10 }} />
      <Text style={{ color: colors.muted, fontSize: 13, fontWeight: '600', marginBottom: 6 }}>{t('channel')}</Text>
      <ChipRow options={plannerChannels} value={channel} onChange={setChannel} />
      <View style={{ height: 14 }} />
      <Input label={t('topic')} value={topic} onChangeText={setTopic} placeholder="Spring menu launch, new collection, weekend discount…" multiline />
      <Input label={t('instructions')} value={instructions} onChangeText={setInstructions} placeholder="Mention the free delivery, keep it short…" multiline />
      <Button title={generate.isPending ? t('generating') : t('generate')} onPress={submit} loading={generate.isPending} />
    </Screen>
  );
}
