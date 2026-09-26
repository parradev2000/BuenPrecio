import { Component, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import * as Location from 'expo-location';
import type { CameraRef, PressEvent } from '@maplibre/maplibre-react-native';

export type MapPick = { latitude: number; longitude: number; address: string };

type MapPickerProps = {
  coords?: { latitude?: number; longitude?: number };
  onPick: (pick: MapPick) => void;
};

const CUBA_CENTER = [ -79.3, 21.6 ] as const;
const MAP_STYLE_URL = 'https://tiles.openfreemap.org/styles/liberty';

const UNAVAILABLE_HINT =
  'El mapa no está disponible aquí. Requiere un build de desarrollo (no se incluye en Expo Go).';

async function addressFor(lat: number, lng: number): Promise<string> {
  try {
    const [match] = await Location.reverseGeocodeAsync({ latitude: lat, longitude: lng });
    if (match) {
      const parts = [match.street, match.city, match.region, match.country].filter(Boolean);
      if (parts.length > 0) return parts.join(', ');
    }
  } catch {
    // sin geocodificación
  }
  return `${lat.toFixed(4)}, ${lng.toFixed(4)}`;
}

class MapErrorBoundary extends Component<{ fallback: ReactNode; children?: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

export function MapPicker({ coords, onPick }: MapPickerProps) {
  const [maplibre, setMaplibre] = useState<typeof import('@maplibre/maplibre-react-native') | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [pin, setPin] = useState<{ latitude: number; longitude: number }>(
    coords?.latitude !== undefined && coords.longitude !== undefined
      ? { latitude: coords.latitude, longitude: coords.longitude }
      : { latitude: CUBA_CENTER[1], longitude: CUBA_CENTER[0] },
  );
  const [error, setError] = useState<string | null>(null);
  const cameraRef = useRef<CameraRef | null>(null);

  useEffect(() => {
    if (Platform.OS === 'web') return;
    let active = true;
    import('@maplibre/maplibre-react-native')
      .then((m) => {
        if (active) setMaplibre(m);
      })
      .catch(() => {
        if (active) setLoadFailed(true);
      });
    return () => {
      active = false;
    };
  }, []);

  const pick = useCallback(
    async (c: { latitude: number; longitude: number }) => {
      setPin(c);
      const address = await addressFor(c.latitude, c.longitude);
      onPick({ latitude: c.latitude, longitude: c.longitude, address });
    },
    [onPick],
  );

  const locateMe = useCallback(async () => {
    setError(null);
    try {
      const perm = await Location.requestForegroundPermissionsAsync();
      if (perm.status !== 'granted') {
        setError('Activa la ubicación en los permisos de la aplicación');
        return;
      }
      const pos = await Location.getCurrentPositionAsync({});
      await pick({ latitude: pos.coords.latitude, longitude: pos.coords.longitude });
      void cameraRef.current?.setStop({
        center: [pos.coords.longitude, pos.coords.latitude],
        zoom: 15,
        duration: 400,
      });
    } catch {
      setError('No se pudo obtener tu ubicación');
    }
  }, [pick]);

  if (Platform.OS === 'web') {
    return null;
  }

  if (loadFailed) {
    return (
      <View className="mb-2 flex-row items-center rounded-2xl border border-edge dark:border-slate-700 bg-white dark:bg-slate-800 p-3.5">
        <Text className="flex-1 text-sm text-muted dark:text-slate-400">{UNAVAILABLE_HINT}</Text>
      </View>
    );
  }

  if (!maplibre) {
    return (
      <View style={styles.mapBox}>
        <ActivityIndicator />
      </View>
    );
  }

  const Map = maplibre.Map;
  const Camera = maplibre.Camera;
  const Marker = maplibre.Marker;

  const hasCoords = coords?.latitude !== undefined && coords.longitude !== undefined;

  return (
    <View className="mb-2 gap-2">
      <MapErrorBoundary
        fallback={
          <View className="flex-row items-center rounded-2xl border border-edge dark:border-slate-700 bg-white dark:bg-slate-800 p-3.5">
            <Text className="flex-1 text-sm text-muted dark:text-slate-400">{UNAVAILABLE_HINT}</Text>
          </View>
        }
      >
        <View style={styles.mapBox} className="overflow-hidden rounded-2xl border border-edge dark:border-slate-700">
          <Map
            style={StyleSheet.absoluteFill}
            mapStyle={MAP_STYLE_URL}
            onPress={(e) => {
              const event = e.nativeEvent as PressEvent;
              const [lng, lat] = event.lngLat;
              void pick({ latitude: lat, longitude: lng });
            }}
          >
            <Camera
              ref={(r) => {
                cameraRef.current = r ?? null;
              }}
              initialViewState={{
                center: hasCoords ? [coords.longitude as number, coords.latitude as number] : [...CUBA_CENTER],
                zoom: hasCoords ? 15 : 6,
              }}
              minZoom={5}
              maxZoom={19}
            />
            <Marker id="pin" lngLat={[pin.longitude, pin.latitude]} anchor="bottom">
              <View style={{ alignItems: 'center' }}>
                <View
                  style={{
                    width: 22,
                    height: 22,
                    borderRadius: 11,
                    backgroundColor: '#e11d48',
                    borderWidth: 2,
                    borderColor: '#ffffff',
                  }}
                />
                <View style={{ width: 2, height: 9, backgroundColor: '#e11d48' }} />
              </View>
            </Marker>
          </Map>
        </View>
      </MapErrorBoundary>
      <View className="flex-row items-center justify-between">
        <Pressable
          className="rounded-lg border border-edge dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 active:opacity-70"
          onPress={() => void locateMe()}
        >
          <Text className="font-semibold text-muted dark:text-slate-400">Mi ubicación</Text>
        </Pressable>
        <Text className="text-sm text-muted dark:text-slate-400">
          Pin fijado ({pin.latitude.toFixed(4)}, {pin.longitude.toFixed(4)})
        </Text>
      </View>
      {error ? <Text className="text-sm text-red-600 dark:text-red-400">{error}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  mapBox: {
    height: 250,
  },
});