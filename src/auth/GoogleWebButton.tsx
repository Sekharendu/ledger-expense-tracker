// Google's own sign-in button for the web app (Google Identity Services). Google opens its account
// picker in a popup and hands back an ID token, which goes to Supabase with signInWithIdToken.
// No redirect goes through Supabase's domain, so Google's consent screen only lists Ledger's domains.
// The page's origin must be an Authorized JavaScript origin of the web OAuth client.
import React, { useEffect, useRef } from 'react';
import { View } from 'react-native';

type Credential = { credential?: string };
type GoogleId = {
  initialize: (options: { client_id: string; callback: (response: Credential) => void; nonce: string; ux_mode: 'popup'; auto_select: boolean; itp_support: boolean; use_fedcm_for_button: boolean }) => void;
  renderButton: (parent: HTMLElement, options: Record<string, string | number>) => void;
  disableAutoSelect: () => void;
};
declare global { interface Window { google?: { accounts: { id: GoogleId } } } }

const clientId = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID;
const scriptUrl = 'https://accounts.google.com/gsi/client';
let script: Promise<GoogleId> | undefined;

export const googleWebAvailable = () => Boolean(clientId);

function loadScript(): Promise<GoogleId> {
  if (window.google?.accounts?.id) return Promise.resolve(window.google.accounts.id);
  script ??= new Promise<GoogleId>((resolve, reject) => {
    const tag = document.createElement('script');
    tag.src = scriptUrl;
    tag.async = true;
    tag.onload = () => window.google?.accounts?.id ? resolve(window.google.accounts.id) : reject(new Error('Google sign-in did not load.'));
    tag.onerror = () => { script = undefined; tag.remove(); reject(new Error('Google sign-in could not load. Check your connection and try again.')); };
    document.head.appendChild(tag);
  });
  return script;
}

// Google gets the SHA-256 of the nonce; Supabase gets the raw nonce and checks they match.
async function makeNonce() {
  const raw = Array.from(crypto.getRandomValues(new Uint8Array(32)), byte => byte.toString(16).padStart(2, '0')).join('');
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(raw));
  const hashed = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
  return { raw, hashed };
}

export function forgetGoogleWebAccount() {
  try { window.google?.accounts?.id?.disableAutoSelect(); } catch { /* Signing out must not fail because of this. */ }
}

type Props = { disabled: boolean; onToken: (token: string, nonce: string) => Promise<void>; onError: (message: string) => void };

export function GoogleWebButton({ disabled, onToken, onError }: Props) {
  const holder = useRef<React.ComponentRef<typeof View>>(null);
  const latest = useRef({ onToken, onError });
  useEffect(() => { latest.current = { onToken, onError }; }, [onToken, onError]);

  useEffect(() => {
    if (!clientId) return;
    let active = true;
    void Promise.all([loadScript(), makeNonce()]).then(([google, nonce]) => {
      const element = holder.current as unknown as HTMLElement | null;
      if (!active || !element) return;
      google.initialize({
        client_id: clientId,
        nonce: nonce.hashed,
        ux_mode: 'popup',
        auto_select: false,
        itp_support: true,
        use_fedcm_for_button: false,
        callback: response => {
          if (!response.credential) { latest.current.onError('Google sign-in was cancelled or could not be completed.'); return; }
          void latest.current.onToken(response.credential, nonce.raw);
        },
      });
      element.replaceChildren();
      // Google allows 200–400px. The button follows the sign-in column's width.
      google.renderButton(element, { type: 'standard', theme: 'filled_black', size: 'large', text: 'signin_with', shape: 'rectangular', logo_alignment: 'center', width: Math.round(Math.max(200, Math.min(400, element.getBoundingClientRect().width || 400))) });
    }).catch(reason => { if (active) latest.current.onError(reason instanceof Error ? reason.message : 'Google sign-in could not load.'); });
    return () => { active = false; };
  }, []);

  return <View
    ref={holder}
    pointerEvents={disabled ? 'none' : 'auto'}
    style={{ width: '100%', minHeight: 44, alignItems: 'center', opacity: disabled ? 0.6 : 1 }}
  />;
}
