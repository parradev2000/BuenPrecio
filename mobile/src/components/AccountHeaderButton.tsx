import { Pressable, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';

function initials(name: string): string {
  const parts = name.trim().split(/\s+/);
  const first = parts[0]?.[0] ?? '';
  const last = parts.length > 1 ? parts[parts.length - 1]?.[0] ?? '' : '';
  return (first + last).toUpperCase();
}

export function AccountHeaderButton() {
  const router = useRouter();
  const { session } = useAuth();
  const { colors } = useTheme();

  return (
    <Pressable
      hitSlop={12}
      onPress={() => router.push(session ? '/account' : '/login')}
      className="p-1 active:opacity-70"
      accessibilityLabel={session ? 'Mi cuenta' : 'Entrar'}
    >
      {session ? (
        <View className="h-8 w-8 items-center justify-center rounded-full bg-brand-600">
          <Text className="text-[13px] font-bold text-white">{initials(session.user.name)}</Text>
        </View>
      ) : (
        <Ionicons name="person-circle-outline" size={26} color={colors.muted} />
      )}
    </Pressable>
  );
}
