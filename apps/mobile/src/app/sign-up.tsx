import React, { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { router } from 'expo-router';
import { useAuth } from '@/lib/auth';
import { errorMessage } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { colors } from '@/lib/theme';
import { Button, ErrorBanner, H1, Input, Muted, Screen } from '@/components/ui';

export default function SignUpScreen() {
  const { user, booting, signUp, hasProfile } = useAuth();
  const t = useT();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!booting && user) router.replace(hasProfile ? '/' : '/onboarding');
  }, [user, booting, hasProfile]);

  const submit = async () => {
    setError(null);
    if (!name.trim()) return setError('Enter your name');
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) return setError('Enter a valid email');
    if (password.length < 8) return setError('Password must have at least 8 characters');
    setLoading(true);
    try {
      await signUp(name, email, password);
      router.replace('/onboarding');
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Screen edges={['top', 'bottom']}>
      <View style={{ marginTop: 32, marginBottom: 26 }}>
        <H1>{t('createTitle')}</H1>
        <Muted style={{ marginTop: 6 }}>{t('createSub')}</Muted>
      </View>
      {error ? <ErrorBanner message={error} /> : null}
      <Input label={t('name')} value={name} onChangeText={setName} placeholder="Alex" autoCapitalize="words" />
      <Input
        label={t('email')}
        value={email}
        onChangeText={setEmail}
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="email-address"
        placeholder="you@business.com"
      />
      <Input
        label={t('password')}
        value={password}
        onChangeText={setPassword}
        secureTextEntry
        placeholder="••••••••"
        helper={t('passwordHint')}
        onSubmitEditing={submit}
      />
      <Button title={t('signUp')} onPress={submit} loading={loading} />
      <Pressable onPress={() => router.replace('/sign-in')} style={{ marginTop: 18, alignItems: 'center' }}>
        <Text style={{ color: colors.muted, fontSize: 14 }}>
          {t('haveAccount')}
          <Text style={{ color: colors.accent2, fontWeight: '700' }}>{t('signIn')}</Text>
        </Text>
      </Pressable>
    </Screen>
  );
}
