import { useState } from 'react';
import { Stack, SplashScreen } from 'expo-router';
import { Platform, StatusBar, StyleSheet } from 'react-native';
import '../global.css';
import { AccountHeaderButton } from '../src/components/AccountHeaderButton';
import { AnimatedSplash } from '../src/components/AnimatedSplash';
import { AuthProvider } from '../src/context/AuthContext';
import { ThemeProvider, useTheme } from '../src/context/ThemeContext';

SplashScreen.preventAutoHideAsync();

if (Platform.OS === 'web') {
  const interop = StyleSheet as unknown as { setFlag?: (name: string, value: string) => void };
  if (typeof interop.setFlag === 'function') {
    interop.setFlag('darkMode', 'class');
  }
}

function Root() {
  const [showSplash, setShowSplash] = useState(true);
  const { colors, scheme } = useTheme();

  function finishSplash() {
    setShowSplash(false);
    void SplashScreen.hideAsync();
  }

  return (
    <>
      {showSplash ? <AnimatedSplash onHidden={finishSplash} /> : null}
      <Stack
        screenOptions={{
          headerTintColor: colors.primary,
          headerTitleStyle: { fontWeight: '700' },
          headerStyle: { backgroundColor: colors.card },
          contentStyle: { backgroundColor: colors.bg },
          headerShadowVisible: false,
          headerRight: () => <AccountHeaderButton />,
        }}
      >
        <Stack.Screen name="index" options={{ title: 'Buen Precio' }} />
        <Stack.Screen name="login" options={{ title: 'Entrar' }} />
        <Stack.Screen name="register" options={{ title: 'Crear cuenta' }} />
        <Stack.Screen name="forgot-password" options={{ title: 'Recuperar contraseña' }} />
        <Stack.Screen name="account" options={{ title: 'Mi cuenta' }} />
        <Stack.Screen name="admin" options={{ title: 'Administración' }} />
        <Stack.Screen name="my-businesses" options={{ title: 'Mis negocios' }} />
        <Stack.Screen name="my-businesses/[id]" options={{ title: 'Catálogo' }} />
        <Stack.Screen name="business/[id]" options={{ title: 'Negocio' }} />
        <Stack.Screen name="product/[id]" options={{ title: 'Producto' }} />
        <Stack.Screen name="contact" options={{ title: 'Contáctanos' }} />
      </Stack>
      <StatusBar
        barStyle={scheme === 'dark' ? 'light-content' : 'dark-content'}
        backgroundColor={colors.bg}
      />
    </>
  );
}

export default function RootLayout() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <Root />
      </AuthProvider>
    </ThemeProvider>
  );
}
