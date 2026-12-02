import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { signInAnonymously, signOut } from 'firebase/auth';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import { ArrowLeft, BookOpen, CheckCircle2, Clock, User } from 'lucide-react';
import { formatFirebaseError, requireFirebase } from '../firebase';
import type { Exam, Submission } from '../types';
import { toBengaliNumber } from '../utils/bengali';

const STUDENT_NAME_KEY = 'exam_portal_student_name';

interface StudentPortalProps {
  currentUid: string | null;
  isAnonymous: boolean;
  onBack: () => void;
  onOpenExam: (examId: string, studentName: string) => void;
}

export function StudentPortal({
  currentUid,
  isAnonymous,
  onBack,
  onOpenExam,
}: StudentPortalProps) {
  const [savedName, setSavedName] = useState<string>(() => {
    return localStorage.getItem(STUDENT_NAME_KEY) || '';
  });
  const [nameInput, setNameInput] = useState(savedName);
  const [entering, setEntering] = useState(false);
  const [ready, setReady] = useState(Boolean(savedName && currentUid && isAnonymous));

  const [exams, setExams] = useState<Exam[]>([]);
  const [submissions, setSubmissions] = useState<Record<string, Submission>>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (savedName && currentUid && isAnonymous) {
      setReady(true);
    } else {
      setReady(false);
    }
  }, [savedName, currentUid, isAnonymous]);

  useEffect(() => {
    if (!ready || !currentUid) return;
    setLoading(true);
    const { db } = requireFirebase();

    const unsubExams = onSnapshot(
      query(collection(db, 'exams'), where('published', '==', true)),
      (snap) => {
        const list = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<Exam, 'id'>),
        }));
        list.sort((a, b) => {
          const tA = a.createdAt?.toMillis?.() || 0;
          const tB = b.createdAt?.toMillis?.() || 0;
          return tB - tA;
        });
        setExams(list);
        setLoading(false);
      },
      (err) => {
        setError(formatFirebaseError(err));
        setLoading(false);
      }
    );

    const unsubSubs = onSnapshot(
      query(collection(db, 'submissions'), where('studentUid', '==', currentUid)),
      (snap) => {
        const map: Record<string, Submission> = {};
        snap.docs.forEach((d) => {
          const data = d.data() as Omit<Submission, 'id'>;
          map[data.examId] = { id: d.id, ...data };
        });
        setSubmissions(map);
      },
      (err) => {
        setError(formatFirebaseError(err));
      }
    );

    return () => {
      unsubExams();
      unsubSubs();
    };
  }, [ready, currentUid]);

  async function handleEnter(e: FormEvent) {
    e.preventDefault();
    setError('');
    const trimmed = nameInput.trim();
    if (!trimmed) {
      setError('তোমার নাম লিখো।');
      return;
    }

    setEntering(true);
    try {
      const { auth } = requireFirebase();
      const isDifferentStudent =
        trimmed.toLowerCase() !== savedName.trim().toLowerCase();

      if (auth.currentUser && (!auth.currentUser.isAnonymous || isDifferentStudent)) {
        await signOut(auth);
      }
      if (!auth.currentUser) {
        await signInAnonymously(auth);
      }

      if (isDifferentStudent) {
        setSubmissions({});
      }
      localStorage.setItem(STUDENT_NAME_KEY, trimmed);
      setSavedName(trimmed);
      setReady(true);
    } catch (err) {
      setError(formatFirebaseError(err));
    } finally {
      setEntering(false);
    }
  }

  const sortedExams = useMemo(() => exams, [exams]);

  return (
    <div className="min-h-screen bg-white px-4 py-6">
      <div className="mx-auto max-w-xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-slate-300 px-4 py-2 text-base font-medium text-slate-700 hover:bg-slate-50"
          >
            <ArrowLeft className="h-5 w-5" />
            হোম
          </button>

          {ready && (
            <button
              type="button"
              onClick={() => {
                setNameInput('');
                setReady(false);
              }}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-slate-300 px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              <User className="h-4 w-4" />
              {savedName} (পরিবর্তন)
            </button>
          )}
        </div>

        {error && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            {error}
          </div>
        )}

        {!ready ? (
          <form
            onSubmit={handleEnter}
            className="space-y-4 rounded-xl border border-slate-200 bg-white p-6"
          >
            <h1 className="text-xl font-bold text-slate-900">শিক্ষার্থী প্রবেশ</h1>
            <p className="text-base text-slate-600">
              প্রকাশিত পরীক্ষাসমূহ দেখতে ও অংশগ্রহণ করতে শুধু তোমার নাম লিখো।
            </p>

            <div>
              <label htmlFor="student-name" className="mb-1.5 block text-base font-medium text-slate-800">
                তোমার নাম
              </label>
              <input
                id="student-name"
                type="text"
                required
                value={nameInput}
                onChange={(e) => setNameInput(e.target.value)}
                placeholder="যেমন: রাফি / তানহা"
                className="min-h-[48px] w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-base text-slate-900 focus:border-slate-900 focus:outline-none"
              />
            </div>

            <button
              type="submit"
              disabled={entering}
              className="min-h-[48px] w-full rounded-lg bg-slate-900 px-4 py-3 text-base font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
            >
              {entering ? 'প্রবেশ করছে...' : 'প্রবেশ করুন'}
            </button>
          </form>
        ) : (
          <section className="space-y-4">
            <div>
              <h1 className="text-xl font-bold text-slate-900">প্রকাশিত পরীক্ষাসমূহ</h1>
              <p className="text-sm text-slate-600">স্বাগতম, {savedName}</p>
            </div>

            {loading ? (
              <p className="py-8 text-center text-base text-slate-500">লোড হচ্ছে...</p>
            ) : sortedExams.length === 0 ? (
              <div className="rounded-xl border border-slate-200 p-6 text-center text-base text-slate-600">
                বর্তমানে কোনো প্রকাশিত পরীক্ষা নেই।
              </div>
            ) : (
              sortedExams.map((exam) => {
                const sub = submissions[exam.id];
                const isDone = sub && (sub.status === 'submitted' || sub.status === 'graded');
                const inProgress = sub && sub.status === 'in_progress';

                return (
                  <div
                    key={exam.id}
                    className="rounded-xl border border-slate-200 bg-white p-4"
                  >
                    <div className="mb-3">
                      <h2 className="text-lg font-bold text-slate-900">{exam.title}</h2>
                      <div className="mt-1 flex flex-wrap items-center gap-3 text-sm text-slate-600">
                        <span className="inline-flex items-center gap-1">
                          <Clock className="h-4 w-4" />
                          {toBengaliNumber(exam.durationMinutes)} মিনিট
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <BookOpen className="h-4 w-4" />
                          {toBengaliNumber(exam.questionCount)}টি প্রশ্ন • পূর্ণমান:{' '}
                          {toBengaliNumber(exam.totalMarks)}
                        </span>
                      </div>
                    </div>

                    {isDone && sub ? (
                      <div className="space-y-3">
                        <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm font-medium text-emerald-800">
                          <CheckCircle2 className="h-4 w-4 shrink-0" />
                          <span>
                            {sub.status === 'graded'
                              ? `মূল্যায়িত • মোট প্রাপ্ত নম্বর: ${toBengaliNumber(sub.totalScore)} / ${toBengaliNumber(exam.totalMarks)}`
                              : `জমা দেওয়া হয়েছে • MCQ নম্বর: ${toBengaliNumber(sub.mcqScore)} / ${toBengaliNumber(sub.mcqTotal)}`}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => onOpenExam(exam.id, savedName)}
                          className="min-h-[48px] w-full rounded-lg border border-slate-900 bg-white px-4 py-2.5 text-base font-semibold text-slate-900 hover:bg-slate-50"
                        >
                          ফলাফল ও উত্তর দেখো
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onOpenExam(exam.id, savedName)}
                        className="min-h-[48px] w-full rounded-lg bg-slate-900 px-4 py-2.5 text-base font-semibold text-white hover:bg-slate-800"
                      >
                        {inProgress ? 'পরীক্ষা চালিয়ে যাও' : 'পরীক্ষা শুরু করো'}
                      </button>
                    )}
                  </div>
                );
              })
            )}
          </section>
        )}
      </div>
    </div>
  );
}
