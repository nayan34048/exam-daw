import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  collection,
  doc,
  onSnapshot,
  orderBy,
  query,
  updateDoc,
  where,
} from 'firebase/firestore';
import { ArrowLeft, CheckCircle2, Lock, Save, XCircle } from 'lucide-react';
import { formatFirebaseError, requireFirebase } from '../firebase';
import type { Exam, Question, QuestionGroup, Submission } from '../types';
import {
  formatDateTime,
  formatNum,
  getOptionLabels,
  toBengaliNumber,
} from '../utils/bengali';
import { MathText } from './MathText';

interface SubmissionsViewProps {
  examId: string;
  onBack: () => void;
}

export function SubmissionsView({ examId, onBack }: SubmissionsViewProps) {
  const [exam, setExam] = useState<Exam | null>(null);
  const [groups, setGroups] = useState<QuestionGroup[]>([]);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [submissions, setSubmissions] = useState<Submission[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [savedMsg, setSavedMsg] = useState('');
  const [saving, setSaving] = useState(false);

  // Grading state for selected submission
  const [manualScores, setManualScores] = useState<Record<string, number>>({});
  const [questionFeedback, setQuestionFeedback] = useState<Record<string, string>>({});
  const [teacherComment, setTeacherComment] = useState('');

  useEffect(() => {
    const { db } = requireFirebase();

    const unsubExam = onSnapshot(
      doc(db, 'exams', examId),
      (snap) => {
        if (snap.exists()) {
          setExam({ id: snap.id, ...(snap.data() as Omit<Exam, 'id'>) });
        }
      },
      (err) => setError(formatFirebaseError(err))
    );

    const unsubGroups = onSnapshot(
      query(collection(db, 'exams', examId, 'groups'), orderBy('order', 'asc')),
      (snap) => {
        setGroups(
          snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<QuestionGroup, 'id'>),
          }))
        );
      },
      (err) => setError(formatFirebaseError(err))
    );

    const unsubQ = onSnapshot(
      query(collection(db, 'exams', examId, 'questions'), orderBy('order', 'asc')),
      (snap) => {
        setQuestions(
          snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<Question, 'id'>),
          }))
        );
      },
      (err) => setError(formatFirebaseError(err))
    );

    const unsubSub = onSnapshot(
      query(collection(db, 'submissions'), where('examId', '==', examId)),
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
        setSubmissions(list);
        setLoading(false);
      },
      (err) => {
        setError(formatFirebaseError(err));
        setLoading(false);
      }
    );

    return () => {
      unsubExam();
      unsubGroups();
      unsubQ();
      unsubSub();
    };
  }, [examId]);

  const groupMap = useMemo(() => {
    const map: Record<string, QuestionGroup> = {};
    for (const g of groups) map[g.id] = g;
    return map;
  }, [groups]);

  const selected = useMemo(
    () => submissions.find((s) => s.id === selectedId) || null,
    [submissions, selectedId]
  );

  useEffect(() => {
    if (selected) {
      setManualScores({ ...(selected.manualScores || {}) });
      setQuestionFeedback({ ...(selected.questionFeedback || {}) });
      setTeacherComment(selected.teacherComment || '');
      setSavedMsg('');
    }
  }, [selected?.id]);

  const mcqQuestions = useMemo(
    () => questions.filter((q) => q.type === 'mcq'),
    [questions]
  );
  const manualQuestions = useMemo(
    () => questions.filter((q) => q.type !== 'mcq'),
    [questions]
  );

  async function handleSaveGrade(e: FormEvent) {
    e.preventDefault();
    if (!selected) return;
    setError('');
    setSavedMsg('');
    setSaving(true);

    try {
      const { db } = requireFirebase();
      const cleanedScores: Record<string, number> = {};
      const cleanedFeedback: Record<string, string> = {};
      let manualTotal = 0;

      for (const q of manualQuestions) {
        const raw = Number(manualScores[q.id] ?? 0);
        const clamped = Math.max(0, Math.min(q.marks, Number.isFinite(raw) ? raw : 0));
        cleanedScores[q.id] = clamped;
        manualTotal += clamped;

        const fb = (questionFeedback[q.id] || '').trim();
        if (fb) {
          cleanedFeedback[q.id] = fb;
        }
      }

      const totalScore = (selected.mcqScore || 0) + manualTotal;

      await updateDoc(doc(db, 'submissions', selected.id), {
        manualScores: cleanedScores,
        questionFeedback: cleanedFeedback,
        manualTotal,
        totalScore,
        teacherComment: teacherComment.trim(),
        status: 'graded',
      });
      setSavedMsg('নম্বর ও মন্তব্য সফলভাবে সংরক্ষিত হয়েছে।');
    } catch (err) {
      setError(formatFirebaseError(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="min-h-screen bg-white px-4 py-6">
      <div className="mx-auto max-w-2xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
          <button
            type="button"
            onClick={() => {
              if (selectedId) {
                setSelectedId(null);
              } else {
                onBack();
              }
            }}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-slate-300 px-4 py-2 text-base font-medium text-slate-700 hover:bg-slate-50"
          >
            <ArrowLeft className="h-5 w-5" />
            {selectedId ? 'সব উত্তরপত্র' : 'ড্যাশবোর্ড'}
          </button>
          {exam && <h1 className="text-lg font-bold text-slate-900">{exam.title}</h1>}
        </div>

        {error && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            {error}
          </div>
        )}

        {loading ? (
          <p className="py-8 text-center text-base text-slate-500">লোড হচ্ছে...</p>
        ) : !selected ? (
          <section className="space-y-3">
            <h2 className="text-lg font-bold text-slate-900">
              শিক্ষার্থীদের উত্তরপত্র ({toBengaliNumber(submissions.length)}টি)
            </h2>

            {submissions.length === 0 ? (
              <div className="rounded-xl border border-slate-200 p-6 text-center text-base text-slate-600">
                এখনো কোনো শিক্ষার্থী এই পরীক্ষায় অংশগ্রহণ করেনি।
              </div>
            ) : (
              submissions.map((sub) => {
                const statusText =
                  sub.status === 'graded'
                    ? 'মূল্যায়িত'
                    : sub.status === 'submitted'
                      ? 'জমা দিয়েছে'
                      : 'চলমান';
                return (
                  <button
                    key={sub.id}
                    type="button"
                    onClick={() => setSelectedId(sub.id)}
                    className="block w-full rounded-xl border border-slate-200 bg-white p-4 text-left hover:border-slate-400"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-lg font-bold text-slate-900">
                        {sub.studentName}
                        {sub.studentUsername ? ` (${sub.studentUsername})` : ''}
                      </span>
                      <span
                        className={`rounded-md border px-2.5 py-0.5 text-sm font-semibold ${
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
                    <div className="mt-2 space-y-1 text-sm font-normal text-slate-600">
                      <p>
                        মোট নম্বর: {toBengaliNumber(sub.totalScore)} /{' '}
                        {toBengaliNumber(exam?.totalMarks || 0)} (MCQ:{' '}
                        {toBengaliNumber(sub.mcqScore)}/{toBengaliNumber(sub.mcqTotal)},
                        লিখিত: {toBengaliNumber(sub.manualTotal)})
                      </p>
                      <p>
                        শুরু: {formatDateTime(sub.startedAt)} • জমা:{' '}
                        {formatDateTime(sub.submittedAt)}
                        {sub.autoSubmitted ? ' (সময় শেষে স্বয়ংক্রিয় জমা)' : ''}
                      </p>
                    </div>
                  </button>
                );
              })
            )}
          </section>
        ) : (
          <div className="space-y-6">
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
              <h2 className="text-xl font-bold text-slate-900">
                {selected.studentName}
                {selected.studentUsername ? ` (${selected.studentUsername})` : ''}
              </h2>
              <p className="mt-1 text-sm text-slate-700">
                শুরু: {formatDateTime(selected.startedAt)} • জমা:{' '}
                {formatDateTime(selected.submittedAt)}
              </p>
              <p className="mt-1 text-base font-semibold text-slate-900">
                MCQ নম্বর: {toBengaliNumber(selected.mcqScore)} /{' '}
                {toBengaliNumber(selected.mcqTotal)} • লিখিত নম্বর:{' '}
                {toBengaliNumber(selected.manualTotal)} • মোট:{' '}
                {toBengaliNumber(selected.totalScore)} /{' '}
                {toBengaliNumber(exam?.totalMarks || 0)}
              </p>
            </div>

            {savedMsg && (
              <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
                {savedMsg}
              </div>
            )}

            {/* MCQ Answers Breakdown */}
            {mcqQuestions.length > 0 && (
              <section className="space-y-3">
                <h3 className="text-lg font-bold text-slate-900">
                  বহুনির্বাচনি (MCQ) উত্তর বিবরণ
                </h3>
                {mcqQuestions.map((q, idx) => {
                  const grpLang =
                    (q.groupId && groupMap[q.groupId]?.language) ||
                    q.language ||
                    exam?.language ||
                    'bn';
                  const labels = getOptionLabels(grpLang);
                  const chosen = selected.mcqAnswers?.[q.id];
                  const answered = typeof chosen === 'number' && chosen >= 0 && chosen <= 3;
                  const isLocked = Boolean(selected.lockedMcqIds?.[q.id]);
                  const isCorrect = answered && chosen === q.correctIndex;
                  return (
                    <div
                      key={q.id}
                      className="rounded-xl border border-slate-200 bg-white p-4"
                    >
                      <div className="mb-2 flex items-start justify-between gap-2">
                        <div className="font-bold text-slate-900">
                          <span className="mr-1.5">
                            {formatNum(idx + 1, grpLang)}.
                          </span>
                          <MathText text={q.questionText} />
                        </div>
                        {isCorrect ? (
                          <span className="inline-flex shrink-0 items-center gap-1 text-sm font-semibold text-emerald-700">
                            <CheckCircle2 className="h-4 w-4" />
                            সঠিক (+{toBengaliNumber(q.marks)})
                          </span>
                        ) : (
                          <span className="inline-flex shrink-0 items-center gap-1 text-sm font-semibold text-red-700">
                            <XCircle className="h-4 w-4" />
                            {answered ? 'ভুল (০)' : 'উত্তর দেয়নি (০)'}
                          </span>
                        )}
                      </div>

                      <div className="space-y-1 text-sm font-normal text-slate-700">
                        <p className="flex flex-wrap items-center gap-1.5">
                          <span>শিক্ষার্থীর উত্তর:</span>
                          <span>
                            {answered
                              ? `${labels[chosen]}) ${q.options[chosen]}`
                              : 'উত্তর দেয়নি'}
                          </span>
                          {isLocked && (
                            <span className="inline-flex items-center gap-1 rounded bg-slate-100 px-1.5 py-0.5 text-xs text-slate-700">
                              <Lock className="h-3 w-3" />
                              লক করা
                            </span>
                          )}
                        </p>
                        <p>
                          সঠিক উত্তর:{' '}
                          <span className="text-emerald-800">
                            {labels[q.correctIndex]}) {q.options[q.correctIndex]}
                          </span>
                        </p>
                      </div>
                    </div>
                  );
                })}
              </section>
            )}

            {/* Manual Grading Form for Short & Creative */}
            <form onSubmit={handleSaveGrade} className="space-y-4">
              {manualQuestions.length > 0 && (
                <section className="space-y-3">
                  <h3 className="text-lg font-bold text-slate-900">
                    সংক্ষিপ্ত ও সৃজনশীল প্রশ্নের নম্বর দিন
                  </h3>
                  {manualQuestions.map((q, idx) => {
                    const grp = q.groupId ? groupMap[q.groupId] : undefined;
                    const grpLang = grp?.language || q.language || exam?.language || 'bn';
                    const labels = getOptionLabels(grpLang);
                    const stemText = grp?.stem || q.stem;

                    return (
                      <div
                        key={q.id}
                        className="space-y-3 rounded-xl border border-slate-200 bg-white p-4"
                      >
                        {stemText && (
                          <div className="rounded-lg bg-slate-50 p-2.5 text-sm font-normal text-slate-700">
                            <MathText text={stemText} />
                          </div>
                        )}

                        <div className="text-base font-bold text-slate-900">
                          <span className="mr-1.5">
                            {formatNum(idx + 1, grpLang)}.
                          </span>
                          {q.questionText ? (
                            <MathText text={q.questionText} />
                          ) : (
                            <span>সৃজনশীল প্রশ্ন</span>
                          )}
                          <span className="ml-2 text-sm font-normal text-slate-600">
                            [পূর্ণমান: {toBengaliNumber(q.marks)}]
                          </span>
                        </div>

                        {q.type === 'creative' && (
                          <div className="space-y-1 rounded-lg bg-slate-50 p-3 text-sm text-slate-700">
                            {q.subQuestions.map((sq, i) => (
                              <div key={i} className="font-bold">
                                <span>{labels[i] || sq.label})</span>{' '}
                                <MathText text={sq.text} />{' '}
                                <span className="font-normal">
                                  [{toBengaliNumber(sq.marks)}]
                                </span>
                              </div>
                            ))}
                          </div>
                        )}

                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                          <div>
                            <label className="mb-1 block text-sm font-medium text-slate-700">
                              প্রাপ্ত নম্বর (সর্বোচ্চ {toBengaliNumber(q.marks)})
                            </label>
                            <input
                              type="number"
                              step="0.5"
                              min={0}
                              max={q.marks}
                              value={manualScores[q.id] ?? 0}
                              onChange={(e) =>
                                setManualScores({
                                  ...manualScores,
                                  [q.id]: Number(e.target.value),
                                })
                              }
                              className="min-h-[48px] w-full rounded-lg border border-slate-300 px-3 py-2 text-base text-slate-900 focus:border-slate-900 focus:outline-none"
                            />
                          </div>

                          <div className="sm:col-span-2">
                            <label className="mb-1 block text-sm font-medium text-slate-700">
                              মন্তব্য / ফিডব্যাক (ঐচ্ছিক)
                            </label>
                            <input
                              type="text"
                              value={questionFeedback[q.id] ?? ''}
                              onChange={(e) =>
                                setQuestionFeedback({
                                  ...questionFeedback,
                                  [q.id]: e.target.value,
                                })
                              }
                              placeholder="যেমন: খ অংশে সূত্রটি আরেকটু স্পষ্ট লিখতে হবে"
                              className="min-h-[48px] w-full rounded-lg border border-slate-300 px-3 py-2 text-base text-slate-900 focus:border-slate-900 focus:outline-none"
                            />
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </section>
              )}

              <div className="rounded-xl border border-slate-200 bg-white p-4">
                <label className="mb-1.5 block text-base font-medium text-slate-800">
                  শিক্ষকের সার্বিক মন্তব্য (ঐচ্ছিক)
                </label>
                <textarea
                  rows={2}
                  value={teacherComment}
                  onChange={(e) => setTeacherComment(e.target.value)}
                  placeholder="শিক্ষার্থীর জন্য সার্বিক পরামর্শ..."
                  className="w-full rounded-lg border border-slate-300 p-3 text-base text-slate-900 focus:border-slate-900 focus:outline-none"
                />
              </div>

              <button
                type="submit"
                disabled={saving}
                className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-lg bg-slate-900 px-5 py-3 text-base font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
              >
                <Save className="h-5 w-5" />
                {saving ? 'সংরক্ষণ হচ্ছে...' : 'নম্বর ও মন্তব্য সংরক্ষণ করুন'}
              </button>
            </form>
          </div>
        )}
      </div>
    </div>
  );
}
