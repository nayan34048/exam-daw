import { useEffect, useMemo, useState } from 'react';
import { collection, doc, getDoc, getDocs, orderBy, query } from 'firebase/firestore';
import { ArrowLeft, Printer } from 'lucide-react';
import { formatFirebaseError, requireFirebase } from '../firebase';
import type { Exam, ExamLanguage, Question, QuestionGroup } from '../types';
import { formatNum, getLangText, getOptionLabels } from '../utils/bengali';
import { MathText } from './MathText';

interface PrintQuestionPaperProps {
  examId: string;
  initialWithAnswers?: boolean;
  onBack: () => void;
}

export function PrintQuestionPaper({
  examId,
  initialWithAnswers = false,
  onBack,
}: PrintQuestionPaperProps) {
  const [exam, setExam] = useState<Exam | null>(null);
  const [groups, setGroups] = useState<QuestionGroup[]>([]);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [withAnswers, setWithAnswers] = useState(initialWithAnswers);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    setWithAnswers(initialWithAnswers);
  }, [initialWithAnswers]);

  useEffect(() => {
    async function load() {
      try {
        const { db } = requireFirebase();
        const examSnap = await getDoc(doc(db, 'exams', examId));
        if (examSnap.exists()) {
          setExam({ id: examSnap.id, ...(examSnap.data() as Omit<Exam, 'id'>) });
        }
        const [gSnap, qSnap] = await Promise.all([
          getDocs(
            query(collection(db, 'exams', examId, 'groups'), orderBy('order', 'asc'))
          ),
          getDocs(
            query(collection(db, 'exams', examId, 'questions'), orderBy('order', 'asc'))
          ),
        ]);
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
      } catch (err) {
        setError(formatFirebaseError(err));
      } finally {
        setLoading(false);
      }
    }
    load();
  }, [examId]);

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

  if (loading) {
    return (
      <div className="min-h-screen bg-white p-6 text-center text-base text-slate-600">
        প্রশ্নপত্র প্রস্তুত হচ্ছে...
      </div>
    );
  }

  if (error || !exam) {
    return (
      <div className="min-h-screen bg-white p-6 text-center">
        <p className="mb-4 text-base text-red-600">
          {error || 'পরীক্ষাটি পাওয়া যায়নি।'}
        </p>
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

  const examLang = exam.language;
  let runningNumber = 0;

  return (
    <div className="min-h-screen bg-white">
      {/* Screen-only Teacher Toolbar */}
      <div className="no-print sticky top-0 z-10 border-b border-slate-200 bg-white px-4 py-3">
        <div className="mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-slate-300 px-4 py-2 text-base font-medium text-slate-700 hover:bg-slate-50"
          >
            <ArrowLeft className="h-5 w-5" />
            ফিরে যান
          </button>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setWithAnswers(false)}
              className={`min-h-[42px] rounded-lg border px-3 py-1.5 text-sm font-semibold ${
                !withAnswers
                  ? 'border-slate-900 bg-slate-900 text-white'
                  : 'border-slate-300 bg-white text-slate-800'
              }`}
            >
              উত্তর ছাড়া
            </button>
            <button
              type="button"
              onClick={() => setWithAnswers(true)}
              className={`min-h-[42px] rounded-lg border px-3 py-1.5 text-sm font-semibold ${
                withAnswers
                  ? 'border-slate-900 bg-slate-900 text-white'
                  : 'border-slate-300 bg-white text-slate-800'
              }`}
            >
              উত্তর ও ব্যাখ্যাসহ
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800"
            >
              <Printer className="h-4 w-4" />
              PDF ডাউনলোড / প্রিন্ট
            </button>
          </div>
        </div>
      </div>

      {/* Printable Question Paper (A4) */}
      <article className="mx-auto max-w-3xl px-5 py-6 text-black">
        <header className="mb-5 border-b-2 border-black pb-3 text-center">
          <h1 className="text-2xl font-bold">{exam.title}</h1>
          {withAnswers && (
            <p className="mt-1 text-sm font-semibold">
              {examLang === 'en'
                ? '(Teacher Copy — With Answers & Explanations)'
                : '(শিক্ষক কপি — উত্তর ও ব্যাখ্যাসহ)'}
            </p>
          )}
          <div className="mt-2 flex items-center justify-between text-base font-semibold">
            <span>
              {examLang === 'en'
                ? `Time: ${exam.durationMinutes} minutes`
                : `সময়: ${formatNum(exam.durationMinutes, 'bn')} মিনিট`}
            </span>
            <span>
              {examLang === 'en'
                ? `Full Marks: ${exam.totalMarks}`
                : `পূর্ণমান: ${formatNum(exam.totalMarks, 'bn')}`}
            </span>
          </div>
        </header>

        <div className="space-y-5">
          {renderBlocks.map((block) => {
            const lang = block.language;
            const labels = getOptionLabels(lang);
            const t = getLangText(lang);

            return (
              <div key={block.key} className="space-y-3">
                {/* Instruction ABOVE Stem in BOLD */}
                {block.instruction && (
                  <div className="text-base font-bold">
                    <MathText text={block.instruction} />
                  </div>
                )}

                {/* Stem in NORMAL font */}
                {block.stem && (
                  <div className="rounded border border-slate-300 bg-slate-50/50 p-3 text-base font-normal">
                    <MathText text={block.stem} />
                  </div>
                )}

                {block.imageBase64 && (
                  <div className="my-2">
                    <img
                      src={block.imageBase64}
                      alt="প্রশ্নচিত্র"
                      className="max-h-56 max-w-full object-contain"
                    />
                  </div>
                )}

                {block.questions.map((q) => {
                  runningNumber += 1;
                  const displayNo = runningNumber;

                  return (
                    <div key={q.id} className="print-question-item">
                      {q.imageBase64 && (
                        <div className="my-2">
                          <img
                            src={q.imageBase64}
                            alt="প্রশ্নচিত্র"
                            className="max-h-56 max-w-full object-contain"
                          />
                        </div>
                      )}

                      {/* MCQ */}
                      {q.type === 'mcq' && (
                        <div>
                          <div className="flex items-start justify-between gap-2 font-bold">
                            <div>
                              <span className="mr-1.5">
                                {formatNum(displayNo, lang)}।
                              </span>
                              <MathText text={q.questionText} />
                            </div>
                            <span className="shrink-0 text-sm font-normal">
                              [{formatNum(q.marks, lang)}]
                            </span>
                          </div>

                          <div className="mt-1.5 grid grid-cols-1 gap-x-6 gap-y-1 pl-5 font-normal sm:grid-cols-2">
                            {q.options.map((opt, optIdx) => {
                              const isCorrect =
                                withAnswers && optIdx === q.correctIndex;
                              return (
                                <div
                                  key={optIdx}
                                  className={`text-base font-normal ${
                                    isCorrect
                                      ? 'rounded border border-black px-1.5 py-0.5'
                                      : ''
                                  }`}
                                >
                                  <span className="mr-1.5">{labels[optIdx]})</span>
                                  <MathText text={opt} />
                                  {isCorrect && (
                                    <span className="ml-1.5 text-sm">✓</span>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      {/* Short Question */}
                      {q.type === 'short' && (
                        <div className="flex items-start justify-between gap-2 font-bold">
                          <div>
                            <span className="mr-1.5">
                              {formatNum(displayNo, lang)}।
                            </span>
                            <MathText text={q.questionText} />
                          </div>
                          <span className="shrink-0 text-sm font-normal">
                            [{formatNum(q.marks, lang)}]
                          </span>
                        </div>
                      )}

                      {/* Creative Question */}
                      {q.type === 'creative' && (
                        <div>
                          {q.questionText && (
                            <div className="mb-1 flex items-start justify-between gap-2 font-bold">
                              <div>
                                <span className="mr-1.5">
                                  {formatNum(displayNo, lang)}।
                                </span>
                                <MathText text={q.questionText} />
                              </div>
                              <span className="shrink-0 text-sm font-normal">
                                [{formatNum(q.marks, lang)}]
                              </span>
                            </div>
                          )}
                          <div className="mt-1 space-y-1 pl-5">
                            {q.subQuestions.map((sq, sqIdx) => (
                              <div
                                key={sqIdx}
                                className="flex items-start justify-between gap-2"
                              >
                                <div className="font-bold">
                                  <span className="mr-1.5">
                                    {labels[sqIdx] || sq.label})
                                  </span>
                                  <MathText text={sq.text} />
                                </div>
                                <span className="shrink-0 text-sm font-normal">
                                  [{formatNum(sq.marks, lang)}]
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {/* Answer & Explanation block when withAnswers === true */}
                      {withAnswers &&
                        (q.type === 'mcq' || q.explanation) && (
                          <div className="mt-1.5 rounded border border-slate-300 bg-slate-50 px-3 py-1.5 pl-5 text-sm font-normal">
                            {q.type === 'mcq' && (
                              <p>
                                <strong className="font-bold">
                                  {t.correctAnswer}:{' '}
                                </strong>
                                {labels[q.correctIndex]}){' '}
                                <MathText text={q.options[q.correctIndex] || ''} />
                              </p>
                            )}
                            {q.explanation && (
                              <p>
                                <strong className="font-bold">
                                  {t.explanation}:{' '}
                                </strong>
                                <MathText text={q.explanation} />
                              </p>
                            )}
                          </div>
                        )}
                    </div>
                  );
                })}
              </div>
            );
          })}
        </div>
      </article>
    </div>
  );
}
