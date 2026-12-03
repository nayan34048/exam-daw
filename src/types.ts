import type { Timestamp } from 'firebase/firestore';

export type ExamLanguage = 'bn' | 'en';
export type QuestionType = 'mcq' | 'short' | 'creative';
export type SubmissionStatus = 'in_progress' | 'submitted' | 'graded';

export interface CreativeSubQuestion {
  label: string;
  text: string;
  marks: number;
}

export interface Exam {
  id: string;
  title: string;
  durationMinutes: number;
  language: ExamLanguage;
  published: boolean;
  totalMarks: number;
  questionCount: number;
  teacherUid: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface Question {
  id: string;
  examId: string;
  order: number;
  type: QuestionType;
  marks: number;
  stem: string;
  questionText: string;
  options: string[];
  correctIndex: number;
  subQuestions: CreativeSubQuestion[];
  explanation: string;
  imageBase64: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface Submission {
  id: string;
  examId: string;
  examTitle: string;
  studentUid: string;
  studentName: string;
  status: SubmissionStatus;
  startedAt: Timestamp | null;
  submittedAt: Timestamp | null;
  mcqAnswers: Record<string, number>;
  mcqScore: number;
  mcqTotal: number;
  manualScores: Record<string, number>;
  questionFeedback: Record<string, string>;
  manualTotal: number;
  totalScore: number;
  teacherComment: string;
  autoSubmitted: boolean;
}
