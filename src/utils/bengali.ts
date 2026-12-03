import type { ExamLanguage } from '../types';

const BN_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];

export function toBengaliNumber(value: number | string): string {
  return String(value).replace(/\d/g, (d) => BN_DIGITS[Number(d)] ?? d);
}

export function formatNum(value: number | string, lang: ExamLanguage = 'bn'): string {
  return lang === 'bn' ? toBengaliNumber(value) : String(value);
}

export function getOptionLabels(lang: ExamLanguage): [string, string, string, string] {
  return lang === 'en' ? ['A', 'B', 'C', 'D'] : ['ক', 'খ', 'গ', 'ঘ'];
}

export function formatCountdown(totalSeconds: number, lang: ExamLanguage = 'bn'): string {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(clamped / 3600);
  const minutes = Math.floor((clamped % 3600) / 60);
  const seconds = clamped % 60;

  const pad = (n: number) => String(n).padStart(2, '0');
  const raw =
    hours > 0
      ? `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`
      : `${pad(minutes)}:${pad(seconds)}`;
  return lang === 'bn' ? toBengaliNumber(raw) : raw;
}

export function formatDateTime(ts: { toDate?: () => Date } | null | undefined): string {
  if (!ts || typeof ts.toDate !== 'function') return '—';
  const date = ts.toDate();
  return date.toLocaleString('bn-BD', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function getLangText(lang: ExamLanguage) {
  if (lang === 'en') {
    return {
      question: 'Question',
      marks: 'Marks',
      mcq: 'MCQ',
      short: 'Short',
      creative: 'Creative',
      lockAnswer: 'Lock Answer',
      answerLocked: 'Answer Locked',
      correctAnswer: 'Correct Answer',
      correct: 'Correct',
      wrong: 'Wrong',
      notAnswered: 'Not Answered',
      explanation: 'Explanation',
      shortNote: 'Short question — write your answer on paper',
      creativeNote: 'Creative question — write your answer on paper',
      teacherMarks: 'Teacher Marks',
      feedback: 'Feedback',
      selectHint: 'Select an option, then click "Lock Answer" to finalize.',
    };
  }
  return {
    question: 'প্রশ্ন',
    marks: 'মান',
    mcq: 'বহুনির্বাচনি',
    short: 'সংক্ষিপ্ত',
    creative: 'সৃজনশীল',
    lockAnswer: 'উত্তর লক করুন',
    answerLocked: 'উত্তর লক করা হয়েছে',
    correctAnswer: 'সঠিক উত্তর',
    correct: 'সঠিক উত্তর',
    wrong: 'ভুল উত্তর',
    notAnswered: 'উত্তর দেওয়া হয়নি',
    explanation: 'ব্যাখ্যা',
    shortNote: 'সংক্ষিপ্ত প্রশ্ন — উত্তর খাতায় লিখো',
    creativeNote: 'সৃজনশীল প্রশ্ন — উত্তর খাতায় লিখো',
    teacherMarks: 'শিক্ষকের দেওয়া নম্বর',
    feedback: 'মন্তব্য',
    selectHint: 'একটি অপশন নির্বাচন করে "উত্তর লক করুন" বাটনে চাপ দিন।',
  };
}
