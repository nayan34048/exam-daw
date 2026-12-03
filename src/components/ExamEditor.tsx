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
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Edit2,
  FolderPlus,
  ImagePlus,
  Plus,
  Printer,
  Save,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { formatFirebaseError, requireFirebase } from '../firebase';
import type {
  CreativeSubQuestion,
  Exam,
  ExamLanguage,
  Question,
  QuestionGroup,
  QuestionType,
} from '../types';
import { formatNum, getOptionLabels, toBengaliNumber } from '../utils/bengali';
import { compressImageToBase64 } from '../utils/imageCompress';
import {
  parseQuestionPaperText,
  type ParsedGroupDraft,
  type ParsedQuestionDraft,
} from '../utils/questionParser';
import { MathText } from './MathText';

interface ExamEditorProps {
  examId: string;
  onBack: () => void;
  onPrintExam: (examId: string, withAnswers: boolean) => void;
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
  const [groups, setGroups] = useState<QuestionGroup[]>([]);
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

  // Editor mode: manual vs semi-auto
  const [entryMode, setEntryMode] = useState<'manual' | 'semi-auto'>('manual');

  // Stem Group form
  const [showGroupForm, setShowGroupForm] = useState(false);
  const [editingGroupId, setEditingGroupId] = useState<string | null>(null);
  const [groupLang, setGroupLang] = useState<ExamLanguage>('bn');
  const [groupInstruction, setGroupInstruction] = useState('');
  const [groupStem, setGroupStem] = useState('');
  const [groupImage, setGroupImage] = useState('');
  const [groupImageKB, setGroupImageKB] = useState<number | null>(null);
  const [savingGroup, setSavingGroup] = useState(false);

  // Manual Question editor form
  const [editingQuestionId, setEditingQuestionId] = useState<string | null>(null);
  const [qGroupId, setQGroupId] = useState<string>('');
  const [qLang, setQLang] = useState<ExamLanguage>('bn');
  const [qInstruction, setQInstruction] = useState('');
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

  // Semi-automatic parser state
  const [rawPasteText, setRawPasteText] = useState('');
  const [parsedDrafts, setParsedDrafts] = useState<ParsedGroupDraft[]>([]);
  const [savingParsed, setSavingParsed] = useState(false);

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

    const gQuery = query(
      collection(db, 'exams', examId, 'groups'),
      orderBy('order', 'asc')
    );
    const unsubGroups = onSnapshot(
      gQuery,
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

    const qQuery = query(
      collection(db, 'exams', examId, 'questions'),
      orderBy('order', 'asc')
    );
    const unsubQuestions = onSnapshot(
      qQuery,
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

    return () => {
      unsubExam();
      unsubGroups();
      unsubQuestions();
    };
  }, [examId]);

  const effectiveQLang: ExamLanguage = useMemo(() => {
    if (qGroupId) {
      const grp = groups.find((g) => g.id === qGroupId);
      if (grp) return grp.language;
    }
    return qLang;
  }, [qGroupId, groups, qLang]);

  const optionLabels = useMemo(
    () => getOptionLabels(effectiveQLang),
    [effectiveQLang]
  );

  const creativeTotalMarks = useMemo(
    () => subQuestions.reduce((acc, s) => acc + (Number(s.marks) || 0), 0),
    [subQuestions]
  );

  const ungroupedQuestions = useMemo(
    () =>
      questions.filter(
        (q) => !q.groupId || !groups.some((g) => g.id === q.groupId)
      ),
    [questions, groups]
  );

  const uncertainCount = useMemo(
    () =>
      parsedDrafts.reduce(
        (count, g) =>
          count +
          g.questions.filter(
            (q) => q.type === 'mcq' && (q.correctIndex === null || q.uncertainAnswer)
          ).length,
        0
      ),
    [parsedDrafts]
  );

  function resetGroupForm() {
    setEditingGroupId(null);
    setGroupLang(language);
    setGroupInstruction('');
    setGroupStem('');
    setGroupImage('');
    setGroupImageKB(null);
    setShowGroupForm(false);
  }

  function startEditGroup(g: QuestionGroup) {
    setEditingGroupId(g.id);
    setGroupLang(g.language);
    setGroupInstruction(g.instruction || '');
    setGroupStem(g.stem || '');
    setGroupImage(g.imageBase64 || '');
    setGroupImageKB(
      g.imageBase64
        ? Math.max(1, Math.round((g.imageBase64.length * 3) / 4 / 1024))
        : null
    );
    setShowGroupForm(true);
  }

  function resetQuestionForm(targetLang: ExamLanguage = language, targetGroupId = '') {
    setEditingQuestionId(null);
    setQGroupId(targetGroupId);
    setQLang(targetLang);
    setQInstruction('');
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
    const grp = q.groupId ? groups.find((g) => g.id === q.groupId) : undefined;
    const langForQ = grp?.language || q.language || language;
    setEntryMode('manual');
    setEditingQuestionId(q.id);
    setQGroupId(grp ? grp.id : '');
    setQLang(langForQ);
    setQInstruction(q.instruction || '');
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
    if (q.type === 'creative' && q.subQuestions.length > 0) {
      setSubQuestions(q.subQuestions.map((s) => ({ ...s })));
    } else {
      setSubQuestions(createEmptySubQuestions(langForQ));
    }
    setExplanation(q.explanation || '');
    setImageBase64(q.imageBase64 || '');
    setImageSizeKB(
      q.imageBase64 ? Math.max(1, Math.round((q.imageBase64.length * 3) / 4 / 1024)) : null
    );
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

  async function handleImageUpload(
    e: ChangeEvent<HTMLInputElement>,
    target: 'question' | 'group'
  ) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    setCompressing(true);
    try {
      const { dataUrl, sizeKB } = await compressImageToBase64(file);
      if (target === 'group') {
        setGroupImage(dataUrl);
        setGroupImageKB(sizeKB);
      } else {
        setImageBase64(dataUrl);
        setImageSizeKB(sizeKB);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ছবি আপলোড করা যায়নি।');
    } finally {
      setCompressing(false);
      e.target.value = '';
    }
  }

  async function handleSaveGroup(e: FormEvent) {
    e.preventDefault();
    setError('');
    setStatusMsg('');
    if (!groupInstruction.trim() && !groupStem.trim() && !groupImage) {
      setError('কমপক্ষে নির্দেশনা, উদ্দীপক অথবা ছবি দিন।');
      return;
    }

    setSavingGroup(true);
    try {
      const { db } = requireFirebase();
      if (editingGroupId) {
        await updateDoc(doc(db, 'exams', examId, 'groups', editingGroupId), {
          language: groupLang,
          instruction: groupInstruction.trim(),
          stem: groupStem.trim(),
          imageBase64: groupImage,
          updatedAt: serverTimestamp(),
        });
        setStatusMsg('উদ্দীপক গ্রুপ আপডেট হয়েছে।');
      } else {
        const nextOrder =
          groups.length > 0 ? Math.max(...groups.map((g) => g.order)) + 1 : 1;
        const createdRef = await addDoc(collection(db, 'exams', examId, 'groups'), {
          examId,
          order: nextOrder,
          language: groupLang,
          instruction: groupInstruction.trim(),
          stem: groupStem.trim(),
          imageBase64: groupImage,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        setQGroupId(createdRef.id);
        setQLang(groupLang);
        setStatusMsg('নতুন উদ্দীপক গ্রুপ তৈরি হয়েছে। এখন এর অধীনে প্রশ্ন যোগ করুন।');
      }
      resetGroupForm();
    } catch (err) {
      setError(formatFirebaseError(err));
    } finally {
      setSavingGroup(false);
    }
  }

  async function handleDeleteGroup(groupId: string) {
    setError('');
    try {
      const { db } = requireFirebase();
      const batch = writeBatch(db);
      const groupQuestions = questions.filter((q) => q.groupId === groupId);
      for (const q of groupQuestions) {
        batch.delete(doc(db, 'exams', examId, 'questions', q.id));
      }
      batch.delete(doc(db, 'exams', examId, 'groups', groupId));
      await batch.commit();
      if (qGroupId === groupId) setQGroupId('');
      await syncExamTotals();
      setStatusMsg('উদ্দীপক গ্রুপ ও এর প্রশ্নসমূহ মুছে ফেলা হয়েছে।');
    } catch (err) {
      setError(formatFirebaseError(err));
    }
  }

  async function handleMoveGroup(index: number, direction: -1 | 1) {
    const targetIndex = index + direction;
    if (targetIndex < 0 || targetIndex >= groups.length) return;
    const current = groups[index];
    const target = groups[targetIndex];
    try {
      const { db } = requireFirebase();
      const batch = writeBatch(db);
      batch.update(doc(db, 'exams', examId, 'groups', current.id), {
        order: target.order,
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'exams', examId, 'groups', target.id), {
        order: current.order,
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
    } catch (err) {
      setError(formatFirebaseError(err));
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
      if (!qGroupId && !stem.trim()) {
        setError('সৃজনশীল প্রশ্নের উদ্দীপক লিখুন অথবা একটি উদ্দীপক গ্রুপ নির্বাচন করুন।');
        return;
      }
      if (subQuestions.some((sq) => !sq.text.trim())) {
        setError('সৃজনশীল প্রশ্নের উপপ্রশ্নগুলো লিখুন।');
        return;
      }
    }

    setSavingQuestion(true);
    try {
      const { db } = requireFirebase();
      const labels = getOptionLabels(effectiveQLang);
      const computedMarks =
        qType === 'creative' ? creativeTotalMarks : Math.max(0.5, Number(marks) || 1);

      const payload = {
        examId,
        groupId: qGroupId || '',
        language: effectiveQLang,
        instruction: qGroupId ? '' : qInstruction.trim(),
        type: qType,
        marks: computedMarks,
        stem: qGroupId ? '' : stem.trim(),
        questionText: questionText.trim(),
        options: qType === 'mcq' ? options.map((o) => o.trim()) : [],
        correctIndex: qType === 'mcq' ? correctIndex : -1,
        subQuestions:
          qType === 'creative'
            ? subQuestions.map((sq, idx) => ({
                label: labels[idx] || sq.label,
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
      resetQuestionForm(effectiveQLang, qGroupId);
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

  async function handleMoveInList(list: Question[], index: number, direction: -1 | 1) {
    const targetIndex = index + direction;
    if (targetIndex < 0 || targetIndex >= list.length) return;

    const current = list[index];
    const target = list[targetIndex];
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

  // Semi-auto parser actions
  function handleRunParser() {
    setError('');
    setStatusMsg('');
    if (!rawPasteText.trim()) {
      setError('প্রথমে প্রশ্নপত্রের লেখা পেস্ট করুন।');
      return;
    }
    const parsed = parseQuestionPaperText(rawPasteText);
    if (parsed.length === 0) {
      setError('কোনো প্রশ্ন শনাক্ত করা যায়নি। অনুগ্রহ করে লেখাটি যাচাই করুন।');
      return;
    }
    setParsedDrafts(parsed);
  }

  function updateParsedGroup(
    groupIdx: number,
    patch: Partial<ParsedGroupDraft>
  ) {
    setParsedDrafts((prev) =>
      prev.map((g, idx) => (idx === groupIdx ? { ...g, ...patch } : g))
    );
  }

  function removeParsedGroup(groupIdx: number) {
    setParsedDrafts((prev) => prev.filter((_, idx) => idx !== groupIdx));
  }

  function updateParsedQuestion(
    groupIdx: number,
    qIdx: number,
    patch: Partial<ParsedQuestionDraft>
  ) {
    setParsedDrafts((prev) =>
      prev.map((g, gI) =>
        gI !== groupIdx
          ? g
          : {
              ...g,
              questions: g.questions.map((q, qI) =>
                qI === qIdx ? { ...q, ...patch } : q
              ),
            }
      )
    );
  }

  function removeParsedQuestion(groupIdx: number, qIdx: number) {
    setParsedDrafts((prev) =>
      prev.map((g, gI) =>
        gI !== groupIdx
          ? g
          : {
              ...g,
              questions: g.questions.filter((_, qI) => qI !== qIdx),
            }
      )
    );
  }

  async function handleSaveParsedDrafts() {
    setError('');
    setStatusMsg('');

    const totalQuestions = parsedDrafts.reduce(
      (sum, g) => sum + g.questions.length,
      0
    );
    if (totalQuestions === 0) {
      setError('সংরক্ষণের জন্য কোনো প্রশ্ন নেই।');
      return;
    }

    for (const grp of parsedDrafts) {
      for (const q of grp.questions) {
        if (q.type === 'mcq') {
          if (q.correctIndex === null || q.correctIndex < 0 || q.correctIndex > 3) {
            setError(
              'সব MCQ প্রশ্নের সঠিক উত্তর নির্বাচন করা বাধ্যতামূলক (অনিশ্চিত উত্তরগুলো চিহ্নিত করা আছে)।'
            );
            return;
          }
          if (q.options.some((o) => !o.trim())) {
            setError('সব MCQ প্রশ্নের ৪টি অপশন পূরণ করুন।');
            return;
          }
        }
        if (q.type === 'creative' && q.subQuestions.length === 0) {
          setError('সৃজনশীল প্রশ্নে কমপক্ষে ১টি উপপ্রশ্ন থাকতে হবে।');
          return;
        }
      }
    }

    setSavingParsed(true);
    try {
      const { db } = requireFirebase();
      const batch = writeBatch(db);
      let nextGroupOrder =
        groups.length > 0 ? Math.max(...groups.map((g) => g.order)) + 1 : 1;
      let nextQuestionOrder =
        questions.length > 0 ? Math.max(...questions.map((q) => q.order)) + 1 : 1;

      for (const grp of parsedDrafts) {
        if (grp.questions.length === 0 && !grp.stem.trim() && !grp.instruction.trim()) {
          continue;
        }
        const hasGroupHeader = Boolean(grp.instruction.trim() || grp.stem.trim());
        let savedGroupId = '';
        if (hasGroupHeader) {
          const groupRef = doc(collection(db, 'exams', examId, 'groups'));
          savedGroupId = groupRef.id;
          batch.set(groupRef, {
            examId,
            order: nextGroupOrder++,
            language: grp.language,
            instruction: grp.instruction.trim(),
            stem: grp.stem.trim(),
            imageBase64: '',
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }

        const labels = getOptionLabels(grp.language);
        for (const q of grp.questions) {
          const qRef = doc(collection(db, 'exams', examId, 'questions'));
          const creativeSum = q.subQuestions.reduce(
            (s, sq) => s + (Number(sq.marks) || 0),
            0
          );
          batch.set(qRef, {
            examId,
            groupId: savedGroupId,
            language: grp.language,
            instruction: '',
            order: nextQuestionOrder++,
            type: q.type,
            marks:
              q.type === 'creative'
                ? creativeSum || Number(q.marks) || 10
                : Math.max(0.5, Number(q.marks) || 1),
            stem: '',
            questionText: q.questionText.trim(),
            options: q.type === 'mcq' ? q.options.map((o) => o.trim()) : [],
            correctIndex: q.type === 'mcq' ? (q.correctIndex ?? 0) : -1,
            subQuestions:
              q.type === 'creative'
                ? q.subQuestions.slice(0, 4).map((sq, idx) => ({
                    label: labels[idx] || sq.label,
                    text: sq.text.trim(),
                    marks: Math.max(0, Number(sq.marks) || 0),
                  }))
                : [],
            explanation: q.explanation.trim(),
            imageBase64: '',
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      }

      await batch.commit();
      await syncExamTotals();
      setParsedDrafts([]);
      setRawPasteText('');
      setEntryMode('manual');
      setStatusMsg(`${toBengaliNumber(totalQuestions)}টি প্রশ্ন সফলভাবে যোগ করা হয়েছে।`);
    } catch (err) {
      setError(formatFirebaseError(err));
    } finally {
      setSavingParsed(false);
    }
  }

  function renderQuestionCard(q: Question, idxInList: number, parentList: Question[], qLangEffective: ExamLanguage) {
    const labels = getOptionLabels(qLangEffective);
    return (
      <div
        key={q.id}
        className="rounded-xl border border-slate-200 bg-white p-4"
      >
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2">
          <div className="flex flex-wrap items-center gap-2 text-sm text-slate-700">
            <span className="font-bold">
              {qLangEffective === 'en' ? 'Question' : 'প্রশ্ন'}{' '}
              {formatNum(idxInList + 1, qLangEffective)}
            </span>
            <span>•</span>
            <span>
              {q.type === 'mcq'
                ? qLangEffective === 'en'
                  ? 'MCQ'
                  : 'বহুনির্বাচনি'
                : q.type === 'short'
                  ? qLangEffective === 'en'
                    ? 'Short'
                    : 'সংক্ষিপ্ত'
                  : qLangEffective === 'en'
                    ? 'Creative'
                    : 'সৃজনশীল'}
            </span>
            <span>•</span>
            <span>
              {qLangEffective === 'en' ? 'Marks' : 'মান'}:{' '}
              {formatNum(q.marks, qLangEffective)}
            </span>
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              disabled={idxInList === 0}
              onClick={() => handleMoveInList(parentList, idxInList, -1)}
              aria-label="উপরে নিন"
              className="flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 disabled:opacity-30"
            >
              <ArrowUp className="h-4 w-4" />
            </button>
            <button
              type="button"
              disabled={idxInList === parentList.length - 1}
              onClick={() => handleMoveInList(parentList, idxInList, 1)}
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

        {q.instruction && !q.groupId && (
          <div className="mb-1.5 text-base font-bold text-slate-900">
            <MathText text={q.instruction} />
          </div>
        )}

        {q.stem && !q.groupId && (
          <div className="mb-2 rounded-lg bg-slate-50 p-3 text-base font-normal text-slate-800">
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
          <div className="mb-2 text-base font-bold text-slate-900">
            <MathText text={q.questionText} />
          </div>
        )}

        {q.type === 'mcq' && (
          <div className="mt-2 space-y-1.5">
            {q.options.map((opt, optIdx) => {
              const isCorrect = optIdx === q.correctIndex;
              return (
                <div
                  key={optIdx}
                  className={`rounded-lg border px-3 py-2 text-base font-normal ${
                    isCorrect
                      ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                      : 'border-slate-200 text-slate-800'
                  }`}
                >
                  <span className="mr-2 font-normal">{labels[optIdx]})</span>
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
                <div className="font-bold">
                  <span className="mr-2">{sq.label})</span>
                  <MathText text={sq.text} />
                </div>
                <span className="shrink-0 text-sm font-normal text-slate-600">
                  [{formatNum(sq.marks, qLangEffective)}]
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
    );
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
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-4">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-slate-300 px-4 py-2 text-base font-medium text-slate-700 hover:bg-slate-50"
          >
            <ArrowLeft className="h-5 w-5" />
            ড্যাশবোর্ড
          </button>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => onPrintExam(examId, false)}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50"
            >
              <Printer className="h-4 w-4" />
              PDF (উত্তর ছাড়া)
            </button>
            <button
              type="button"
              onClick={() => onPrintExam(examId, true)}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50"
            >
              <Printer className="h-4 w-4" />
              PDF (উত্তরসহ)
            </button>
          </div>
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
                ডিফল্ট ভাষা (প্রতিটি গ্রুপ আলাদা হতে পারে)
              </label>
              <select
                value={language}
                onChange={(e) => setLanguage(e.target.value as ExamLanguage)}
                className="min-h-[48px] w-full rounded-lg border border-slate-300 px-3.5 py-2 text-base text-slate-900 focus:border-slate-900 focus:outline-none"
              >
                <option value="bn">বাংলা (ক, খ, গ, ঘ)</option>
                <option value="en">English (A, B, C, D)</option>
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

        {/* Stem Groups + Grouped Questions */}
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-bold text-slate-900">
              উদ্দীপক গ্রুপ ও প্রশ্নসমূহ ({toBengaliNumber(questions.length)}টি)
            </h2>
            <button
              type="button"
              onClick={() => {
                setGroupLang(language);
                setEditingGroupId(null);
                setShowGroupForm((v) => !v);
              }}
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg border border-slate-900 bg-white px-3.5 py-2 text-sm font-semibold text-slate-900 hover:bg-slate-50"
            >
              <FolderPlus className="h-4 w-4" />
              নতুন উদ্দীপক গ্রুপ
            </button>
          </div>

          {showGroupForm && (
            <form
              onSubmit={handleSaveGroup}
              className="space-y-3 rounded-xl border border-slate-300 bg-slate-50 p-4"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-base font-bold text-slate-900">
                  {editingGroupId ? 'উদ্দীপক গ্রুপ সম্পাদনা' : 'নতুন উদ্দীপক গ্রুপ তৈরি'}
                </h3>
                <button
                  type="button"
                  onClick={resetGroupForm}
                  className="text-sm font-medium text-slate-600"
                >
                  বাতিল
                </button>
              </div>

              <div>
                <label className="mb-1 block text-sm font-medium text-slate-800">
                  এই গ্রুপের ভাষা
                </label>
                <select
                  value={groupLang}
                  onChange={(e) => setGroupLang(e.target.value as ExamLanguage)}
                  className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-base text-slate-900"
                >
                  <option value="bn">বাংলা (অপশন: ক, খ, গ, ঘ)</option>
                  <option value="en">English (Options: A, B, C, D)</option>
                </select>
              </div>

              <div>
                <label className="mb-1 block text-sm font-medium text-slate-800">
                  নির্দেশনা / Instruction (উদ্দীপকের উপরে বোল্ড আকারে দেখাবে)
                </label>
                <input
                  type="text"
                  value={groupInstruction}
                  onChange={(e) => setGroupInstruction(e.target.value)}
                  placeholder={
                    groupLang === 'en'
                      ? 'Read the passage below and answer the questions:'
                      : 'নিচের উদ্দীপকটি পড়ে প্রশ্নগুলোর উত্তর দাও:'
                  }
                  className="min-h-[46px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-base font-bold text-slate-900"
                />
              </div>

              <div>
                <label className="mb-1 block text-sm font-medium text-slate-800">
                  উদ্দীপক / অনুচ্ছেদ (স্বাভাবিক ফন্টে দেখাবে)
                </label>
                <textarea
                  rows={3}
                  value={groupStem}
                  onChange={(e) => setGroupStem(e.target.value)}
                  placeholder="এখানে উদ্দীপক বা অনুচ্ছেদ লিখুন (একটি উদ্দীপকের অধীনে একাধিক MCQ, সংক্ষিপ্ত ও সৃজনশীল প্রশ্ন রাখা যাবে)..."
                  className="w-full rounded-lg border border-slate-300 bg-white p-3 text-base font-normal text-slate-900"
                />
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <label className="inline-flex min-h-[42px] cursor-pointer items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-800">
                  <ImagePlus className="h-4 w-4" />
                  {compressing ? 'সংকুচিত হচ্ছে...' : 'উদ্দীপকের ছবি (ঐচ্ছিক)'}
                  <input
                    type="file"
                    accept="image/*"
                    disabled={compressing}
                    onChange={(e) => handleImageUpload(e, 'group')}
                    className="hidden"
                  />
                </label>
                {groupImage && (
                  <button
                    type="button"
                    onClick={() => {
                      setGroupImage('');
                      setGroupImageKB(null);
                    }}
                    className="text-sm font-medium text-red-700"
                  >
                    ছবি সরান {groupImageKB ? `(${toBengaliNumber(groupImageKB)} KB)` : ''}
                  </button>
                )}
              </div>

              {groupImage && (
                <img
                  src={groupImage}
                  alt="উদ্দীপক ছবি"
                  className="max-h-48 rounded-lg border border-slate-200 bg-white object-contain"
                />
              )}

              <button
                type="submit"
                disabled={savingGroup || compressing}
                className="min-h-[46px] w-full rounded-lg bg-slate-900 px-4 py-2 text-base font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
              >
                {savingGroup ? 'সংরক্ষণ হচ্ছে...' : 'উদ্দীপক গ্রুপ সংরক্ষণ করুন'}
              </button>
            </form>
          )}

          {groups.map((grp, gIdx) => {
            const grpQuestions = questions.filter((q) => q.groupId === grp.id);
            return (
              <div
                key={grp.id}
                className="space-y-3 rounded-xl border-2 border-slate-300 bg-slate-50/50 p-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2">
                  <span className="text-sm font-bold text-slate-700">
                    গ্রুপ {toBengaliNumber(gIdx + 1)} •{' '}
                    {grp.language === 'en' ? 'English (A-D)' : 'বাংলা (ক-ঘ)'} •{' '}
                    {toBengaliNumber(grpQuestions.length)}টি প্রশ্ন
                  </span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={gIdx === 0}
                      onClick={() => handleMoveGroup(gIdx, -1)}
                      aria-label="গ্রুপ উপরে নিন"
                      className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 disabled:opacity-30"
                    >
                      <ArrowUp className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      disabled={gIdx === groups.length - 1}
                      onClick={() => handleMoveGroup(gIdx, 1)}
                      aria-label="গ্রুপ নিচে নিন"
                      className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 disabled:opacity-30"
                    >
                      <ArrowDown className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => startEditGroup(grp)}
                      aria-label="গ্রুপ সম্পাদনা"
                      className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700"
                    >
                      <Edit2 className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteGroup(grp.id)}
                      aria-label="গ্রুপ মুছুন"
                      className="flex h-9 w-9 items-center justify-center rounded-lg border border-red-200 bg-white text-red-700"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                {grp.instruction && (
                  <div className="text-base font-bold text-slate-900">
                    <MathText text={grp.instruction} />
                  </div>
                )}

                {grp.stem && (
                  <div className="rounded-lg border border-slate-200 bg-white p-3 text-base font-normal text-slate-800">
                    <MathText text={grp.stem} />
                  </div>
                )}

                {grp.imageBase64 && (
                  <img
                    src={grp.imageBase64}
                    alt="উদ্দীপক চিত্র"
                    className="max-h-56 rounded-lg border border-slate-200 bg-white object-contain"
                  />
                )}

                <div className="space-y-3">
                  {grpQuestions.map((q, qIdx) =>
                    renderQuestionCard(q, qIdx, grpQuestions, grp.language)
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setEntryMode('manual');
                    resetQuestionForm(grp.language, grp.id);
                    window.scrollTo({ top: document.body.scrollHeight, behavior: 'smooth' });
                  }}
                  className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-semibold text-slate-800 hover:bg-slate-50"
                >
                  <Plus className="h-4 w-4" />
                  এই উদ্দীপকে প্রশ্ন যোগ করুন
                </button>
              </div>
            );
          })}

          {ungroupedQuestions.length > 0 && (
            <div className="space-y-3">
              {groups.length > 0 && (
                <h3 className="text-base font-bold text-slate-800">
                  স্বতন্ত্র প্রশ্নসমূহ (গ্রুপ ছাড়া)
                </h3>
              )}
              {ungroupedQuestions.map((q, qIdx) =>
                renderQuestionCard(
                  q,
                  qIdx,
                  ungroupedQuestions,
                  q.language || language
                )
              )}
            </div>
          )}

          {questions.length === 0 && groups.length === 0 && (
            <div className="rounded-xl border border-slate-200 p-5 text-center text-base text-slate-500">
              এখনো কোনো প্রশ্ন যোগ করা হয়নি। নিচে ম্যানুয়াল বা সেমি-অটো মোড থেকে প্রশ্ন যোগ করুন।
            </div>
          )}
        </section>

        {/* Entry Mode Tabs: Manual vs Semi-Automatic */}
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-2 rounded-xl border border-slate-200 bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => setEntryMode('manual')}
              className={`min-h-[44px] rounded-lg px-3 py-2 text-sm font-semibold sm:text-base ${
                entryMode === 'manual'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600'
              }`}
            >
              ম্যানুয়াল প্রশ্ন যোগ
            </button>
            <button
              type="button"
              onClick={() => setEntryMode('semi-auto')}
              className={`inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-sm font-semibold sm:text-base ${
                entryMode === 'semi-auto'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600'
              }`}
            >
              <Sparkles className="h-4 w-4" />
              পেস্ট করে প্রশ্ন তৈরি (সেমি-অটো)
            </button>
          </div>

          {entryMode === 'manual' ? (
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

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-sm font-medium text-slate-800">
                    কোন উদ্দীপক গ্রুপে থাকবে?
                  </label>
                  <select
                    value={qGroupId}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      setQGroupId(nextId);
                      const grp = groups.find((g) => g.id === nextId);
                      if (grp) setQLang(grp.language);
                    }}
                    className="min-h-[46px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-base text-slate-900"
                  >
                    <option value="">স্বতন্ত্র প্রশ্ন (গ্রুপ ছাড়া)</option>
                    {groups.map((grp, idx) => (
                      <option key={grp.id} value={grp.id}>
                        গ্রুপ {toBengaliNumber(idx + 1)}:{' '}
                        {(grp.instruction || grp.stem).slice(0, 32)}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-sm font-medium text-slate-800">
                    প্রশ্নের ভাষা
                  </label>
                  <select
                    disabled={Boolean(qGroupId)}
                    value={effectiveQLang}
                    onChange={(e) => {
                      const next = e.target.value as ExamLanguage;
                      setQLang(next);
                      const nextLabels = getOptionLabels(next);
                      setSubQuestions((prev) =>
                        prev.map((sq, i) => ({
                          ...sq,
                          label: nextLabels[i] || sq.label,
                        }))
                      );
                    }}
                    className="min-h-[46px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-base text-slate-900 disabled:bg-slate-100"
                  >
                    <option value="bn">বাংলা (ক, খ, গ, ঘ)</option>
                    <option value="en">English (A, B, C, D)</option>
                  </select>
                </div>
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

              {!qGroupId && (
                <>
                  <div>
                    <label className="mb-1 block text-sm font-medium text-slate-800">
                      নির্দেশনা (ঐচ্ছিক — বোল্ড আকারে উপরে দেখাবে)
                    </label>
                    <input
                      type="text"
                      value={qInstruction}
                      onChange={(e) => setQInstruction(e.target.value)}
                      placeholder="যেমন: নিচের উদ্দীপকটি পড়ে উত্তর দাও:"
                      className="min-h-[46px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-base font-bold text-slate-900"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-base font-medium text-slate-800">
                      {qType === 'creative' ? 'উদ্দীপক (আবশ্যক)' : 'উদ্দীপক (ঐচ্ছিক)'}
                    </label>
                    <textarea
                      rows={3}
                      value={stem}
                      onChange={(e) => setStem(e.target.value)}
                      placeholder="উদ্দীপক বা প্রাসঙ্গিক তথ্য লিখুন (স্বাভাবিক ফন্টে দেখাবে)"
                      className="w-full rounded-lg border border-slate-300 bg-white p-3 text-base font-normal text-slate-900 focus:border-slate-900 focus:outline-none"
                    />
                  </div>
                </>
              )}

              {qType !== 'creative' ? (
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
                  <div className="sm:col-span-3">
                    <label className="mb-1 block text-base font-medium text-slate-800">
                      মূল প্রশ্ন (বোল্ড ফন্টে দেখাবে)
                    </label>
                    <textarea
                      rows={2}
                      value={questionText}
                      onChange={(e) => setQuestionText(e.target.value)}
                      placeholder="প্রশ্নটি লিখুন..."
                      className="w-full rounded-lg border border-slate-300 bg-white p-3 text-base font-bold text-slate-900 focus:border-slate-900 focus:outline-none"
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
              ) : (
                <div>
                  <label className="mb-1 block text-base font-medium text-slate-800">
                    প্রশ্নের শিরোনাম (ঐচ্ছিক)
                  </label>
                  <input
                    type="text"
                    value={questionText}
                    onChange={(e) => setQuestionText(e.target.value)}
                    placeholder="যেমন: নিচের প্রশ্নগুলোর উত্তর দাও:"
                    className="min-h-[46px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-base font-bold text-slate-900"
                  />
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
                        className="min-h-[48px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-base font-normal text-slate-900 focus:border-slate-900 focus:outline-none"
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
                      মোট নম্বর: {formatNum(creativeTotalMarks, effectiveQLang)}
                    </span>
                  </div>
                  {subQuestions.map((sq, idx) => (
                    <div key={idx} className="flex items-start gap-2">
                      <span className="flex h-12 w-10 shrink-0 items-center justify-center rounded-lg border border-slate-300 bg-white font-bold text-slate-800">
                        {optionLabels[idx] || sq.label}
                      </span>
                      <input
                        type="text"
                        value={sq.text}
                        onChange={(e) => {
                          const next = [...subQuestions];
                          next[idx] = { ...next[idx], text: e.target.value };
                          setSubQuestions(next);
                        }}
                        placeholder={`প্রশ্ন ${optionLabels[idx] || sq.label}`}
                        className="min-h-[48px] flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-base font-bold text-slate-900 focus:border-slate-900 focus:outline-none"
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
                        aria-label={`নম্বর ${optionLabels[idx] || sq.label}`}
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
                      onChange={(e) => handleImageUpload(e, 'question')}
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
                  ব্যাখ্যা / উত্তর নির্দেশিকা (ঐচ্ছিক)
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
              {(qInstruction || stem || questionText || explanation || options.some(Boolean) || subQuestions.some((s) => s.text)) && (
                <div className="rounded-lg border border-slate-300 bg-white p-3.5">
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-1.5">
                    <span className="text-sm font-bold text-slate-700">
                      লাইভ LaTeX ও ফরম্যাটিং প্রিভিউ
                    </span>
                    <span className="text-xs text-slate-500">
                      $x^2$ • $$\frac{'{a}'}{'{b}'}$$ • $\ce{'{H2O}'}$
                    </span>
                  </div>
                  <div className="space-y-2 text-base text-slate-900">
                    {!qGroupId && qInstruction && (
                      <div className="font-bold">
                        <MathText text={qInstruction} />
                      </div>
                    )}
                    {!qGroupId && stem && (
                      <div className="rounded bg-slate-50 p-2 font-normal">
                        <MathText text={stem} />
                      </div>
                    )}
                    {questionText && (
                      <div className="font-bold">
                        <MathText text={questionText} />
                      </div>
                    )}
                    {qType === 'mcq' && (
                      <div className="space-y-1 pl-1 font-normal">
                        {options.map((opt, idx) =>
                          opt ? (
                            <div key={idx}>
                              <span className="mr-1.5">{optionLabels[idx]})</span>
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
                            <div key={idx} className="font-bold">
                              <span className="mr-1.5">
                                {optionLabels[idx] || sq.label})
                              </span>
                              <MathText text={sq.text} />{' '}
                              <span className="text-sm font-normal text-slate-500">
                                [{formatNum(sq.marks, effectiveQLang)}]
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
          ) : (
            /* Semi-Automatic Question Paper Paste & Editable Preview */
            <div className="space-y-4 rounded-xl border border-slate-300 bg-slate-50 p-4">
              <div>
                <h2 className="text-lg font-bold text-slate-900">
                  সেমি-অটো প্রশ্নপত্র আমদানি (বিনামূল্যে লোকাল পার্সার)
                </h2>
                <p className="mt-1 text-sm text-slate-600">
                  সম্পূর্ণ টাইপ করা প্রশ্নপত্র নিচে পেস্ট করুন। সিস্টেম নির্দেশনা, উদ্দীপক, MCQ, সংক্ষিপ্ত, সৃজনশীল, নম্বর ও প্রদত্ত উত্তর শনাক্ত করবে। যেসব MCQ-এর উত্তর পাওয়া যাবে না সেগুলো লাল সতর্কতাসহ দেখানো হবে—নিজে থেকে উত্তর অনুমান করা হবে না।
                </p>
              </div>

              <textarea
                rows={10}
                value={rawPasteText}
                onChange={(e) => setRawPasteText(e.target.value)}
                placeholder={`উদাহরণ:\nনিচের উদ্দীপকটি পড়ে ১ ও ২ নং প্রশ্নের উত্তর দাও:\nউদ্দীপক: পানির রাসায়নিক সংকেত \\ce{H2O}।\n১. পানির আণবিক ভর কত? [১]\nক) ১৬   খ) ১৮   গ) ২০   ঘ) ২২\nউত্তর: খ\n২. হাইড্রোজেন ও অক্সিজেনের অনুপাত লেখো। [২]`}
                className="w-full rounded-lg border border-slate-300 bg-white p-3 text-base text-slate-900 focus:border-slate-900 focus:outline-none"
              />

              <button
                type="button"
                onClick={handleRunParser}
                className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-lg bg-slate-900 px-5 py-3 text-base font-semibold text-white hover:bg-slate-800"
              >
                <Sparkles className="h-5 w-5" />
                প্রশ্নপত্র বিশ্লেষণ করুন (প্রিভিউ দেখুন)
              </button>

              {parsedDrafts.length > 0 && (
                <div className="space-y-4 border-t border-slate-300 pt-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-base font-bold text-slate-900">
                      সম্পাদনাযোগ্য প্রিভিউ ({toBengaliNumber(parsedDrafts.length)}টি গ্রুপ)
                    </h3>
                    {uncertainCount > 0 && (
                      <span className="inline-flex items-center gap-1 rounded-md border border-amber-300 bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-900">
                        <AlertTriangle className="h-4 w-4" />
                        {toBengaliNumber(uncertainCount)}টি প্রশ্নের উত্তর যাচাই প্রয়োজন
                      </span>
                    )}
                  </div>

                  {parsedDrafts.map((grp, gIdx) => {
                    const labels = getOptionLabels(grp.language);
                    return (
                      <div
                        key={grp.tempId}
                        className="space-y-3 rounded-xl border border-slate-300 bg-white p-4"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2">
                          <span className="text-sm font-bold text-slate-700">
                            প্রস্তাবিত গ্রুপ {toBengaliNumber(gIdx + 1)}
                          </span>
                          <div className="flex items-center gap-2">
                            <select
                              value={grp.language}
                              onChange={(e) =>
                                updateParsedGroup(gIdx, {
                                  language: e.target.value as ExamLanguage,
                                })
                              }
                              className="min-h-[36px] rounded border border-slate-300 bg-white px-2 text-sm"
                            >
                              <option value="bn">বাংলা (ক-ঘ)</option>
                              <option value="en">English (A-D)</option>
                            </select>
                            <button
                              type="button"
                              onClick={() => removeParsedGroup(gIdx)}
                              className="text-sm font-medium text-red-700"
                            >
                              গ্রুপ বাদ দিন
                            </button>
                          </div>
                        </div>

                        <div>
                          <label className="mb-1 block text-xs font-semibold text-slate-600">
                            নির্দেশনা (বোল্ড)
                          </label>
                          <input
                            type="text"
                            value={grp.instruction}
                            onChange={(e) =>
                              updateParsedGroup(gIdx, { instruction: e.target.value })
                            }
                            placeholder="ঐচ্ছিক নির্দেশনা"
                            className="min-h-[42px] w-full rounded border border-slate-300 px-3 py-1.5 text-sm font-bold"
                          />
                        </div>

                        <div>
                          <label className="mb-1 block text-xs font-semibold text-slate-600">
                            উদ্দীপক (স্বাভাবিক ফন্ট)
                          </label>
                          <textarea
                            rows={2}
                            value={grp.stem}
                            onChange={(e) =>
                              updateParsedGroup(gIdx, { stem: e.target.value })
                            }
                            placeholder="ঐচ্ছিক উদ্দীপক"
                            className="w-full rounded border border-slate-300 p-2.5 text-sm font-normal"
                          />
                        </div>

                        <div className="space-y-3">
                          {grp.questions.map((q, qIdx) => (
                            <div
                              key={q.tempId}
                              className={`space-y-2.5 rounded-lg border p-3 ${
                                q.type === 'mcq' &&
                                (q.correctIndex === null || q.uncertainAnswer)
                                  ? 'border-amber-400 bg-amber-50/40'
                                  : 'border-slate-200 bg-slate-50'
                              }`}
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex items-center gap-2">
                                  <span className="text-sm font-bold text-slate-800">
                                    #{toBengaliNumber(qIdx + 1)}
                                  </span>
                                  <select
                                    value={q.type}
                                    onChange={(e) => {
                                      const nextType = e.target.value as QuestionType;
                                      updateParsedQuestion(gIdx, qIdx, {
                                        type: nextType,
                                        subQuestions:
                                          nextType === 'creative' &&
                                          q.subQuestions.length === 0
                                            ? createEmptySubQuestions(grp.language)
                                            : q.subQuestions,
                                      });
                                    }}
                                    className="min-h-[36px] rounded border border-slate-300 bg-white px-2 text-sm"
                                  >
                                    <option value="mcq">বহুনির্বাচনি</option>
                                    <option value="short">সংক্ষিপ্ত</option>
                                    <option value="creative">সৃজনশীল</option>
                                  </select>
                                  {q.type !== 'creative' && (
                                    <input
                                      type="number"
                                      step="0.5"
                                      min={0.5}
                                      value={q.marks}
                                      onChange={(e) =>
                                        updateParsedQuestion(gIdx, qIdx, {
                                          marks: Number(e.target.value),
                                        })
                                      }
                                      className="min-h-[36px] w-16 rounded border border-slate-300 bg-white px-2 text-center text-sm"
                                    />
                                  )}
                                </div>
                                <button
                                  type="button"
                                  onClick={() => removeParsedQuestion(gIdx, qIdx)}
                                  className="text-xs font-medium text-red-700"
                                >
                                  বাদ দিন
                                </button>
                              </div>

                              {q.type === 'mcq' &&
                                (q.correctIndex === null || q.uncertainAnswer) && (
                                  <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-800">
                                    <AlertTriangle className="h-4 w-4 shrink-0" />
                                    <span>
                                      {q.uncertaintyReason ||
                                        'সঠিক উত্তর যাচাই করে নিচে নির্বাচন করুন'}
                                    </span>
                                  </div>
                                )}

                              <input
                                type="text"
                                value={q.questionText}
                                onChange={(e) =>
                                  updateParsedQuestion(gIdx, qIdx, {
                                    questionText: e.target.value,
                                  })
                                }
                                placeholder="প্রশ্নের লেখা..."
                                className="min-h-[42px] w-full rounded border border-slate-300 bg-white px-3 py-1.5 text-sm font-bold"
                              />

                              {q.type === 'mcq' && (
                                <div className="space-y-1.5">
                                  {q.options.map((opt, optIdx) => (
                                    <div key={optIdx} className="flex items-center gap-2">
                                      <button
                                        type="button"
                                        onClick={() =>
                                          updateParsedQuestion(gIdx, qIdx, {
                                            correctIndex: optIdx,
                                            uncertainAnswer: false,
                                            uncertaintyReason: '',
                                          })
                                        }
                                        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded border text-sm font-bold ${
                                          q.correctIndex === optIdx
                                            ? 'border-emerald-600 bg-emerald-600 text-white'
                                            : 'border-slate-300 bg-white text-slate-700'
                                        }`}
                                      >
                                        {labels[optIdx]}
                                      </button>
                                      <input
                                        type="text"
                                        value={opt}
                                        onChange={(e) => {
                                          const nextOps: [string, string, string, string] = [
                                            ...q.options,
                                          ];
                                          nextOps[optIdx] = e.target.value;
                                          updateParsedQuestion(gIdx, qIdx, {
                                            options: nextOps,
                                          });
                                        }}
                                        placeholder={`অপশন ${labels[optIdx]}`}
                                        className="min-h-[38px] flex-1 rounded border border-slate-300 bg-white px-2.5 text-sm font-normal"
                                      />
                                    </div>
                                  ))}
                                </div>
                              )}

                              {q.type === 'creative' && (
                                <div className="space-y-1.5">
                                  {q.subQuestions.map((sq, sqIdx) => (
                                    <div key={sqIdx} className="flex items-center gap-2">
                                      <span className="w-6 text-center text-sm font-bold">
                                        {labels[sqIdx] || sq.label})
                                      </span>
                                      <input
                                        type="text"
                                        value={sq.text}
                                        onChange={(e) => {
                                          const next = [...q.subQuestions];
                                          next[sqIdx] = {
                                            ...next[sqIdx],
                                            text: e.target.value,
                                          };
                                          updateParsedQuestion(gIdx, qIdx, {
                                            subQuestions: next,
                                          });
                                        }}
                                        className="min-h-[38px] flex-1 rounded border border-slate-300 bg-white px-2.5 text-sm font-bold"
                                      />
                                      <input
                                        type="number"
                                        step="0.5"
                                        min={0}
                                        value={sq.marks}
                                        onChange={(e) => {
                                          const next = [...q.subQuestions];
                                          next[sqIdx] = {
                                            ...next[sqIdx],
                                            marks: Number(e.target.value),
                                          };
                                          updateParsedQuestion(gIdx, qIdx, {
                                            subQuestions: next,
                                          });
                                        }}
                                        className="min-h-[38px] w-16 rounded border border-slate-300 bg-white px-2 text-center text-sm"
                                      />
                                    </div>
                                  ))}
                                </div>
                              )}

                              <input
                                type="text"
                                value={q.explanation}
                                onChange={(e) =>
                                  updateParsedQuestion(gIdx, qIdx, {
                                    explanation: e.target.value,
                                  })
                                }
                                placeholder="ব্যাখ্যা (ঐচ্ছিক)"
                                className="min-h-[38px] w-full rounded border border-slate-300 bg-white px-2.5 text-xs"
                              />
                            </div>
                          ))}
                        </div>
                      </div>
                    );
                  })}

                  <button
                    type="button"
                    disabled={savingParsed}
                    onClick={handleSaveParsedDrafts}
                    className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-lg bg-emerald-700 px-5 py-3 text-base font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
                  >
                    <Save className="h-5 w-5" />
                    {savingParsed ? 'সংরক্ষণ হচ্ছে...' : 'যাচাইকৃত প্রশ্নসমূহ সংরক্ষণ করুন'}
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
