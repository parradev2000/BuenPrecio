import { useCallback, useEffect, useRef, useState } from 'react';
import { Image, Platform, Pressable, ScrollView, Text, View } from 'react-native';
import { Redirect, useLocalSearchParams } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import * as ImageManipulator from 'expo-image-manipulator';
import { File } from 'expo-file-system';
import { api } from '../../src/api/client';
import type { Business, BusinessItem, ItemType, ProductCategory } from '../../src/api/types';
import { Alert, Button, Card, EmptyState, Loading, Screen, TextField } from '../../src/components/ui';
import { useAuth } from '../../src/context/AuthContext';
import { formatPrice, mediaUrl } from '../../src/lib/format';
import { withTimeout } from '../../src/lib/withTimeout';
import { PhotoLightbox } from '../../src/components/PhotoLightbox';

const ITEM_UNITS = ['unidad', 'kg', 'litro', 'paquete'] as const;

function Choice({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) {
  return (
    <Pressable
      className={`rounded-full border px-2.5 py-1.5 active:opacity-70 ${
        active ? 'border-brand-600 bg-brand-600' : 'border-edge dark:border-slate-700 bg-white dark:bg-slate-800'
      }`}
      onPress={onPress}
    >
      <Text className={`text-[13px] ${active ? 'text-white' : 'text-muted dark:text-slate-400'}`}>{label}</Text>
    </Pressable>
  );
}

export default function BusinessItemsScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { session } = useAuth();
  const [business, setBusiness] = useState<Business | null>(null);
  const [items, setItems] = useState<BusinessItem[]>([]);
  const [productCategories, setProductCategories] = useState<ProductCategory[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<BusinessItem | null>(null);
  const [type, setType] = useState<ItemType>('producto');
  const [unit, setUnit] = useState<string>('unidad');
  const [name, setName] = useState('');
  const [price, setPrice] = useState('');
  const [photoUrl, setPhotoUrl] = useState('');
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [photoUploading, setPhotoUploading] = useState(false);
  const [previewUri, setPreviewUri] = useState<string | null>(null);
  const [categoryId, setCategoryId] = useState('');
  const [newCategoryOpen, setNewCategoryOpen] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState('');
  const [busy, setBusy] = useState(false);

  const scrollRef = useRef<ScrollView | null>(null);

  function scrollToForm() {
    scrollRef.current?.scrollTo({ y: 0, animated: true });
  }

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [res, cats] = await Promise.all([
        api<{ business: Business & { items: BusinessItem[] } }>(`/businesses/${id}`, { auth: true }),
        api<{ items: ProductCategory[] }>('/product-categories'),
      ]);
      setBusiness(res.business);
      setItems(res.business.items ?? []);
      setProductCategories(cats.items);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo cargar');
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!session) {
    return <Redirect href="/login" />;
  }
  if (session.user.role !== 'productor') {
    return <Redirect href="/" />;
  }

  async function addItem() {
    const parsedPrice = Number(price);
    if (!name.trim() || !Number.isFinite(parsedPrice) || parsedPrice <= 0) {
      setError('Escribe nombre y un precio mayor a 0');
      return;
    }
    if (!categoryId && !(newCategoryOpen && newCategoryName.trim())) {
      setError('Selecciona una categoría o crea una nueva');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const body: Record<string, unknown> = { type, name: name.trim(), price: parsedPrice };
      if (newCategoryOpen && newCategoryName.trim()) body.newCategoryName = newCategoryName.trim();
      else body.categoryId = categoryId;
      if (type === 'producto') {
        body.unit = unit || 'unidad';
      } else {
        body.unit = null;
      }
      if (photoUrl.trim()) body.photoUrl = photoUrl.trim();
      else if (editing) body.photoUrl = null;
      if (editing) {
        await api(`/items/${editing.id}`, { method: 'PATCH', body, auth: true });
      } else {
        await api(`/businesses/${id}/items`, { method: 'POST', body, auth: true });
      }
      setName('');
      setPrice('');
      setPhotoUrl('');
      setPhotoPreview(null);
      setCategoryId('');
      setNewCategoryOpen(false);
      setNewCategoryName('');
      setEditing(null);
      setFormOpen(false);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo guardar el producto');
    } finally {
      setBusy(false);
    }
  }

  function startEdit(item: BusinessItem) {
    setEditing(item);
    setType(item.type);
    setUnit(item.unit ?? 'unidad');
    setName(item.name);
    setPrice(String(item.price));
    setPhotoUrl(item.photoUrl ?? '');
    setPhotoPreview(null);
    setCategoryId(item.categoryId ?? '');
    setNewCategoryOpen(false);
    setNewCategoryName('');
    setFormOpen(true);
    setError(null);
    scrollToForm();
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
        upload = { uri: manipulated.uri, name: 'producto.jpg', type: 'image/jpeg' };
      } catch {
        upload = { uri: asset.uri, name: asset.fileName ?? 'producto.jpg', type: asset.mimeType ?? 'image/jpeg' };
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

  async function toggleAvailable(item: BusinessItem) {
    await api(`/items/${item.id}`, { method: 'PATCH', body: { available: !item.available }, auth: true });
    await load();
  }

  async function removeItem(item: BusinessItem) {
    await api(`/items/${item.id}`, { method: 'DELETE', auth: true });
    await load();
  }

  return (
    <Screen>
      <ScrollView
        ref={scrollRef}
        contentContainerStyle={{ paddingBottom: 24 }}
        keyboardShouldPersistTaps="handled"
      >
      {error && <Alert kind="error">{error}</Alert>}
      {business && (
        <Text className="mb-3 text-muted dark:text-slate-400">
          {business.name} · {business.active ? 'activo' : 'inactivo'}
        </Text>
      )}
      <Button
        title={formOpen ? 'Cancelar' : '+ Nuevo producto'}
        variant={formOpen ? 'ghost' : 'primary'}
        onPress={() => {
          setFormOpen((v) => !v);
          setEditing(null);
          setPhotoPreview(null);
          scrollToForm();
        }}
      />

      {formOpen && (
        <Card className="mt-3">
          <Text className="mb-1 text-lg font-bold text-ink dark:text-slate-100">
            {editing ? 'Editar producto' : 'Nuevo producto'}
          </Text>
          <View className="flex-row gap-2">
            <Pressable
              className={`flex-1 rounded-lg border py-2 active:opacity-70 ${
                type === 'producto' ? 'border-brand-600 bg-brand-600' : 'border-edge dark:border-slate-700 bg-white dark:bg-slate-800'
              }`}
              onPress={() => setType('producto')}
            >
              <Text className={`text-center font-semibold ${type === 'producto' ? 'text-white' : 'text-muted dark:text-slate-400'}`}>
                Producto
              </Text>
            </Pressable>
            <Pressable
              className={`flex-1 rounded-lg border py-2 active:opacity-70 ${
                type === 'servicio' ? 'border-brand-600 bg-brand-600' : 'border-edge dark:border-slate-700 bg-white dark:bg-slate-800'
              }`}
              onPress={() => setType('servicio')}
            >
              <Text className={`text-center font-semibold ${type === 'servicio' ? 'text-white' : 'text-muted dark:text-slate-400'}`}>
                Servicio
              </Text>
            </Pressable>
          </View>
          {type === 'producto' && (
            <View className="flex-row flex-wrap gap-2">
              {ITEM_UNITS.map((u) => (
                <Choice key={u} label={u} active={unit === u} onPress={() => setUnit(u)} />
              ))}
            </View>
          )}
          <TextField label="Nombre *" value={name} onChangeText={setName} placeholder="Ej. Café con leche" />
          <Text className="mt-1 text-[13px] font-semibold text-muted dark:text-slate-400">Categoría *</Text>
          <View className="flex-row flex-wrap gap-2">
            {productCategories.map((c) => (
              <Choice
                key={c.id}
                label={c.name}
                active={categoryId === c.id}
                onPress={() => {
                  setCategoryId(c.id);
                  setNewCategoryOpen(false);
                }}
              />
            ))}
            <Choice
              label="+ Nueva"
              active={newCategoryOpen}
              onPress={() => {
                setNewCategoryOpen((v) => !v);
                setCategoryId('');
                setNewCategoryName('');
              }}
            />
          </View>
          {newCategoryOpen && (
            <TextField
              label="Nueva categoría *"
              value={newCategoryName}
              onChangeText={setNewCategoryName}
              placeholder="Ej. Panadería"
            />
          )}
          <TextField
            label="Precio (CUP) *"
            value={price}
            onChangeText={setPrice}
            keyboardType="numeric"
          />
          <Text className="mt-1 text-[13px] font-semibold text-muted dark:text-slate-400">Foto (opcional)</Text>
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
                <Pressable onPress={() => photoPreview ? setPreviewUri(photoPreview) : setPreviewUri(mediaUrl(photoUrl))}>
                  <Image
                    source={{ uri: photoPreview ?? mediaUrl(photoUrl) ?? '' }}
                    className="rounded-[10px] border border-edge dark:border-slate-700"
                    style={{ width: 72, height: 72 }}
                  />
                </Pressable>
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
          <Button
            title={busy ? 'Guardando…' : editing ? 'Guardar cambios' : 'Agregar producto'}
            onPress={() => void addItem()}
            disabled={busy}
          />
        </Card>
      )}

      {loading ? (
        <Loading />
      ) : items.length === 0 && !formOpen ? (
        <EmptyState message="Este negocio todavía no tiene productos." />
      ) : (
        <View className="pt-3">
          {items.map((item) => (
            <View
              key={item.id}
              className={`mb-2 flex-row items-center justify-between rounded-2xl border border-edge dark:border-slate-700 bg-white dark:bg-slate-800 p-3.5 ${
                item.available ? '' : 'opacity-55'
              }`}
            >
              <View className={item.photoUrl ? 'shrink flex-row items-center gap-2.5' : 'shrink gap-0.5'}>
                {item.photoUrl ? (
                  <Pressable onPress={() => setPreviewUri(mediaUrl(item.photoUrl))}>
                    <Image
                      source={{ uri: mediaUrl(item.photoUrl) ?? '' }}
                      className="rounded-lg"
                      style={{ width: 52, height: 52 }}
                    />
                  </Pressable>
                ) : null}
                <View className="shrink">
                  <Text className="text-base font-semibold text-ink dark:text-slate-100">{item.name}</Text>
                  <Text className="text-muted dark:text-slate-400">
                    {item.type === 'servicio' ? 'servicio' : item.unit ?? 'unidad'}
                    {!item.available ? ' · oculto' : ''}
                  </Text>
                </View>
              </View>
              <View className="items-end gap-1.5">
                <Text className="text-base font-bold text-brand-700 dark:text-emerald-300">{formatPrice(item.price)}</Text>
                <Pressable className="self-end" onPress={() => startEdit(item)}>
                  <Text className="font-semibold text-muted dark:text-slate-400">Editar</Text>
                </Pressable>
                <Pressable className="self-end" onPress={() => void toggleAvailable(item)}>
                  <Text className="font-semibold text-muted dark:text-slate-400">
                    {item.available ? 'Ocultar' : 'Mostrar'}
                  </Text>
                </Pressable>
                <Pressable
                  className="self-end rounded-lg bg-red-600 px-2.5 py-1.5 active:opacity-70"
                  onPress={() => void removeItem(item)}
                >
                  <Text className="font-semibold text-white">Borrar</Text>
                </Pressable>
              </View>
            </View>
          ))}
        </View>
      )}
      </ScrollView>
      <PhotoLightbox uri={previewUri} onClose={() => setPreviewUri(null)} />
    </Screen>
  );
}
