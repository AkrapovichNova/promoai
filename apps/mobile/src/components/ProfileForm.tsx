import React, { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { api, errorMessage } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { colors, tones } from '@/lib/theme';
import type { BusinessProfile } from '@/lib/types';
import { Button, ChipRow, ErrorBanner, Input } from '@/components/ui';

export function ProfileForm({
  initial,
  onSaved,
  submitLabel,
}: {
  initial?: BusinessProfile | null;
  onSaved: (profile: BusinessProfile) => void;
  submitLabel: string;
}) {
  const t = useT();
  const [name, setName] = useState(initial?.name ?? '');
  const [industry, setIndustry] = useState(initial?.industry ?? '');
  const [description, setDescription] = useState(initial?.description ?? '');
  const [audience, setAudience] = useState(initial?.audience ?? '');
  const [tone, setTone] = useState<string>(initial?.tone ?? 'friendly');
  const [advantages, setAdvantages] = useState((initial?.advantages ?? []).join('\n'));
  const [city, setCity] = useState(initial?.city ?? '');
  const [website, setWebsite] = useState(initial?.website ?? '');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const save = async () => {
    setError(null);
    if (!name.trim()) return setError('Business name is required');
    if (!industry.trim()) return setError('Industry is required');
    setLoading(true);
    try {
      const res = await api<{ profile: BusinessProfile }>('/business-profile', {
        method: 'PUT',
        body: {
          name: name.trim(),
          industry: industry.trim(),
          description: description.trim(),
          audience: audience.trim(),
          tone,
          advantages: advantages
            .split('\n')
            .map((s) => s.trim())
            .filter(Boolean)
            .slice(0, 10),
          city: city.trim(),
          website: website.trim(),
        },
      });
      onSaved(res.profile);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setLoading(false);
    }
  };

  return (
    <View>
      {error ? <ErrorBanner message={error} /> : null}
      <Input label={t('businessName')} value={name} onChangeText={setName} placeholder="Coffee House" />
      <Input label={t('industry')} value={industry} onChangeText={setIndustry} placeholder="Cafe / bakery / beauty salon" />
      <Input label={t('description')} value={description} onChangeText={setDescription} multiline placeholder="Specialty coffee and fresh pastries in the city center" />
      <Input label={t('audience')} value={audience} onChangeText={setAudience} multiline placeholder="Office workers and students, 20–40 years old" />
      <Text style={{ color: colors.muted, fontSize: 13, fontWeight: '600', marginBottom: 6 }}>{t('tone')}</Text>
      <View style={{ marginBottom: 12 }}>
        <ChipRow options={tones} value={tone as (typeof tones)[number]} onChange={(v) => setTone(v)} />
      </View>
      <Input label={t('advantages')} helper={t('advantagesHint')} value={advantages} onChangeText={setAdvantages} multiline placeholder={'Fresh beans every week\nFree delivery'} />
      <Input label={t('city')} value={city} onChangeText={setCity} placeholder="Berlin" />
      <Input label={t('website')} value={website} onChangeText={setWebsite} autoCapitalize="none" placeholder="https://" />
      <Pressable onPress={save}>
        <Button title={loading ? t('saving') : submitLabel} onPress={save} loading={loading} />
      </Pressable>
    </View>
  );
}
