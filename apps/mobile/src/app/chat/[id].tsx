import React, { useRef, useState } from 'react';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, errorMessage } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { colors, radius, spacing } from '@/lib/theme';
import { BackButton, ErrorBanner, LoadingView, Screen } from '@/components/ui';
import type { ChatMessage, Conversation } from '@/lib/types';

export default function ChatScreen() {
  const t = useT();
  const qc = useQueryClient();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);

  const query = useQuery({
    queryKey: ['conversation', id],
    queryFn: () => api<{ conversation: Conversation; messages: ChatMessage[] }>(`/conversations/${id}`),
    enabled: Boolean(id),
  });

  const send = useMutation({
    mutationFn: (content: string) => api(`/conversations/${id}/messages`, { method: 'POST', body: { content } }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['conversation', id] });
      qc.invalidateQueries({ queryKey: ['conversations'] });
      setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 100);
    },
    onError: (e) => setError(errorMessage(e)),
  });

  const onSend = () => {
    const content = text.trim();
    if (!content || send.isPending) return;
    setError(null);
    setText('');
    send.mutate(content);
  };

  const messages = query.data?.messages ?? [];

  const footer = (
    <View style={{ borderTopWidth: 1, borderTopColor: colors.border, backgroundColor: colors.bgSoft, paddingHorizontal: spacing(4), paddingVertical: spacing(3) }}>
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 8, maxWidth: 720, width: '100%', alignSelf: 'center' }}>
        <TextInput
          value={text}
          onChangeText={setText}
          placeholder={t('messagePlaceholder')}
          placeholderTextColor={colors.faint}
          multiline
          style={{
            flex: 1,
            backgroundColor: colors.surface,
            borderColor: colors.border,
            borderWidth: 1,
            borderRadius: radius.lg,
            paddingHorizontal: spacing(4),
            paddingVertical: spacing(3),
            color: colors.text,
            fontSize: 15,
            maxHeight: 120,
          }}
        />
        <Pressable
          onPress={onSend}
          disabled={!text.trim() || send.isPending}
          style={{
            backgroundColor: colors.accent,
            borderRadius: radius.pill,
            paddingHorizontal: spacing(4.5),
            height: 44,
            alignItems: 'center',
            justifyContent: 'center',
            opacity: !text.trim() || send.isPending ? 0.5 : 1,
          }}
        >
          <Text style={{ color: colors.white, fontWeight: '700' }}>{t('send')}</Text>
        </Pressable>
      </View>
    </View>
  );

  return (
    <Screen scroll={false} footer={footer} edges={['top', 'bottom']}>
      <View style={{ paddingHorizontal: spacing(5), paddingTop: spacing(4), maxWidth: 720, width: '100%', alignSelf: 'center', flex: 1 }}>
        <BackButton label={t('back')} />
        <ScrollView ref={scrollRef} style={{ flex: 1 }} contentContainerStyle={{ paddingBottom: spacing(4) }} onContentSizeChange={() => scrollRef.current?.scrollToEnd({ animated: false })}>
          {query.isLoading ? <LoadingView /> : null}
          {query.error ? <ErrorBanner message={errorMessage(query.error)} onRetry={() => query.refetch()} retryLabel={t('retry')} /> : null}
          {error ? <ErrorBanner message={error} /> : null}
          {!query.isLoading && messages.length === 0 ? <Text style={{ color: colors.muted, textAlign: 'center', marginTop: 40, lineHeight: 22 }}>{t('chatEmpty')}</Text> : null}
          {messages.map((m) => {
            const mine = m.role === 'user';
            return (
              <View
                key={m.id}
                style={{
                  alignSelf: mine ? 'flex-end' : 'flex-start',
                  maxWidth: '88%',
                  backgroundColor: mine ? colors.accent : colors.card,
                  borderColor: mine ? colors.accent : colors.border,
                  borderWidth: 1,
                  borderRadius: radius.lg,
                  paddingHorizontal: spacing(4),
                  paddingVertical: spacing(3),
                  marginBottom: spacing(2.5),
                }}
              >
                <Text style={{ color: colors.text, fontSize: 15, lineHeight: 22 }}>{m.content}</Text>
              </View>
            );
          })}
          {send.isPending ? (
            <View style={{ alignSelf: 'flex-start', backgroundColor: colors.card, borderRadius: radius.lg, paddingHorizontal: spacing(4), paddingVertical: spacing(3), marginBottom: spacing(2.5) }}>
              <Text style={{ color: colors.muted }}>…</Text>
            </View>
          ) : null}
        </ScrollView>
      </View>
    </Screen>
  );
}
