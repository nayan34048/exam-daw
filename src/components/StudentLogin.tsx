import { useState, type FormEvent } from 'react';
import { signInWithEmailAndPassword, signOut } from 'firebase/auth';
import { doc, getDocFromServer } from 'firebase/firestore';
import { ArrowLeft, GraduationCap } from 'lucide-react';
import {
  formatFirebaseError,
  requireFirebase,
  usernameToStudentEmail,
} from '../firebase';
import type { StudentProfile } from '../types';

interface StudentLoginProps {
  onBack: () => void;
  onSuccess: (profile: StudentProfile) => void;
}

export function StudentLogin({ onBack, onSuccess }: StudentLoginProps) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');

    const cleanUsername = username.trim().toLowerCase();
    if (!cleanUsername || !password) {
      setError('ইউজারনেম এবং পাসওয়ার্ড দিন।');
      return;
    }

    setLoading(true);
    try {
      const { auth, db } = requireFirebase();
      const email = usernameToStudentEmail(cleanUsername);
      const cred = await signInWithEmailAndPassword(auth, email, password);

      const profileSnap = await getDocFromServer(
        doc(db, 'student_uids', cred.user.uid)
      ).catch(async (err) => {
        await signOut(auth).catch(() => undefined);
        throw err;
      });

      if (!profileSnap.exists()) {
        await signOut(auth);
        setError('এই অ্যাকাউন্টটি শিক্ষার্থী হিসেবে নিবন্ধিত নয়।');
        setLoading(false);
        return;
      }

      const profile = profileSnap.data() as StudentProfile;
      if (!profile.active) {
        await signOut(auth);
        setError('তোমার শিক্ষার্থী অ্যাকাউন্টটি বর্তমানে নিষ্ক্রিয় করা হয়েছে।');
        setLoading(false);
        return;
      }

      onSuccess(profile);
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
              <GraduationCap className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-xl font-bold text-slate-900">শিক্ষার্থী লগইন</h1>
              <p className="text-sm text-slate-600">
                শিক্ষকের দেওয়া ইউজারনেম ও পাসওয়ার্ড দিয়ে প্রবেশ করো
              </p>
            </div>
          </div>

          {error && (
            <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label
                htmlFor="student-username"
                className="mb-1.5 block text-base font-medium text-slate-800"
              >
                ইউজারনেম
              </label>
              <input
                id="student-username"
                type="text"
                autoComplete="username"
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="যেমন: rafi"
                className="min-h-[48px] w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-base text-slate-900 focus:border-slate-900 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="student-password"
                className="mb-1.5 block text-base font-medium text-slate-800"
              >
                পাসওয়ার্ড
              </label>
              <input
                id="student-password"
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

          <p className="mt-4 text-xs text-slate-500">
            নতুন শিক্ষার্থী নিবন্ধন বন্ধ আছে। লগইন তথ্যের জন্য শিক্ষকের সাথে যোগাযোগ করো।
          </p>
        </div>
      </div>
    </div>
  );
}
