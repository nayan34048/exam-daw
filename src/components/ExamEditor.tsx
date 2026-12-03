import { useEffect, useMemo, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDocs,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Edit2,
  ImagePlus,
  Plus,
  Printer,
  Save,
  Trash2,
  X,
} from 'lucide-react';
import { formatFirebaseError, requireFirebase } from '../firebase';
import type {
  CreativeSubQuestion,
  Exam,
  ExamLanguage,
  Question,
  QuestionType,
} from '../types';
import { formatNum, getOptionLabels, toBengaliNumber } from '../utils/bengali';
import { compressImageToBase64 } from '../utils/imageCompress';
import { MathText } from './MathText';

interface ExamEditorProps {
  examId: string;
  onBack: () => void;
  onPrintExam: (examId: string) => void;
}

const DEFAULT_CREATIVE_MARKS = [1, 2, 3, 4];

function createEmptySubQuestions(lang: ExamLanguage): CreativeSubQuestion[] {
  const labels = getOptionLabels(lang);
  return labels.map((label, i) => ({
    label,
    text: '',
    marks: DEFAULT_CREATIVE_MARKS[i] ?? 1,
  }));
}

export function ExamEditor({ examId, onBack, onPrintExam }: ExamEditorProps) {
  const [exam, setExam] = useState<Exam | null>(null);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [statusMsg, setStatusMsg] = useState('');

  // Exam settings form
  const [title, setTitle] = useState('');
  const [durationMinutes, setDurationMinutes] = useState(30);
  const [language, setLanguage] = useState<ExamLanguage>('bn');
  const [published, setPublished] = useState(false);
  const [savingExam, setSavingExam] = useState(false);

  // Question editor form
  const [editingQuestionId, setEditingQuestionId] = useState<string | null>(null);
  const [qType, setQType] = useState<QuestionType>('mcq');
  const [stem, setStem] = useState('');
  const [questionText, setQuestionText] = useState('');
  const [marks, setMarks] = useState(1);
  const [options, setOptions] = useState<[string, string, string, string]>(['', '', '', '']);
  const [correctIndex, setCorrectIndex] = useState<number>(0);
  const [subQuestions, setSubQuestions] = useState<CreativeSubQuestion[]>(() =>
    createEmptySubQuestions('bn')
  );
  const [explanation, setExplanation] = useState('');
  const [imageBase64, setImageBase64] = useState('');
  const [imageSizeKB, setImageSizeKB] = useState<number | null>(null);
  const [compressing, setCompressing] = useState(false);
  const [savingQuestion, setSavingQuestion] = useState(false);

  useEffect(() => {
    const { db } = requireFirebase();
    const unsubExam = onSnapshot(
      doc(db, 'exams', examId),
      (snap) => {
        if (snap.exists()) {
          const data = snap.data() as Omit<Exam, 'id'>;
          setExam({ id: snap.id, ...data });
          setTitle(data.title);
          setDurationMinutes(data.durationMinutes);
          setLanguage(data.language);
          setPublished(data.published);
        }
        setLoading(false);
      },
      (err) => {
        setError(formatFirebaseError(err));
        setLoading(false);
      }
    );

    const qQuery = query(
      collection(db, 'exams', examId, 'questions'),
      orderBy('order', 'asc')
    );
    const unsubQuestions = onSnapshot(
      qQuery,
      (snap) => {
        const list: Question[] = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<Question, 'id'>),
        }));
        setQuestions(list);
      },
      (err) => {
        setError(formatFirebaseError(err));
      }
    );

    return () => {
      unsubExam();
      unsubQuestions();
    };
  }, [examId]);

  const optionLabels = useMemo(() => getOptionLabels(language), [language]);

  const creativeTotalMarks = useMemo(
    () => subQuestions.reduce((acc, s) => acc + (Number(s.marks) || 0), 0),
    [subQuestions]
  );

  function resetQuestionForm(targetLang: ExamLanguage = language) {
    setEditingQuestionId(null);
    setQType('mcq');
    setStem('');
    setQuestionText('');
    setMarks(1);
    setOptions(['', '', '', '']);
    setCorrectIndex(0);
    setSubQuestions(createEmptySubQuestions(targetLang));
    setExplanation('');
    setImageBase64('');
    setImageSizeKB(null);
  }

  function startEditQuestion(q: Question) {
    setEditingQuestionId(q.id);
    setQType(q.type);
    setStem(q.stem || '');
    setQuestionText(q.questionText || '');
    setMarks(q.marks || 1);
    if (q.type === 'mcq' && q.options.length === 4) {
      setOptions([q.options[0], q.options[1], q.options[2], q.options[3]]);
      setCorrectIndex(q.correctIndex ?? 0);
    } else {
      setOptions(['', '', '', '']);
      setCorrectIndex(0);
    }
    if (q.type === 'creative' && q.subQuestions.length === 4) {
      setSubQuestions(q.subQuestions.map((s) => ({ ...s })));
    } else {
      setSubQuestions(createEmptySubQuestions(language));
    }
    setExplanation(q.explanation || '');
    setImageBase64(q.imageBase64 || '');
    setImageSizeKB(
      q.imageBase64 ? Math.max(1, Math.round((q.imageBase64.length * 3) / 4 / 1024)) : null
    );
    window.scrollTo({ top: document.body.scrollHeight, behavior: 'smooth' });
  }

  async function syncExamTotals() {
    const { db } = requireFirebase();
    const snap = await getDocs(collection(db, 'exams', examId, 'questions'));
    let total = 0;
    snap.forEach((d) => {
      total += Number(d.data().marks) || 0;
    });
    await updateDoc(doc(db, 'exams', examId), {
      questionCount: snap.size,
      totalMarks: total,
      updatedAt: serverTimestamp(),
    });
  }

  async function handleSaveExamMeta(e: FormEvent) {
    e.preventDefault();
    setError('');
    setStatusMsg('');
    if (!title.trim()) {
      setError('পরীক্ষার শিরোনাম খালি রাখা যাবে না।');
      return;
    }

    setSavingExam(true);
    try {
      const { db } = requireFirebase();
      await updateDoc(doc(db, 'exams', examId), {
        title: title.trim(),
        durationMinutes: Math.max(1, Math.min(600, Number(durationMinutes) || 30)),
        language,
        published,
        updatedAt: serverTimestamp(),
      });
      setStatusMsg('পরীক্ষার তথ্য সংরক্ষিত হয়েছে।');
    } catch (err) {
      setError(formatFirebaseError(err));
    } finally {
      setSavingExam(false);
    }
  }

  async function handleImageUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    setCompressing(true);
    try {
      const { dataUrl, sizeKB } = await compressImageToBase64(file);
      setImageBase64(dataUrl);
      setImageSizeKB(sizeKB);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ছবি আপলোড করা যায়নি।');
    } finally {
      setCompressing(false);
      e.target.value = '';
    }
  }

  async function handleSaveQuestion(e: FormEvent) {
    e.preventDefault();
    setError('');
    setStatusMsg('');

    if (qType === 'mcq') {
      if (!questionText.trim()) {
        setError('বহুনির্বাচনি প্রশ্নটি লিখুন।');
        return;
      }
      if (options.some((opt) => !opt.trim())) {
        setError('চারটি অপশনই পূরণ করুন।');
        return;
      }
    } else if (qType === 'short') {
      if (!questionText.trim() && !stem.trim()) {
        setError('সংক্ষিপ্ত প্রশ্নটি লিখুন।');
        return;
      }
    } else if (qType === 'creative') {
      if (!stem.trim()) {
        setError('সৃজনশীল প্রশ্নের উদ্দীপক লিখুন।');
        return;
      }
      if (subQuestions.some((sq) => !sq.text.trim())) {
        setError('সৃজনশীল প্রশ্নের চারটি উপপ্রশ্নই (ক, খ, গ, ঘ) লিখুন।');
        return;
      }
    }

    setSavingQuestion(true);
    try {
      const { db } = requireFirebase();
      const labels = getOptionLabels(language);
      const computedMarks =
        qType === 'creative' ? creativeTotalMarks : Math.max(0.5, Number(marks) || 1);

      const payload = {
        examId,
        type: qType,
        marks: computedMarks,
        stem: stem.trim(),
        questionText: qType === 'creative' ? '' : questionText.trim(),
        options: qType === 'mcq' ? options.map((o) => o.trim()) : [],
        correctIndex: qType === 'mcq' ? correctIndex : -1,
        subQuestions:
          qType === 'creative'
            ? subQuestions.map((sq, idx) => ({
                label: labels[idx],
                text: sq.text.trim(),
                marks: Math.max(0, Number(sq.marks) || 0),
              }))
            : [],
        explanation: explanation.trim(),
        imageBase64,
        updatedAt: serverTimestamp(),
      };

      if (editingQuestionId) {
        await updateDoc(
          doc(db, 'exams', examId, 'questions', editingQuestionId),
          payload
        );
        setStatusMsg('প্রশ্নটি আপডেট করা হয়েছে।');
      } else {
        const nextOrder =
          questions.length > 0
            ? Math.max(...questions.map((q) => q.order)) + 1
            : 1;
        await addDoc(collection(db, 'exams', examId, 'questions'), {
          ...payload,
          order: nextOrder,
          createdAt: serverTimestamp(),
        });
        setStatusMsg('নতুন প্রশ্ন যোগ করা হয়েছে।');
      }

      await syncExamTotals();
      resetQuestionForm(language);
    } catch (err) {
      setError(formatFirebaseError(err));
    } finally {
      setSavingQuestion(false);
    }
  }

  async function handleDeleteQuestion(qId: string) {
    setError('');
    try {
      const { db } = requireFirebase();
      await deleteDoc(doc(db, 'exams', examId, 'questions', qId));
      if (editingQuestionId === qId) {
        resetQuestionForm(language);
      }
      await syncExamTotals();
    } catch (err) {
      setError(formatFirebaseError(err));
    }
  }

  async function handleMoveQuestion(index: number, direction: -1 | 1) {
    const targetIndex = index + direction;
    if (targetIndex < 0 || targetIndex >= questions.length) return;

    const current = questions[index];
    const target = questions[targetIndex];
    try {
      const { db } = requireFirebase();
      const batch = writeBatch(db);
      batch.update(doc(db, 'exams', examId, 'questions', current.id), {
        order: target.order,
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'exams', examId, 'questions', target.id), {
        order: current.order,
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
    } catch (err) {
      setError(formatFirebaseError(err));
    }
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-white p-6 text-center text-base text-slate-600">
        লোড হচ্ছে...
      </div>
    );
  }

  if (!exam) {
    return (
      <div className="min-h-screen bg-white p-6 text-center">
        <p className="mb-4 text-base text-red-600">পরীক্ষাটি পাওয়া যায়নি।</p>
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

  return (
    <div className="min-h-screen bg-white px-4 py-6">
      <div className="mx-auto max-w-2xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-slate-300 px-4 py-2 text-base font-medium text-slate-700 hover:bg-slate-50"
          >
            <ArrowLeft className="h-5 w-5" />
            ড্যাশবোর্ড
          </button>

          <button
            type="button"
            onClick={() => onPrintExam(examId)}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-slate-300 px-4 py-2 text-base font-medium text-slate-800 hover:bg-slate-50"
          >
            <Printer className="h-4 w-4" />
            প্রশ্নপত্র (PDF)
          </button>
        </div>

        {error && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            {error}
          </div>
        )}
        {statusMsg && (
          <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
            {statusMsg}
          </div>
        )}

        {/* Exam Metadata Form */}
        <form
          onSubmit={handleSaveExamMeta}
          className="space-y-4 rounded-xl border border-slate-200 bg-white p-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h1 className="text-xl font-bold text-slate-900">পরীক্ষার সেটিংস</h1>
            <span className="text-sm font-medium text-slate-600">
              মোট প্রশ্ন: {toBengaliNumber(questions.length)}টি • পূর্ণমান:{' '}
              {toBengaliNumber(exam.totalMarks)}
            </span>
          </div>

          <div>
            <label className="mb-1 block text-base font-medium text-slate-800">
              শিরোনাম
            </label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="min-h-[48px] w-full rounded-lg border border-slate-300 px-3.5 py-2 text-base text-slate-900 focus:border-slate-900 focus:outline-none"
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
                value={durationMinutes}
                onChange={(e) => setDurationMinutes(Number(e.target.value))}
                className="min-h-[48px] w-full rounded-lg border border-slate-300 px-3.5 py-2 text-base text-slate-900 focus:border-slate-900 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-base font-medium text-slate-800">
                ভাষা (অপশন লেবেল)
              </label>
              <select
                value={language}
                onChange={(e) => setLanguage(e.target.value as ExamLanguage)}
                className="min-h-[48px] w-full rounded-lg border border-slate-300 px-3.5 py-2 text-base text-slate-900 focus:border-slate-900 focus:outline-none"
              >
                <option value="bn">বাংলা (ক, খ, গ, ঘ)</option>
                <option value="en">English (a, b, c, d)</option>
              </select>
            </div>
          </div>

          <label className="flex min-h-[44px] cursor-pointer items-center gap-3 rounded-lg border border-slate-200 px-3.5 py-2">
            <input
              type="checkbox"
              checked={published}
              onChange={(e) => setPublished(e.target.checked)}
              className="h-5 w-5 accent-slate-900"
            />
            <span className="text-base font-medium text-slate-800">
              পরীক্ষাটি প্রকাশ করুন (শিক্ষার্থীরা দেখতে পাবে)
            </span>
          </label>

          <button
            type="submit"
            disabled={savingExam}
            className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-lg bg-slate-900 px-5 py-2.5 text-base font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
          >
            <Save className="h-4 w-4" />
            {savingExam ? 'সংরক্ষণ হচ্ছে...' : 'সেটিংস সংরক্ষণ করুন'}
          </button>
        </form>

        {/* Existing Questions List */}
        <section className="space-y-3">
          <h2 className="text-lg font-bold text-slate-900">
            প্রশ্নসমূহ ({toBengaliNumber(questions.length)}টি)
          </h2>

          {questions.length === 0 ? (
            <div className="rounded-xl border border-slate-200 p-5 text-center text-base text-slate-500">
              এখনো কোনো প্রশ্ন যোগ করা হয়নি। নিচের ফর্ম থেকে প্রশ্ন যোগ করুন।
            </div>
          ) : (
            questions.map((q, idx) => (
              <div
                key={q.id}
                className="rounded-xl border border-slate-200 bg-white p-4"
              >
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2">
                  <div className="flex flex-wrap items-center gap-2 text-sm font-semibold text-slate-700">
                    <span>প্রশ্ন {formatNum(idx + 1, language)}</span>
                    <span>•</span>
                    <span>
                      {q.type === 'mcq'
                        ? 'বহুনির্বাচনি'
                        : q.type === 'short'
                          ? 'সংক্ষিপ্ত'
                          : 'সৃজনশীল'}
                    </span>
                    <span>•</span>
                    <span>মান: {formatNum(q.marks, language)}</span>
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => handleMoveQuestion(idx, -1)}
                      aria-label="উপরে নিন"
                      className="flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 disabled:opacity-30"
                    >
                      <ArrowUp className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === questions.length - 1}
                      onClick={() => handleMoveQuestion(idx, 1)}
                      aria-label="নিচে নিন"
                      className="flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 disabled:opacity-30"
                    >
                      <ArrowDown className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => startEditQuestion(q)}
                      aria-label="সম্পাদনা"
                      className="flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50"
                    >
                      <Edit2 className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteQuestion(q.id)}
                      aria-label="মুছুন"
                      className="flex h-10 w-10 items-center justify-center rounded-lg border border-red-200 text-red-700 hover:bg-red-50"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                {q.stem && (
                  <div className="mb-2 rounded-lg bg-slate-50 p-3 text-base text-slate-800">
                    <MathText text={q.stem} />
                  </div>
                )}

                {q.imageBase64 && (
                  <img
                    src={q.imageBase64}
                    alt="প্রশ্নের ছবি"
                    className="mb-2 max-h-56 rounded-lg border border-slate-200 object-contain"
                  />
                )}

                {q.questionText && (
                  <div className="mb-2 text-base font-medium text-slate-900">
                    <MathText text={q.questionText} />
                  </div>
                )}

                {q.type === 'mcq' && (
                  <div className="mt-2 space-y-1.5">
                    {q.options.map((opt, optIdx) => {
                      const label = getOptionLabels(language)[optIdx];
                      const isCorrect = optIdx === q.correctIndex;
                      return (
                        <div
                          key={optIdx}
                          className={`rounded-lg border px-3 py-2 text-base ${
                            isCorrect
                              ? 'border-emerald-300 bg-emerald-50 font-medium text-emerald-900'
                              : 'border-slate-200 text-slate-800'
                          }`}
                        >
                          <span className="mr-2 font-bold">{label})</span>
                          <MathText text={opt} />
                        </div>
                      );
                    })}
                  </div>
                )}

                {q.type === 'creative' && (
                  <div className="mt-2 space-y-1.5">
                    {q.subQuestions.map((sq, sqIdx) => (
                      <div
                        key={sqIdx}
                        className="flex items-start justify-between gap-2 rounded-lg border border-slate-200 px-3 py-2 text-base text-slate-800"
                      >
                        <div>
                          <span className="mr-2 font-bold">{sq.label})</span>
                          <MathText text={sq.text} />
                        </div>
                        <span className="shrink-0 text-sm font-semibold text-slate-600">
                          [{formatNum(sq.marks, language)}]
                        </span>
                      </div>
                    ))}
                  </div>
                )}

                {q.explanation && (
                  <div className="mt-2 border-t border-slate-100 pt-2 text-sm text-slate-600">
                    <span className="font-semibold">ব্যাখ্যা: </span>
                    <MathText text={q.explanation} />
                  </div>
                )}
              </div>
            ))
          )}
        </section>

        {/* Add / Edit Question Form */}
        <form
          onSubmit={handleSaveQuestion}
          className="space-y-4 rounded-xl border border-slate-300 bg-slate-50 p-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-bold text-slate-900">
              {editingQuestionId ? 'প্রশ্ন সম্পাদনা করুন' : 'নতুন প্রশ্ন যোগ করুন'}
            </h2>
            {editingQuestionId && (
              <button
                type="button"
                onClick={() => resetQuestionForm(language)}
                className="inline-flex min-h-[40px] items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700"
              >
                <X className="h-4 w-4" />
                সম্পাদনা বাতিল
              </button>
            )}
          </div>

          <div>
            <label className="mb-1.5 block text-base font-medium text-slate-800">
              প্রশ্নের ধরন
            </label>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { id: 'mcq', label: 'বহুনির্বাচনি' },
                  { id: 'short', label: 'সংক্ষিপ্ত' },
                  { id: 'creative', label: 'সৃজনশীল' },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setQType(item.id);
                    if (item.id === 'mcq') setMarks(1);
                    if (item.id === 'short') setMarks(2);
                  }}
                  className={`min-h-[44px] rounded-lg border px-2 py-2 text-sm font-semibold sm:text-base ${
                    qType === item.id
                      ? 'border-slate-900 bg-slate-900 text-white'
                      : 'border-slate-300 bg-white text-slate-800'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="mb-1 block text-base font-medium text-slate-800">
              {qType === 'creative' ? 'উদ্দীপক (আবশ্যক)' : 'উদ্দীপক (ঐচ্ছিক)'}
            </label>
            <textarea
              rows={3}
              value={stem}
              onChange={(e) => setStem(e.target.value)}
              placeholder="উদ্দীপক বা প্রাসঙ্গিক তথ্য লিখুন (LaTeX: $...$, $$\ce{H2O}$$)"
              className="w-full rounded-lg border border-slate-300 bg-white p-3 text-base text-slate-900 focus:border-slate-900 focus:outline-none"
            />
          </div>

          {qType !== 'creative' && (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
              <div className="sm:col-span-3">
                <label className="mb-1 block text-base font-medium text-slate-800">
                  মূল প্রশ্ন
                </label>
                <textarea
                  rows={2}
                  value={questionText}
                  onChange={(e) => setQuestionText(e.target.value)}
                  placeholder="প্রশ্নটি লিখুন..."
                  className="w-full rounded-lg border border-slate-300 bg-white p-3 text-base text-slate-900 focus:border-slate-900 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-base font-medium text-slate-800">
                  নম্বর
                </label>
                <input
                  type="number"
                  step="0.5"
                  min={0.5}
                  max={100}
                  value={marks}
                  onChange={(e) => setMarks(Number(e.target.value))}
                  className="min-h-[48px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-base text-slate-900 focus:border-slate-900 focus:outline-none"
                />
              </div>
            </div>
          )}

          {qType === 'mcq' && (
            <div className="space-y-2.5">
              <label className="block text-base font-medium text-slate-800">
                ৪টি অপশন ও সঠিক উত্তর নির্বাচন করুন
              </label>
              {options.map((opt, idx) => (
                <div key={idx} className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setCorrectIndex(idx)}
                    aria-label={`সঠিক উত্তর ${optionLabels[idx]}`}
                    className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-lg border text-base font-bold ${
                      correctIndex === idx
                        ? 'border-emerald-600 bg-emerald-600 text-white'
                        : 'border-slate-300 bg-white text-slate-700'
                    }`}
                  >
                    {optionLabels[idx]}
                  </button>
                  <input
                    type="text"
                    value={opt}
                    onChange={(e) => {
                      const next: [string, string, string, string] = [...options];
                      next[idx] = e.target.value;
                      setOptions(next);
                    }}
                    placeholder={`অপশন ${optionLabels[idx]}`}
                    className="min-h-[48px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-base text-slate-900 focus:border-slate-900 focus:outline-none"
                  />
                </div>
              ))}
              <p className="text-sm text-slate-600">
                সবুজ চিহ্নিত অক্ষরটি ({optionLabels[correctIndex]}) সঠিক উত্তর হিসেবে সেট করা আছে।
              </p>
            </div>
          )}

          {qType === 'creative' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <label className="text-base font-medium text-slate-800">
                  উপপ্রশ্নসমূহ
                </label>
                <span className="text-sm font-semibold text-slate-700">
                  মোট নম্বর: {formatNum(creativeTotalMarks, language)}
                </span>
              </div>
              {subQuestions.map((sq, idx) => (
                <div key={idx} className="flex items-start gap-2">
                  <span className="flex h-12 w-10 shrink-0 items-center justify-center rounded-lg border border-slate-300 bg-white font-bold text-slate-800">
                    {optionLabels[idx]}
                  </span>
                  <input
                    type="text"
                    value={sq.text}
                    onChange={(e) => {
                      const next = [...subQuestions];
                      next[idx] = { ...next[idx], text: e.target.value };
                      setSubQuestions(next);
                    }}
                    placeholder={`প্রশ্ন ${optionLabels[idx]}`}
                    className="min-h-[48px] flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-base text-slate-900 focus:border-slate-900 focus:outline-none"
                  />
                  <input
                    type="number"
                    step="0.5"
                    min={0}
                    max={50}
                    value={sq.marks}
                    onChange={(e) => {
                      const next = [...subQuestions];
                      next[idx] = { ...next[idx], marks: Number(e.target.value) };
                      setSubQuestions(next);
                    }}
                    aria-label={`নম্বর ${optionLabels[idx]}`}
                    className="min-h-[48px] w-20 shrink-0 rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-center text-base text-slate-900 focus:border-slate-900 focus:outline-none"
                  />
                </div>
              ))}
            </div>
          )}

          {/* Optional Image Upload */}
          <div>
            <label className="mb-1.5 block text-base font-medium text-slate-800">
              ছবি সংযুক্ত করুন (ঐচ্ছিক, স্বয়ংক্রিয়ভাবে ২০০ KB-এর নিচে সংকুচিত হবে)
            </label>
            <div className="flex flex-wrap items-center gap-3">
              <label className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-base font-medium text-slate-800 hover:bg-slate-50">
                <ImagePlus className="h-5 w-5" />
                {compressing ? 'সংকুচিত হচ্ছে...' : 'ছবি নির্বাচন করুন'}
                <input
                  type="file"
                  accept="image/*"
                  disabled={compressing}
                  onChange={handleImageUpload}
                  className="hidden"
                />
              </label>

              {imageBase64 && (
                <button
                  type="button"
                  onClick={() => {
                    setImageBase64('');
                    setImageSizeKB(null);
                  }}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-red-200 bg-white px-3 py-2 text-sm font-medium text-red-700"
                >
                  <X className="h-4 w-4" />
                  ছবি সরান {imageSizeKB ? `(${toBengaliNumber(imageSizeKB)} KB)` : ''}
                </button>
              )}
            </div>

            {imageBase64 && (
              <img
                src={imageBase64}
                alt="প্রিভিউ"
                className="mt-3 max-h-56 rounded-lg border border-slate-200 bg-white object-contain"
              />
            )}
          </div>

          {/* Optional Explanation */}
          <div>
            <label className="mb-1 block text-base font-medium text-slate-800">
              ব্যাখ্যা / উত্তর নির্দেশিকা (ঐচ্ছিক — জমা দেওয়ার পর শিক্ষার্থী দেখতে পাবে)
            </label>
            <textarea
              rows={2}
              value={explanation}
              onChange={(e) => setExplanation(e.target.value)}
              placeholder="সঠিক উত্তরের ব্যাখ্যা লিখুন..."
              className="w-full rounded-lg border border-slate-300 bg-white p-3 text-base text-slate-900 focus:border-slate-900 focus:outline-none"
            />
          </div>

          {/* Live LaTeX Preview */}
          {(stem || questionText || explanation || options.some(Boolean) || subQuestions.some((s) => s.text)) && (
            <div className="rounded-lg border border-slate-300 bg-white p-3.5">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-1.5">
                <span className="text-sm font-bold text-slate-700">
                  লাইভ LaTeX প্রিভিউ
                </span>
                <span className="text-xs text-slate-500">
                  ইনলাইন: $x^2$ • ব্লক: $$\frac{'{a}'}{'{b}'}$$ • রসায়ন: $\ce{'{H2O}'}$
                </span>
              </div>
              <div className="space-y-2 text-base text-slate-900">
                {stem && (
                  <div className="rounded bg-slate-50 p-2">
                    <MathText text={stem} />
                  </div>
                )}
                {qType !== 'creative' && questionText && (
                  <div className="font-medium">
                    <MathText text={questionText} />
                  </div>
                )}
                {qType === 'mcq' && (
                  <div className="space-y-1 pl-1">
                    {options.map((opt, idx) =>
                      opt ? (
                        <div key={idx}>
                          <span className="mr-1.5 font-bold">{optionLabels[idx]})</span>
                          <MathText text={opt} />
                        </div>
                      ) : null
                    )}
                  </div>
                )}
                {qType === 'creative' && (
                  <div className="space-y-1 pl-1">
                    {subQuestions.map((sq, idx) =>
                      sq.text ? (
                        <div key={idx}>
                          <span className="mr-1.5 font-bold">{optionLabels[idx]})</span>
                          <MathText text={sq.text} />{' '}
                          <span className="text-sm text-slate-500">
                            [{formatNum(sq.marks, language)}]
                          </span>
                        </div>
                      ) : null
                    )}
                  </div>
                )}
                {explanation && (
                  <div className="border-t border-slate-100 pt-1.5 text-sm text-slate-700">
                    <strong>ব্যাখ্যা: </strong>
                    <MathText text={explanation} />
                  </div>
                )}
              </div>
            </div>
          )}

          <button
            type="submit"
            disabled={savingQuestion || compressing}
            className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-lg bg-slate-900 px-5 py-3 text-base font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
          >
            <Plus className="h-5 w-5" />
            {savingQuestion
              ? 'সংরক্ষণ হচ্ছে...'
              : editingQuestionId
                ? 'প্রশ্ন আপডেট করুন'
                : 'প্রশ্ন যোগ করুন'}
          </button>
        </form>
      </div>
    </div>
  );
}
