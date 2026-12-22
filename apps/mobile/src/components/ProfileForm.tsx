import React, { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { ApiError, api } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { colors, tones } from '@/lib/theme';
import type { BusinessProfile } from '@/lib/types';
import { Button, ChipRow, ErrorBanner, Input } from '@/components/ui';

// Same limits as the server schema (packages/shared/src/schemas.ts).
const LIMITS = {
  name: 120,
  industry: 120,
  description: 4000,
  audience: 2000,
  advantages: 20,
  advantageLength: 500,
  city: 200,
  website: 1000,
};

type FieldKey = 'name' | 'industry' | 'description' | 'audience' | 'advantages' | 'city' | 'website';
type FieldErrors = Partial<Record<FieldKey, string>>;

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
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [loading, setLoading] = useState(false);

  const save = async () => {
    setError(null);
    setFieldErrors({});
    const list = advantages
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);
    const local: FieldErrors = {};
    if (!name.trim()) local.name = 'Business name is required';
    else if (name.trim().length > LIMITS.name) local.name = `Too long (max ${LIMITS.name} characters)`;
    if (!industry.trim()) local.industry = 'Industry is required';
    else if (industry.trim().length > LIMITS.industry) local.industry = `Too long (max ${LIMITS.industry} characters)`;
    if (description.trim().length > LIMITS.description) local.description = `Too long (max ${LIMITS.description} characters)`;
    if (audience.trim().length > LIMITS.audience) local.audience = `Too long (max ${LIMITS.audience} characters)`;
    if (list.length > LIMITS.advantages) local.advantages = `Too many lines (max ${LIMITS.advantages})`;
    else if (list.some((s) => s.length > LIMITS.advantageLength)) {
      local.advantages = `Each line can have up to ${LIMITS.advantageLength} characters`;
    }
    if (city.trim().length > LIMITS.city) local.city = `Too long (max ${LIMITS.city} characters)`;
    if (website.trim().length > LIMITS.website) local.website = `Too long (max ${LIMITS.website} characters)`;
    if (Object.keys(local).length > 0) {
      setFieldErrors(local);
      setError('Please fix the fields marked in red.');
      return;
    }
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
          advantages: list,
          city: city.trim(),
          website: website.trim(),
        },
      });
      onSaved(res.profile);
    } catch (e) {
      if (e instanceof ApiError && Array.isArray(e.details)) {
        const server: FieldErrors = {};
        for (const d of e.details as Array<{ path?: string; message?: string }>) {
          const key = String(d.path ?? '').split('.')[0] as FieldKey;
          if (key && !server[key]) server[key] = d.message ?? 'Invalid value';
        }
        if (Object.keys(server).length > 0) {
          setFieldErrors(server);
          setError('Please fix the fields marked in red.');
          return;
        }
      }
      setError(e instanceof Error ? e.message : 'Something went wrong. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <View>
      {error ? <ErrorBanner message={error} /> : null}
      <Input
        label={t('businessName')}
        value={name}
        onChangeText={setName}
        error={fieldErrors.name}
        placeholder="Coffee House"
      />
      <Input
        label={t('industry')}
        value={industry}
        onChangeText={setIndustry}
        error={fieldErrors.industry}
        placeholder="Cafe / bakery / beauty salon"
      />
      <Input
        label={t('description')}
        value={description}
        onChangeText={setDescription}
        error={fieldErrors.description}
        multiline
        placeholder="Specialty coffee and fresh pastries in the city center"
      />
      <Input
        label={t('audience')}
        value={audience}
        onChangeText={setAudience}
        error={fieldErrors.audience}
        multiline
        placeholder="Office workers and students, 20–40 years old"
      />
      <Text style={{ color: colors.muted, fontSize: 13, fontWeight: '600', marginBottom: 6 }}>{t('tone')}</Text>
      <View style={{ marginBottom: 12 }}>
        <ChipRow options={tones} value={tone as (typeof tones)[number]} onChange={(v) => setTone(v)} />
      </View>
      <Input
        label={t('advantages')}
        helper={t('advantagesHint')}
        value={advantages}
        onChangeText={setAdvantages}
        error={fieldErrors.advantages}
        multiline
        placeholder={'Fresh beans every week\nFree delivery'}
      />
      <Input label={t('city')} value={city} onChangeText={setCity} error={fieldErrors.city} placeholder="Berlin" />
      <Input
        label={t('website')}
        value={website}
        onChangeText={setWebsite}
        error={fieldErrors.website}
        autoCapitalize="none"
        placeholder="https://"
      />
      <Pressable onPress={save}>
        <Button title={loading ? t('saving') : submitLabel} onPress={save} loading={loading} />
      </Pressable>
    </View>
  );
}
