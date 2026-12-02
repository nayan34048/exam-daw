import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  collection,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { ArrowLeft, CheckCircle2, Clock, Send, XCircle } from 'lucide-react';
import { formatFirebaseError, requireFirebase } from '../firebase';
import type { Exam, Question, Submission } from '../types';
import {
  formatCountdown,
  formatNum,
  getOptionLabels,
  toBengaliNumber,
} from '../utils/bengali';
import { MathText } from './MathText';

interface StudentExamViewProps {
  examId: string;
  studentUid: string;
  studentName: string;
  onBack: () => void;
}

export function StudentExamView({
  examId,
  studentUid,
  studentName,
  onBack,
}: StudentExamViewProps) {
  const [exam, setExam] = useState<Exam | null>(null);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [submission, setSubmission] = useState<Submission | null>(null);
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [showConfirmModal, setShowConfirmModal] = useState(false);
  const [error, setError] = useState('');

  const submissionId = `${examId}_${studentUid}`;
  const autoSubmitTriggeredRef = useRef(false);
  const answersRef = useRef<Record<string, number>>({});
  answersRef.current = answers;

  useEffect(() => {
    let unsubSub: (() => void) | null = null;
    let cancelled = false;

    async function initExam() {
      try {
        const { db } = requireFirebase();
        const examSnap = await getDoc(doc(db, 'exams', examId));
        if (!examSnap.exists()) {
          setError('পরীক্ষাটি পাওয়া যায়নি।');
          setLoading(false);
          return;
        }
        const examData = { id: examSnap.id, ...(examSnap.data() as Omit<Exam, 'id'>) };
        if (!examData.published) {
          setError('এই পরীক্ষাটি এখনো প্রকাশিত হয়নি।');
          setLoading(false);
          return;
        }
        if (cancelled) return;
        setExam(examData);

        const qSnap = await getDocs(
          query(collection(db, 'exams', examId, 'questions'), orderBy('order', 'asc'))
        );
        const qList = qSnap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<Question, 'id'>),
        }));
        if (cancelled) return;
        setQuestions(qList);

        const subRef = doc(db, 'submissions', submissionId);
        let subSnap = await getDocFromServer(subRef).catch(() => null);
        if (!subSnap || !subSnap.exists()) {
          await setDoc(subRef, {
            examId,
            examTitle: examData.title,
            studentUid,
            studentName,
            status: 'in_progress',
            startedAt: serverTimestamp(),
            submittedAt: null,
            mcqAnswers: {},
            mcqScore: 0,
            mcqTotal: 0,
            manualScores: {},
            questionFeedback: {},
            manualTotal: 0,
            totalScore: 0,
            teacherComment: '',
            autoSubmitted: false,
          });
          subSnap = await getDocFromServer(subRef);
        }

        if (cancelled) return;
        if (subSnap.exists()) {
          const initial = { id: subSnap.id, ...(subSnap.data() as Omit<Submission, 'id'>) };
          setSubmission(initial);
          setAnswers(initial.mcqAnswers || {});
        }

        unsubSub = onSnapshot(
          subRef,
          (snap) => {
            if (snap.exists()) {
              const updated = { id: snap.id, ...(snap.data() as Omit<Submission, 'id'>) };
              setSubmission(updated);
              if (updated.status !== 'in_progress') {
                setAnswers(updated.mcqAnswers || {});
              }
            }
          },
          (err) => setError(formatFirebaseError(err))
        );
      } catch (err) {
        if (!cancelled) setError(formatFirebaseError(err));
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    initExam();

    return () => {
      cancelled = true;
      if (unsubSub) unsubSub();
    };
  }, [examId, studentUid, studentName, submissionId]);

  const submitExam = useCallback(
    async (isAuto: boolean) => {
      if (submitting) return;
      setSubmitting(true);
      setShowConfirmModal(false);
      setError('');

      try {
        const { db } = requireFirebase();
        const currentAnswers = answersRef.current;

        let mcqScore = 0;
        let mcqTotal = 0;
        for (const q of questions) {
          if (q.type === 'mcq') {
            mcqTotal += q.marks;
            if (currentAnswers[q.id] === q.correctIndex) {
              mcqScore += q.marks;
            }
          }
        }

        await updateDoc(doc(db, 'submissions', submissionId), {
          mcqAnswers: currentAnswers,
          mcqScore,
          mcqTotal,
          totalScore: mcqScore,
          status: 'submitted',
          submittedAt: serverTimestamp(),
          autoSubmitted: isAuto,
        });
      } catch (err) {
        setError(formatFirebaseError(err));
        autoSubmitTriggeredRef.current = false;
      } finally {
        setSubmitting(false);
      }
    },
    [questions, submissionId, submitting]
  );

  // Countdown timer synced to Firestore startedAt
  useEffect(() => {
    if (!exam || !submission || submission.status !== 'in_progress') {
      setSecondsLeft(null);
      return;
    }

    const startMs = submission.startedAt?.toMillis?.();
    if (!startMs) return;

    const endMs = startMs + exam.durationMinutes * 60 * 1000;

    function tick() {
      const remaining = Math.ceil((endMs - Date.now()) / 1000);
      if (remaining <= 0) {
        setSecondsLeft(0);
        if (!autoSubmitTriggeredRef.current) {
          autoSubmitTriggeredRef.current = true;
          void submitExam(true);
        }
      } else {
        setSecondsLeft(remaining);
      }
    }

    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [exam, submission?.status, submission?.startedAt, submitExam]);

  async function handleSelectOption(questionId: string, optionIdx: number) {
    if (!submission || submission.status !== 'in_progress') return;
    const nextAnswers = { ...answers, [questionId]: optionIdx };
    setAnswers(nextAnswers);
    try {
      const { db } = requireFirebase();
      await updateDoc(doc(db, 'submissions', submissionId), {
        mcqAnswers: nextAnswers,
      });
    } catch (err) {
      setError(formatFirebaseError(err));
    }
  }

  const mcqStats = useMemo(() => {
    const mcqs = questions.filter((q) => q.type === 'mcq');
    const answeredCount = mcqs.filter((q) => typeof answers[q.id] === 'number').length;
    return { total: mcqs.length, answered: answeredCount };
  }, [questions, answers]);

  if (loading) {
    return (
      <div className="min-h-screen bg-white p-6 text-center text-base text-slate-600">
        পরীক্ষা লোড হচ্ছে...
      </div>
    );
  }

  if (!exam || !submission) {
    return (
      <div className="min-h-screen bg-white p-6 text-center">
        <p className="mb-4 text-base text-red-600">{error || 'তথ্য পাওয়া যায়নি।'}</p>
        <button
          type="button"
          onClick={onBack}
          className="min-h-[44px] rounded-lg border border-slate-300 px-4 py-2 text-base"
        >
          ফিরে যান
        </button>
      </div>
    );
  }

  const lang = exam.language;
  const labels = getOptionLabels(lang);
  const isFinished = submission.status === 'submitted' || submission.status === 'graded';

  return (
    <div className="min-h-screen bg-white pb-12">
      {/* Sticky Header / Timer */}
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-white px-4 py-3">
        <div className="mx-auto flex max-w-xl items-center justify-between gap-2">
          <div className="min-w-0">
            <button
              type="button"
              onClick={onBack}
              className="inline-flex min-h-[40px] items-center gap-1.5 text-sm font-medium text-slate-700 hover:text-slate-900"
            >
              <ArrowLeft className="h-4 w-4" />
              তালিকায় ফিরুন
            </button>
            <h1 className="truncate text-base font-bold text-slate-900">{exam.title}</h1>
          </div>

          {!isFinished && secondsLeft !== null && (
            <div
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg border px-3 py-2 text-base font-bold ${
                secondsLeft <= 60
                  ? 'border-red-300 bg-red-50 text-red-700'
                  : 'border-slate-300 bg-slate-50 text-slate-900'
              }`}
            >
              <Clock className="h-4 w-4" />
              <span>{formatCountdown(secondsLeft)}</span>
            </div>
          )}
        </div>
      </header>

      <main className="mx-auto max-w-xl px-4 pt-5">
        {error && (
          <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            {error}
          </div>
        )}

        {/* Result Summary Banner after submit */}
        {isFinished && (
          <section className="mb-6 space-y-2 rounded-xl border border-slate-300 bg-slate-50 p-4">
            <h2 className="text-xl font-bold text-slate-900">পরীক্ষার ফলাফল</h2>
            <p className="text-base text-slate-800">
              শিক্ষার্থী: <strong>{submission.studentName}</strong>
              {submission.autoSubmitted ? ' • (সময় শেষ হওয়ায় স্বয়ংক্রিয়ভাবে জমা হয়েছে)' : ''}
            </p>
            <div className="space-y-1 pt-1 text-base text-slate-900">
              <p>
                বহুনির্বাচনি (MCQ) নম্বর:{' '}
                <strong>
                  {toBengaliNumber(submission.mcqScore)} /{' '}
                  {toBengaliNumber(submission.mcqTotal)}
                </strong>
              </p>
              {questions.some((q) => q.type !== 'mcq') && (
                <p>
                  অন্যান্য প্রশ্নের নম্বর:{' '}
                  {submission.status === 'graded' ? (
                    <strong>{toBengaliNumber(submission.manualTotal)}</strong>
                  ) : (
                    <span className="text-slate-600">শিক্ষকের মূল্যায়নের অপেক্ষায়</span>
                  )}
                </p>
              )}
              <p className="text-lg font-bold">
                মোট প্রাপ্ত নম্বর: {toBengaliNumber(submission.totalScore)} /{' '}
                {toBengaliNumber(exam.totalMarks)}
              </p>
            </div>
            {submission.teacherComment && (
              <div className="mt-2 rounded-lg border border-slate-200 bg-white p-3 text-base text-slate-800">
                <strong>শিক্ষকের সার্বিক মন্তব্য: </strong>
                {submission.teacherComment}
              </div>
            )}
          </section>
        )}

        {/* Question Area (Protected against copying while taking exam) */}
        <div
          className={!isFinished ? 'exam-protected space-y-5' : 'space-y-5'}
          onContextMenu={!isFinished ? (e) => e.preventDefault() : undefined}
          onCopy={!isFinished ? (e) => e.preventDefault() : undefined}
          onCut={!isFinished ? (e) => e.preventDefault() : undefined}
          onDragStart={!isFinished ? (e) => e.preventDefault() : undefined}
        >
          {questions.map((q, idx) => {
            const chosen = answers[q.id];
            const hasAnswered = typeof chosen === 'number' && chosen >= 0 && chosen <= 3;
            const isMcqCorrect = hasAnswered && chosen === q.correctIndex;
            const manualScore = submission.manualScores?.[q.id];
            const qFeedback = submission.questionFeedback?.[q.id];

            return (
              <article
                key={q.id}
                className="rounded-xl border border-slate-200 bg-white p-4"
              >
                <div className="mb-2 flex items-center justify-between gap-2 text-sm font-semibold text-slate-600">
                  <span>
                    প্রশ্ন {formatNum(idx + 1, lang)} (
                    {q.type === 'mcq'
                      ? 'বহুনির্বাচনি'
                      : q.type === 'short'
                        ? 'সংক্ষিপ্ত'
                        : 'সৃজনশীল'}
                    )
                  </span>
                  <span>মান: {formatNum(q.marks, lang)}</span>
                </div>

                {q.stem && (
                  <div className="mb-3 rounded-lg bg-slate-50 p-3 text-base text-slate-900">
                    <MathText text={q.stem} />
                  </div>
                )}

                {q.imageBase64 && (
                  <img
                    src={q.imageBase64}
                    alt="প্রশ্নচিত্র"
                    draggable={false}
                    className="mb-3 max-h-64 max-w-full rounded-lg border border-slate-200 object-contain"
                  />
                )}

                {q.questionText && (
                  <div className="mb-3 text-base font-medium text-slate-900">
                    <MathText text={q.questionText} />
                  </div>
                )}

                {/* MCQ Options */}
                {q.type === 'mcq' && (
                  <div className="space-y-2.5">
                    {q.options.map((opt, optIdx) => {
                      const isSelected = chosen === optIdx;
                      const isCorrectOpt = optIdx === q.correctIndex;

                      let btnStyle =
                        'border-slate-300 bg-white text-slate-900 hover:bg-slate-50';
                      if (!isFinished && isSelected) {
                        btnStyle = 'border-slate-900 bg-slate-900 text-white';
                      } else if (isFinished) {
                        if (isCorrectOpt) {
                          btnStyle =
                            'border-emerald-400 bg-emerald-50 text-emerald-950 font-medium';
                        } else if (isSelected && !isCorrectOpt) {
                          btnStyle = 'border-red-300 bg-red-50 text-red-900';
                        } else {
                          btnStyle = 'border-slate-200 bg-white text-slate-700';
                        }
                      }

                      return (
                        <button
                          key={optIdx}
                          type="button"
                          disabled={isFinished}
                          onClick={() => handleSelectOption(q.id, optIdx)}
                          className={`flex min-h-[48px] w-full items-start gap-3 rounded-lg border px-3.5 py-3 text-left text-base transition-colors ${btnStyle}`}
                        >
                          <span className="shrink-0 font-bold">{labels[optIdx]})</span>
                          <span className="flex-1">
                            <MathText text={opt} />
                          </span>
                        </button>
                      );
                    })}

                    {isFinished && (
                      <div className="mt-2 flex items-center gap-2 text-sm font-semibold">
                        {isMcqCorrect ? (
                          <span className="inline-flex items-center gap-1 text-emerald-700">
                            <CheckCircle2 className="h-4 w-4" />
                            সঠিক উত্তর (+{toBengaliNumber(q.marks)})
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-red-700">
                            <XCircle className="h-4 w-4" />
                            {hasAnswered ? 'ভুল উত্তর' : 'উত্তর দেওয়া হয়নি'} • সঠিক উত্তর:{' '}
                            {labels[q.correctIndex]}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {/* Short Question note */}
                {q.type === 'short' && !isFinished && (
                  <p className="mt-2 text-sm text-slate-500">
                    (সংক্ষিপ্ত প্রশ্ন — উত্তর খাতায় লিখো)
                  </p>
                )}

                {/* Creative Sub-questions */}
                {q.type === 'creative' && (
                  <div className="space-y-2">
                    {q.subQuestions.map((sq, sqIdx) => (
                      <div
                        key={sqIdx}
                        className="flex items-start justify-between gap-2 rounded-lg border border-slate-200 px-3 py-2.5 text-base text-slate-900"
                      >
                        <div>
                          <span className="mr-2 font-bold">{sq.label})</span>
                          <MathText text={sq.text} />
                        </div>
                        <span className="shrink-0 text-sm font-semibold text-slate-600">
                          [{formatNum(sq.marks, lang)}]
                        </span>
                      </div>
                    ))}
                    {!isFinished && (
                      <p className="pt-1 text-sm text-slate-500">
                        (সৃজনশীল প্রশ্ন — উত্তর খাতায় লিখো)
                      </p>
                    )}
                  </div>
                )}

                {/* Post-submit Explanation & Teacher Feedback */}
                {isFinished && (
                  <div className="mt-3 space-y-2">
                    {q.type !== 'mcq' && submission.status === 'graded' && (
                      <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm text-slate-800">
                        <p className="font-bold">
                          শিক্ষকের দেওয়া নম্বর:{' '}
                          {toBengaliNumber(manualScore ?? 0)} /{' '}
                          {toBengaliNumber(q.marks)}
                        </p>
                        {qFeedback && (
                          <p className="mt-1">
                            <strong>মন্তব্য: </strong>
                            {qFeedback}
                          </p>
                        )}
                      </div>
                    )}

                    {q.explanation && (
                      <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm text-slate-800">
                        <strong>ব্যাখ্যা: </strong>
                        <MathText text={q.explanation} />
                      </div>
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </div>

        {/* Manual Submit Button */}
        {!isFinished && (
          <div className="mt-8">
            <button
              type="button"
              disabled={submitting}
              onClick={() => setShowConfirmModal(true)}
              className="inline-flex min-h-[52px] w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-5 py-3.5 text-lg font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
            >
              <Send className="h-5 w-5" />
              {submitting ? 'জমা হচ্ছে...' : 'পরীক্ষা জমা দিন'}
            </button>
          </div>
        )}
      </main>

      {/* In-page Confirm Modal */}
      {showConfirmModal && (
        <div className="fixed inset-0 z-30 flex items-center justify-center bg-black/40 px-4">
          <div className="w-full max-w-sm rounded-xl border border-slate-200 bg-white p-5">
            <h3 className="text-lg font-bold text-slate-900">
              পরীক্ষা জমা দিতে চাও?
            </h3>
            <p className="mt-2 text-base text-slate-700">
              {mcqStats.total > 0
                ? `তুমি ${toBengaliNumber(mcqStats.total)}টি MCQ-এর মধ্যে ${toBengaliNumber(mcqStats.answered)}টির উত্তর দিয়েছো। `
                : ''}
              জমা দেওয়ার পর আর পরিবর্তন করা যাবে না।
            </p>
            <div className="mt-5 flex gap-3">
              <button
                type="button"
                onClick={() => setShowConfirmModal(false)}
                className="min-h-[46px] flex-1 rounded-lg border border-slate-300 bg-white px-4 py-2 text-base font-medium text-slate-800"
              >
                ফিরে যাও
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => submitExam(false)}
                className="min-h-[46px] flex-1 rounded-lg bg-slate-900 px-4 py-2 text-base font-semibold text-white"
              >
                হ্যাঁ, জমা দাও
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
