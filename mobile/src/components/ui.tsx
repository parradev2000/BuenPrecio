import { useEffect, type ReactNode } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import { COLORS } from '../lib/format';
import { useTheme } from '../context/ThemeContext';

type BtnVariant = 'primary' | 'secondary' | 'danger' | 'ghost';

const BTN_BG: Record<BtnVariant, string> = {
  primary: 'bg-brand-600',
  secondary: 'bg-white dark:bg-slate-800 border border-edge dark:border-slate-700',
  danger: 'bg-red-600',
  ghost: 'bg-transparent',
};

const BTN_TEXT: Record<BtnVariant, string> = {
  primary: 'text-white',
  secondary: 'text-ink dark:text-slate-100',
  danger: 'text-white',
  ghost: 'text-muted dark:text-slate-400',
};

export function Button({
  title,
  onPress,
  variant = 'primary',
  disabled,
}: {
  title: string;
  onPress: () => void;
  variant?: BtnVariant;
  disabled?: boolean;
}) {
  return (
    <Pressable
      className={`items-center justify-center rounded-xl px-4 py-3 active:opacity-70 ${BTN_BG[variant]} ${
        disabled ? 'opacity-60' : ''
      }`}
      onPress={onPress}
      disabled={disabled}
    >
      <Text className={`font-bold ${BTN_TEXT[variant]}`}>{title}</Text>
    </Pressable>
  );
}

export function TextField({
  label,
  ...props
}: { label: string } & React.ComponentProps<typeof TextInput>) {
  const { colors } = useTheme();
  return (
    <View className="mb-3">
      <Text className="mb-1 text-[13px] font-semibold text-muted dark:text-slate-400">{label}</Text>
      <TextInput
        className="rounded-xl border border-edge dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2.5 text-base text-ink dark:text-slate-100"
        placeholderTextColor={colors.muted}
        {...props}
      />
    </View>
  );
}

const ALERT_BG = {
  error: 'bg-red-50 dark:bg-red-950/60',
  success: 'bg-brand-50 dark:bg-emerald-950/60',
  info: 'bg-indigo-50 dark:bg-indigo-950/60',
} as const;

const ALERT_TEXT = {
  error: 'text-red-700 dark:text-red-300',
  success: 'text-brand-700 dark:text-emerald-300',
  info: 'text-indigo-700',
} as const;

export function Alert({
  kind,
  children,
}: {
  kind: 'error' | 'success' | 'info';
  children: ReactNode;
}) {
  return (
    <View className={`my-2 rounded-xl p-3 ${ALERT_BG[kind]}`}>
      <Text className={ALERT_TEXT[kind]}>{children}</Text>
    </View>
  );
}

export function Loading() {
  const pulse = useSharedValue(0.55);
  useEffect(() => {
    pulse.value = withRepeat(withTiming(1, { duration: 900, easing: Easing.inOut(Easing.quad) }), -1, true);
  }, [pulse]);

  const pulseStyle = useAnimatedStyle(() => ({
    opacity: 0.55 + 0.45 * pulse.value,
    transform: [{ scale: 0.85 + 0.15 * pulse.value }],
  }));

  return (
    <View className="items-center gap-3 py-10">
      <Animated.View
        style={[
          { width: 64, height: 64, borderRadius: 32, alignItems: 'center', justifyContent: 'center', backgroundColor: COLORS.primary },
          pulseStyle,
        ]}
      >
        <Text style={{ color: '#fff', fontSize: 34, fontWeight: '800' }}>$</Text>
      </Animated.View>
      <Text className="text-muted dark:text-slate-400">Cargando…</Text>
    </View>
  );
}

export function EmptyState({ message }: { message: string }) {
  return <Text className="py-8 text-center text-muted dark:text-slate-400">{message}</Text>;
}

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <View className={`gap-2 rounded-2xl border border-edge dark:border-slate-700 bg-white dark:bg-slate-800 p-4 ${className}`}>
      {children}
    </View>
  );
}

export function Screen({ children }: { children: ReactNode }) {
  return <View className="flex-1 bg-canvas dark:bg-slate-950 p-4">{children}</View>;
}
