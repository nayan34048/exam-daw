import { useEffect, useMemo, useState } from 'react';
import { signOut } from 'firebase/auth';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import {
  ArrowLeft,
  BookOpen,
  Calendar,
  CheckCircle2,
  Clock,
  LogOut,
} from 'lucide-react';
import { formatFirebaseError, requireFirebase } from '../firebase';
import type { Exam, StudentProfile, Submission } from '../types';
import { formatDateTime, toBengaliNumber } from '../utils/bengali';

interface StudentPortalProps {
  student: StudentProfile;
  onBack: () => void;
  onOpenExam: (examId: string) => void;
  onLoggedOut: () => void;
}

export function StudentPortal({
  student,
  onBack,
  onOpenExam,
  onLoggedOut,
}: StudentPortalProps) {
  const [exams, setExams] = useState<Exam[]>([]);
  const [submissionsList, setSubmissionsList] = useState<Submission[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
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
      query(collection(db, 'submissions'), where('studentUid', '==', student.uid)),
      (snap) => {
        const list = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<Submission, 'id'>),
        }));
        list.sort((a, b) => {
          const tA = a.startedAt?.toMillis?.() || 0;
          const tB = b.startedAt?.toMillis?.() || 0;
          return tB - tA;
        });
        setSubmissionsList(list);
      },
      (err) => setError(formatFirebaseError(err))
    );

    return () => {
      unsubExams();
      unsubSubs();
    };
  }, [student.uid]);

  const submissionsByExam = useMemo(() => {
    const map: Record<string, Submission> = {};
    for (const s of submissionsList) {
      map[s.examId] = s;
    }
    return map;
  }, [submissionsList]);

  const examMap = useMemo(() => {
    const map: Record<string, Exam> = {};
    for (const ex of exams) {
      map[ex.id] = ex;
    }
    return map;
  }, [exams]);

  const stats = useMemo(() => {
    const finished = submissionsList.filter(
      (s) => s.status === 'submitted' || s.status === 'graded'
    );
    const totalScore = finished.reduce((sum, s) => sum + (Number(s.totalScore) || 0), 0);
    return { count: finished.length, totalScore };
  }, [submissionsList]);

  async function handleLogout() {
    try {
      const { auth } = requireFirebase();
      await signOut(auth);
      onLoggedOut();
    } catch (err) {
      setError(formatFirebaseError(err));
    }
  }

  return (
    <div className="min-h-screen bg-white px-4 py-6">
      <div className="mx-auto max-w-xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-slate-300 px-3.5 py-2 text-base font-medium text-slate-700 hover:bg-slate-50"
          >
            <ArrowLeft className="h-5 w-5" />
            হোম
          </button>

          <button
            type="button"
            onClick={handleLogout}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-slate-300 px-3.5 py-2 text-base font-medium text-slate-700 hover:bg-slate-50"
          >
            <LogOut className="h-4 w-4" />
            লগ আউট
          </button>
        </div>

        {/* Student Profile Summary */}
        <section className="rounded-xl border border-slate-200 bg-slate-50 p-4">
          <h1 className="text-xl font-bold text-slate-900">{student.displayName}</h1>
          <p className="text-sm text-slate-600">
            ইউজারনেম: {student.username} • সম্পন্ন পরীক্ষা:{' '}
            {toBengaliNumber(stats.count)}টি • মোট অর্জিত নম্বর:{' '}
            {toBengaliNumber(stats.totalScore)}
          </p>
        </section>

        {error && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            {error}
          </div>
        )}

        {/* Published Exams */}
        <section className="space-y-3">
          <h2 className="text-lg font-bold text-slate-900">প্রকাশিত পরীক্ষাসমূহ</h2>

          {loading ? (
            <p className="py-6 text-center text-base text-slate-500">লোড হচ্ছে...</p>
          ) : exams.length === 0 ? (
            <div className="rounded-xl border border-slate-200 p-6 text-center text-base text-slate-600">
              বর্তমানে কোনো প্রকাশিত পরীক্ষা নেই।
            </div>
          ) : (
            exams.map((exam) => {
              const sub = submissionsByExam[exam.id];
              const isDone =
                sub && (sub.status === 'submitted' || sub.status === 'graded');
              const inProgress = sub && sub.status === 'in_progress';

              return (
                <div
                  key={exam.id}
                  className="rounded-xl border border-slate-200 bg-white p-4"
                >
                  <div className="mb-3">
                    <h3 className="text-lg font-bold text-slate-900">{exam.title}</h3>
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
                      <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm font-normal text-emerald-900">
                        <CheckCircle2 className="h-4 w-4 shrink-0" />
                        <span>
                          {sub.status === 'graded'
                            ? `মূল্যায়িত • মোট প্রাপ্ত নম্বর: ${toBengaliNumber(sub.totalScore)} / ${toBengaliNumber(exam.totalMarks)}`
                            : `জমা দেওয়া হয়েছে • MCQ নম্বর: ${toBengaliNumber(sub.mcqScore)} / ${toBengaliNumber(sub.mcqTotal)}`}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => onOpenExam(exam.id)}
                        className="min-h-[48px] w-full rounded-lg border border-slate-900 bg-white px-4 py-2.5 text-base font-semibold text-slate-900 hover:bg-slate-50"
                      >
                        ফলাফল ও উত্তর দেখো
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onOpenExam(exam.id)}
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

        {/* Individual Student Examination History */}
        <section className="space-y-3 border-t border-slate-200 pt-5">
          <h2 className="text-lg font-bold text-slate-900">
            আমার পরীক্ষার ইতিহাস ({toBengaliNumber(submissionsList.length)})
          </h2>

          {submissionsList.length === 0 ? (
            <div className="rounded-xl border border-slate-200 p-5 text-center text-base text-slate-500">
              এখনো কোনো পরীক্ষায় অংশগ্রহণ করোনি।
            </div>
          ) : (
            <div className="space-y-3">
              {submissionsList.map((sub) => {
                const examObj = examMap[sub.examId];
                const statusText =
                  sub.status === 'graded'
                    ? 'মূল্যায়িত'
                    : sub.status === 'submitted'
                      ? 'জমা দেওয়া হয়েছে'
                      : 'চলমান';
                return (
                  <div
                    key={sub.id}
                    className="rounded-xl border border-slate-200 bg-white p-4"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <h3 className="text-base font-bold text-slate-900">
                        {sub.examTitle}
                      </h3>
                      <span
                        className={`rounded-md border px-2.5 py-0.5 text-xs font-semibold ${
                          sub.status === 'graded'
                            ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                            : sub.status === 'submitted'
                              ? 'border-slate-300 bg-slate-100 text-slate-800'
                              : 'border-amber-300 bg-amber-50 text-amber-800'
                        }`}
                      >
                        {statusText}
                      </span>
                    </div>

                    <div className="mt-2 space-y-1 text-sm font-normal text-slate-700">
                      <p className="flex items-center gap-1.5">
                        <Calendar className="h-4 w-4 text-slate-500" />
                        <span>
                          তারিখ: {formatDateTime(sub.submittedAt || sub.startedAt)}
                        </span>
                      </p>
                      <p>
                        MCQ: {toBengaliNumber(sub.mcqScore)} /{' '}
                        {toBengaliNumber(sub.mcqTotal)} • লিখিত:{' '}
                        {sub.status === 'graded'
                          ? toBengaliNumber(sub.manualTotal)
                          : 'মূল্যায়নাধীন'}{' '}
                        • মোট: <strong>{toBengaliNumber(sub.totalScore)}</strong>
                        {examObj ? ` / ${toBengaliNumber(examObj.totalMarks)}` : ''}
                      </p>
                      {sub.teacherComment && (
                        <p className="text-slate-600">
                          মন্তব্য: {sub.teacherComment}
                        </p>
                      )}
                    </div>

                    {examObj && (
                      <button
                        type="button"
                        onClick={() => onOpenExam(sub.examId)}
                        className="mt-3 min-h-[42px] rounded-lg border border-slate-300 bg-white px-3.5 py-1.5 text-sm font-medium text-slate-800 hover:bg-slate-50"
                      >
                        {sub.status === 'in_progress'
                          ? 'পরীক্ষা চালিয়ে যাও'
                          : 'বিস্তারিত ফলাফল দেখো'}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
