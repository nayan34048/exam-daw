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
import {
  ArrowLeft,
  CheckCircle2,
  Clock,
  Lock,
  Send,
  XCircle,
} from 'lucide-react';
import { formatFirebaseError, requireFirebase } from '../firebase';
import type {
  Exam,
  ExamLanguage,
  Question,
  QuestionGroup,
  StudentProfile,
  Submission,
} from '../types';
import {
  formatCountdown,
  formatNum,
  getLangText,
  getOptionLabels,
  toBengaliNumber,
} from '../utils/bengali';
import { MathText } from './MathText';

interface StudentExamViewProps {
  examId: string;
  student: StudentProfile;
  onBack: () => void;
}

export function StudentExamView({
  examId,
  student,
  onBack,
}: StudentExamViewProps) {
  const [exam, setExam] = useState<Exam | null>(null);
  const [groups, setGroups] = useState<QuestionGroup[]>([]);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [submission, setSubmission] = useState<Submission | null>(null);
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [lockedIds, setLockedIds] = useState<Record<string, boolean>>({});
  const [lockingId, setLockingId] = useState<string | null>(null);
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [showConfirmModal, setShowConfirmModal] = useState(false);
  const [error, setError] = useState('');

  const submissionId = `${examId}_${student.uid}`;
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

        const [gSnap, qSnap] = await Promise.all([
          getDocs(
            query(collection(db, 'exams', examId, 'groups'), orderBy('order', 'asc'))
          ),
          getDocs(
            query(collection(db, 'exams', examId, 'questions'), orderBy('order', 'asc'))
          ),
        ]);

        if (cancelled) return;
        setGroups(
          gSnap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<QuestionGroup, 'id'>),
          }))
        );
        setQuestions(
          qSnap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<Question, 'id'>),
          }))
        );

        const subRef = doc(db, 'submissions', submissionId);
        let subSnap = await getDocFromServer(subRef).catch(() => null);
        if (!subSnap || !subSnap.exists()) {
          await setDoc(subRef, {
            examId,
            examTitle: examData.title,
            studentUid: student.uid,
            studentName: student.displayName,
            studentUsername: student.username,
            status: 'in_progress',
            startedAt: serverTimestamp(),
            submittedAt: null,
            mcqAnswers: {},
            lockedMcqIds: {},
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
          setLockedIds(initial.lockedMcqIds || {});
        }

        unsubSub = onSnapshot(
          subRef,
          (snap) => {
            if (snap.exists()) {
              const updated = { id: snap.id, ...(snap.data() as Omit<Submission, 'id'>) };
              setSubmission(updated);
              setLockedIds(updated.lockedMcqIds || {});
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
  }, [examId, student.uid, student.displayName, student.username, submissionId]);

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
    if (lockedIds[questionId]) return;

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

  async function handleLockAnswer(questionId: string) {
    if (!submission || submission.status !== 'in_progress') return;
    if (lockedIds[questionId]) return;
    const chosen = answers[questionId];
    if (typeof chosen !== 'number' || chosen < 0 || chosen > 3) return;

    setLockingId(questionId);
    setError('');
    try {
      const { db } = requireFirebase();
      const nextLocked = { ...lockedIds, [questionId]: true };
      const nextAnswers = { ...answers, [questionId]: chosen };
      await updateDoc(doc(db, 'submissions', submissionId), {
        mcqAnswers: nextAnswers,
        lockedMcqIds: nextLocked,
      });
      setLockedIds(nextLocked);
    } catch (err) {
      setError(formatFirebaseError(err));
    } finally {
      setLockingId(null);
    }
  }

  // Build ordered render blocks: Stem Groups followed by any ungrouped questions
  const renderBlocks = useMemo(() => {
    const blocks: {
      key: string;
      language: ExamLanguage;
      instruction: string;
      stem: string;
      imageBase64: string;
      questions: Question[];
    }[] = [];

    for (const grp of groups) {
      const grpQuestions = questions.filter((q) => q.groupId === grp.id);
      if (grpQuestions.length > 0 || grp.stem || grp.instruction) {
        blocks.push({
          key: `grp_${grp.id}`,
          language: grp.language,
          instruction: grp.instruction || '',
          stem: grp.stem || '',
          imageBase64: grp.imageBase64 || '',
          questions: grpQuestions,
        });
      }
    }

    const ungrouped = questions.filter(
      (q) => !q.groupId || !groups.some((g) => g.id === q.groupId)
    );
    for (const q of ungrouped) {
      blocks.push({
        key: `q_${q.id}`,
        language: q.language || exam?.language || 'bn',
        instruction: q.instruction || '',
        stem: q.stem || '',
        imageBase64: '',
        questions: [q],
      });
    }

    return blocks;
  }, [groups, questions, exam?.language]);

  const mcqStats = useMemo(() => {
    const mcqs = questions.filter((q) => q.type === 'mcq');
    const answeredCount = mcqs.filter((q) => typeof answers[q.id] === 'number').length;
    const lockedCount = mcqs.filter((q) => Boolean(lockedIds[q.id])).length;
    return { total: mcqs.length, answered: answeredCount, locked: lockedCount };
  }, [questions, answers, lockedIds]);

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

  const isFinished = submission.status === 'submitted' || submission.status === 'graded';
  let runningQuestionNumber = 0;

  return (
    <div className="min-h-screen bg-white pb-14">
      {/* Fixed Floating Header & Timer (remains visible while scrolling on mobile & desktop) */}
      <header className="fixed inset-x-0 top-0 z-40 border-b border-slate-200 bg-white/95 px-4 py-2.5 backdrop-blur-xs">
        <div className="mx-auto flex max-w-xl items-center justify-between gap-2">
          <div className="min-w-0">
            <button
              type="button"
              onClick={onBack}
              className="inline-flex min-h-[36px] items-center gap-1.5 text-sm font-medium text-slate-700 hover:text-slate-900"
            >
              <ArrowLeft className="h-4 w-4" />
              ড্যাশবোর্ডে ফিরুন
            </button>
            <h1 className="truncate text-base font-bold text-slate-900">{exam.title}</h1>
          </div>

          {!isFinished && secondsLeft !== null && (
            <div
              aria-live="polite"
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg border px-3 py-2 text-base font-bold ${
                secondsLeft <= 60
                  ? 'border-red-300 bg-red-50 text-red-700'
                  : 'border-slate-900 bg-slate-900 text-white'
              }`}
            >
              <Clock className="h-4 w-4" />
              <span>{formatCountdown(secondsLeft, exam.language)}</span>
            </div>
          )}
        </div>
      </header>

      <main className="mx-auto max-w-xl px-4 pt-24">
        {error && (
          <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            {error}
          </div>
        )}

        {/* Result Summary Banner after submit */}
        {isFinished && (
          <section className="mb-6 space-y-2 rounded-xl border border-slate-300 bg-slate-50 p-4">
            <h2 className="text-xl font-bold text-slate-900">পরীক্ষার ফলাফল</h2>
            <p className="text-base font-normal text-slate-800">
              শিক্ষার্থী: {submission.studentName}
              {submission.autoSubmitted ? ' • (সময় শেষ হওয়ায় স্বয়ংক্রিয়ভাবে জমা হয়েছে)' : ''}
            </p>
            <div className="space-y-1 pt-1 text-base font-normal text-slate-900">
              <p>
                বহুনির্বাচনি (MCQ) নম্বর:{' '}
                <span>
                  {toBengaliNumber(submission.mcqScore)} /{' '}
                  {toBengaliNumber(submission.mcqTotal)}
                </span>
              </p>
              {questions.some((q) => q.type !== 'mcq') && (
                <p>
                  অন্যান্য প্রশ্নের নম্বর:{' '}
                  {submission.status === 'graded' ? (
                    <span>{toBengaliNumber(submission.manualTotal)}</span>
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
              <div className="mt-2 rounded-lg border border-slate-200 bg-white p-3 text-base font-normal text-slate-800">
                <strong className="font-bold">শিক্ষকের সার্বিক মন্তব্য: </strong>
                {submission.teacherComment}
              </div>
            )}
          </section>
        )}

        {/* Question Area (Protected against copying while taking exam) */}
        <div
          className={!isFinished ? 'exam-protected space-y-6' : 'space-y-6'}
          onContextMenu={!isFinished ? (e) => e.preventDefault() : undefined}
          onCopy={!isFinished ? (e) => e.preventDefault() : undefined}
          onCut={!isFinished ? (e) => e.preventDefault() : undefined}
          onDragStart={!isFinished ? (e) => e.preventDefault() : undefined}
        >
          {renderBlocks.map((block) => {
            const lang = block.language;
            const labels = getOptionLabels(lang);
            const t = getLangText(lang);
            const hasGroupWrapper = Boolean(
              block.instruction || block.stem || block.imageBase64
            );

            return (
              <section
                key={block.key}
                className={
                  hasGroupWrapper && block.questions.length > 1
                    ? 'space-y-4 rounded-xl border border-slate-300 bg-slate-50/40 p-4'
                    : 'space-y-4'
                }
              >
                {/* Instruction ABOVE Stem in BOLD */}
                {block.instruction && (
                  <div className="text-base font-bold text-slate-900">
                    <MathText text={block.instruction} />
                  </div>
                )}

                {/* Stem / Passage in NORMAL font */}
                {block.stem && (
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-base font-normal text-slate-900">
                    <MathText text={block.stem} />
                  </div>
                )}

                {block.imageBase64 && (
                  <img
                    src={block.imageBase64}
                    alt="প্রশ্নচিত্র"
                    draggable={false}
                    className="max-h-64 max-w-full rounded-lg border border-slate-200 object-contain"
                  />
                )}

                {block.questions.map((q) => {
                  runningQuestionNumber += 1;
                  const displayNo = runningQuestionNumber;
                  const chosen = answers[q.id];
                  const hasAnswered =
                    typeof chosen === 'number' && chosen >= 0 && chosen <= 3;
                  const isLocked = Boolean(lockedIds[q.id]);
                  const isMcqCorrect = hasAnswered && chosen === q.correctIndex;
                  const manualScore = submission.manualScores?.[q.id];
                  const qFeedback = submission.questionFeedback?.[q.id];

                  return (
                    <article
                      key={q.id}
                      className="rounded-xl border border-slate-200 bg-white p-4"
                    >
                      <div className="mb-2 flex items-center justify-between gap-2 text-sm text-slate-600">
                        <span className="font-bold">
                          {t.question} {formatNum(displayNo, lang)} (
                          {q.type === 'mcq'
                            ? t.mcq
                            : q.type === 'short'
                              ? t.short
                              : t.creative}
                          )
                        </span>
                        <span className="font-normal">
                          {t.marks}: {formatNum(q.marks, lang)}
                        </span>
                      </div>

                      {q.imageBase64 && (
                        <img
                          src={q.imageBase64}
                          alt="প্রশ্নচিত্র"
                          draggable={false}
                          className="mb-3 max-h-64 max-w-full rounded-lg border border-slate-200 object-contain"
                        />
                      )}

                      {/* Question Text in BOLD */}
                      {q.questionText && (
                        <div className="mb-3 text-base font-bold text-slate-900">
                          <MathText text={q.questionText} />
                        </div>
                      )}

                      {/* MCQ Options in NORMAL font + Answer Locking */}
                      {q.type === 'mcq' && (
                        <div className="space-y-2.5">
                          {q.options.map((opt, optIdx) => {
                            const isSelected = chosen === optIdx;
                            const isCorrectOpt = optIdx === q.correctIndex;

                            let btnStyle =
                              'border-slate-300 bg-white text-slate-900 hover:bg-slate-50';
                            if (!isFinished && isSelected) {
                              btnStyle = isLocked
                                ? 'border-slate-900 bg-slate-900 text-white'
                                : 'border-slate-900 bg-slate-100 text-slate-900 ring-2 ring-slate-900';
                            } else if (isFinished) {
                              if (isCorrectOpt) {
                                btnStyle =
                                  'border-emerald-400 bg-emerald-50 text-emerald-950';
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
                                disabled={isFinished || isLocked}
                                onClick={() => handleSelectOption(q.id, optIdx)}
                                className={`flex min-h-[48px] w-full items-start gap-3 rounded-lg border px-3.5 py-3 text-left text-base font-normal transition-colors disabled:cursor-default ${btnStyle}`}
                              >
                                <span className="shrink-0 font-normal">
                                  {labels[optIdx]})
                                </span>
                                <span className="flex-1 font-normal">
                                  <MathText text={opt} />
                                </span>
                              </button>
                            );
                          })}

                          {/* Lock Answer Control while exam is active */}
                          {!isFinished && (
                            <div className="pt-1">
                              {isLocked ? (
                                <div className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-300 bg-slate-100 px-3 py-1.5 text-sm font-normal text-slate-800">
                                  <Lock className="h-4 w-4" />
                                  <span>{t.answerLocked}</span>
                                </div>
                              ) : hasAnswered ? (
                                <button
                                  type="button"
                                  disabled={lockingId === q.id}
                                  onClick={() => handleLockAnswer(q.id)}
                                  className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                                >
                                  <Lock className="h-4 w-4" />
                                  {lockingId === q.id ? '...' : t.lockAnswer}
                                </button>
                              ) : (
                                <p className="text-xs font-normal text-slate-500">
                                  {t.selectHint}
                                </p>
                              )}
                            </div>
                          )}

                          {isFinished && (
                            <div className="mt-2 flex items-center gap-2 text-sm font-normal">
                              {isMcqCorrect ? (
                                <span className="inline-flex items-center gap-1 text-emerald-700">
                                  <CheckCircle2 className="h-4 w-4" />
                                  {t.correct} (+{formatNum(q.marks, lang)})
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 text-red-700">
                                  <XCircle className="h-4 w-4" />
                                  {hasAnswered ? t.wrong : t.notAnswered} •{' '}
                                  {t.correctAnswer}: {labels[q.correctIndex]}
                                </span>
                              )}
                            </div>
                          )}
                        </div>
                      )}

                      {/* Short Question note */}
                      {q.type === 'short' && !isFinished && (
                        <p className="mt-2 text-sm font-normal text-slate-500">
                          ({t.shortNote})
                        </p>
                      )}

                      {/* Creative Sub-questions (Questions in BOLD) */}
                      {q.type === 'creative' && (
                        <div className="space-y-2">
                          {q.subQuestions.map((sq, sqIdx) => (
                            <div
                              key={sqIdx}
                              className="flex items-start justify-between gap-2 rounded-lg border border-slate-200 px-3 py-2.5 text-base text-slate-900"
                            >
                              <div className="font-bold">
                                <span className="mr-2">
                                  {labels[sqIdx] || sq.label})
                                </span>
                                <MathText text={sq.text} />
                              </div>
                              <span className="shrink-0 text-sm font-normal text-slate-600">
                                [{formatNum(sq.marks, lang)}]
                              </span>
                            </div>
                          ))}
                          {!isFinished && (
                            <p className="pt-1 text-sm font-normal text-slate-500">
                              ({t.creativeNote})
                            </p>
                          )}
                        </div>
                      )}

                      {/* Post-submit Explanation & Teacher Feedback */}
                      {isFinished && (
                        <div className="mt-3 space-y-2">
                          {q.type !== 'mcq' && submission.status === 'graded' && (
                            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm font-normal text-slate-800">
                              <p>
                                {t.teacherMarks}: {formatNum(manualScore ?? 0, lang)} /{' '}
                                {formatNum(q.marks, lang)}
                              </p>
                              {qFeedback && (
                                <p className="mt-1">
                                  {t.feedback}: {qFeedback}
                                </p>
                              )}
                            </div>
                          )}

                          {q.explanation && (
                            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm font-normal text-slate-800">
                              <strong className="font-bold">{t.explanation}: </strong>
                              <MathText text={q.explanation} />
                            </div>
                          )}
                        </div>
                      )}
                    </article>
                  );
                })}
              </section>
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
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4">
          <div className="w-full max-w-sm rounded-xl border border-slate-200 bg-white p-5">
            <h3 className="text-lg font-bold text-slate-900">
              পরীক্ষা জমা দিতে চাও?
            </h3>
            <p className="mt-2 text-base font-normal text-slate-700">
              {mcqStats.total > 0
                ? `তুমি ${toBengaliNumber(mcqStats.total)}টি MCQ-এর মধ্যে ${toBengaliNumber(mcqStats.answered)}টির উত্তর দিয়েছো (লক করা: ${toBengaliNumber(mcqStats.locked)}টি)। `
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
