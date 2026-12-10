import { initializeApp, getApps } from 'firebase/app';
import {
  createUserWithEmailAndPassword,
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut as fbSignOut,
  updateProfile,
  type User as FirebaseUser,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getFirestore,
  serverTimestamp,
  setDoc,
  updateDoc,
  type Firestore,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

export const SHARED_FIREBASE_PROJECT_ID = 'manange';
export const SHARED_FIRESTORE_DATABASE_ID =
  'ai-studio-dishdash-af760d26-2bb1-46aa-a162-a368ce558e31';

const app = getApps().length > 0 ? getApps()[0] : initializeApp(firebaseConfig);

export const db: Firestore = getFirestore(
  app,
  'ai-studio-dishdash-af760d26-2bb1-46aa-a162-a368ce558e31',
);
export const firebaseAuth = getAuth(app);
export const googleAuthProvider = new GoogleAuthProvider();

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

export function buildFirestoreErrorInfo(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): FirestoreErrorInfo {
  return {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: firebaseAuth.currentUser?.uid ?? null,
      email: firebaseAuth.currentUser?.email ?? null,
      emailVerified: firebaseAuth.currentUser?.emailVerified ?? null,
      isAnonymous: firebaseAuth.currentUser?.isAnonymous ?? null,
      tenantId: firebaseAuth.currentUser?.tenantId ?? null,
      providerInfo:
        firebaseAuth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) ?? [],
    },
    operationType,
    path,
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const errInfo = buildFirestoreErrorInfo(error, operationType, path);
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export function logFirestoreSubscriptionError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): void {
  const errInfo = buildFirestoreErrorInfo(error, operationType, path);
  console.warn('Firestore Subscription Notice:', JSON.stringify(errInfo));
}

let connectionCheckPendingOnline = false;

async function testConnection(): Promise<void> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    scheduleOnlineConnectionCheck();
    return;
  }

  try {
    await firebaseAuth.authStateReady();
  } catch {
    scheduleOnlineConnectionCheck();
    return;
  }

  if (firebaseAuth.currentUser) {
    try {
      await firebaseAuth.currentUser.getIdToken(false);
    } catch {
      console.warn('Firebase Auth token refresh deferred until network connection recovers.');
      scheduleOnlineConnectionCheck();
      return;
    }
  }

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    scheduleOnlineConnectionCheck();
    return;
  }

  try {
    await getDocFromServer(doc(db, 'settings', 'restaurant'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.warn('Firestore is temporarily operating in offline mode.');
      scheduleOnlineConnectionCheck();
    }
  }
}

function scheduleOnlineConnectionCheck(): void {
  if (typeof window === 'undefined' || connectionCheckPendingOnline) return;
  connectionCheckPendingOnline = true;
  window.addEventListener(
    'online',
    () => {
      connectionCheckPendingOnline = false;
      void testConnection();
    },
    { once: true },
  );
}

if (typeof window !== 'undefined') {
  void testConnection();
}

export interface FirebaseAuthUserSummary {
  uid: string;
  name: string;
  email: string;
  phone: string;
  idToken: string;
}

/**
 * Merges the customer profile into users/{uid} with:
 * uid, name, email, phone, role: "customer", and createdAt.
 */
export async function mergeCustomerProfileInFirestore(
  user: FirebaseUser,
  overrides?: { name?: string; phone?: string; email?: string; referralCode?: string },
): Promise<{ uid: string; name: string; email: string; phone: string; referralCode: string }> {
  const uid = user.uid;
  const profilePath = `users/${uid}`;
  const userDocRef = doc(db, 'users', uid);

  const rawName = (overrides?.name || user.displayName || 'Easy Eats Customer').trim();
  const safeName = (rawName.length >= 2 ? rawName : 'Easy Eats Customer').slice(0, 80);
  const safeEmail = (overrides?.email || user.email || '').trim().slice(0, 120);
  const safePhone = (overrides?.phone || user.phoneNumber || '').trim().slice(0, 20);
  const fallbackReferralCode = `EASY${uid.slice(0, 6).toUpperCase()}`;

  try {
    const existingSnap = await getDoc(userDocRef).catch(() => null);
    const existingData = existingSnap?.exists() ? existingSnap.data() : null;

    const existingRole =
      typeof existingData?.role === 'string' && existingData.role.trim()
        ? existingData.role.trim()
        : 'customer';
    const existingReferralCode =
      typeof existingData?.referralCode === 'string' && existingData.referralCode.trim()
        ? existingData.referralCode.trim().toUpperCase()
        : (overrides?.referralCode?.trim().toUpperCase() || fallbackReferralCode);

    const payload: Record<string, unknown> = {
      uid,
      name: safeName,
      email: safeEmail,
      phone: safePhone || (typeof existingData?.phone === 'string' ? existingData.phone : ''),
      role: existingRole,
      referralCode: existingReferralCode,
      updatedAt: serverTimestamp(),
    };

    if (!existingData?.createdAt) {
      payload.createdAt = serverTimestamp();
    }
    if (typeof existingData?.walletBalancePaise !== 'number') {
      payload.walletBalancePaise = 0;
    }
    if (typeof existingData?.referralsCount !== 'number') {
      payload.referralsCount = 0;
    }
    if (typeof existingData?.referralEarnedPaise !== 'number') {
      payload.referralEarnedPaise = 0;
    }

    await setDoc(userDocRef, payload, { merge: true });

    return {
      uid,
      name: safeName,
      email: safeEmail,
      phone: String(payload.phone ?? ''),
      referralCode: existingReferralCode,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, profilePath);
  }
}

export async function updateCustomerProfileInFirestore(
  uid: string,
  updates: { name?: string; email?: string; phone?: string },
): Promise<void> {
  const profilePath = `users/${uid}`;
  const payload: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };
  if (typeof updates.name === 'string' && updates.name.trim().length >= 2) {
    payload.name = updates.name.trim().slice(0, 80);
  }
  if (typeof updates.email === 'string') {
    payload.email = updates.email.trim().slice(0, 120);
  }
  if (typeof updates.phone === 'string') {
    payload.phone = updates.phone.trim().slice(0, 20);
  }
  try {
    await setDoc(doc(db, 'users', uid), payload, { merge: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, profilePath);
  }
}

export async function anonymizeCustomerInFirestore(uid: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'users', uid), {
      name: 'Deleted Customer',
      email: '',
      phone: '0000000000',
      promotionalConsent: false,
      accountStatus: 'DELETION_REQUESTED',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    logFirestoreSubscriptionError(error, OperationType.UPDATE, `users/${uid}`);
  }

  for (const sub of ['addresses', 'support_tickets'] as const) {
    try {
      const snap = await getDocs(collection(db, 'users', uid, sub));
      await Promise.all(
        snap.docs.map((item) => deleteDoc(doc(db, 'users', uid, sub, item.id))),
      );
    } catch (error) {
      logFirestoreSubscriptionError(error, OperationType.DELETE, `users/${uid}/${sub}`);
    }
  }
}

export async function signInWithGoogleFirebase(
  phoneOverride?: string,
): Promise<FirebaseAuthUserSummary> {
  const credential = await signInWithPopup(firebaseAuth, googleAuthProvider);
  const user = credential.user;
  const idToken = await user.getIdToken();
  const merged = await mergeCustomerProfileInFirestore(user, {
    phone: phoneOverride,
  });
  return { ...merged, idToken };
}

export async function signInWithEmailFirebase(
  email: string,
  password: string,
): Promise<FirebaseAuthUserSummary> {
  const credential = await signInWithEmailAndPassword(firebaseAuth, email.trim(), password);
  const user = credential.user;
  const idToken = await user.getIdToken();
  const merged = await mergeCustomerProfileInFirestore(user);
  return { ...merged, idToken };
}

export async function signUpWithEmailFirebase(params: {
  name: string;
  email: string;
  phone?: string;
  password: string;
}): Promise<FirebaseAuthUserSummary> {
  const credential = await createUserWithEmailAndPassword(
    firebaseAuth,
    params.email.trim(),
    params.password,
  );
  const user = credential.user;
  const cleanName = params.name.trim().slice(0, 80);
  if (cleanName) {
    await updateProfile(user, { displayName: cleanName }).catch(() => {
      /* continue even if displayName update fails */
    });
  }
  const idToken = await user.getIdToken();
  const merged = await mergeCustomerProfileInFirestore(user, {
    name: cleanName,
    email: params.email.trim(),
    phone: params.phone?.trim() ?? '',
  });
  return { ...merged, idToken };
}

export function subscribeFirebaseAuth(
  callback: (user: FirebaseUser | null) => void,
): () => void {
  return onAuthStateChanged(firebaseAuth, callback);
}

export async function getCustomerProfileFromFirestore(uid: string): Promise<{
  uid: string;
  name: string;
  email: string;
  phone: string;
  role: string;
} | null> {
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    if (!snap.exists()) return null;
    const data = snap.data();
    return {
      uid,
      name: typeof data.name === 'string' && data.name.trim() ? data.name.trim() : 'Easy Eats Customer',
      email: typeof data.email === 'string' ? data.email : '',
      phone: typeof data.phone === 'string' ? data.phone : '',
      role: typeof data.role === 'string' && data.role.trim() ? data.role.trim() : 'customer',
    };
  } catch (error) {
    logFirestoreSubscriptionError(error, OperationType.GET, `users/${uid}`);
    return null;
  }
}

export async function syncConsentToFirestore(
  consentId: string,
  payload: { type: 'terms' | 'privacy' | 'promotional'; accepted: boolean; documentVersion: string },
): Promise<void> {
  const user = firebaseAuth.currentUser;
  if (!user) return;
  const path = `users/${user.uid}/consents/${consentId}`;
  try {
    await setDoc(doc(db, 'users', user.uid, 'consents', consentId), {
      userId: user.uid,
      type: payload.type,
      accepted: payload.accepted,
      documentVersion: payload.documentVersion.slice(0, 24),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    logFirestoreSubscriptionError(error, OperationType.CREATE, path);
  }
}

export async function signOutFirebase(): Promise<void> {
  if (firebaseAuth.currentUser) {
    await fbSignOut(firebaseAuth);
  }
}
