import { useEffect, useState } from 'react';
import { collection, doc, getDoc, getDocs, orderBy, query } from 'firebase/firestore';
import { ArrowLeft, Printer } from 'lucide-react';
import { formatFirebaseError, requireFirebase } from '../firebase';
import type { Exam, Question } from '../types';
import { formatNum, getOptionLabels } from '../utils/bengali';
import { MathText } from './MathText';

interface PrintQuestionPaperProps {
  examId: string;
  onBack: () => void;
}

export function PrintQuestionPaper({ examId, onBack }: PrintQuestionPaperProps) {
  const [exam, setExam] = useState<Exam | null>(null);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    async function load() {
      try {
        const { db } = requireFirebase();
        const examSnap = await getDoc(doc(db, 'exams', examId));
        if (examSnap.exists()) {
          setExam({ id: examSnap.id, ...(examSnap.data() as Omit<Exam, 'id'>) });
        }
        const qSnap = await getDocs(
          query(collection(db, 'exams', examId, 'questions'), orderBy('order', 'asc'))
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

  const lang = exam.language;
  const labels = getOptionLabels(lang);

  return (
    <div className="min-h-screen bg-white">
      {/* Screen-only toolbar */}
      <div className="no-print sticky top-0 z-10 border-b border-slate-200 bg-white px-4 py-3">
        <div className="mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-slate-300 px-4 py-2 text-base font-medium text-slate-700 hover:bg-slate-50"
          >
            <ArrowLeft className="h-5 w-5" />
            ফিরে যান
          </button>

          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-slate-900 px-5 py-2 text-base font-semibold text-white hover:bg-slate-800"
          >
            <Printer className="h-5 w-5" />
            PDF ডাউনলোড / প্রিন্ট করুন
          </button>
        </div>
      </div>

      {/* Printable Question Paper */}
      <article className="mx-auto max-w-3xl px-5 py-6 text-black">
        <header className="mb-5 border-b-2 border-black pb-3 text-center">
          <h1 className="text-2xl font-bold">{exam.title}</h1>
          <div className="mt-2 flex items-center justify-between text-base font-semibold">
            <span>
              {lang === 'en'
                ? `Time: ${exam.durationMinutes} minutes`
                : `সময়: ${formatNum(exam.durationMinutes, 'bn')} মিনিট`}
            </span>
            <span>
              {lang === 'en'
                ? `Full Marks: ${exam.totalMarks}`
                : `পূর্ণমান: ${formatNum(exam.totalMarks, 'bn')}`}
            </span>
          </div>
        </header>

        <div className="space-y-5">
          {questions.map((q, idx) => (
            <div key={q.id} className="print-question-item">
              {/* Stem */}
              {q.stem && (
                <div className="mb-1.5 text-base">
                  {q.type === 'creative' && (
                    <span className="mr-1.5 font-bold">
                      {formatNum(idx + 1, lang)}।
                    </span>
                  )}
                  <MathText text={q.stem} />
                </div>
              )}

              {/* Image */}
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
                  <div className="flex items-start justify-between gap-2 font-medium">
                    <div>
                      <span className="mr-1.5 font-bold">
                        {formatNum(idx + 1, lang)}।
                      </span>
                      <MathText text={q.questionText} />
                    </div>
                    <span className="shrink-0 text-sm font-semibold">
                      [{formatNum(q.marks, lang)}]
                    </span>
                  </div>

                  <div className="mt-1.5 grid grid-cols-1 gap-x-6 gap-y-1 pl-5 sm:grid-cols-2">
                    {q.options.map((opt, optIdx) => (
                      <div key={optIdx} className="text-base">
                        <span className="mr-1.5 font-semibold">{labels[optIdx]})</span>
                        <MathText text={opt} />
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Short Question */}
              {q.type === 'short' && (
                <div className="flex items-start justify-between gap-2 font-medium">
                  <div>
                    <span className="mr-1.5 font-bold">
                      {formatNum(idx + 1, lang)}।
                    </span>
                    <MathText text={q.questionText} />
                  </div>
                  <span className="shrink-0 text-sm font-semibold">
                    [{formatNum(q.marks, lang)}]
                  </span>
                </div>
              )}

              {/* Creative Question */}
              {q.type === 'creative' && (
                <div className="mt-1.5 space-y-1 pl-5">
                  {q.subQuestions.map((sq, sqIdx) => (
                    <div key={sqIdx} className="flex items-start justify-between gap-2">
                      <div>
                        <span className="mr-1.5 font-semibold">{sq.label})</span>
                        <MathText text={sq.text} />
                      </div>
                      <span className="shrink-0 text-sm font-semibold">
                        [{formatNum(sq.marks, lang)}]
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      </article>
    </div>
  );
}
