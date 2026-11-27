import { Capacitor, registerPlugin } from '@capacitor/core';
import { api } from './api';

export interface NativeGoogleSignInResult {
  id: string;
  email: string;
  displayName: string;
  avatarUrl: string;
  idToken: string;
  authType?: string;
}

interface MelodyxGoogleAuthPlugin {
  signIn(options?: { serverClientId?: string; forceAccountPicker?: boolean }): Promise<NativeGoogleSignInResult>;
  signOut(): Promise<void>;
}

const MelodyxGoogleAuth = registerPlugin<MelodyxGoogleAuthPlugin>('MelodyxGoogleAuth');

export const GOOGLE_WEB_CLIENT_ID =
  '631547173450-qhn4t4kvqcsrokeih374q9d8kipnrlla.apps.googleusercontent.com';

export function isNativeAndroid(): boolean {
  return Capacitor.isNativePlatform();
}

export function isGoogleAuthCancelled(err: any): boolean {
  const code = String(err?.code || '').toUpperCase();
  const msg = String(err?.message || '');
  return code === 'CANCELLED' || code === '12501' || /cancel/i.test(msg);
}

export async function nativeGoogleSignIn(serverClientId: string = GOOGLE_WEB_CLIENT_ID) {
  if (!Capacitor.isNativePlatform()) {
    return null;
  }

  const nativeAccount = await MelodyxGoogleAuth.signIn({
    serverClientId,
    forceAccountPicker: true
  });

  if (!nativeAccount || (!nativeAccount.idToken && !nativeAccount.email)) {
    throw new Error('No Google account was selected.');
  }

  return api.loginWithGoogle({
    credential: nativeAccount.idToken || undefined,
    googleEmail: nativeAccount.email || undefined,
    displayName: nativeAccount.displayName || undefined,
    avatarUrl: nativeAccount.avatarUrl || undefined,
    googleId: nativeAccount.id || undefined
  });
}

export async function nativeGoogleSignOut(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try {
    await MelodyxGoogleAuth.signOut();
  } catch (e) {
    // Ignore cleanup errors on sign-out
  }
}

