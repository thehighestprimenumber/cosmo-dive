import { router, useLocalSearchParams } from 'expo-router';
import * as Location from 'expo-location';
import { useMemo, useRef, useState } from 'react';
import { Alert, Linking, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { WebView } from 'react-native-webview';
import { formatKm } from '../domain/format';
import { DEFAULT_CENTER, routeCircles } from '../domain/routeMap';
import { useApp } from '../state/AppState';
import { Button, styles } from '../ui/components';
import { routeMapHtml } from '../ui/routeMapHtml';
import { colors } from '../ui/theme';

/**
 * The long walk on a map: tap where you start, and the circles show how far
 * you can go (out and back: turn at the orange one; a loop: about the green one).
 */
export default function RouteMapScreen() {
  const { km: kmParam } = useLocalSearchParams<{ km: string }>();
  const km = Number(kmParam) || 10;
  const { settings, updateSettings } = useApp();
  const circles = routeCircles(km);
  // Built once: later taps move the circles inside the page (no reload).
  const [start] = useState(() => settings?.routeCenter ?? settings?.weatherPlace ?? DEFAULT_CENTER);
  const html = useMemo(() => routeMapHtml(start, circles), [start, circles.turnaroundM]); // eslint-disable-line react-hooks/exhaustive-deps
  const [center, setCenter] = useState(start);
  const known = !!(settings?.routeCenter ?? settings?.weatherPlace);
  const web = useRef<WebView<object>>(null);
  const [locating, setLocating] = useState(false);

  /** Moves the start to where you are now (asks for location the first time). */
  const useMyLocation = async () => {
    setLocating(true);
    try {
      const perm = await Location.requestForegroundPermissionsAsync();
      if (!perm.granted) {
        Alert.alert('Location is off', 'Allow location for Daily Spark to start the circles where you are.', [
          { text: 'Not now' },
          { text: 'Open settings', onPress: () => void Linking.openSettings() },
        ]);
        return;
      }
      const pos =
        (await Location.getLastKnownPositionAsync({ maxAge: 2 * 60_000, requiredAccuracy: 200 })) ??
        (await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }));
      const { latitude: lat, longitude: lon } = pos.coords;
      web.current?.injectJavaScript(`window.setStart(${lat}, ${lon}, true); true;`);
    } catch {
      Alert.alert('Couldn’t find you', 'Check that location is on, or tap the map where you start.');
    } finally {
      setLocating(false);
    }
  };

  return (
    <SafeAreaView style={styles.screen} edges={['top', 'bottom']}>
      <View style={{ paddingHorizontal: 16, paddingTop: 8, paddingBottom: 8 }}>
        <Text style={styles.h2}>🗺️ Long walk: {formatKm(km * 1000)}</Text>
        <Text style={styles.body}>
          <Text style={{ color: '#4aa3ff', fontWeight: '700' }}>┄ {formatKm(circles.oneWayM)}</Text> one way: walk
          there (a café?) and come back by bus or train.{'  '}
          <Text style={{ color: '#ff7a1a', fontWeight: '700' }}>━ {formatKm(circles.turnaroundM)}</Text> out and back:
          turn around at the orange circle.{'  '}
          <Text style={{ color: '#2fbf71', fontWeight: '700' }}>┅ {formatKm(circles.loopM)}</Text> a loop reaches about
          the green one.
        </Text>
        <Text style={styles.hint}>
          {known ? 'Tap the map or 📍 to move the start.' : 'Tap where you start, or 📍 (it’s remembered).'} ☕ shows cafés and
          restaurants along the blue circle. Straight-line distances:
          streets add some, so plan inside the circles.
        </Text>
      </View>
      <WebView
        ref={web}
        originWhitelist={['*']}
        source={{ html, baseUrl: 'https://daily-spark.app/' }}
        style={{ flex: 1, backgroundColor: colors.bg }}
        onMessage={(e) => {
          try {
            const p = JSON.parse(e.nativeEvent.data) as { lat: number; lon: number } | { open: string };
            if ('open' in p) {
              // Only Google Maps links (a place's ratings, photos and menu).
              if (p.open.startsWith('https://www.google.com/maps/')) void Linking.openURL(p.open);
              return;
            }
            setCenter(p);
            void updateSettings({ routeCenter: p });
          } catch {
            // not ours
          }
        }}
      />
      <View style={{ flexDirection: 'row', gap: 8, padding: 12 }}>
        <View style={{ flex: 1 }}>
          <Button variant="secondary" title={locating ? 'Finding you…' : '📍 My location'} onPress={useMyLocation} disabled={locating} />
        </View>
        <View style={{ flex: 1 }}>
          <Button
            variant="secondary"
            title="Open in Maps"
            onPress={() => void Linking.openURL(`geo:${center.lat},${center.lon}?z=13`)}
          />
        </View>
        <View style={{ flex: 1 }}>
          <Button title="Done" onPress={() => router.back()} />
        </View>
      </View>
    </SafeAreaView>
  );
}
