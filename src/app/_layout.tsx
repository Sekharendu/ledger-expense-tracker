import { Slot } from 'expo-router';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { DMSans_300Light, DMSans_400Regular, DMSans_500Medium, DMSans_700Bold, useFonts } from '@expo-google-fonts/dm-sans';
import { StatusBar, View } from 'react-native';
import { AccountProvider } from '../auth/AccountProvider';
import { colors } from '../theme';
import { UpdateBanner } from '../UpdateBanner';

export default function Layout() {
  const [loaded, error] = useFonts({ DMSans_300Light, DMSans_400Regular, DMSans_500Medium, DMSans_700Bold });
  // Hold the first frame on the black ground until DM Sans is ready; if loading fails, render with the system face.
  if (!loaded && !error) return <View style={{ flex: 1, backgroundColor: colors.background }} />;
  return <SafeAreaProvider><StatusBar barStyle="light-content" /><AccountProvider><Slot /></AccountProvider><UpdateBanner /></SafeAreaProvider>;
}
