import { useState, type FormEvent } from 'react';
import { signInWithEmailAndPassword, signOut } from 'firebase/auth';
import { doc, getDocFromServer, serverTimestamp, setDoc } from 'firebase/firestore';
import { ArrowLeft, Lock } from 'lucide-react';
import { formatFirebaseError, requireFirebase } from '../firebase';

interface TeacherLoginProps {
  onBack: () => void;
  onSuccess: () => void;
}

export function TeacherLogin({ onBack, onSuccess }: TeacherLoginProps) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    if (!email.trim() || !password) {
      setError('ইমেইল এবং পাসওয়ার্ড দিন।');
      return;
    }

    setLoading(true);
    try {
      const { auth, db } = requireFirebase();
      const cred = await signInWithEmailAndPassword(auth, email.trim(), password);

      try {
        const teacherDocRef = doc(db, 'app_meta', 'teacher');
        const snap = await getDocFromServer(teacherDocRef);

        if (!snap.exists()) {
          await setDoc(teacherDocRef, {
            uid: cred.user.uid,
            email: cred.user.email || email.trim(),
            createdAt: serverTimestamp(),
          });
        } else if (snap.data()?.uid !== cred.user.uid) {
          await signOut(auth);
          setError('এই অ্যাকাউন্টটি শিক্ষক হিসেবে অনুমোদিত নয়।');
          setLoading(false);
          return;
        }
      } catch (firestoreErr) {
        await signOut(auth).catch(() => undefined);
        throw firestoreErr;
      }

      onSuccess();
    } catch (err) {
      setError(formatFirebaseError(err));
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-white px-4 py-6">
      <div className="mx-auto max-w-md">
        <button
          type="button"
          onClick={onBack}
          className="mb-6 inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-slate-300 px-4 py-2 text-base font-medium text-slate-700 hover:bg-slate-50"
        >
          <ArrowLeft className="h-5 w-5" />
          হোমে ফিরুন
        </button>

        <div className="rounded-xl border border-slate-200 bg-white p-6">
          <div className="mb-5 flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-800">
              <Lock className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-xl font-bold text-slate-900">শিক্ষক লগইন</h1>
              <p className="text-sm text-slate-600">আপনার নির্ধারিত ইমেইল ও পাসওয়ার্ড দিন</p>
            </div>
          </div>

          {error && (
            <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label htmlFor="teacher-email" className="mb-1.5 block text-base font-medium text-slate-800">
                ইমেইল
              </label>
              <input
                id="teacher-email"
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="teacher@example.com"
                className="min-h-[48px] w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-base text-slate-900 focus:border-slate-900 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="teacher-password" className="mb-1.5 block text-base font-medium text-slate-800">
                পাসওয়ার্ড
              </label>
              <input
                id="teacher-password"
                type="password"
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="min-h-[48px] w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-base text-slate-900 focus:border-slate-900 focus:outline-none"
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="min-h-[48px] w-full rounded-lg bg-slate-900 px-4 py-3 text-base font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
            >
              {loading ? 'লগইন হচ্ছে...' : 'লগইন করুন'}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
