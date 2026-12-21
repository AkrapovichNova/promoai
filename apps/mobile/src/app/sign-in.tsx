import React, { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { router } from 'expo-router';
import { useAuth } from '@/lib/auth';
import { errorMessage } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { colors } from '@/lib/theme';
import { Button, ErrorBanner, H1, Input, Muted, Screen } from '@/components/ui';

export default function SignInScreen() {
  const { user, booting, signIn, setLocale, locale } = useAuth();
  const t = useT();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!booting && user) router.replace('/');
  }, [user, booting]);

  const submit = async () => {
    setError(null);
    if (!email.trim() || !password) {
      setError('Enter your email and password');
      return;
    }
    setLoading(true);
    try {
      await signIn(email, password);
      router.replace('/');
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Screen edges={['top', 'bottom']}>
      <View style={{ marginTop: 40, marginBottom: 28 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 18 }}>
          <View style={{ width: 40, height: 40, borderRadius: 12, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ color: colors.white, fontWeight: '900', fontSize: 20 }}>P</Text>
          </View>
          <View>
            <Text style={{ color: colors.text, fontSize: 20, fontWeight: '800' }}>{t('appName')}</Text>
            <Text style={{ color: colors.muted, fontSize: 12 }}>{t('tagline')}</Text>
          </View>
        </View>
        <H1>{t('welcomeBack')}</H1>
        <Muted style={{ marginTop: 6 }}>{t('welcomeBackSub')}</Muted>
      </View>

      {error ? <ErrorBanner message={error} /> : null}
      <Input
        label={t('email')}
        value={email}
        onChangeText={setEmail}
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="email-address"
        placeholder="you@business.com"
        textContentType="emailAddress"
      />
      <Input
        label={t('password')}
        value={password}
        onChangeText={setPassword}
        secureTextEntry
        placeholder="••••••••"
        textContentType="password"
        onSubmitEditing={submit}
      />
      <Button title={t('signIn')} onPress={submit} loading={loading} />
      <Pressable onPress={() => router.replace('/sign-up')} style={{ marginTop: 18, alignItems: 'center' }}>
        <Text style={{ color: colors.muted, fontSize: 14 }}>
          {t('noAccount')}
          <Text style={{ color: colors.accent2, fontWeight: '700' }}>{t('signUp')}</Text>
        </Text>
      </Pressable>
      <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 16, marginTop: 28 }}>
        {(['en', 'ru'] as const).map((l) => (
          <Pressable key={l} onPress={() => setLocale(l)} hitSlop={8}>
            <Text style={{ color: locale === l ? colors.text : colors.faint, fontWeight: locale === l ? '700' : '500', fontSize: 13 }}>
              {l === 'en' ? t('english') : t('russian')}
            </Text>
          </Pressable>
        ))}
      </View>
    </Screen>
  );
}
