import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  getAuth,
  getRedirectResult,
  signInWithPopup,
  signInWithRedirect,
  GoogleAuthProvider,
  onAuthStateChanged,
} from 'firebase/auth';
import firebaseConfig from '../firebase-applet-config.json';

export const SCOPES = ['https://www.googleapis.com/auth/drive.readonly'];

const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
const auth = getAuth(app);

const provider = new GoogleAuthProvider();
SCOPES.forEach((scope) => provider.addScope(scope));
provider.setCustomParameters({
  prompt: 'select_account',
});

let isSigningIn = false;
let cachedAccessToken = null;
let gisLoadPromise = null;

export const isEmbeddedFrame = () => {
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
};

export const preloadGoogleIdentity = () => {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return Promise.resolve(false);
  }
  if (window.google?.accounts?.oauth2) {
    return Promise.resolve(true);
  }
  if (gisLoadPromise) {
    return gisLoadPromise;
  }
  gisLoadPromise = new Promise((resolve) => {
    const existing = document.querySelector('script[data-gis-client="true"]');
    if (existing) {
      existing.addEventListener('load', () => resolve(!!window.google?.accounts?.oauth2));
      existing.addEventListener('error', () => resolve(false));
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.dataset.gisClient = 'true';
    script.onload = () => resolve(!!window.google?.accounts?.oauth2);
    script.onerror = () => resolve(false);
    document.head.appendChild(script);
  });
  return gisLoadPromise;
};

export const initAuth = (onAuthSuccess, onAuthFailure) => {
  let unsubscribe = () => {};
  let isMounted = true;

  preloadGoogleIdentity();

  (async () => {
    try {
      isSigningIn = true;
      const redirectResult = await getRedirectResult(auth);
      if (redirectResult) {
        const credential = GoogleAuthProvider.credentialFromResult(redirectResult);
        if (credential?.accessToken) {
          cachedAccessToken = credential.accessToken;
        }
      }
    } catch (error) {
      console.error('Redirect sign-in error:', error);
    } finally {
      isSigningIn = false;
    }

    if (!isMounted) return;
    unsubscribe = onAuthStateChanged(auth, (user) => {
      if (user) {
        if (cachedAccessToken) {
          if (onAuthSuccess) onAuthSuccess(user, cachedAccessToken);
        } else if (!isSigningIn) {
          cachedAccessToken = null;
          if (onAuthFailure) onAuthFailure();
        }
      } else if (!cachedAccessToken) {
        if (onAuthFailure) onAuthFailure();
      }
    });
  })();

  return () => {
    isMounted = false;
    unsubscribe();
  };
};

export const googleSignIn = async () => {
  try {
    isSigningIn = true;
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential || !credential.accessToken) {
      throw new Error('Failed to get access token from Google sign-in.');
    }
    cachedAccessToken = credential.accessToken;
    return { user: result.user, accessToken: cachedAccessToken };
  } catch (error) {
    if (error?.code === 'auth/popup-blocked' && !isEmbeddedFrame()) {
      await signInWithRedirect(auth, provider);
      return null;
    }
    throw error;
  } finally {
    isSigningIn = false;
  }
};

export const googleRedirectSignIn = async () => {
  isSigningIn = true;
  try {
    await signInWithRedirect(auth, provider);
  } finally {
    isSigningIn = false;
  }
};

export const directGoogleDriveSignIn = async () => {
  if (!firebaseConfig.oAuthClientId) {
    throw new Error('Missing OAuth client configuration.');
  }
  const loaded = await preloadGoogleIdentity();
  if (!loaded || !window.google?.accounts?.oauth2) {
    throw new Error('Google Sign-In script could not load in this browser.');
  }

  return new Promise((resolve, reject) => {
    let settled = false;
    try {
      const tokenClient = window.google.accounts.oauth2.initTokenClient({
        client_id: firebaseConfig.oAuthClientId,
        scope: SCOPES.join(' '),
        prompt: 'select_account',
        callback: async (tokenResponse) => {
          if (settled) return;
          settled = true;
          if (tokenResponse.error || !tokenResponse.access_token) {
            const err = new Error(
              tokenResponse.error_description ||
                tokenResponse.error ||
                'Direct Google Drive authorization was cancelled.'
            );
            err.code = tokenResponse.error || 'gis/cancelled';
            reject(err);
            return;
          }

          cachedAccessToken = tokenResponse.access_token;
          let userProfile = { displayName: 'Google Drive User', email: '' };
          try {
            const aboutRes = await fetch(
              'https://www.googleapis.com/drive/v3/about?fields=user(displayName,emailAddress)',
              { headers: { Authorization: `Bearer ${cachedAccessToken}` } }
            );
            if (aboutRes.ok) {
              const aboutData = await aboutRes.json();
              if (aboutData?.user) {
                userProfile = {
                  displayName: aboutData.user.displayName || aboutData.user.emailAddress || 'Google Drive User',
                  email: aboutData.user.emailAddress || '',
                };
              }
            }
          } catch {
            // Optional profile fetch; Drive token still works
          }

          resolve({ user: userProfile, accessToken: cachedAccessToken });
        },
        error_callback: (errObj) => {
          if (settled) return;
          settled = true;
          const err = new Error(errObj?.message || errObj?.type || 'Direct sign-in pop-up failed.');
          err.code = errObj?.type || 'gis/popup-error';
          reject(err);
        },
      });
      tokenClient.requestAccessToken();
    } catch (error) {
      if (!settled) {
        settled = true;
        reject(error);
      }
    }
  });
};

export const getAccessToken = () => cachedAccessToken;

export const clearAccessToken = () => {
  cachedAccessToken = null;
};

export const logout = async () => {
  const tokenToRevoke = cachedAccessToken;
  cachedAccessToken = null;
  if (tokenToRevoke && window.google?.accounts?.oauth2?.revoke) {
    try {
      window.google.accounts.oauth2.revoke(tokenToRevoke, () => {});
    } catch {
      // Ignore revoke cleanup errors
    }
  }
  await auth.signOut();
};
