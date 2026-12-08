import * as Haptics from 'expo-haptics';
import type { ReactNode } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  type TextInputProps,
  type TextStyle,
  useColorScheme,
  View,
  type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

const palette = {
  light: {
    bg: '#F4F3F8',
    card: '#FFFFFF',
    text: '#14121F',
    muted: '#6B6880',
    border: '#E4E2EE',
    input: '#F4F3F8',
  },
  dark: {
    bg: '#0B0A12',
    card: '#17151F',
    text: '#F5F4FA',
    muted: '#9C99B0',
    border: '#2A2735',
    input: '#211E2C',
  },
};

export const brand = {
  primary: '#5B3DF5',
  primarySoft: '#5B3DF522',
  success: '#12B76A',
  danger: '#F04438',
  warning: '#F79009',
};

export function useColors() {
  return palette[useColorScheme() === 'dark' ? 'dark' : 'light'];
}

export function haptic(kind: 'light' | 'success' | 'warning' = 'light') {
  if (Platform.OS === 'web') return;
  if (kind === 'light') Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  else Haptics.notificationAsync(kind === 'success' ? Haptics.NotificationFeedbackType.Success : Haptics.NotificationFeedbackType.Warning);
}

export function Screen({ children, scroll = true, padTop = true }: { children: ReactNode; scroll?: boolean; padTop?: boolean }) {
  const c = useColors();
  const insets = useSafeAreaInsets();
  const style = { backgroundColor: c.bg, flex: 1 };
  const content = { padding: 16, paddingTop: padTop ? insets.top + 12 : 16, paddingBottom: insets.bottom + 100, gap: 14 };
  if (!scroll) return <View style={[style, content]}>{children}</View>;
  return (
    <ScrollView style={style} contentContainerStyle={content} keyboardShouldPersistTaps="handled" contentInsetAdjustmentBehavior="never">
      {children}
    </ScrollView>
  );
}

type TextKind = 'hero' | 'title' | 'h2' | 'body' | 'muted' | 'small' | 'label';
const textStyles: Record<TextKind, TextStyle> = {
  hero: { fontSize: 34, fontWeight: '800', letterSpacing: -0.8 },
  title: { fontSize: 28, fontWeight: '800', letterSpacing: -0.5 },
  h2: { fontSize: 18, fontWeight: '700' },
  body: { fontSize: 16 },
  muted: { fontSize: 15 },
  small: { fontSize: 13 },
  label: { fontSize: 12, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.6 },
};

export function T({ kind = 'body', style, children, numberOfLines, selectable }: { kind?: TextKind; style?: TextStyle | TextStyle[]; children: ReactNode; numberOfLines?: number; selectable?: boolean }) {
  const c = useColors();
  const color = kind === 'muted' || kind === 'small' || kind === 'label' ? c.muted : c.text;
  return (
    <Text selectable={selectable} numberOfLines={numberOfLines} style={[{ color }, textStyles[kind], style]}>
      {children}
    </Text>
  );
}

export function Card({ children, style, onPress }: { children: ReactNode; style?: ViewStyle | ViewStyle[]; onPress?: () => void }) {
  const c = useColors();
  const base: ViewStyle = { backgroundColor: c.card, borderRadius: 20, padding: 16, gap: 10, borderWidth: StyleSheet.hairlineWidth, borderColor: c.border };
  if (!onPress) return <View style={[base, style]}>{children}</View>;
  return (
    <Pressable onPress={() => { haptic(); onPress(); }} style={({ pressed }) => [base, style, pressed && { opacity: 0.75, transform: [{ scale: 0.99 }] }]}>
      {children}
    </Pressable>
  );
}

export function Button({
  title, onPress, variant = 'primary', loading, disabled, icon, style, color,
}: {
  title: string;
  onPress: () => void;
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  loading?: boolean;
  disabled?: boolean;
  icon?: string;
  style?: ViewStyle;
  color?: string;
}) {
  const c = useColors();
  const bg = color ?? (variant === 'primary' ? brand.primary : variant === 'danger' ? brand.danger : variant === 'secondary' ? brand.primarySoft : 'transparent');
  const fg = variant === 'primary' || variant === 'danger' || color ? '#fff' : variant === 'secondary' ? brand.primary : c.text;
  return (
    <Pressable
      disabled={disabled || loading}
      onPress={() => { haptic(); onPress(); }}
      style={({ pressed }) => [
        { backgroundColor: bg, borderRadius: 14, paddingVertical: 14, paddingHorizontal: 18, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
        (disabled || loading) && { opacity: 0.5 },
        pressed && { opacity: 0.8 },
        style,
      ]}>
      {loading ? <ActivityIndicator color={fg} /> : icon ? <Text style={{ fontSize: 17 }}>{icon}</Text> : null}
      <Text style={{ color: fg, fontSize: 16, fontWeight: '700' }}>{title}</Text>
    </Pressable>
  );
}

export function Field({ label, style, multiline, ...props }: TextInputProps & { label: string }) {
  const c = useColors();
  return (
    <View style={{ gap: 6 }}>
      <T kind="label">{label}</T>
      <TextInput
        placeholderTextColor={c.muted}
        multiline={multiline}
        style={[
          { backgroundColor: c.input, color: c.text, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12, fontSize: 16 },
          multiline && { minHeight: 120, textAlignVertical: 'top' },
          style,
        ]}
        {...props}
      />
    </View>
  );
}

export function Chip({ label, active, onPress, color }: { label: string; active?: boolean; onPress?: () => void; color?: string }) {
  const c = useColors();
  const tint = color ?? brand.primary;
  return (
    <Pressable
      onPress={() => { haptic(); onPress?.(); }}
      style={{ paddingHorizontal: 12, paddingVertical: 8, borderRadius: 999, backgroundColor: active ? tint : c.input, borderWidth: 1, borderColor: active ? tint : c.border }}>
      <Text style={{ color: active ? '#fff' : c.text, fontWeight: '600', fontSize: 14 }}>{label}</Text>
    </Pressable>
  );
}

export function Row({ children, style, gap = 10 }: { children: ReactNode; style?: ViewStyle; gap?: number }) {
  return <View style={[{ flexDirection: 'row', alignItems: 'center', gap }, style]}>{children}</View>;
}

export function Badge({ label, color }: { label: string; color: string }) {
  return (
    <View style={{ backgroundColor: color + '22', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8, alignSelf: 'flex-start' }}>
      <Text style={{ color, fontSize: 12, fontWeight: '700' }}>{label}</Text>
    </View>
  );
}

export function Stat({ label, value, tone }: { label: string; value: string; tone?: 'good' | 'bad' }) {
  return (
    <Card style={{ flex: 1, gap: 4, padding: 14 }}>
      <T kind="small">{label}</T>
      <T kind="h2" style={{ fontSize: 22, color: tone === 'good' ? brand.success : tone === 'bad' ? brand.danger : undefined }}>
        {value}
      </T>
    </Card>
  );
}

export function Empty({ icon, title, text, action }: { icon: string; title: string; text: string; action?: ReactNode }) {
  return (
    <Card style={{ alignItems: 'center', paddingVertical: 32 }}>
      <Text style={{ fontSize: 44 }}>{icon}</Text>
      <T kind="h2">{title}</T>
      <T kind="muted" style={{ textAlign: 'center' }}>{text}</T>
      {action}
    </Card>
  );
}
