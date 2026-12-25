import { useCallback, useEffect, useState } from 'react';
import { Image, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { Redirect, useRouter } from 'expo-router';
import * as Location from 'expo-location';
import * as ImagePicker from 'expo-image-picker';
import * as ImageManipulator from 'expo-image-manipulator';
import { File } from 'expo-file-system';
import { api } from '../src/api/client';
import type { Business, Category } from '../src/api/types';
import { Alert, Button, Card, EmptyState, Loading, Screen, TextField } from '../src/components/ui';
import { useAuth } from '../src/context/AuthContext';
import { useTheme } from '../src/context/ThemeContext';
import { mediaUrl } from '../src/lib/format';
import { withTimeout } from '../src/lib/withTimeout';
import { MapPicker } from '../src/components/MapPicker';

export default function MyBusinessesScreen() {
  const router = useRouter();
  const { session } = useAuth();
  const { colors } = useTheme();
  const [items, setItems] = useState<Business[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<Business | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [address, setAddress] = useState('');
  const [phones, setPhones] = useState<string[]>(['']);
  const [email, setEmail] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [showNewCat, setShowNewCat] = useState(false);
  const [newCatName, setNewCatName] = useState('');
  const [busy, setBusy] = useState(false);
  const [coords, setCoords] = useState<{ latitude?: number; longitude?: number }>({});
  const [showMap, setShowMap] = useState(false);
  const [photoUrl, setPhotoUrl] = useState('');
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [photoUploading, setPhotoUploading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [my, cats] = await Promise.all([
        api<{ items: Business[] }>('/my/businesses', { auth: true }),
        api<{ items: Category[] }>('/categories'),
      ]);
      setItems(my.items);
      setCategories(cats.items.filter((c) => c.kind === 'negocio'));
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo cargar');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  function resetForm() {
    setName('');
    setDescription('');
    setAddress('');
    setPhones(['']);
    setEmail('');
    setCategoryId('');
    setCoords({});
    setShowNewCat(false);
    setNewCatName('');
    setEditing(null);
    setShowMap(false);
    setPhotoUrl('');
    setPhotoPreview(null);
    setPhotoUploading(false);
  }

  function toggleForm() {
    if (showForm) {
      resetForm();
      setShowForm(false);
      setError(null);
    } else {
      resetForm();
      setShowForm(true);
    }
  }

  function startEdit(b: Business) {
    setEditing(b);
    setName(b.name);
    setDescription(b.description ?? '');
    setAddress(b.address ?? '');
    setPhones((b.phones?.length ? b.phones : b.phone ? [b.phone] : ['']).slice(0, 10));
    setEmail(b.email ?? '');
    setCategoryId(b.categoryId ?? '');
    setCoords({ latitude: b.latitude ?? undefined, longitude: b.longitude ?? undefined });
    setShowNewCat(false);
    setError(null);
    setShowForm(true);
    setPhotoUrl(b.photoUrl ?? '');
    setPhotoPreview(null);
    setPhotoUploading(false);
  }

  async function saveBusiness() {
    setBusy(true);
    setError(null);
    try {
      const body: Record<string, unknown> = { name };
      if (description || editing) body.description = description;
      if (address || editing) body.address = address;
      const cleanedPhones = phones.map((p) => p.trim()).filter(Boolean).slice(0, 10);
      if (editing || cleanedPhones.length > 0) body.phones = cleanedPhones;
      if (editing) body.email = email.trim() || null;
      else if (email.trim()) body.email = email.trim();
      if (photoUrl.trim()) body.photoUrl = photoUrl.trim();
      else if (editing) body.photoUrl = null;
      if (categoryId) body.categoryId = categoryId;
      if (coords.latitude !== undefined) body.latitude = coords.latitude;
      if (coords.longitude !== undefined) body.longitude = coords.longitude;
      if (editing) {
        await api(`/businesses/${editing.id}`, { method: 'PATCH', body, auth: true });
        resetForm();
        setShowForm(false);
        await load();
      } else {
        const res = await api<{ business: Business }>('/businesses', { method: 'POST', body, auth: true });
        resetForm();
        setShowForm(false);
        router.push(`/my-businesses/${res.business.id}`);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : editing ? 'No se pudo guardar' : 'No se pudo crear');
    } finally {
      setBusy(false);
    }
  }

  async function locateMe() {
    setError(null);
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') {
        setError('No se concedió permiso de ubicación');
        return;
      }
      const pos = await Location.getCurrentPositionAsync({});
      const [match] = await Location.reverseGeocodeAsync({
        latitude: pos.coords.latitude,
        longitude: pos.coords.longitude,
      });
      if (match) {
        const parts = [match.street, match.city, match.region, match.country].filter(Boolean);
        setAddress(parts.join(', ') || `${pos.coords.latitude.toFixed(4)}, ${pos.coords.longitude.toFixed(4)}`);
      } else {
        setAddress(`${pos.coords.latitude.toFixed(4)}, ${pos.coords.longitude.toFixed(4)}`);
      }
      setCoords({ latitude: pos.coords.latitude, longitude: pos.coords.longitude });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo obtener la ubicación');
    }
  }

  async function createCategory() {
    setBusy(true);
    setError(null);
    try {
      const res = await api<{ category: Category }>('/categories', {
        method: 'POST',
        auth: true,
        body: { name: newCatName.trim(), kind: 'negocio' },
      });
      setCategories((prev) => [...prev, res.category].sort((a, b) => a.name.localeCompare(b.name)));
      setCategoryId(res.category.id);
      setShowNewCat(false);
      setNewCatName('');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo crear el tipo de negocio');
    } finally {
      setBusy(false);
    }
  }

  async function pickPhoto() {
    try {
      if (Platform.OS !== 'android') {
        const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (!perm.granted) {
          setError('Necesitas permitir el acceso a la galería para subir fotos');
          return;
        }
      }
      const result = await withTimeout(
        ImagePicker.launchImageLibraryAsync({
          mediaTypes: ['images'],
          allowsEditing: false,
          quality: 0.9,
        }),
        120000,
        'No se pudo abrir la galería (timeout)',
      );
      if (result.canceled || !result.assets?.length) {
        setError('No se seleccionó ninguna foto');
        return;
      }
      const asset = result.assets[0];
      let upload: { uri: string; name: string; type: string };
      try {
        const manipulated = await withTimeout(
          ImageManipulator.manipulateAsync(
            asset.uri,
            [{ resize: { width: 1920 } }],
            { compress: 0.8, format: ImageManipulator.SaveFormat.JPEG },
          ),
          8000,
          'No se pudo procesar la imagen',
        );
        upload = { uri: manipulated.uri, name: 'negocio.jpg', type: 'image/jpeg' };
      } catch {
        upload = { uri: asset.uri, name: asset.fileName ?? 'negocio.jpg', type: asset.mimeType ?? 'image/jpeg' };
      }
      setPhotoPreview(upload.uri);
      setPhotoUploading(true);
      setError(null);
      const body = new Uint8Array(
        Platform.OS === 'web'
          ? await (await fetch(upload.uri)).arrayBuffer()
          : await new File(upload.uri).arrayBuffer(),
      );
      const res = await api<{ url: string }>('/uploads', {
        method: 'POST',
        body,
        contentType: upload.type,
        auth: true,
        timeout: 45000,
      });
      if (!res.url || !/^(https?:\/\/|\/)/i.test(res.url)) {
        throw new Error('El servidor no devolvió una URL de foto válida');
      }
      setPhotoUrl(res.url);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo subir la foto');
    } finally {
      setPhotoUploading(false);
    }
  }

  if (!session) {
    return <Redirect href="/login" />;
  }
  if (session.user.role !== 'productor') {
    return <Redirect href="/" />;
  }

  async function toggleActive(b: Business) {
    await api(`/businesses/${b.id}`, {
      method: b.active ? 'DELETE' : 'PATCH',
      body: b.active ? undefined : { active: true },
      auth: true,
    });
    await load();
  }

  const chipOptions = [
    { id: '', label: 'Sin tipo de negocio' },
    ...categories.map((c) => ({ id: c.id, label: c.name })),
  ];

  return (
    <Screen>
      <ScrollView contentContainerStyle={{ paddingBottom: 24 }} keyboardShouldPersistTaps="handled">
      {error && <Alert kind="error">{error}</Alert>}
      <Button
        title={showForm ? 'Cancelar' : '+ Nuevo negocio'}
        variant={showForm ? 'ghost' : 'primary'}
        onPress={toggleForm}
      />

      {showForm && (
        <Card className="mt-3">
          <Text className="text-base font-bold text-ink dark:text-slate-100">
            {editing ? 'Editar negocio' : 'Nuevo negocio'}
          </Text>
          {photoUrl.trim() ? (
            <Image
              source={{ uri: mediaUrl(photoUrl) ?? '' }}
              className="w-full rounded-[10px] border border-edge dark:border-slate-700"
              style={{ height: 140 }}
            />
          ) : null}
          <TextField label="Nombre *" value={name} onChangeText={setName} />
          <TextField label="Descripción" value={description} onChangeText={setDescription} maxLength={500} />
          <TextField label="Dirección" value={address} onChangeText={setAddress} />
          <Text className="mt-1 text-[13px] font-semibold text-muted dark:text-slate-400">Teléfonos</Text>
          {phones.map((value, index) => (
            <View key={index} className="flex-row items-end gap-2">
              <View className="flex-1">
                <TextInput
                  className="rounded-xl border border-edge dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2.5 text-base text-ink dark:text-slate-100"
                  placeholderTextColor={colors.muted}
                  value={value}
                  onChangeText={(next) =>
                    setPhones((prev) => prev.map((p, i) => (i === index ? next : p)))
                  }
                  maxLength={30}
                  keyboardType="phone-pad"
                  placeholder={`Teléfono ${index + 1}`}
                />
              </View>
              {phones.length > 1 && (
                <Pressable
                  onPress={() => setPhones((prev) => prev.filter((_, i) => i !== index))}
                  className="mb-3.5"
                >
                  <Text className="font-semibold text-red-600 dark:text-red-400">Quitar</Text>
                </Pressable>
              )}
            </View>
          ))}
          {phones.length < 10 && (
            <Pressable
              onPress={() => setPhones((prev) => [...prev, ''])}
              className="mb-2 self-start"
            >
              <Text className="font-semibold text-brand-700 dark:text-emerald-300">+ Otro teléfono</Text>
            </Pressable>
          )}
          <TextField
            label="Correo (opcional)"
            value={email}
            onChangeText={setEmail}
            maxLength={200}
            keyboardType="email-address"
            autoCapitalize="none"
            placeholder="negocio@correo.com"
          />
          <View className="flex-row flex-wrap gap-2">
            {Platform.OS !== 'web' && (
              <Pressable
                className={`self-start rounded-xl px-3.5 py-2.5 active:opacity-70 ${
                  showMap ? 'bg-brand-50 dark:bg-emerald-950/60' : 'border border-edge dark:border-slate-700 bg-white dark:bg-slate-800'
                }`}
                onPress={() => setShowMap((v) => !v)}
              >
                <Text className={`font-bold ${showMap ? 'text-brand-700 dark:text-emerald-300' : 'text-brand-700 dark:text-emerald-300'}`}>
                  {showMap ? 'Ocultar mapa' : 'Elegir en el mapa'}
                </Text>
              </Pressable>
            )}
            <Pressable
              className="self-start rounded-xl border border-edge dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2.5 active:opacity-70"
              onPress={() => void locateMe()}
            >
              <Text className="font-bold text-brand-700 dark:text-emerald-300">Usar mi ubicación (GPS)</Text>
            </Pressable>
          </View>
          {showMap && Platform.OS !== 'web' && (
            <MapPicker
              coords={coords}
              onPick={(pick) => {
                setAddress(pick.address);
                setCoords({ latitude: pick.latitude, longitude: pick.longitude });
                setShowMap(false);
              }}
            />
          )}
          {(coords.latitude !== undefined || coords.longitude !== undefined) && (
            <Text className="text-sm text-muted dark:text-slate-400">
              Ubicación fijada ({coords.latitude?.toFixed(4)}, {coords.longitude?.toFixed(4)})
            </Text>
          )}
          <Text className="mt-1 text-[13px] font-semibold text-muted dark:text-slate-400">Foto del negocio</Text>
          <View className="mb-1 gap-2.5">
            <Pressable
              className={`self-start rounded-xl bg-brand-600 px-3.5 py-2.5 active:opacity-70 ${
                photoUploading ? 'opacity-60' : ''
              }`}
              onPress={() => void pickPhoto()}
              disabled={photoUploading}
            >
              <Text className="font-bold text-white">
                {photoUploading ? 'Subiendo…' : 'Seleccionar foto'}
              </Text>
            </Pressable>
            {photoUrl.trim() || photoPreview ? (
              <View className="flex-row items-center gap-3">
                <Image
                  source={{ uri: photoPreview ?? mediaUrl(photoUrl) ?? '' }}
                  className="rounded-[10px] border border-edge dark:border-slate-700"
                  style={{ width: 88, height: 66 }}
                />
                <Pressable
                  onPress={() => {
                    setPhotoUrl('');
                    setPhotoPreview(null);
                  }}
                >
                  <Text className="font-semibold text-red-600 dark:text-red-400">Quitar</Text>
                </Pressable>
              </View>
            ) : null}
          </View>
          <Text className="mt-1 text-[13px] font-semibold text-muted dark:text-slate-400">Tipo de negocio</Text>
          <View className="flex-row flex-wrap gap-2">
            {chipOptions.map((option) => {
              const active = categoryId === option.id;
              return (
                <Pressable
                  key={option.id || 'none'}
                  className={`rounded-full border px-2.5 py-1.5 active:opacity-70 ${
                    active ? 'border-brand-600 bg-brand-600' : 'border-edge dark:border-slate-700 bg-white dark:bg-slate-800'
                  }`}
                  onPress={() => setCategoryId(option.id)}
                >
                  <Text className={`text-[13px] ${active ? 'text-white' : 'text-muted dark:text-slate-400'}`}>
                    {option.label}
                  </Text>
                </Pressable>
              );
            })}
            <Pressable
              className={`rounded-full border px-2.5 py-1.5 active:opacity-70 ${
                showNewCat ? 'border-brand-600 bg-brand-600' : 'border-edge dark:border-slate-700 bg-white dark:bg-slate-800'
              }`}
              onPress={() => {
                setShowNewCat((v) => !v);
                setNewCatName('');
              }}
            >
              <Text className={`text-[13px] ${showNewCat ? 'text-white' : 'text-muted dark:text-slate-400'}`}>+ Nueva</Text>
            </Pressable>
          </View>
          {showNewCat && (
            <>
              <TextField
                label="Nuevo tipo de negocio"
                value={newCatName}
                onChangeText={setNewCatName}
                placeholder="Ej. Panadería"
              />
              <Button
                title={busy ? 'Creando…' : 'Crear tipo de negocio'}
                variant="secondary"
                onPress={() => void createCategory()}
                disabled={busy || !newCatName.trim()}
              />
            </>
          )}
          <Button
            title={busy ? 'Guardando…' : editing ? 'Guardar cambios' : 'Crear negocio'}
            onPress={() => void saveBusiness()}
            disabled={busy || !name.trim()}
          />
        </Card>
      )}

      {loading ? (
        <Loading />
      ) : items.length === 0 ? (
        <EmptyState message="Aún no tienes negocios. ¡Crea el primero!" />
      ) : (
        <View className="pt-3">
          {items.map((item) => (
            <View key={item.id} className="mb-2.5 gap-1 rounded-2xl border border-edge dark:border-slate-700 bg-white dark:bg-slate-800 p-3.5">
              <View className="flex-row items-center justify-between">
                <Text className="text-[17px] font-bold text-ink dark:text-slate-100">{item.name}</Text>
                <View
                  className={`rounded-full px-2.5 py-0.5 ${
                    item.active ? 'bg-brand-50 dark:bg-emerald-950/60' : 'bg-red-50 dark:bg-red-950/60'
                  }`}
                >
                  <Text
                    className={`text-xs font-semibold ${
                      item.active ? 'text-brand-700 dark:text-emerald-300' : 'text-red-700 dark:text-red-300'
                    }`}
                  >
                    {item.active ? 'activo' : 'inactivo'}
                  </Text>
                </View>
              </View>
              {item.photoUrl ? (
                <Image
                  source={{ uri: mediaUrl(item.photoUrl) ?? '' }}
                  className="w-full rounded-[10px] border border-edge dark:border-slate-700"
                  style={{ height: 120 }}
                />
              ) : null}
              {item.description ? <Text className="text-muted dark:text-slate-400">{item.description}</Text> : null}
              {item.address ? <Text className="text-muted dark:text-slate-400">{item.address}</Text> : null}
              {item.phones?.length
                ? item.phones.map((phone) => (
                    <Text key={phone} className="text-muted dark:text-slate-400">
                      ☎️ {phone}
                    </Text>
                  ))
                : item.phone
                  ? <Text className="text-muted dark:text-slate-400">☎️ {item.phone}</Text>
                  : null}
              <Text className="text-muted dark:text-slate-400">
                {item.itemsCount ?? 0} producto{item.itemsCount === 1 ? '' : 's'}
              </Text>
              <View className="mt-2 flex-row flex-wrap gap-2">
                <Pressable
                  className="rounded-lg bg-brand-600 px-3 py-2 active:opacity-70"
                  onPress={() => router.push(`/my-businesses/${item.id}`)}
                >
                  <Text className="font-semibold text-white">Gestionar</Text>
                </Pressable>
                <Pressable
                  className="rounded-lg px-3 py-2 active:opacity-70"
                  onPress={() => startEdit(item)}
                >
                  <Text className="font-semibold text-muted dark:text-slate-400">Editar</Text>
                </Pressable>
                <Pressable
                  className="rounded-lg px-3 py-2 active:opacity-70"
                  onPress={() => void toggleActive(item)}
                >
                  <Text className="font-semibold text-muted dark:text-slate-400">
                    {item.active ? 'Desactivar' : 'Activar'}
                  </Text>
                </Pressable>
              </View>
            </View>
          ))}
        </View>
      )}
      </ScrollView>
    </Screen>
  );
}
