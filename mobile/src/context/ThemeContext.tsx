import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Platform, useColorScheme, View } from 'react-native';
import { File, Paths } from 'expo-file-system';
import { colorScheme } from 'nativewind';
import { paletteFor, type ColorScheme } from '../lib/format';

export type ThemePreference = 'light' | 'dark' | 'system';

const STORAGE_KEY = 'buenprecio.theme';
const THEME_FILE = 'theme.json';

function isPreference(value: unknown): value is ThemePreference {
  return value === 'light' || value === 'dark' || value === 'system';
}

async function loadPreference(): Promise<ThemePreference> {
  if (Platform.OS === 'web') {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (isPreference(raw)) return raw;
    } catch {
      // ignore
    }
    return 'system';
  }
  try {
    const file = new File(Paths.document, THEME_FILE);
    if (file.exists) {
      const raw = JSON.parse(await file.text()) as unknown;
      if (isPreference(raw)) return raw;
    }
  } catch {
    // ignore
  }
  return 'system';
}

function savePreference(preference: ThemePreference): void {
  if (Platform.OS === 'web') {
    try {
      window.localStorage.setItem(STORAGE_KEY, preference);
    } catch {
      // ignore
    }
    return;
  }
  new File(Paths.document, THEME_FILE).write(JSON.stringify(preference));
}

type ThemeState = {
  preference: ThemePreference;
  scheme: ColorScheme;
  colors: ReturnType<typeof paletteFor>;
  setPreference: (preference: ThemePreference) => void;
};

const ThemeContext = createContext<ThemeState | null>(null);

export function ThemeProvider({ children }: { children: ReactNode }) {
  const osScheme = useColorScheme();
  const [preference, setPreference] = useState<ThemePreference>('system');

  useEffect(() => {
    let mounted = true;
    void loadPreference().then((value) => {
      if (mounted) setPreference(value);
    });
    return () => {
      mounted = false;
    };
  }, []);

  // NativeWind resuelve los estilos `dark:` con su propio esquema, no con la
  // clase del View padre; hay que indicárselo para que las pantallas cambien.
  useEffect(() => {
    colorScheme.set(preference);
  }, [preference]);

  const scheme: ColorScheme =
    preference === 'system' ? (osScheme === 'dark' ? 'dark' : 'light') : preference;

  const colors = useMemo(() => paletteFor(scheme), [scheme]);

  function changePreference(next: ThemePreference) {
    setPreference(next);
    savePreference(next);
  }

  return (
    <ThemeContext.Provider value={{ preference, scheme, colors, setPreference: changePreference }}>
      <View style={{ flex: 1 }} className={scheme === 'dark' ? 'dark' : ''}>
        {children}
      </View>
    </ThemeContext.Provider>
  );
}

export function useTheme(): ThemeState {
  const value = useContext(ThemeContext);
  if (!value) {
    throw new Error('useTheme debe usarse dentro de <ThemeProvider>');
  }
  return value;
}