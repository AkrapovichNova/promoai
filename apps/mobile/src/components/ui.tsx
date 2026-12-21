import React from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type StyleProp,
  type TextInputProps,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { colors, radius, shadow, spacing } from '@/lib/theme';

export function Screen({
  children,
  scroll = true,
  footer,
  edges = ['top'],
}: {
  children: React.ReactNode;
  scroll?: boolean;
  footer?: React.ReactNode;
  edges?: Array<'top' | 'bottom' | 'left' | 'right'>;
}) {
  const inner = <View style={styles.screenInner}>{children}</View>;
  return (
    <SafeAreaView style={styles.safe} edges={edges}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        {scroll ? (
          <ScrollView
            style={{ flex: 1 }}
            contentContainerStyle={styles.scrollContent}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            {inner}
          </ScrollView>
        ) : (
          <View style={{ flex: 1 }}>{inner}</View>
        )}
        {footer}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

export function PageHeader({ title, subtitle, onBack }: { title: string; subtitle?: string; onBack?: () => void }) {
  return (
    <View style={{ marginBottom: spacing(4) }}>
      {onBack ? (
        <Pressable onPress={onBack} hitSlop={10} style={{ alignSelf: 'flex-start', marginBottom: spacing(3) }}>
          <Text style={styles.backText}>‹ {title === '' ? '' : 'Back'}</Text>
        </Pressable>
      ) : null}
      <Text style={styles.h1}>{title}</Text>
      {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
    </View>
  );
}

export function H1({ children, style }: { children: React.ReactNode; style?: StyleProp<TextStyle> }) {
  return <Text style={[styles.h1, style]}>{children}</Text>;
}
export function H2({ children, style }: { children: React.ReactNode; style?: StyleProp<TextStyle> }) {
  return <Text style={[styles.h2, style]}>{children}</Text>;
}
export function Body({ children, style }: { children: React.ReactNode; style?: StyleProp<TextStyle> }) {
  return <Text style={[styles.body, style]}>{children}</Text>;
}
export function Muted({ children, style }: { children: React.ReactNode; style?: StyleProp<TextStyle> }) {
  return <Text style={[styles.muted, style]}>{children}</Text>;
}

export function Button({
  title,
  onPress,
  variant = 'primary',
  loading,
  disabled,
  style,
}: {
  title: string;
  onPress?: () => void;
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  loading?: boolean;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const isDisabled = disabled || loading;
  const palette = {
    primary: { bg: colors.accent, fg: colors.white, border: colors.accent },
    secondary: { bg: colors.surface, fg: colors.text, border: colors.border },
    ghost: { bg: 'transparent', fg: colors.accent2, border: 'transparent' },
    danger: { bg: 'rgba(248,113,113,0.12)', fg: colors.danger, border: 'rgba(248,113,113,0.35)' },
  }[variant];
  return (
    <Pressable
      onPress={isDisabled ? undefined : onPress}
      disabled={isDisabled}
      style={({ pressed }) => [
        styles.button,
        { backgroundColor: palette.bg, borderColor: palette.border, opacity: isDisabled ? 0.55 : pressed ? 0.85 : 1 },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={palette.fg} size="small" />
      ) : (
        <Text style={[styles.buttonText, { color: palette.fg }]}>{title}</Text>
      )}
    </Pressable>
  );
}

export function Input({
  label,
  helper,
  error,
  multiline,
  style,
  ...props
}: TextInputProps & { label?: string; helper?: string; error?: string; style?: StyleProp<TextStyle> }) {
  return (
    <View style={{ marginBottom: spacing(3.5) }}>
      {label ? <Text style={styles.label}>{label}</Text> : null}
      <TextInput
        placeholderTextColor={colors.faint}
        multiline={multiline}
        style={[
          styles.input,
          multiline ? { minHeight: 96, textAlignVertical: 'top', paddingTop: 12 } : null,
          error ? { borderColor: colors.danger } : null,
          style,
        ]}
        {...props}
      />
      {error ? <Text style={styles.errorText}>{error}</Text> : null}
      {helper && !error ? <Text style={styles.helper}>{helper}</Text> : null}
    </View>
  );
}

export function Card({
  children,
  style,
  onPress,
}: {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  onPress?: () => void;
}) {
  if (onPress) {
    return (
      <Pressable onPress={onPress} style={({ pressed }) => [styles.card, style, { opacity: pressed ? 0.85 : 1 }]}>
        {children}
      </Pressable>
    );
  }
  return <View style={[styles.card, style]}>{children}</View>;
}

export function Chip({
  label,
  selected,
  onPress,
}: {
  label: string;
  selected?: boolean;
  onPress?: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      style={[
        styles.chip,
        selected ? { backgroundColor: colors.accent, borderColor: colors.accent } : null,
      ]}
    >
      <Text style={[styles.chipText, selected ? { color: colors.white } : null]}>{label}</Text>
    </Pressable>
  );
}

export function ChipRow<T extends string>({
  options,
  value,
  onChange,
  labels,
}: {
  options: readonly T[];
  value: T | T[];
  onChange: (v: T) => void;
  labels?: Partial<Record<T, string>>;
}) {
  const isSelected = (o: T) => (Array.isArray(value) ? value.includes(o) : value === o);
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingVertical: 4 }}>
      {options.map((o) => (
        <Chip key={o} label={labels?.[o] ?? o} selected={isSelected(o)} onPress={() => onChange(o)} />
      ))}
    </ScrollView>
  );
}

export function Badge({ label, tone = 'muted' }: { label: string; tone?: 'muted' | 'success' | 'warning' | 'danger' | 'accent' }) {
  const map = {
    muted: { bg: colors.surface, fg: colors.muted },
    success: { bg: 'rgba(52,211,153,0.15)', fg: colors.success },
    warning: { bg: 'rgba(251,191,36,0.15)', fg: colors.warning },
    danger: { bg: 'rgba(248,113,113,0.15)', fg: colors.danger },
    accent: { bg: 'rgba(99,102,241,0.2)', fg: '#A5B4FC' },
  }[tone];
  return (
    <View style={[styles.badge, { backgroundColor: map.bg }]}>
      <Text style={[styles.badgeText, { color: map.fg }]}>{label}</Text>
    </View>
  );
}

export function ErrorBanner({ message, onRetry, retryLabel = 'Retry' }: { message: string; onRetry?: () => void; retryLabel?: string }) {
  return (
    <View style={styles.errorBanner}>
      <Text style={{ color: colors.danger, flex: 1, fontSize: 14, lineHeight: 20 }}>{message}</Text>
      {onRetry ? (
        <Pressable onPress={onRetry} hitSlop={8}>
          <Text style={{ color: colors.white, fontWeight: '700', fontSize: 14 }}>{retryLabel}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

export function EmptyState({
  title,
  subtitle,
  actionLabel,
  onAction,
}: {
  title: string;
  subtitle?: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <View style={styles.empty}>
      <Text style={{ color: colors.text, fontSize: 17, fontWeight: '700', textAlign: 'center' }}>{title}</Text>
      {subtitle ? <Text style={[styles.muted, { textAlign: 'center', marginTop: 6 }]}>{subtitle}</Text> : null}
      {actionLabel && onAction ? <Button title={actionLabel} onPress={onAction} style={{ marginTop: spacing(4) }} /> : null}
    </View>
  );
}

export function LoadingView() {
  return (
    <View style={{ paddingVertical: spacing(10), alignItems: 'center' }}>
      <ActivityIndicator color={colors.accent2} />
    </View>
  );
}

export function ListRow({
  title,
  subtitle,
  right,
  onPress,
  onDelete,
  deleteLabel,
}: {
  title: string;
  subtitle?: string;
  right?: React.ReactNode;
  onPress?: () => void;
  onDelete?: () => void;
  deleteLabel?: string;
}) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.row, { opacity: pressed ? 0.85 : 1 }]}>
      <View style={{ flex: 1 }}>
        <Text style={{ color: colors.text, fontSize: 15, fontWeight: '600' }} numberOfLines={1}>
          {title}
        </Text>
        {subtitle ? (
          <Text style={{ color: colors.muted, fontSize: 13, marginTop: 2 }} numberOfLines={2}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      {right}
      {onPress ? <Text style={{ color: colors.faint, fontSize: 22, marginLeft: 8 }}>›</Text> : null}
      {onDelete ? (
        <Pressable onPress={onDelete} hitSlop={10} style={{ marginLeft: 10 }}>
          <Text style={{ color: colors.danger, fontSize: 13 }}>{deleteLabel ?? 'Delete'}</Text>
        </Pressable>
      ) : null}
    </Pressable>
  );
}

export function SectionTitle({ children }: { children: React.ReactNode }) {
  return <Text style={styles.sectionTitle}>{children}</Text>;
}

export function BackButton({ label = 'Back' }: { label?: string }) {
  return (
    <Pressable onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} hitSlop={10} style={{ marginBottom: spacing(3), alignSelf: 'flex-start' }}>
      <Text style={styles.backText}>‹ {label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  scrollContent: { paddingBottom: spacing(16) },
  screenInner: { paddingHorizontal: spacing(5), paddingTop: spacing(4), width: '100%', maxWidth: 720, alignSelf: 'center' },
  h1: { color: colors.text, fontSize: 26, fontWeight: '800', letterSpacing: -0.5 },
  h2: { color: colors.text, fontSize: 18, fontWeight: '700', letterSpacing: -0.2 },
  subtitle: { color: colors.muted, fontSize: 14, lineHeight: 20, marginTop: 6 },
  body: { color: colors.text, fontSize: 15, lineHeight: 22 },
  muted: { color: colors.muted, fontSize: 14, lineHeight: 20 },
  backText: { color: colors.accent2, fontSize: 15, fontWeight: '600' },
  button: {
    minHeight: 48,
    borderRadius: radius.md,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing(5),
    paddingVertical: spacing(3),
  },
  buttonText: { fontSize: 15, fontWeight: '700' },
  label: { color: colors.muted, fontSize: 13, fontWeight: '600', marginBottom: 6, letterSpacing: 0.2 },
  input: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: spacing(4),
    paddingVertical: spacing(3),
    color: colors.text,
    fontSize: 15,
    minHeight: 48,
  },
  helper: { color: colors.faint, fontSize: 12, marginTop: 5 },
  errorText: { color: colors.danger, fontSize: 12, marginTop: 5 },
  card: {
    backgroundColor: colors.card,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.lg,
    padding: spacing(4.5),
    marginBottom: spacing(3.5),
    ...shadow.card,
  },
  chip: {
    paddingHorizontal: spacing(3.5),
    paddingVertical: spacing(2),
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  chipText: { color: colors.muted, fontSize: 13, fontWeight: '600' },
  badge: { alignSelf: 'flex-start', paddingHorizontal: 8, paddingVertical: 3, borderRadius: radius.pill },
  badgeText: { fontSize: 11, fontWeight: '700' },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: 'rgba(248,113,113,0.12)',
    borderColor: 'rgba(248,113,113,0.35)',
    borderWidth: 1,
    borderRadius: radius.md,
    padding: spacing(3.5),
    marginBottom: spacing(3.5),
  },
  empty: {
    alignItems: 'center',
    paddingVertical: spacing(10),
    paddingHorizontal: spacing(5),
    borderWidth: 1,
    borderColor: colors.border,
    borderStyle: 'dashed',
    borderRadius: radius.lg,
    marginTop: spacing(2),
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.card,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: spacing(4),
    paddingVertical: spacing(3.5),
    marginBottom: spacing(2.5),
  },
  sectionTitle: { color: colors.muted, fontSize: 12, fontWeight: '700', letterSpacing: 1, textTransform: 'uppercase', marginBottom: spacing(2.5), marginTop: spacing(2) },
});
