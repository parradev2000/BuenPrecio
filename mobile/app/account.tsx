import { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { Link, useRouter } from 'expo-router';
import { api } from '../src/api/client';
import type { Application } from '../src/api/types';
import { Alert, Button, Card, Loading, Screen, TextField } from '../src/components/ui';
import { useAuth } from '../src/context/AuthContext';
import { useTheme, type ThemePreference } from '../src/context/ThemeContext';

const STATUS_LABEL: Record<string, string> = {
  pending: 'En revisión',
  approved: 'Aprobada',
  rejected: 'Rechazada',
};

const THEME_OPTIONS: { value: ThemePreference; label: string }[] = [
  { value: 'light', label: 'Claro' },
  { value: 'dark', label: 'Oscuro' },
  { value: 'system', label: 'Sistema' },
];

export default function AccountScreen() {
  const router = useRouter();
  const { session, logout } = useAuth();
  const { preference, setPreference } = useTheme();
  const [application, setApplication] = useState<Application | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [pwCurrent, setPwCurrent] = useState('');
  const [pwNew, setPwNew] = useState('');
  const [pwMessage, setPwMessage] = useState<string | null>(null);
  const [pwError, setPwError] = useState<string | null>(null);
  const [pwBusy, setPwBusy] = useState(false);

  const loadApplication = useCallback(async () => {
    if (!session || session.user.role !== 'consumidor') {
      setApplication(undefined);
      setError(null);
      return;
    }
    setError(null);
    try {
      const res = await api<{ application: Application | null }>('/me/producer-application', { auth: true });
      setApplication(res.application);
    } catch (e) {
      setApplication(null);
      setError(e instanceof Error ? e.message : 'No se pudo cargar');
    }
  }, [session]);

  useEffect(() => {
    void loadApplication();
  }, [loadApplication]);

  if (!session) {
    return null;
  }

  const roleLabel =
    session.user.role === 'consumidor'
      ? 'Consumidor'
      : session.user.role === 'productor'
        ? 'Productor'
        : 'Administrador';

  async function requestProducer() {
    setBusy(true);
    setError(null);
    try {
      await api('/me/producer-application', { method: 'POST', auth: true });
      await loadApplication();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo enviar la solicitud');
    } finally {
      setBusy(false);
    }
  }

  async function changePassword() {
    setPwBusy(true);
    setPwError(null);
    setPwMessage(null);
    try {
      await api('/auth/change-password', {
        method: 'POST',
        auth: true,
        body: { currentPassword: pwCurrent, newPassword: pwNew },
      });
      setPwMessage('Contraseña actualizada. Si estabas en otro dispositivo, tendrás que volver a entrar.');
      setPwCurrent('');
      setPwNew('');
    } catch (e) {
      setPwError(e instanceof Error ? e.message : 'No se pudo cambiar la contraseña');
    } finally {
      setPwBusy(false);
    }
  }

  return (
    <Screen>
      <ScrollView contentContainerStyle={{ paddingBottom: 24 }}>
        <Card className="mb-3">
          <Text className="text-lg font-bold text-ink dark:text-slate-100">{session.user.name}</Text>
          <Text className="text-sm text-muted dark:text-slate-400">{session.user.email}</Text>
          <View className="self-start rounded-full bg-brand-50 dark:bg-emerald-950/60 px-3 py-1">
            <Text className="text-[13px] font-bold text-brand-700 dark:text-emerald-300">{roleLabel}</Text>
          </View>
        </Card>

        {error && <Alert kind="error">{error}</Alert>}

        <Card className="mb-3">
          <Text className="text-base font-bold text-ink dark:text-slate-100">Tema</Text>
          <Text className="text-sm text-muted dark:text-slate-400">
            Claro, oscuro o según el sistema.
          </Text>
          <View className="flex-row flex-wrap gap-2">
            {THEME_OPTIONS.map((option) => {
              const active = preference === option.value;
              return (
                <Pressable
                  key={option.value}
                  className={`rounded-full border px-2.5 py-1.5 active:opacity-70 ${
                    active ? 'border-brand-600 bg-brand-600' : 'border-edge dark:border-slate-700 bg-white dark:bg-slate-800'
                  }`}
                  onPress={() => setPreference(option.value)}
                >
                  <Text
                    className={`text-[13px] font-semibold ${
                      active ? 'text-white' : 'text-muted dark:text-slate-400'
                    }`}
                  >
                    {option.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </Card>

        {session.user.role === 'consumidor' && (
          <Card className="mb-3">
            <Text className="text-base font-bold text-ink dark:text-slate-100">Ser productor</Text>
            <Text className="text-sm text-muted dark:text-slate-400">
              Publica y gestiona tus negocios y su catálogo. Un administrador revisará tu solicitud.
            </Text>
            {application === undefined && <Loading />}
            {application === null && (
              <Button
                title={busy ? 'Enviando…' : 'Solicitar ser productor'}
                onPress={() => void requestProducer()}
                disabled={busy}
              />
            )}
            {application !== null && application !== undefined && (
              <>
                <Text className="text-sm text-muted dark:text-slate-400">Estado: {STATUS_LABEL[application.status]}</Text>
                {application.status === 'rejected' && (
                  <Button title="Volver a solicitar" onPress={() => void requestProducer()} disabled={busy} />
                )}
                {application.status === 'approved' && (
                  <Text className="text-sm text-muted dark:text-slate-400">
                    Ya eres productor. Ve a <Link href="/my-businesses">Mis negocios</Link>.
                  </Text>
                )}
              </>
            )}
          </Card>
        )}

        {session.user.role === 'administrador' && (
          <Card className="mb-3">
            <Text className="text-base font-bold text-ink dark:text-slate-100">Administración</Text>
            <Text className="text-sm text-muted dark:text-slate-400">Solicitudes, usuarios y negocios.</Text>
            <Button title="Abrir panel de administración" onPress={() => router.push('/admin')} />
          </Card>
        )}

        {session.user.role === 'productor' && (
          <Text className="mb-3 text-sm text-muted dark:text-slate-400">
            Gestiona tus negocios en <Link href="/my-businesses">Mis negocios</Link>.
          </Text>
        )}

        <Card className="mb-3">
          <Text className="text-base font-bold text-ink dark:text-slate-100">Contáctanos</Text>
          <Text className="text-sm text-muted dark:text-slate-400">Información del desarrollador y dueño de la aplicación.</Text>
          <Button variant="secondary" title="Ver contacto" onPress={() => router.push('/contact')} />
        </Card>

        <Card className="mb-3">
          <Text className="text-base font-bold text-ink dark:text-slate-100">Cambiar contraseña</Text>
          {pwMessage && <Alert kind="success">{pwMessage}</Alert>}
          {pwError && <Alert kind="error">{pwError}</Alert>}
          <TextField
            label="Contraseña actual"
            secureTextEntry
            autoComplete="current-password"
            value={pwCurrent}
            onChangeText={setPwCurrent}
          />
          <TextField
            label="Nueva contraseña"
            secureTextEntry
            autoComplete="new-password"
            value={pwNew}
            onChangeText={setPwNew}
          />
          <Button
            title={pwBusy ? 'Guardando…' : 'Actualizar contraseña'}
            onPress={() => void changePassword()}
            disabled={pwBusy}
          />
        </Card>

        <Button variant="ghost" title="Salir" onPress={() => void logout().then(() => router.replace('/'))} />
      </ScrollView>
    </Screen>
  );
}
