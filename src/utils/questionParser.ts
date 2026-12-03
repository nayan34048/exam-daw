import type { CreativeSubQuestion, ExamLanguage, QuestionType } from '../types';

export interface ParsedQuestionDraft {
  tempId: string;
  sourceNumber: number | null;
  type: QuestionType;
  marks: number;
  questionText: string;
  options: [string, string, string, string];
  correctIndex: number | null;
  uncertainAnswer: boolean;
  uncertaintyReason: string;
  subQuestions: CreativeSubQuestion[];
  explanation: string;
}

export interface ParsedGroupDraft {
  tempId: string;
  language: ExamLanguage;
  instruction: string;
  stem: string;
  questions: ParsedQuestionDraft[];
}

const BN_TO_EN: Record<string, string> = {
  '০': '0',
  '১': '1',
  '২': '2',
  '৩': '3',
  '৪': '4',
  '৫': '5',
  '৬': '6',
  '৭': '7',
  '৮': '8',
  '৯': '9',
};

function normalizeDigits(str: string): string {
  return str.replace(/[০-৯]/g, (d) => BN_TO_EN[d] ?? d);
}

function makeTempId(prefix: string): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}`;
}

export function detectLanguage(text: string): ExamLanguage {
  const bnMatches = text.match(/[\u0980-\u09FF]/g)?.length ?? 0;
  const enMatches = text.match(/[a-zA-Z]/g)?.length ?? 0;
  return bnMatches >= enMatches ? 'bn' : 'en';
}

function mapOptionLetterToIndex(letterRaw: string): number | null {
  const letter = letterRaw.trim();
  const bnMap: Record<string, number> = { ক: 0, খ: 1, গ: 2, ঘ: 3 };
  if (letter in bnMap) return bnMap[letter];
  const lower = letter.toLowerCase();
  const enMap: Record<string, number> = { a: 0, b: 1, c: 2, d: 3 };
  if (lower in enMap) return enMap[lower];
  return null;
}

function extractTrailingMarks(text: string): { cleanText: string; marks: number | null } {
  const patterns = [
    /\s*[\[({]\s*(?:মান|নম্বর|marks?|mark)\s*[:：]?\s*([0-9০-৯]+(?:\.[0-9০-৯]+)?)\s*[\])}]\s*$/i,
    /\s*[\[({]\s*([0-9০-৯]+(?:\.[0-9০-৯]+)?)\s*(?:নম্বর|মান|marks?|pts?)?\s*[\])}]\s*$/i,
    /\s+([0-9০-৯]+(?:\.[0-9০-৯]+)?)\s*(?:নম্বর|marks?)\s*$/i,
  ];
  for (const re of patterns) {
    const m = text.match(re);
    if (m) {
      const parsed = Number(normalizeDigits(m[1]));
      if (Number.isFinite(parsed) && parsed > 0) {
        return {
          cleanText: text.slice(0, m.index).trim(),
          marks: parsed,
        };
      }
    }
  }
  return { cleanText: text.trim(), marks: null };
}

function parseAnswerKeySection(lines: string[]): {
  bodyLines: string[];
  answerKey: Record<number, number>;
} {
  const answerKey: Record<number, number> = {};
  const bodyLines: string[] = [];
  const pairRe =
    /(?:^|[\s,;])([0-9০-৯]+)\s*[.):\-–]\s*[\[(]?\s*([কখগঘABCDabcd])\s*[\])]?(?=$|[\s,;।])/g;

  let inKeyBlock = false;
  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (
      /^(?:answer\s*key|answers?|উত্তরমালা|সঠিক\s*উত্তর\s*সমূহ)\s*[:：\-]?\s*$/i.test(
        trimmed
      )
    ) {
      inKeyBlock = true;
      continue;
    }

    if (inKeyBlock) {
      if (!trimmed) {
        // Blank line might separate keys or end the key block; peek ahead
        continue;
      }
      if (
        /^[-=]{3,}$/.test(trimmed) ||
        /^(?:instruction|নির্দেশনা|stem|passage|stimulus|উদ্দীপক|অনুচ্ছেদ)\s*[:：]/i.test(
          trimmed
        ) ||
        isInstructionLine(trimmed)
      ) {
        inKeyBlock = false;
        bodyLines.push(lines[i]);
        continue;
      }

      let foundAny = false;
      pairRe.lastIndex = 0;
      let m: RegExpExecArray | null;
      while ((m = pairRe.exec(trimmed)) !== null) {
        const qNum = Number(normalizeDigits(m[1]));
        const optIdx = mapOptionLetterToIndex(m[2]);
        if (Number.isFinite(qNum) && optIdx !== null) {
          answerKey[qNum] = optIdx;
          foundAny = true;
        }
      }

      if (!foundAny) {
        inKeyBlock = false;
        bodyLines.push(lines[i]);
      }
      continue;
    }

    bodyLines.push(lines[i]);
  }

  return { bodyLines, answerKey };
}

function isInstructionLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed) return false;
  if (/^(?:instruction|নির্দেশনা)\s*[:：]/i.test(trimmed)) return true;
  if (
    /^(?:নিচের\s+উদ্দীপক|উদ্দীপকটি\s+পড়|অনুচ্ছেদটি\s+পড়|সঠিক\s+উত্তরটি|নিচের\s+প্রশ্নগুলোর|সংক্ষেপে\s+উত্তর|যেকোনো\s+[০-৯0-9]+|নিচের\s+অনুচ্ছেদ)/i.test(
      trimmed
    )
  ) {
    return true;
  }
  if (
    /^(?:read\s+the\s+(?:passage|stem|extract|text)|answer\s+the\s+following|choose\s+the\s+(?:best|correct)|multiple\s+choice\s+questions|short\s+questions|creative\s+questions)/i.test(
      trimmed
    )
  ) {
    return true;
  }
  return false;
}

function stripExplicitPrefix(line: string, prefixes: RegExp): string {
  return line.replace(prefixes, '').trim();
}

function matchQuestionStart(line: string): { num: number; rest: string } | null {
  const m = line
    .trim()
    .match(
      /^(?:(?:প্রশ্ন|Q(?:uestion)?)\s*[.:]?\s*)?[\[(]?([0-9০-৯]+)\s*(?:[.)।:]|\])\s*(.+)$/i
    );
  if (!m) return null;
  const num = Number(normalizeDigits(m[1]));
  if (!Number.isFinite(num)) return null;
  return { num, rest: m[2].trim() };
}

interface OptionHit {
  index: number;
  letter: string;
  text: string;
  markedCorrect: boolean;
}

function expandInlineOptions(line: string): string[] {
  const trimmed = line.trim();
  // Only attempt inline option splitting if the line starts with an option marker
  if (!/^[*✓✔]?\s*[\[(]?\s*[কখগঘABCDabcd]\s*[.):।\]\)]/.test(trimmed)) {
    return [trimmed];
  }
  const splitter =
    /\s+(?=[*✓✔]?\s*[\[(]?[কখগঘABCDabcd][.):।\]\)]\s+)/g;
  const parts = trimmed
    .split(splitter)
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length > 1) {
    const hits = parts.map((p) => matchOptionLine(p));
    if (hits.filter(Boolean).length >= 2) {
      return parts;
    }
  }
  return [trimmed];
}

function matchOptionLine(line: string): OptionHit | null {
  const trimmed = line.trim();
  const m = trimmed.match(
    /^([*✓✔]?)\s*[\[(]?\s*([কখগঘABCDabcd])\s*[.):।\]\)]\s*([\s\S]+)$/
  );
  if (!m) return null;
  const idx = mapOptionLetterToIndex(m[2]);
  if (idx === null) return null;

  let text = m[3].trim();
  let markedCorrect = Boolean(m[1]);

  if (/(?:[*✓✔]|\[(?:correct|ans)\])\s*$/i.test(text)) {
    markedCorrect = true;
    text = text.replace(/(?:[*✓✔]|\[(?:correct|ans)\])\s*$/i, '').trim();
  }

  return {
    index: idx,
    letter: m[2],
    text,
    markedCorrect,
  };
}

function matchAnswerLine(line: string): number | 'ambiguous' | null {
  const m = line
    .trim()
    .match(
      /^(?:ans(?:wer)?|correct(?:\s+answer)?|উত্তর|সঠিক\s+উত্তর)\s*[:：\-]\s*(.+)$/i
    );
  if (!m) return null;
  const raw = m[1].trim();
  const single = raw.match(/^[\[(]?\s*([কখগঘABCDabcd])\s*[\])]?[.)।]?$/);
  if (single) {
    const idx = mapOptionLetterToIndex(single[1]);
    return idx !== null ? idx : 'ambiguous';
  }
  const leadingLetter = raw.match(/^[\[(]?\s*([কখগঘABCDabcd])\s*[.):\]]\s*/);
  if (leadingLetter) {
    const idx = mapOptionLetterToIndex(leadingLetter[1]);
    return idx !== null ? idx : 'ambiguous';
  }
  return 'ambiguous';
}

function matchExplanationLine(line: string): string | null {
  const m = line
    .trim()
    .match(/^(?:explanation|exp|note|ব্যাখ্যা|সমাধান)\s*[:：\-]\s*(.+)$/i);
  return m ? m[1].trim() : null;
}

function looksLikeCreativeSubQuestions(
  options: { index: number; text: string; marks: number | null }[],
  questionHeader: string,
  explicitAnswer: number | 'ambiguous' | null
): boolean {
  if (explicitAnswer !== null) return false;
  if (options.some((o) => o.marks !== null)) return true;
  if (/^(?:creative|cq|সৃজনশীল)/i.test(questionHeader.trim())) return true;
  const creativeCueCount = options.filter((o) =>
    /(?:\?|কী|কাকে|কেন|কীভাবে|ব্যাখ্যা\s*কর|বিশ্লেষণ\s*কর|নির্ণয়\s*কর|উদ্দীপক|what|why|how|explain|describe|calculate|analyze|evaluate)/i.test(
      o.text
    )
  ).length;
  if (creativeCueCount >= 2) return true;
  if (!questionHeader && options.length >= 2) return true;
  return false;
}

export function parseQuestionPaperText(rawText: string): ParsedGroupDraft[] {
  const normalized = rawText.replace(/\r\n/g, '\n').trim();
  if (!normalized) return [];

  const allLines = normalized.split('\n');
  const { bodyLines, answerKey } = parseAnswerKeySection(allLines);

  const groups: ParsedGroupDraft[] = [];

  let currentGroup: ParsedGroupDraft = {
    tempId: makeTempId('grp'),
    language: detectLanguage(normalized),
    instruction: '',
    stem: '',
    questions: [],
  };

  let pendingStemLines: string[] = [];
  let inStemBlock = false;

  interface WorkingQuestion {
    sourceNumber: number | null;
    rawHeader: string;
    explicitType: QuestionType | null;
    marks: number | null;
    subLines: string[];
    options: { index: number; letter: string; text: string; marks: number | null; markedCorrect: boolean }[];
    explicitAnswer: number | 'ambiguous' | null;
    explanationLines: string[];
  }

  let workingQ: WorkingQuestion | null = null;

  function finalizeWorkingQuestion() {
    if (!workingQ) return;
    const wq = workingQ;
    workingQ = null;

    const headerPlusBody = [wq.rawHeader, ...wq.subLines]
      .join(' ')
      .trim();

    const { cleanText: cleanQText, marks: extractedQMarks } =
      extractTrailingMarks(headerPlusBody);
    const qMarks = wq.marks ?? extractedQMarks;

    const cleanOps = wq.options.map((o) => {
      const { cleanText, marks } = extractTrailingMarks(o.text);
      return { ...o, text: cleanText, marks: o.marks ?? marks };
    });

    const isCreative =
      wq.explicitType === 'creative' ||
      (cleanOps.length >= 2 &&
        looksLikeCreativeSubQuestions(
          cleanOps,
          cleanQText,
          wq.explicitAnswer
        ));

    const explanation = wq.explanationLines.join('\n').trim();

    if (isCreative) {
      const subQuestions: CreativeSubQuestion[] = cleanOps.map((o, idx) => ({
        label:
          o.letter ||
          (currentGroup.language === 'en'
            ? ['A', 'B', 'C', 'D'][idx]
            : ['ক', 'খ', 'গ', 'ঘ'][idx]) ||
          String(idx + 1),
        text: o.text,
        marks: o.marks ?? [1, 2, 3, 4][idx] ?? 2,
      }));
      const totalCreativeMarks = subQuestions.reduce((sum, sq) => sum + sq.marks, 0);

      let usedAsGroupStem = false;
      if (cleanQText && !currentGroup.stem && cleanQText.length > 60) {
        currentGroup.stem = cleanQText;
        usedAsGroupStem = true;
      }

      currentGroup.questions.push({
        tempId: makeTempId('q'),
        sourceNumber: wq.sourceNumber,
        type: 'creative',
        marks: qMarks ?? totalCreativeMarks,
        questionText: usedAsGroupStem ? '' : cleanQText,
        options: ['', '', '', ''],
        correctIndex: null,
        uncertainAnswer: false,
        uncertaintyReason: '',
        subQuestions,
        explanation,
      });
    } else if (cleanOps.length >= 2 || wq.explicitType === 'mcq') {
      const finalOptions: [string, string, string, string] = ['', '', '', ''];
      const markedIndices: number[] = [];
      for (const op of cleanOps) {
        if (op.index >= 0 && op.index <= 3) {
          finalOptions[op.index] = op.text;
          if (op.markedCorrect) markedIndices.push(op.index);
        }
      }

      let correctIndex: number | null = null;
      let uncertainAnswer = false;
      let uncertaintyReason = '';

      if (wq.explicitAnswer === 'ambiguous') {
        uncertainAnswer = true;
        uncertaintyReason = 'উত্তরটি স্পষ্ট নয় — যাচাই করে নির্বাচন করুন';
      } else if (typeof wq.explicitAnswer === 'number') {
        correctIndex = wq.explicitAnswer;
      } else if (markedIndices.length === 1) {
        correctIndex = markedIndices[0];
      } else if (markedIndices.length > 1) {
        uncertainAnswer = true;
        uncertaintyReason = 'একাধিক উত্তর চিহ্নিত হয়েছে — সঠিকটি নির্বাচন করুন';
      } else if (
        wq.sourceNumber !== null &&
        typeof answerKey[wq.sourceNumber] === 'number'
      ) {
        correctIndex = answerKey[wq.sourceNumber];
      } else {
        uncertainAnswer = true;
        uncertaintyReason = 'সঠিক উত্তর দেওয়া হয়নি — অনুগ্রহ করে নির্বাচন করুন';
      }

      if (finalOptions.some((o) => !o.trim())) {
        uncertainAnswer = true;
        uncertaintyReason = uncertaintyReason
          ? `${uncertaintyReason} (৪টি অপশন সম্পূর্ণ নয়)`
          : '৪টি অপশন সম্পূর্ণ পাওয়া যায়নি — যাচাই করুন';
      }

      currentGroup.questions.push({
        tempId: makeTempId('q'),
        sourceNumber: wq.sourceNumber,
        type: 'mcq',
        marks: qMarks ?? 1,
        questionText: cleanQText,
        options: finalOptions,
        correctIndex,
        uncertainAnswer,
        uncertaintyReason,
        subQuestions: [],
        explanation,
      });
    } else {
      currentGroup.questions.push({
        tempId: makeTempId('q'),
        sourceNumber: wq.sourceNumber,
        type: 'short',
        marks: qMarks ?? 2,
        questionText: cleanQText,
        options: ['', '', '', ''],
        correctIndex: null,
        uncertainAnswer: false,
        uncertaintyReason: '',
        subQuestions: [],
        explanation,
      });
    }
  }

  function flushPendingStem() {
    if (pendingStemLines.length > 0) {
      const joined = pendingStemLines.join('\n').trim();
      if (joined) {
        currentGroup.stem = currentGroup.stem
          ? `${currentGroup.stem}\n${joined}`
          : joined;
      }
      pendingStemLines = [];
    }
    inStemBlock = false;
  }

  function pushCurrentGroupIfNonEmpty() {
    finalizeWorkingQuestion();
    flushPendingStem();
    if (
      currentGroup.instruction.trim() ||
      currentGroup.stem.trim() ||
      currentGroup.questions.length > 0
    ) {
      const combinedText = [
        currentGroup.instruction,
        currentGroup.stem,
        ...currentGroup.questions.map(
          (q) =>
            `${q.questionText} ${q.options.join(' ')} ${q.subQuestions.map((s) => s.text).join(' ')}`
        ),
      ].join(' ');
      currentGroup.language = detectLanguage(combinedText);
      groups.push(currentGroup);
    }
    currentGroup = {
      tempId: makeTempId('grp'),
      language: 'bn',
      instruction: '',
      stem: '',
      questions: [],
    };
  }

  for (const rawLine of bodyLines) {
    const line = rawLine.trim();

    if (/^[-=]{3,}$/.test(line)) {
      pushCurrentGroupIfNonEmpty();
      continue;
    }

    if (!line) {
      if (inStemBlock && pendingStemLines.length > 0) {
        flushPendingStem();
      }
      continue;
    }

    // Explicit Stem header
    if (/^(?:stem|passage|stimulus|উদ্দীপক|অনুচ্ছেদ)\s*[:：]/i.test(line)) {
      finalizeWorkingQuestion();
      if (currentGroup.questions.length > 0 || currentGroup.stem) {
        pushCurrentGroupIfNonEmpty();
      }
      const stemContent = stripExplicitPrefix(
        line,
        /^(?:stem|passage|stimulus|উদ্দীপক|অনুচ্ছেদ)\s*[:：]/i
      );
      if (stemContent) pendingStemLines.push(stemContent);
      inStemBlock = true;
      continue;
    }

    // Instruction line
    if (isInstructionLine(line)) {
      finalizeWorkingQuestion();
      if (currentGroup.questions.length > 0 || currentGroup.stem || currentGroup.instruction) {
        pushCurrentGroupIfNonEmpty();
      }
      currentGroup.instruction = stripExplicitPrefix(
        line,
        /^(?:instruction|নির্দেশনা)\s*[:：]/i
      );
      inStemBlock = true;
      continue;
    }

    // Check inline Answer or Explanation inside working question
    if (workingQ) {
      const ansHit = matchAnswerLine(line);
      if (ansHit !== null) {
        workingQ.explicitAnswer = ansHit;
        continue;
      }

      const expHit = matchExplanationLine(line);
      if (expHit !== null) {
        workingQ.explanationLines.push(expHit);
        continue;
      }
    }

    // Numbered question start
    const qStart = matchQuestionStart(line);
    if (qStart) {
      finalizeWorkingQuestion();
      flushPendingStem();

      let header = qStart.rest;
      let explicitType: QuestionType | null = null;
      if (/^(?:creative|cq|সৃজনশীল)\s*[:：]/i.test(header)) {
        explicitType = 'creative';
        header = stripExplicitPrefix(header, /^(?:creative|cq|সৃজনশীল)\s*[:：]/i);
      } else if (/^(?:short|সংক্ষিপ্ত)\s*[:：]/i.test(header)) {
        explicitType = 'short';
        header = stripExplicitPrefix(header, /^(?:short|সংক্ষিপ্ত)\s*[:：]/i);
      } else if (/^(?:mcq|বহুনির্বাচনি)\s*[:：]/i.test(header)) {
        explicitType = 'mcq';
        header = stripExplicitPrefix(header, /^(?:mcq|বহুনির্বাচনি)\s*[:：]/i);
      }

      // Check if inline options exist on the same line after question text
      const inlineSplit = header.split(
        /(?=\s+[\[(]?[কখগঘABCDabcd]\s*[.):।\]](?:\s+|$))/
      );
      const cleanHeader = inlineSplit[0].trim();

      workingQ = {
        sourceNumber: qStart.num,
        rawHeader: cleanHeader,
        explicitType,
        marks: null,
        subLines: [],
        options: [],
        explicitAnswer: null,
        explanationLines: [],
      };

      if (inlineSplit.length > 1) {
        for (const chunk of inlineSplit.slice(1)) {
          const hit = matchOptionLine(chunk);
          if (hit) {
            workingQ.options.push({ ...hit, marks: null });
          }
        }
      }
      continue;
    }

    // Check option lines (single or multiple inline options on one line)
    const expanded = expandInlineOptions(line);
    const firstOpt = matchOptionLine(expanded[0]);
    if (firstOpt) {
      if (!workingQ) {
        // Creative sub-questions directly under a stem without an outer numbered question line
        flushPendingStem();
        workingQ = {
          sourceNumber: null,
          rawHeader: '',
          explicitType: 'creative',
          marks: null,
          subLines: [],
          options: [],
          explicitAnswer: null,
          explanationLines: [],
        };
      }

      for (const chunk of expanded) {
        const hit = matchOptionLine(chunk);
        if (hit) {
          workingQ.options.push({ ...hit, marks: null });
        }
      }
      continue;
    }

    // Otherwise continuation line
    if (workingQ) {
      if (workingQ.explanationLines.length > 0) {
        workingQ.explanationLines.push(line);
      } else if (workingQ.options.length > 0) {
        const lastOp = workingQ.options[workingQ.options.length - 1];
        lastOp.text = `${lastOp.text} ${line}`.trim();
      } else {
        workingQ.subLines.push(line);
      }
    } else {
      pendingStemLines.push(line);
      inStemBlock = true;
    }
  }

  pushCurrentGroupIfNonEmpty();
  return groups;
}
