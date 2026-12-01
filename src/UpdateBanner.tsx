import React, { useEffect, useState } from 'react';
import { Linking, Platform, Pressable, StyleSheet, View } from 'react-native';
import * as Application from 'expo-application';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { newerApk, parseManifest, type ApkManifest } from './apkVersion';
import { Text } from './Text';
import { colors as c, type } from './theme';

const API_URL = (process.env.EXPO_PUBLIC_EMAIL_API_URL ?? '').replace(/\/$/, '');
const MANIFEST_URL = process.env.EXPO_PUBLIC_APK_MANIFEST_URL || (API_URL ? `${API_URL}/version.json` : '');

/**
 * Offers a new APK when version.json lists a newer build than the one installed. Only on Android
 * release builds of the real app: the preview build and dev builds get their changes another way.
 * A failed or slow check shows nothing; the app never waits on it.
 */
export function UpdateBanner() {
  const insets = useSafeAreaInsets();
  const [offer, setOffer] = useState<ApkManifest | null>(null);

  useEffect(() => {
    if (Platform.OS !== 'android' || __DEV__ || !MANIFEST_URL || Application.applicationId?.endsWith('.preview')) return;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    fetch(MANIFEST_URL, { signal: controller.signal, cache: 'no-store' })
      .then(response => response.ok ? response.json() : null)
      .then(body => setOffer(newerApk(Application.nativeBuildVersion, parseManifest(body))))
      .catch(() => undefined)
      .finally(() => clearTimeout(timer));
    return () => { clearTimeout(timer); controller.abort(); };
  }, []);

  if (!offer) return null;
  return <View accessibilityLiveRegion="polite" style={[s.card, { top: insets.top + 8 }]}>
    <Text style={s.title}>A new version of Ledger is ready</Text>
    <Text style={s.body}>{offer.notes ?? 'Download it and install over this one. Your records stay.'}</Text>
    <View style={s.actions}>
      <Pressable accessibilityRole="button" onPress={() => setOffer(null)} style={({ pressed }) => [s.button, s.secondary, pressed && s.pressed]}>
        <Text style={s.secondaryText}>Later</Text>
      </Pressable>
      <Pressable accessibilityRole="link" onPress={() => { Linking.openURL(offer.url).catch(() => undefined); setOffer(null); }}
        style={({ pressed }) => [s.button, s.primary, pressed && { backgroundColor: c.buttonPressed }]}>
        <Text style={s.primaryText}>Download</Text>
      </Pressable>
    </View>
  </View>;
}

const s = StyleSheet.create({
  card: { position: 'absolute', left: 12, right: 12, zIndex: 10, elevation: 8, backgroundColor: c.raised, borderWidth: 1, borderColor: c.border, borderRadius: 16, padding: 16, gap: 4 },
  title: { ...type.bodyStrong, color: c.ink },
  body: { ...type.label, color: c.muted },
  actions: { flexDirection: 'row', gap: 8, marginTop: 12 },
  button: { flex: 1, minHeight: 44, borderRadius: 999, alignItems: 'center', justifyContent: 'center' },
  secondary: { borderWidth: 1, borderColor: c.outline },
  primary: { backgroundColor: c.button },
  pressed: { backgroundColor: c.raised, opacity: 0.8 },
  secondaryText: { ...type.bodyStrong, color: c.ink },
  primaryText: { ...type.bodyStrong, color: c.onButton },
});
