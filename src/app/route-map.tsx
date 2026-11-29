import { router, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { Linking, Text, View } from 'react-native';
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
          {known ? 'Tap the map to move the start.' : 'Tap where you start (it’s remembered).'} ☕ shows cafés and
          restaurants along the blue circle. Straight-line distances:
          streets add some, so plan inside the circles.
        </Text>
      </View>
      <WebView
        originWhitelist={['*']}
        source={{ html, baseUrl: 'https://daily-spark.app/' }}
        style={{ flex: 1, backgroundColor: colors.bg }}
        onMessage={(e) => {
          try {
            const p = JSON.parse(e.nativeEvent.data) as { lat: number; lon: number };
            setCenter(p);
            void updateSettings({ routeCenter: p });
          } catch {
            // not ours
          }
        }}
      />
      <View style={{ flexDirection: 'row', gap: 8, padding: 12 }}>
        <View style={{ flex: 1 }}>
          <Button
            variant="secondary"
            title="Open here in Maps"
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
