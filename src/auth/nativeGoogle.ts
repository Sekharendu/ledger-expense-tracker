// Native Google sign-in for Android. It shows Android's own account picker with Ledger's name,
// instead of a browser page that names the Supabase project. The ID token it returns goes to
// Supabase with signInWithIdToken.
// EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID is the Web OAuth client ID that Supabase's Google provider uses.
// Google also needs an Android OAuth client for this package name and signing SHA-1.
import { Platform } from 'react-native';

type Module = typeof import('@react-native-google-signin/google-signin');
const webClientId = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID;
let loaded: Module | null | undefined;

function load(): Module | null {
  if (loaded !== undefined) return loaded;
  loaded = null;
  if (Platform.OS !== 'android' || !webClientId) return loaded;
  try {
    // Builds made before this library was added have no native module; they keep the browser flow.
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- loaded lazily so older builds fall back
    const module = require('@react-native-google-signin/google-signin') as Module;
    module.GoogleSignin.configure({ webClientId });
    loaded = module;
  } catch { loaded = null; }
  return loaded;
}

export const nativeGoogleAvailable = () => load() !== null;

// Returns the Google ID token, or null when the person closed the account picker.
export async function nativeGoogleIdToken(): Promise<string | null> {
  const module = load();
  if (!module) throw new Error('Google sign-in is unavailable on this device.');
  const { GoogleSignin, isCancelledResponse, isErrorWithCode, statusCodes } = module;
  try {
    await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
    const response = await GoogleSignin.signIn();
    if (isCancelledResponse(response)) return null;
    if (!response.data.idToken) throw new Error('Google did not return a sign-in token. Please try again.');
    return response.data.idToken;
  } catch (reason) {
    if (isErrorWithCode(reason)) {
      if (reason.code === statusCodes.SIGN_IN_CANCELLED) return null;
      if (reason.code === statusCodes.IN_PROGRESS) throw new Error('Sign-in is already in progress.');
      if (reason.code === statusCodes.PLAY_SERVICES_NOT_AVAILABLE) throw new Error('Google Play services is missing or out of date on this phone.');
    }
    throw reason instanceof Error ? reason : new Error('Google sign-in failed. Please try again.');
  }
}

// Forgets the chosen Google account on the phone, so the next sign-in shows the picker again.
export async function nativeGoogleSignOut() {
  const module = load();
  if (!module) return;
  try { await module.GoogleSignin.signOut(); } catch { /* Signing out of Ledger must not fail because of this. */ }
}
