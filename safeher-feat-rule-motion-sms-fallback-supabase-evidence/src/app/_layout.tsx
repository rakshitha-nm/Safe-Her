import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { ScrollView, StyleSheet, Text, useColorScheme } from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAutoResumeMonitoring } from '@/hooks/useAutoResumeMonitoring';
import { useCaretakerSync } from '@/hooks/useCaretakerSync';
import { useEmergencyRecording } from '@/hooks/useEmergencyRecording';
import { useEmergencyNavigation } from '@/hooks/useEmergencyNavigation';
import { useUserDataSync } from '@/hooks/useUserDataSync';
import { useAuthStore } from '@/store/authStore';
import { palettes, spacing, typography } from '@/theme/tokens';

SplashScreen.preventAutoHideAsync().catch(() => {
  // Splash may already be hidden on a Fast Refresh pass; not an error.
});

export default function RootLayout() {
  const status = useAuthStore((s) => s.status);
  const role = useAuthStore((s) => s.role);
  const configError = useAuthStore((s) => s.configError);
  const initialize = useAuthStore((s) => s.initialize);

  // Returns the Firebase unsubscribe function, which React uses as cleanup.
  useEffect(() => initialize(), [initialize]);

  useUserDataSync();
  useEmergencyNavigation();
  useAutoResumeMonitoring();
  useEmergencyRecording();
  // Everything above acts only for a signed-in *user* (see selectUserUid); a
  // caretaker's phone never monitors, records or raises an emergency.
  useCaretakerSync();

  useEffect(() => {
    if (status !== 'initialising') SplashScreen.hideAsync().catch(() => {});
  }, [status]);

  return (
    <SafeAreaProvider>
      <StatusBarForScheme />
      {status === 'initialising' ? null : configError ? (
        <ConfigurationError message={configError} />
      ) : (
        <Stack screenOptions={{ headerShown: false }}>
          <Stack.Protected guard={status === 'signedIn' && role === 'user'}>
            <Stack.Screen name="(tabs)" />
            <Stack.Screen name="emergency" />
            <Stack.Screen name="contact" options={{ presentation: 'modal' }} />
            <Stack.Screen name="profile" options={{ presentation: 'modal' }} />
            <Stack.Screen name="debug" options={{ presentation: 'modal' }} />
            <Stack.Screen name="privacy" options={{ presentation: 'modal' }} />
            <Stack.Screen name="safe-mode" options={{ presentation: 'modal' }} />
            <Stack.Screen name="event" options={{ presentation: 'modal' }} />
            <Stack.Screen name="family" options={{ presentation: 'modal' }} />
          </Stack.Protected>
          <Stack.Protected guard={status === 'signedIn' && role === 'caretaker'}>
            <Stack.Screen name="(caretaker)" />
            <Stack.Screen name="caretaker" options={{ presentation: 'modal' }} />
          </Stack.Protected>
          <Stack.Protected guard={status !== 'signedIn'}>
            <Stack.Screen name="(auth)" />
          </Stack.Protected>
        </Stack>
      )}
    </SafeAreaProvider>
  );
}

function StatusBarForScheme() {
  const scheme = useColorScheme();
  return <StatusBar style={scheme === 'dark' ? 'light' : 'dark'} />;
}

/**
 * Shown when .env is missing or incomplete. A blank screen or a raw Firebase
 * stack trace would send someone hunting; this states the fix.
 */
function ConfigurationError({ message }: { message: string }) {
  const scheme = useColorScheme();
  const c = palettes[scheme === 'dark' ? 'dark' : 'light'];
  const insets = useSafeAreaInsets();

  return (
    <ScrollView
      style={{ backgroundColor: c.ground }}
      contentContainerStyle={[
        styles.errorWrap,
        { paddingTop: insets.top + spacing.xxxl, paddingBottom: insets.bottom + spacing.xl },
      ]}
    >
      <Text style={[styles.errorTitle, { color: c.critical }]}>Setup required</Text>
      <Text style={[styles.errorBody, { color: c.ink }]}>{message}</Text>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  errorWrap: { flexGrow: 1, gap: spacing.lg, paddingHorizontal: spacing.xl },
  errorTitle: { fontSize: typography.title.fontSize, fontWeight: '700' },
  errorBody: { fontSize: typography.body.fontSize, lineHeight: 22 },
});
