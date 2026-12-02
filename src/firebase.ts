import { initializeApp } from 'firebase/app';
import { browserLocalPersistence, getAuth, GoogleAuthProvider, setPersistence } from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import { getDownloadURL, getStorage, ref, uploadBytes } from 'firebase/storage';
import firebaseConfig from '../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);

export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
auth.useDeviceLanguage();

// Ensure Firebase Authentication session persists across refreshes and browser tabs
void setPersistence(auth, browserLocalPersistence).catch((err) => {
  console.warn('Unable to set browserLocalPersistence:', err);
});

export const storage = getStorage(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export { firebaseConfig };

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

/**
 * Translates Firebase Auth error codes into clear, actionable user-facing messages.
 */
export function getFriendlyAuthError(error: unknown): string {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code: unknown }).code)
      : '';
  const rawMessage = error instanceof Error ? error.message : String(error ?? '');
  const hostname =
    typeof window !== 'undefined' && window.location?.hostname
      ? window.location.hostname
      : 'this domain';

  if (code === 'auth/unauthorized-domain' || rawMessage.includes('auth/unauthorized-domain')) {
    return `Domain "${hostname}" is not authorized in Firebase Authentication. Add "${hostname}" in Firebase Console → Authentication → Settings → Authorized domains (Project: ${firebaseConfig.projectId}), then reload and try again.`;
  }
  if (code === 'auth/popup-blocked' || rawMessage.includes('auth/popup-blocked')) {
    return 'Google sign-in popup was blocked by your browser. Please allow popups for this site and try again.';
  }
  if (code === 'auth/popup-closed-by-user' || rawMessage.includes('auth/popup-closed-by-user')) {
    return 'Google sign-in window was closed before authentication completed.';
  }
  if (code === 'auth/cancelled-popup-request' || rawMessage.includes('auth/cancelled-popup-request')) {
    return 'A sign-in request is already in progress. Please complete or close the existing Google sign-in window.';
  }
  if (code === 'auth/operation-not-allowed' || rawMessage.includes('auth/operation-not-allowed')) {
    return `Google Sign-In provider is not enabled in Firebase Console (Authentication → Sign-in method) for project ${firebaseConfig.projectId}.`;
  }
  if (code === 'auth/network-request-failed' || rawMessage.includes('auth/network-request-failed')) {
    return 'Network error while contacting Google Authentication. Verify your internet connection and retry.';
  }
  if (code === 'auth/user-disabled' || rawMessage.includes('auth/user-disabled')) {
    return 'This account has been disabled in Firebase Authentication. Contact your administrator.';
  }
  if (code === 'auth/unauthorized-continue-uri') {
    return `OAuth redirect URI for "${hostname}" is not authorized in Firebase Console.`;
  }
  if (code === 'auth/too-many-requests') {
    return 'Too many sign-in attempts detected. Please wait a moment and try again.';
  }
  return rawMessage || 'Unable to sign in with Google. Please try again.';
}

/**
 * Translates Firestore errors into concise UI messages for toast notifications.
 */
export function getFriendlyFirestoreMessage(error: unknown): string {
  const msg = error instanceof Error ? error.message : String(error ?? '');
  if (msg.includes('permission-denied') || msg.includes('Missing or insufficient permissions')) {
    return 'Permission denied: your account role does not allow this operation.';
  }
  if (msg.includes('the client is offline') || msg.includes('unavailable')) {
    return 'Unable to reach Cloud Firestore. Check your connection and retry.';
  }
  return msg || 'Database operation failed.';
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

void testConnection();

/**
 * Compresses an image file to a compact thumbnail Data URL as fallback
 * if Firebase Storage bucket rules are unavailable.
 */
async function compressImageToDataUrl(file: File, maxDim = 256): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas context unavailable'));
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', 0.78));
      };
      img.onerror = () => reject(new Error('Invalid image file'));
      img.src = String(reader.result);
    };
    reader.onerror = () => reject(new Error('Failed to read image file'));
    reader.readAsDataURL(file);
  });
}

/**
 * Uploads an avatar or logo to Firebase Storage with a safe compressed fallback
 * capped under the 1024-char Firestore URL limit.
 */
export async function uploadOfficeAsset(file: File, folder: 'avatars' | 'branding', key: string): Promise<string> {
  if (file.size > 5 * 1024 * 1024) {
    throw new Error('Image must be smaller than 5 MB.');
  }
  try {
    const cleanKey = key.replace(/[^a-zA-Z0-9_\-]/g, '_');
    const storageRef = ref(storage, `oms/${folder}/${cleanKey}_${Date.now()}`);
    await uploadBytes(storageRef, file, { contentType: file.type || 'image/jpeg' });
    const url = await getDownloadURL(storageRef);
    return url.slice(0, 1024);
  } catch {
    const compressed = await compressImageToDataUrl(file, 96);
    if (compressed.length <= 1024) {
      return compressed;
    }
    throw new Error('Firebase Storage upload is unavailable for this bucket. Please paste an image URL instead.');
  }
}
