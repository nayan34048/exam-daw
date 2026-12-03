import { useEffect, useState, type FormEvent } from 'react';
import { signOut } from 'firebase/auth';
import {
  addDoc,
  collection,
  doc,
  getDocs,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  ClipboardList,
  Edit3,
  Eye,
  EyeOff,
  LogOut,
  Plus,
  Printer,
  Trash2,
  Users,
} from 'lucide-react';
import { formatFirebaseError, requireFirebase } from '../firebase';
import type { Exam, ExamLanguage } from '../types';
import { toBengaliNumber } from '../utils/bengali';

interface TeacherDashboardProps {
  teacherUid: string;
  teacherEmail: string;
  onEditExam: (examId: string) => void;
  onViewSubmissions: (examId: string) => void;
  onPrintExam: (examId: string, withAnswers: boolean) => void;
  onManageStudents: () => void;
  onLoggedOut: () => void;
}

export function TeacherDashboard({
  teacherUid,
  teacherEmail,
  onEditExam,
  onViewSubmissions,
  onPrintExam,
  onManageStudents,
  onLoggedOut,
}: TeacherDashboardProps) {
  const [exams, setExams] = useState<Exam[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [showCreate, setShowCreate] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newDuration, setNewDuration] = useState(30);
  const [newLanguage, setNewLanguage] = useState<ExamLanguage>('bn');
  const [creating, setCreating] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [busyExamId, setBusyExamId] = useState<string | null>(null);

  useEffect(() => {
    const { db } = requireFirebase();
    const q = query(collection(db, 'exams'), orderBy('createdAt', 'desc'));
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list: Exam[] = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<Exam, 'id'>),
        }));
        setExams(list);
        setLoading(false);
      },
      (err) => {
        setError(formatFirebaseError(err));
        setLoading(false);
      }
    );
    return () => unsub();
  }, []);

  async function handleCreateExam(e: FormEvent) {
    e.preventDefault();
    setError('');
    if (!newTitle.trim()) {
      setError('পরীক্ষার শিরোনাম লিখুন।');
      return;
    }

    setCreating(true);
    try {
      const { db } = requireFirebase();
      const docRef = await addDoc(collection(db, 'exams'), {
        title: newTitle.trim(),
        durationMinutes: Math.max(1, Math.min(600, Number(newDuration) || 30)),
        language: newLanguage,
        published: false,
        totalMarks: 0,
        questionCount: 0,
        teacherUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setNewTitle('');
      setNewDuration(30);
      setShowCreate(false);
      onEditExam(docRef.id);
    } catch (err) {
      setError(formatFirebaseError(err));
    } finally {
      setCreating(false);
    }
  }

  async function togglePublish(exam: Exam) {
    setError('');
    setBusyExamId(exam.id);
    try {
      const { db } = requireFirebase();
      await updateDoc(doc(db, 'exams', exam.id), {
        published: !exam.published,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      setError(formatFirebaseError(err));
    } finally {
      setBusyExamId(null);
    }
  }

  async function handleDeleteExam(examId: string) {
    setError('');
    setBusyExamId(examId);
    try {
      const { db } = requireFirebase();
      const batch = writeBatch(db);

      const gSnap = await getDocs(collection(db, 'exams', examId, 'groups'));
      gSnap.forEach((d) => batch.delete(d.ref));

      const qSnap = await getDocs(collection(db, 'exams', examId, 'questions'));
      qSnap.forEach((d) => batch.delete(d.ref));

      const sSnap = await getDocs(
        query(collection(db, 'submissions'), where('examId', '==', examId))
      );
      sSnap.forEach((d) => batch.delete(d.ref));

      batch.delete(doc(db, 'exams', examId));
      await batch.commit();
      setConfirmDeleteId(null);
    } catch (err) {
      setError(formatFirebaseError(err));
    } finally {
      setBusyExamId(null);
    }
  }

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
      <div className="mx-auto max-w-2xl">
        <header className="mb-6 flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
          <div>
            <h1 className="text-2xl font-bold text-slate-900">শিক্ষক প্যানেল</h1>
            <p className="text-sm text-slate-600">{teacherEmail}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onManageStudents}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-slate-300 px-3.5 py-2 text-base font-medium text-slate-800 hover:bg-slate-50"
            >
              <Users className="h-4 w-4" />
              শিক্ষার্থী ও ফলাফল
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
        </header>

        {error && (
          <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            {error}
          </div>
        )}

        <div className="mb-6">
          {!showCreate ? (
            <button
              type="button"
              onClick={() => setShowCreate(true)}
              className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 py-3 text-base font-semibold text-white hover:bg-slate-800"
            >
              <Plus className="h-5 w-5" />
              নতুন পরীক্ষা তৈরি করুন
            </button>
          ) : (
            <form
              onSubmit={handleCreateExam}
              className="space-y-4 rounded-xl border border-slate-300 bg-slate-50 p-4"
            >
              <h2 className="text-lg font-bold text-slate-900">নতুন পরীক্ষার তথ্য</h2>

              <div>
                <label className="mb-1 block text-base font-medium text-slate-800">
                  পরীক্ষার শিরোনাম
                </label>
                <input
                  type="text"
                  required
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="যেমন: রসায়ন অধ্যায় ৩ — মডেল টেস্ট"
                  className="min-h-[48px] w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-base text-slate-900 focus:border-slate-900 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-base font-medium text-slate-800">
                    সময় (মিনিট)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={600}
                    required
                    value={newDuration}
                    onChange={(e) => setNewDuration(Number(e.target.value))}
                    className="min-h-[48px] w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-base text-slate-900 focus:border-slate-900 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-base font-medium text-slate-800">
                    প্রধান ভাষা (পরীক্ষার ডিফল্ট)
                  </label>
                  <select
                    value={newLanguage}
                    onChange={(e) => setNewLanguage(e.target.value as ExamLanguage)}
                    className="min-h-[48px] w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-base text-slate-900 focus:border-slate-900 focus:outline-none"
                  >
                    <option value="bn">বাংলা (ক, খ, গ, ঘ)</option>
                    <option value="en">English (A, B, C, D)</option>
                  </select>
                </div>
              </div>

              <div className="flex flex-wrap gap-3">
                <button
                  type="submit"
                  disabled={creating}
                  className="min-h-[48px] flex-1 rounded-lg bg-slate-900 px-4 py-2.5 text-base font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                >
                  {creating ? 'তৈরি হচ্ছে...' : 'তৈরি করে প্রশ্ন যোগ করুন'}
                </button>
                <button
                  type="button"
                  onClick={() => setShowCreate(false)}
                  className="min-h-[48px] rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-base font-medium text-slate-700 hover:bg-slate-50"
                >
                  বাতিল
                </button>
              </div>
            </form>
          )}
        </div>

        <section className="space-y-4">
          <h2 className="text-lg font-bold text-slate-900">সকল পরীক্ষা</h2>

          {loading ? (
            <p className="py-8 text-center text-base text-slate-500">লোড হচ্ছে...</p>
          ) : exams.length === 0 ? (
            <div className="rounded-xl border border-slate-200 p-6 text-center text-base text-slate-600">
              এখনো কোনো পরীক্ষা তৈরি করা হয়নি।
            </div>
          ) : (
            exams.map((exam) => (
              <div
                key={exam.id}
                className="rounded-xl border border-slate-200 bg-white p-4"
              >
                <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h3 className="text-lg font-bold text-slate-900">{exam.title}</h3>
                    <p className="mt-1 text-sm text-slate-600">
                      সময়: {toBengaliNumber(exam.durationMinutes)} মিনিট • প্রশ্ন:{' '}
                      {toBengaliNumber(exam.questionCount)}টি • পূর্ণমান:{' '}
                      {toBengaliNumber(exam.totalMarks)} • ডিফল্ট:{' '}
                      {exam.language === 'en' ? 'English (A-D)' : 'বাংলা (ক-ঘ)'}
                    </p>
                  </div>

                  <button
                    type="button"
                    disabled={busyExamId === exam.id}
                    onClick={() => togglePublish(exam)}
                    className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border px-3 py-1.5 text-sm font-semibold ${
                      exam.published
                        ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                        : 'border-slate-300 bg-slate-50 text-slate-700'
                    }`}
                  >
                    {exam.published ? (
                      <>
                        <Eye className="h-4 w-4" />
                        প্রকাশিত
                      </>
                    ) : (
                      <>
                        <EyeOff className="h-4 w-4" />
                        অপ্রকাশিত
                      </>
                    )}
                  </button>
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <button
                    type="button"
                    onClick={() => onEditExam(exam.id)}
                    className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-base font-medium text-slate-800 hover:bg-slate-50"
                  >
                    <Edit3 className="h-4 w-4" />
                    প্রশ্ন সম্পাদনা
                  </button>

                  <button
                    type="button"
                    onClick={() => onViewSubmissions(exam.id)}
                    className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-base font-medium text-slate-800 hover:bg-slate-50"
                  >
                    <ClipboardList className="h-4 w-4" />
                    উত্তরপত্র ও নম্বর
                  </button>

                  <button
                    type="button"
                    onClick={() => onPrintExam(exam.id, false)}
                    className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50"
                  >
                    <Printer className="h-4 w-4" />
                    PDF (উত্তর ছাড়া)
                  </button>

                  <button
                    type="button"
                    onClick={() => onPrintExam(exam.id, true)}
                    className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50"
                  >
                    <Printer className="h-4 w-4" />
                    PDF (উত্তর ও ব্যাখ্যাসহ)
                  </button>
                </div>

                <div className="mt-2">
                  {confirmDeleteId === exam.id ? (
                    <div className="flex gap-2">
                      <button
                        type="button"
                        disabled={busyExamId === exam.id}
                        onClick={() => handleDeleteExam(exam.id)}
                        className="min-h-[44px] flex-1 rounded-lg bg-red-600 px-3 py-2 text-sm font-semibold text-white hover:bg-red-700"
                      >
                        নিশ্চিত মুছুন
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="min-h-[44px] rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700"
                      >
                        না
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(exam.id)}
                      className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg border border-red-200 bg-white px-3 py-2 text-base font-medium text-red-700 hover:bg-red-50"
                    >
                      <Trash2 className="h-4 w-4" />
                      পরীক্ষা মুছুন
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </section>
      </div>
    </div>
  );
}
