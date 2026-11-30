import { Stack } from 'expo-router';

export default function AuthLayout() {
  // The welcome screen comes first: it decides whether the person signs in as
  // the user SafeHer protects or as a caretaker.
  return (
    <Stack initialRouteName="welcome" screenOptions={{ headerShown: false }}>
      <Stack.Screen name="welcome" />
      <Stack.Screen name="login" />
      <Stack.Screen name="register" />
      <Stack.Screen name="forgot-password" />
    </Stack>
  );
}
