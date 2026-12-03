import { deleteApp, initializeApp, type FirebaseApp } from 'firebase/app';
import {
  createUserWithEmailAndPassword,
  getAuth,
  signOut,
  type Auth,
} from 'firebase/auth';
import { initializeFirestore, type Firestore } from 'firebase/firestore';

function cleanEnv(value: string | undefined): string {
  if (!value) return '';
  return value
    .trim()
    .replace(/,+$/, '')
    .trim()
    .replace(/^(['"])(.*)\1$/, '$2')
    .trim();
}

/**
 * ============================================================================
 * FIREBASE CONFIGURATION (Vite Environment Variables)
 * Set these variables in `.env.local` for local dev and in
 * Vercel Dashboard -> Project Settings -> Environment Variables for production.
 * ============================================================================
 */
const firebaseConfig = {
  apiKey: cleanEnv(import.meta.env.VITE_FIREBASE_API_KEY),
  authDomain: cleanEnv(import.meta.env.VITE_FIREBASE_AUTH_DOMAIN),
  projectId: cleanEnv(import.meta.env.VITE_FIREBASE_PROJECT_ID),
  storageBucket: cleanEnv(import.meta.env.VITE_FIREBASE_STORAGE_BUCKET),
  messagingSenderId: cleanEnv(import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID),
  appId: cleanEnv(import.meta.env.VITE_FIREBASE_APP_ID),
};

const firestoreDatabaseId = cleanEnv(import.meta.env.VITE_FIREBASE_DATABASE_ID);

export const STUDENT_EMAIL_DOMAIN = 'students.exam.local';

export function usernameToStudentEmail(username: string): string {
  const clean = username.trim().toLowerCase();
  return `${clean}@${STUDENT_EMAIL_DOMAIN}`;
}

export const isFirebaseConfigured = Boolean(
  firebaseConfig.apiKey &&
    firebaseConfig.authDomain &&
    firebaseConfig.projectId &&
    firebaseConfig.appId
);

let app: FirebaseApp | null = null;
let auth: Auth | null = null;
let db: Firestore | null = null;

if (isFirebaseConfigured) {
  app = initializeApp(firebaseConfig);
  auth = getAuth(app);
  db = initializeFirestore(
    app,
    { experimentalAutoDetectLongPolling: true },
    firestoreDatabaseId || undefined
  );
}

export { app, auth, db };

export function requireFirebase(): { app: FirebaseApp; auth: Auth; db: Firestore } {
  if (!app || !auth || !db) {
    throw new Error(
      'Firebase কনফিগার করা হয়নি। অনুগ্রহ করে VITE_FIREBASE_* এনভায়রনমেন্ট ভ্যারিয়েবল সেট করুন।'
    );
  }
  return { app, auth, db };
}

/**
 * Creates a Firebase Auth Email/Password user for a student using a temporary
 * secondary FirebaseApp instance so the teacher's active session stays intact.
 */
export async function createStudentAuthAccount(
  username: string,
  password: string
): Promise<{ uid: string }> {
  if (!isFirebaseConfigured) {
    throw new Error('Firebase কনফিগার করা হয়নি।');
  }
  const secondaryApp = initializeApp(
    firebaseConfig,
    `student-creator-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
  );
  const secondaryAuth = getAuth(secondaryApp);
  try {
    const email = usernameToStudentEmail(username);
    const cred = await createUserWithEmailAndPassword(secondaryAuth, email, password);
    const uid = cred.user.uid;
    await signOut(secondaryAuth);
    return { uid };
  } finally {
    await deleteApp(secondaryApp).catch(() => undefined);
  }
}

export function formatFirebaseError(err: unknown): string {
  const code = (err as { code?: string })?.code || '';
  const message = err instanceof Error ? err.message : String(err);

  if (code === 'auth/invalid-credential' || code === 'auth/wrong-password' || code === 'auth/user-not-found') {
    return 'ইউজারনেম/ইমেইল বা পাসওয়ার্ড সঠিক নয়।';
  }
  if (code === 'auth/email-already-in-use') {
    return 'এই ইউজারনেমটি আগে থেকেই ব্যবহৃত হয়েছে। অন্য একটি ইউজারনেম দিন।';
  }
  if (code === 'auth/weak-password') {
    return 'পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।';
  }
  if (code === 'auth/too-many-requests') {
    return 'অনেকবার ভুল চেষ্টা করা হয়েছে। কিছুক্ষণ পর আবার চেষ্টা করুন।';
  }
  if (code === 'auth/operation-not-allowed') {
    return 'Firebase Authentication-এ Email/Password লগইন চালু করা হয়নি।';
  }
  if (code === 'auth/unauthorized-domain') {
    return 'এই ডোমেইনটি Firebase Authentication → Authorized domains-এ যোগ করা নেই।';
  }
  if (code === 'auth/network-request-failed') {
    return 'Firebase Authentication সার্ভারে সংযোগ করা যাচ্ছে না। ইন্টারনেট বা Ad-blocker পরীক্ষা করুন।';
  }
  if (code === 'permission-denied' || message.includes('Missing or insufficient permissions')) {
    return 'অনুমতি নেই (Permission denied)। Firebase Console → Firestore Rules প্রকাশ করা হয়েছে কিনা দেখুন।';
  }
  if (code === 'unavailable' || message.includes('the client is offline')) {
    return `Firestore ডাটাবেসে সংযোগ হচ্ছে না (${code || 'offline'})। Firebase Console-এ Firestore Database তৈরি করা হয়েছে এবং VITE_FIREBASE_PROJECT_ID ("${firebaseConfig.projectId}") সঠিক আছে কিনা যাচাই করুন।`;
  }
  return message || 'একটি ত্রুটি ঘটেছে।';
}
