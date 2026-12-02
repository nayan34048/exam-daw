import { useEffect, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { GraduationCap, UserCheck } from 'lucide-react';
import { auth, isFirebaseConfigured } from './firebase';
import { ExamEditor } from './components/ExamEditor';
import { PrintQuestionPaper } from './components/PrintQuestionPaper';
import { StudentExamView } from './components/StudentExamView';
import { StudentPortal } from './components/StudentPortal';
import { SubmissionsView } from './components/SubmissionsView';
import { TeacherDashboard } from './components/TeacherDashboard';
import { TeacherLogin } from './components/TeacherLogin';

type Route =
  | { name: 'home' }
  | { name: 'teacher-login' }
  | { name: 'teacher-dashboard' }
  | { name: 'teacher-edit'; examId: string }
  | { name: 'teacher-submissions'; examId: string }
  | { name: 'teacher-print'; examId: string }
  | { name: 'student-portal' }
  | { name: 'student-exam'; examId: string; studentName: string };

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(!isFirebaseConfigured);
  const [route, setRoute] = useState<Route>({ name: 'home' });

  useEffect(() => {
    if (!auth) {
      setAuthReady(true);
      return;
    }
    const unsub = onAuthStateChanged(auth, (u) => {
      setUser(u);
      setAuthReady(true);
    });
    return () => unsub();
  }, []);

  if (!isFirebaseConfigured) {
    return (
      <div className="min-h-screen bg-white px-4 py-10">
        <div className="mx-auto max-w-md rounded-xl border border-slate-200 bg-white p-6">
          <h1 className="text-xl font-bold text-slate-900">অনলাইন পরীক্ষা পোর্টাল</h1>
          <p className="mt-3 text-base text-slate-700">
            অ্যাপটি চালু করতে Firebase এনভায়রনমেন্ট ভ্যারিয়েবল (
            <code className="rounded bg-slate-100 px-1.5 py-0.5 text-sm">
              VITE_FIREBASE_*
            </code>
            ) সেট করা প্রয়োজন।
          </p>
          <p className="mt-2 text-sm text-slate-600">
            লোকাল ডেভেলপমেন্টের জন্য{' '}
            <code className="rounded bg-slate-100 px-1 py-0.5">.env.local</code> ফাইলে
            এবং প্রোডাকশনের জন্য Vercel Project Settings → Environment Variables-এ
            মানগুলো যোগ করুন।
          </p>
        </div>
      </div>
    );
  }

  if (!authReady) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-white text-base text-slate-600">
        লোড হচ্ছে...
      </div>
    );
  }

  const isTeacherSignedIn = Boolean(user && !user.isAnonymous);

  if (route.name === 'teacher-login') {
    return (
      <TeacherLogin
        onBack={() => setRoute({ name: 'home' })}
        onSuccess={() => setRoute({ name: 'teacher-dashboard' })}
      />
    );
  }

  if (route.name === 'teacher-dashboard') {
    if (!isTeacherSignedIn || !user) {
      return (
        <TeacherLogin
          onBack={() => setRoute({ name: 'home' })}
          onSuccess={() => setRoute({ name: 'teacher-dashboard' })}
        />
      );
    }
    return (
      <TeacherDashboard
        teacherUid={user.uid}
        teacherEmail={user.email || ''}
        onEditExam={(examId) => setRoute({ name: 'teacher-edit', examId })}
        onViewSubmissions={(examId) => setRoute({ name: 'teacher-submissions', examId })}
        onPrintExam={(examId) => setRoute({ name: 'teacher-print', examId })}
        onLoggedOut={() => setRoute({ name: 'home' })}
      />
    );
  }

  if (route.name === 'teacher-edit') {
    if (!isTeacherSignedIn) {
      return (
        <TeacherLogin
          onBack={() => setRoute({ name: 'home' })}
          onSuccess={() => setRoute({ name: 'teacher-edit', examId: route.examId })}
        />
      );
    }
    return (
      <ExamEditor
        examId={route.examId}
        onBack={() => setRoute({ name: 'teacher-dashboard' })}
        onPrintExam={(examId) => setRoute({ name: 'teacher-print', examId })}
      />
    );
  }

  if (route.name === 'teacher-submissions') {
    if (!isTeacherSignedIn) {
      return (
        <TeacherLogin
          onBack={() => setRoute({ name: 'home' })}
          onSuccess={() =>
            setRoute({ name: 'teacher-submissions', examId: route.examId })
          }
        />
      );
    }
    return (
      <SubmissionsView
        examId={route.examId}
        onBack={() => setRoute({ name: 'teacher-dashboard' })}
      />
    );
  }

  if (route.name === 'teacher-print') {
    if (!isTeacherSignedIn) {
      return (
        <TeacherLogin
          onBack={() => setRoute({ name: 'home' })}
          onSuccess={() => setRoute({ name: 'teacher-print', examId: route.examId })}
        />
      );
    }
    return (
      <PrintQuestionPaper
        examId={route.examId}
        onBack={() => setRoute({ name: 'teacher-dashboard' })}
      />
    );
  }

  if (route.name === 'student-portal') {
    return (
      <StudentPortal
        currentUid={user?.uid || null}
        isAnonymous={Boolean(user?.isAnonymous)}
        onBack={() => setRoute({ name: 'home' })}
        onOpenExam={(examId, studentName) =>
          setRoute({ name: 'student-exam', examId, studentName })
        }
      />
    );
  }

  if (route.name === 'student-exam') {
    if (!user) {
      return (
        <StudentPortal
          currentUid={null}
          isAnonymous={false}
          onBack={() => setRoute({ name: 'home' })}
          onOpenExam={(examId, studentName) =>
            setRoute({ name: 'student-exam', examId, studentName })
          }
        />
      );
    }
    return (
      <StudentExamView
        examId={route.examId}
        studentUid={user.uid}
        studentName={route.studentName}
        onBack={() => setRoute({ name: 'student-portal' })}
      />
    );
  }

  // Home Page
  return (
    <div className="flex min-h-screen items-center justify-center bg-white px-4 py-8">
      <div className="w-full max-w-sm space-y-6 text-center">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">অনলাইন পরীক্ষা</h1>
          <p className="mt-1.5 text-base text-slate-600">
            আপনার ভূমিকা নির্বাচন করুন
          </p>
        </div>

        <div className="space-y-3">
          <button
            type="button"
            onClick={() =>
              setRoute(
                isTeacherSignedIn
                  ? { name: 'teacher-dashboard' }
                  : { name: 'teacher-login' }
              )
            }
            className="flex min-h-[60px] w-full items-center justify-center gap-3 rounded-xl border border-slate-900 bg-slate-900 px-5 py-4 text-lg font-semibold text-white hover:bg-slate-800"
          >
            <UserCheck className="h-6 w-6" />
            শিক্ষক
          </button>

          <button
            type="button"
            onClick={() => setRoute({ name: 'student-portal' })}
            className="flex min-h-[60px] w-full items-center justify-center gap-3 rounded-xl border border-slate-300 bg-white px-5 py-4 text-lg font-semibold text-slate-900 hover:bg-slate-50"
          >
            <GraduationCap className="h-6 w-6" />
            শিক্ষার্থী
          </button>
        </div>
      </div>
    </div>
  );
}
