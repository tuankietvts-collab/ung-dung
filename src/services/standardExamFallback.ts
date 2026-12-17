import { Exam, MultipleChoiceQuestion, TrueFalseQuestion, EssayQuestion, ExamMatrixData } from '../types/exam';
import { analyzeTopicScope, MathModuleKey, TopicScopeAnalysis } from './topicScope';

export interface StandardExamBuildOptions {
  grade: '10' | '11' | '12' | string;
  subject?: string;
  topic?: string;
  textbook?: string;
  part3Type?: 'short_answer' | 'essay';
  partsStructure?: '1_part' | '2_parts' | '3_parts' | '4_parts' | 'auto';
  matrix?: ExamMatrixData;
  matrixFileName?: string;
  promptCustom?: string;
  extractedText?: string;
}

function isOxyzFocusedContext(options: StandardExamBuildOptions): boolean {
  const scope = analyzeTopicScope({
    grade: String(options.grade || '12'),
    topic: options.topic,
    promptCustom: options.promptCustom,
    fileName: options.matrixFileName,
    extractedText: options.extractedText,
    detailedTopics: options.matrix?.detailedTopics,
    rawMatrixText: options.matrix?.rawMatrixText,
  });
  return scope.allowedModules.length === 1 && scope.allowedModules[0] === 'geometry_oxyz';
}

function serializeQuestionForScope(q: any): string {
  if (!q) return '';
  if (typeof q.prompt === 'string') {
    const itemsText = Array.isArray(q.items) ? q.items.map((it: any) => it.statement || '').join(' ') : '';
    return `${q.prompt} ${itemsText} ${q.explanation || ''}`;
  }
  const optsText = Array.isArray(q.options) ? q.options.join(' ') : '';
  return `${q.question || ''} ${optsText} ${q.explanation || ''}`;
}

function isModuleFocused(scope: TopicScopeAnalysis, target: MathModuleKey): boolean {
  return scope.allowedModules.length === 1 && scope.allowedModules[0] === target;
}

/**
 * Builds a 100% compliant GDPT 2018 Vietnamese High School Math Exam (Toán 10, 11, 12).
 * Formatted flexibly according to 1, 2, 3, or 4 parts as requested by teacher or matrix.
 * Respects single-topic outlines strictly (e.g. Hàm số only, Oxyz only, Nguyên hàm/Tích phân only).
 */
export function buildStandardGdptExam(options: StandardExamBuildOptions): Exam {
  const scope = analyzeTopicScope({
    grade: String(options.grade || '12'),
    topic: options.topic || options.matrix?.topic,
    promptCustom: options.promptCustom,
    fileName: options.matrixFileName,
    extractedText: options.extractedText,
    detailedTopics: options.matrix?.detailedTopics,
    rawMatrixText: options.matrix?.rawMatrixText,
  });

  const isOxyz = isOxyzFocusedContext(options);
  const gradeStr = String(options.grade || (isOxyz || scope.allowedModules.includes('functions') ? '12' : '11')).trim();
  const effectiveGrade: '10' | '11' | '12' =
    isOxyz && gradeStr !== '10' && gradeStr !== '11'
      ? '12'
      : gradeStr === '10'
      ? '10'
      : gradeStr === '12'
      ? '12'
      : '11';
  const part3Type = options.part3Type || options.matrix?.part3Type || 'short_answer';
  const partsStructure = options.partsStructure || (options.matrix?.partsStructure as any) || '3_parts';
  const textbook = options.textbook || 'Kết Nối Tri Thức Với Cuộc Sống';
  const fileName = options.matrixFileName || '';
  const isMidterm1 = /gk1|giua\s*ky\s*1|ktkg1/i.test(fileName) || /giữa\s*kỳ\s*1/i.test(options.topic || '');
  const isFinal1 = /ck1|cuoi\s*ky\s*1/i.test(fileName);
  const isMidterm2 = /gk2|giua\s*ky\s*2/i.test(fileName);

  const randomSuffix = Math.floor(100 + Math.random() * 900);
  const userTopic = options.topic || (scope.isSingleOrRestrictedScope ? scope.allowedTopicLabel : '');

  const effectiveSubject = (options.subject || 'Toán học').trim() || 'Toán học';
  const isMathSubject = /^to[aá]n(\s*h[oọ]c)?$/i.test(effectiveSubject);
  if (!isMathSubject) {
    const nonMathBase = buildNonMathSubjectExam(
      effectiveSubject,
      gradeStr || '12',
      part3Type,
      textbook,
      randomSuffix,
      userTopic
    );
    return {
      ...applyPartsStructure(nonMathBase, partsStructure, options.matrix, part3Type, scope),
      subject: effectiveSubject,
    };
  }

  let baseExam: Exam;
  if (effectiveGrade === '11') {
    baseExam = buildGrade11Exam(isMidterm1, isFinal1, isMidterm2, part3Type, textbook, randomSuffix, fileName, userTopic);
  } else if (effectiveGrade === '10') {
    baseExam = buildGrade10Exam(part3Type, textbook, randomSuffix, fileName, userTopic);
  } else if (isModuleFocused(scope, 'functions')) {
    baseExam = buildGrade12FunctionsExam(part3Type, textbook, randomSuffix, fileName, userTopic);
  } else if (isModuleFocused(scope, 'geometry_oxyz') || isOxyz) {
    baseExam = buildGrade12OxyzExam(part3Type, textbook, randomSuffix, fileName, userTopic);
  } else if (isModuleFocused(scope, 'integrals')) {
    baseExam = buildGrade12IntegralsExam(part3Type, textbook, randomSuffix, fileName, userTopic);
  } else if (isModuleFocused(scope, 'statistics')) {
    baseExam = buildGrade12StatisticsExam(part3Type, textbook, randomSuffix, fileName, userTopic);
  } else if (isModuleFocused(scope, 'probability')) {
    baseExam = buildGrade12ProbabilityExam(part3Type, textbook, randomSuffix, fileName, userTopic);
  } else if (scope.isSingleOrRestrictedScope && scope.allowedModules.length > 0) {
    baseExam = buildGrade12MultiModuleExam(scope.allowedModules, part3Type, textbook, randomSuffix, fileName, userTopic);
  } else {
    baseExam = buildGrade12Exam(part3Type, textbook, randomSuffix, fileName, userTopic);
  }

  // Filter any leftover off-topic items for Grade 10/11 restricted topics
  if ((effectiveGrade === '10' || effectiveGrade === '11') && scope.isSingleOrRestrictedScope) {
    const filteredMc = (baseExam.multipleChoice || []).filter((q) => scope.isQuestionAllowed(serializeQuestionForScope(q), q.visualType));
    const filteredTf = (baseExam.trueFalseQuestions || []).filter((q) => scope.isQuestionAllowed(serializeQuestionForScope(q), q.visualType));
    const filteredEs = (baseExam.essays || []).filter((q) => scope.isQuestionAllowed(serializeQuestionForScope(q), q.visualType));
    if (filteredMc.length > 0) baseExam.multipleChoice = filteredMc;
    if (filteredTf.length > 0) baseExam.trueFalseQuestions = filteredTf;
    if (filteredEs.length > 0) baseExam.essays = filteredEs;

    // Supplement from topic-specific bank if grade 10/11 restricted outline focuses on Statistics/Probability
    if (scope.allowedModules.includes('statistics') && baseExam.multipleChoice.length < 6) {
      const statsPool = buildGrade12StatisticsExam(part3Type, textbook, randomSuffix, fileName, userTopic);
      baseExam.multipleChoice = [...baseExam.multipleChoice, ...statsPool.multipleChoice].slice(0, 12);
      if (baseExam.trueFalseQuestions.length < 2) {
        baseExam.trueFalseQuestions = [...baseExam.trueFalseQuestions, ...statsPool.trueFalseQuestions].slice(0, 4);
      }
      if (baseExam.essays.length < 2) {
        baseExam.essays = [...baseExam.essays, ...statsPool.essays].slice(0, 6);
      }
    }
  }

  const built = applyPartsStructure(baseExam, partsStructure, options.matrix, part3Type, scope);
  return {
    ...built,
    subject: 'Toán học',
  };
}

function buildGrade11Exam(
  isMidterm1: boolean,
  _isFinal1: boolean,
  _isMidterm2: boolean,
  part3Type: 'short_answer' | 'essay',
  textbook: string,
  suffix: number,
  fileName: string,
  topic: string = ''
): Exam {
  const examCode = `TOAN11-${suffix}`;
  const examTitle = topic
    ? `ĐỀ KIỂM TRA MÔN TOÁN LỚP 11 - ${topic.toUpperCase()}`
    : isMidterm1
    ? `ĐỀ KIỂM TRA GIỮA KỲ 1 MÔN TOÁN LỚP 11 - (THEO MA TRẬN ${fileName || 'GDPT 2018'})`
    : `ĐỀ KIỂM TRA THƯỜNG XUYÊN MÔN TOÁN LỚP 11 - CHƯƠNG TRÌNH GDPT 2018`;

  const multipleChoice: MultipleChoiceQuestion[] = [
    {
      id: 'mc_1',
      question: 'Tập xác định của hàm số lượng giác $y = \\tan\\left(x - \\frac{\\pi}{4}\\right)$ là:',
      options: [
        'A. $\\mathcal{D} = \\mathbb{R} \\setminus \\left\\{ \\frac{3\\pi}{4} + k\\pi, k \\in \\mathbb{Z} \\right\\}$',
        'B. $\\mathcal{D} = \\mathbb{R} \\setminus \\left\\{ \\frac{\\pi}{4} + k\\pi, k \\in \\mathbb{Z} \\right\\}$',
        'C. $\\mathcal{D} = \\mathbb{R} \\setminus \\left\\{ \\frac{\\pi}{2} + k\\pi, k \\in \\mathbb{Z} \\right\\}$',
        'D. $\\mathcal{D} = \\mathbb{R} \\setminus \\left\\{ k\\pi, k \\in \\mathbb{Z} \\right\\}$',
      ],
      correctAnswer: 'A',
      points: 0.25,
      explanation: 'Điều kiện xác định: $x - \\frac{\\pi}{4} \\ne \\frac{\\pi}{2} + k\\pi \\iff x \\ne \\frac{3\\pi}{4} + k\\pi$ ($k \\in \\mathbb{Z}$).',
    },
    {
      id: 'mc_2',
      question: 'Giá trị lớn nhất của hàm số $y = 3\\cos(2x) - 1$ trên $\\mathbb{R}$ bằng:',
      options: ['A. $2$', 'B. $3$', 'C. $4$', 'D. $-4$'],
      correctAnswer: 'A',
      points: 0.25,
      explanation: 'Vì $-1 \\le \\cos(2x) \\le 1$ nên $-3 \\le 3\\cos(2x) \\le 3 \\implies -4 \\le y \\le 2$. Do đó $\\max y = 2$ khi $\\cos(2x) = 1$.',
    },
    {
      id: 'mc_3',
      question: 'Tất cả các nghiệm của phương trình lượng giác cơ bản $2\\sin x - \\sqrt{3} = 0$ là:',
      options: [
        'A. $x = \\frac{\\pi}{3} + k2\\pi$ và $x = \\frac{2\\pi}{3} + k2\\pi$ ($k \\in \\mathbb{Z}$)',
        'B. $x = \\frac{\\pi}{6} + k2\\pi$ và $x = \\frac{5\\pi}{6} + k2\\pi$ ($k \\in \\mathbb{Z}$)',
        'C. $x = \\pm\\frac{\\pi}{3} + k2\\pi$ ($k \\in \\mathbb{Z}$)',
        'D. $x = \\frac{\\pi}{3} + k\\pi$ ($k \\in \\mathbb{Z}$)',
      ],
      correctAnswer: 'A',
      points: 0.25,
      explanation: '$2\\sin x - \\sqrt{3} = 0 \\iff \\sin x = \\frac{\\sqrt{3}}{2} = \\sin\\frac{\\pi}{3} \\iff x = \\frac{\\pi}{3} + k2\\pi$ hoặc $x = \\pi - \\frac{\\pi}{3} + k2\\pi = \\frac{2\\pi}{3} + k2\\pi$.',
    },
    {
      id: 'mc_4',
      question: 'Cho dãy số $(u_n)$ có số hạng tổng quát $u_n = \\frac{2n - 1}{n + 2}$. Số hạng thứ $4$ của dãy số là:',
      options: ['A. $u_4 = \\frac{7}{6}$', 'B. $u_4 = \\frac{7}{5}$', 'C. $u_4 = 1$', 'D. $u_4 = \\frac{8}{6}$'],
      correctAnswer: 'A',
      points: 0.25,
      explanation: 'Thay $n = 4$ vào công thức ta được $u_4 = \\frac{2(4) - 1}{4 + 2} = \\frac{7}{6}$.',
    },
    {
      id: 'mc_5',
      question: 'Cho cấp số cộng $(u_n)$ có số hạng đầu $u_1 = 4$ và công sai $d = -3$. Số hạng thứ 10 của cấp số cộng bằng:',
      options: ['A. $-23$', 'B. $-26$', 'C. $31$', 'D. $-20$'],
      correctAnswer: 'A',
      points: 0.25,
      explanation: 'Áp dụng công thức số hạng tổng quát của cấp số cộng: $u_{10} = u_1 + 9d = 4 + 9(-3) = 4 - 27 = -23$.',
    },
    {
      id: 'mc_6',
      question: 'Cho cấp số nhân $(v_n)$ có $v_1 = 2$ và công bội $q = 3$. Tổng của $5$ số hạng đầu tiên $S_5$ bằng:',
      options: ['A. $242$', 'B. $162$', 'C. $486$', 'D. $80$'],
      correctAnswer: 'A',
      points: 0.25,
      explanation: 'Áp dụng công thức $S_n = \\frac{v_1(1 - q^n)}{1 - q} = \\frac{2(1 - 3^5)}{1 - 3} = \\frac{2(1 - 243)}{-2} = 242$.',
    },
    {
      id: 'mc_7',
      question: 'Giá trị của giới hạn dãy số $\\lim_{n \\to +\\infty} \\frac{3n^2 - 5n + 1}{2n^2 + 7}$ bằng:',
      options: ['A. $\\frac{3}{2}$', 'B. $+\\infty$', 'C. $0$', 'D. $-\\frac{5}{7}$'],
      correctAnswer: 'A',
      points: 0.25,
      explanation: 'Chia cả tử và mẫu cho $n^2$: $\\lim \\frac{3 - 5/n + 1/n^2}{2 + 7/n^2} = \\frac{3}{2}$.',
    },
    {
      id: 'mc_8',
      question: 'Tính giới hạn hàm số $\\lim_{x \\to 2} \\frac{x^2 - 4}{x - 2}$:',
      options: ['A. $4$', 'B. $2$', 'C. $0$', 'D. Không tồn tại'],
      correctAnswer: 'A',
      points: 0.25,
      explanation: 'Phân tích nhân tử $x^2 - 4 = (x - 2)(x + 2)$. Ta có $\\lim_{x \\to 2} (x + 2) = 2 + 2 = 4$.',
    },
    {
      id: 'mc_9',
      question: 'Trong không gian, qua ba điểm không thẳng hàng xác định được bao nhiêu mặt phẳng duy nhất?',
      options: ['A. $1$', 'B. $2$', 'C. $3$', 'D. Vô số'],
      correctAnswer: 'A',
      points: 0.25,
      explanation: 'Theo tính chất cơ bản của hình học không gian SGK Toán 11: Qua 3 điểm phân biệt không thẳng hàng, có một và chỉ một mặt phẳng.',
    },
    {
      id: 'mc_10',
      question: 'Cho hình chóp $S.ABCD$ có đáy $ABCD$ là hình bình hành. Giao tuyến của hai mặt phẳng $(SAB)$ và $(SCD)$ là:',
      options: [
        'A. Đường thẳng đi qua $S$ và song song với $AB$ và $CD$',
        'B. Đường thẳng $SO$ với $O$ là giao điểm của $AC$ và $BD$',
        'C. Đường thẳng $SA$',
        'D. Đường thẳng đi qua $S$ và cắt $AD$',
      ],
      correctAnswer: 'A',
      points: 0.25,
      explanation: 'Hai mặt phẳng $(SAB)$ và $(SCD)$ có điểm chung $S$ và lần lượt chứa hai đường thẳng song song $AB \\parallel CD$. Do đó giao tuyến của chúng là đường thẳng qua $S$ và song song với $AB, CD$.',
    },
    {
      id: 'mc_11',
      question: 'Cho mẫu số liệu ghép nhóm về điểm kiểm tra của 40 học sinh có khoảng biến thiên $R = 6$. Biết giá trị nhỏ nhất trong mẫu là $4.0$. Giá trị lớn nhất trong mẫu là:',
      options: ['A. $10.0$', 'B. $9.5$', 'C. $8.0$', 'D. $6.0$'],
      correctAnswer: 'A',
      points: 0.25,
      explanation: 'Khoảng biến thiên $R = x_{\\max} - x_{\\min} \\implies x_{\\max} = R + x_{\\min} = 6 + 4.0 = 10.0$.',
    },
    {
      id: 'mc_12',
      question: 'Nghiệm dương nhỏ nhất của phương trình lượng giác $\\cos\\left(2x - \\frac{\\pi}{3}\\right) = 0$ là:',
      options: ['A. $x = \\frac{5\\pi}{12}$', 'B. $x = \\frac{\\pi}{12}$', 'C. $x = \\frac{\\pi}{6}$', 'D. $x = \\frac{7\\pi}{12}$'],
      correctAnswer: 'A',
      points: 0.25,
      explanation: '$2x - \\frac{\\pi}{3} = \\frac{\\pi}{2} + k\\pi \\iff 2x = \\frac{5\\pi}{6} + k\\pi \\iff x = \\frac{5\\pi}{12} + k\\frac{\\pi}{2}$. Với $k = 0$, nghiệm dương nhỏ nhất là $\\frac{5\\pi}{12}$.',
    },
  ];

  const trueFalseQuestions: TrueFalseQuestion[] = [
    {
      id: 'tf_1',
      prompt: 'Cho hàm số lượng giác $f(x) = \\sin 2x + \\cos 2x$. Xét tính đúng hay sai của các mệnh đề sau:',
      pointsPerSub: 0.25,
      items: [
        {
          key: 'a',
          statement: 'Hàm số $f(x)$ có chu kỳ tuần hoàn là $T = \\pi$.',
          isCorrect: true,
        },
        {
          key: 'b',
          statement: 'Tập giá trị của hàm số là $[-\\sqrt{2}; \\sqrt{2}]$.',
          isCorrect: true,
        },
        {
          key: 'c',
          statement: 'Công thức biến đổi thu gọn: $f(x) = \\sqrt{2}\\sin\\left(2x + \\frac{\\pi}{4}\\right)$.',
          isCorrect: true,
        },
        {
          key: 'd',
          statement: 'Phương trình $f(x) = 2$ có vô số nghiệm thực thuộc $\\mathbb{R}$.',
          isCorrect: false,
        },
      ],
    },
    {
      id: 'tf_2',
      prompt: 'Cho cấp số cộng $(u_n)$ có số hạng đầu $u_1 = 5$ và công sai $d = 3$. Xét tính đúng hoặc sai của các khẳng định sau:',
      pointsPerSub: 0.25,
      items: [
        {
          key: 'a',
          statement: 'Công thức số hạng tổng quát của cấp số cộng là $u_n = 3n + 2$.',
          isCorrect: true,
        },
        {
          key: 'b',
          statement: 'Số $32$ là số hạng thứ $10$ của cấp số cộng đã cho.',
          isCorrect: true,
        },
        {
          key: 'c',
          statement: 'Tổng của $20$ số hạng đầu tiên của cấp số cộng bằng $S_{20} = 670$.',
          isCorrect: true,
        },
        {
          key: 'd',
          statement: 'Dãy số $(u_n)$ là một dãy số giảm trên tập $\\mathbb{N}^*$.',
          isCorrect: false,
        },
      ],
    },
    {
      id: 'tf_3',
      prompt: 'Cho hình chóp $S.ABCD$ có đáy $ABCD$ là hình thang với hai đáy $AB \\parallel CD$ và $AB = 2CD$. Gọi $M$ là trung điểm cạnh $SA$. Xét các mệnh đề sau:',
      pointsPerSub: 0.25,
      items: [
        {
          key: 'a',
          statement: 'Đường thẳng $CD$ song song với mặt phẳng $(SAB)$.',
          isCorrect: true,
        },
        {
          key: 'b',
          statement: 'Mặt phẳng $(MCD)$ cắt cạnh $SB$ tại điểm $N$ sao cho $MN \\parallel AB$.',
          isCorrect: true,
        },
        {
          key: 'c',
          statement: 'Giao tuyến của mặt phẳng $(SAD)$ và $(SBC)$ là đường thẳng đi qua $S$ và song song với $AB$.',
          isCorrect: false,
        },
        {
          key: 'd',
          statement: 'Tứ giác $MNCD$ là hình thang với $MN = CD$.',
          isCorrect: true,
        },
      ],
    },
    {
      id: 'tf_4',
      prompt: 'Xét dãy số $(x_n)$ xác định bởi $x_1 = 1$ và $x_{n+1} = \\frac{1}{2}x_n + 1$ với mọi $n \\ge 1$. Xét tính đúng/sai:',
      pointsPerSub: 0.25,
      items: [
        {
          key: 'a',
          statement: 'Ba số hạng đầu của dãy lần lượt là $x_1 = 1, x_2 = \\frac{3}{2}, x_3 = \\frac{7}{4}$.',
          isCorrect: true,
        },
        {
          key: 'b',
          statement: 'Dãy số $(y_n)$ với $y_n = x_n - 2$ là một cấp số nhân có công bội $q = \\frac{1}{2}$.',
          isCorrect: true,
        },
        {
          key: 'c',
          statement: 'Công thức số hạng tổng quát là $x_n = 2 - \\left(\\frac{1}{2}\\right)^{n-1}$.',
          isCorrect: true,
        },
        {
          key: 'd',
          statement: 'Giới hạn dãy số bằng $\\lim_{n \\to +\\infty} x_n = 3$.',
          isCorrect: false,
        },
      ],
    },
  ];

  let essays: EssayQuestion[] = [];

  if (part3Type === 'short_answer') {
    essays = [
      {
        id: 'short_1',
        question: 'Tìm số nghiệm của phương trình lượng giác $\\sin 2x = \\frac{1}{2}$ trên đoạn $[0; 2\\pi]$.',
        maxPoints: 0.5,
        shortAnswerKey: '4',
        rubric: [
          { step: 'Bước 1', description: 'Giải phương trình: $2x = \\frac{\\pi}{6} + k2\\pi \\implies x = \\frac{\\pi}{12} + k\\pi$ hoặc $x = \\frac{5\\pi}{12} + k\\pi$.', points: 0.25 },
          { step: 'Bước 2', description: 'Xét điều kiện $x \\in [0; 2\\pi]$, ta tìm được đúng 4 nghiệm phân biệt.', points: 0.25 },
        ],
      },
      {
        id: 'short_2',
        question: 'Cho cấp số cộng $(u_n)$ biết $u_3 + u_8 = 35$ và $u_5 = 17$. Tìm công sai $d$ của cấp số cộng.',
        maxPoints: 0.5,
        shortAnswerKey: '2',
        rubric: [
          { step: 'Bước 1', description: 'Khai triển theo $u_1$ và $d$: $2u_1 + 9d = 35$ và $u_1 + 4d = 17$.', points: 0.25 },
          { step: 'Bước 2', description: 'Giải hệ tìm được $d = 2$.', points: 0.25 },
        ],
      },
      {
        id: 'short_3',
        question: 'Cho cấp số nhân $(u_n)$ có $u_1 = 3$ và $u_4 = 24$. Tính tổng $6$ số hạng đầu tiên của cấp số nhân.',
        maxPoints: 0.5,
        shortAnswerKey: '189',
        rubric: [
          { step: 'Bước 1', description: 'Tìm công bội: $u_4 = u_1 q^3 \\implies 3q^3 = 24 \\implies q = 2$.', points: 0.25 },
          { step: 'Bước 2', description: 'Tính $S_6 = \\frac{3(1 - 2^6)}{1 - 2} = 3(63) = 189$.', points: 0.25 },
        ],
      },
      {
        id: 'short_4',
        question: 'Tính giá trị giới hạn hữu hạn: $L = \\lim_{x \\to 3} \\frac{\\sqrt{x + 1} - 2}{x - 3}$. (Nhập kết quả dưới dạng số thập phân, ví dụ 0.25).',
        maxPoints: 0.5,
        shortAnswerKey: '0.25',
        rubric: [
          { step: 'Bước 1', description: 'Nhân liên hợp với $\\sqrt{x + 1} + 2$.', points: 0.25 },
          { step: 'Bước 2', description: 'Rút gọn mẫu số và thay số: $\\frac{1}{2 + 2} = 0.25$.', points: 0.25 },
        ],
      },
      {
        id: 'short_5',
        question: 'Một chất điểm chuyển động theo phương trình $s(t) = t^3 - 3t^2 + 5t$ ($s$ tính bằng mét, $t$ tính bằng giây). Vận tốc tức thời của chất điểm tại thời điểm $t = 4$ giây bằng bao nhiêu m/s?',
        maxPoints: 0.5,
        shortAnswerKey: '29',
        rubric: [
          { step: 'Bước 1', description: 'Tính đạo hàm $v(t) = s\'(t) = 3t^2 - 6t + 5$.', points: 0.25 },
          { step: 'Bước 2', description: 'Thay $t = 4$: $v(4) = 3(16) - 6(4) + 5 = 48 - 24 + 5 = 29$.', points: 0.25 },
        ],
      },
      {
        id: 'short_6',
        question: 'Cho tứ diện $ABCD$. Gọi $G$ là trọng tâm tam giác $BCD$. Mặt phẳng đi qua $G$ và song song với mặt phẳng $(ABC)$ cắt các cạnh $DA, DB, DC$ lần lượt tại $A\', B\', C\'$. Tính tỉ số diện tích $\\frac{S_{\\triangle A\'B\'C\'}}{S_{\\triangle ABC}}$. (Nhập dưới dạng số thập phân làm tròn 2 chữ số hoặc phân số tối giản).',
        maxPoints: 0.5,
        shortAnswerKey: '0.44',
        rubric: [
          { step: 'Bước 1', description: 'Xác định tỉ số đồng dạng $k = 2/3$.', points: 0.25 },
          { step: 'Bước 2', description: 'Tỉ số diện tích bằng $k^2 = (2/3)^2 = 4/9 \\approx 0.44$.', points: 0.25 },
        ],
      },
    ];
  } else {
    // Essay mode
    essays = [
      {
        id: 'essay_1',
        question: 'Giải phương trình lượng giác sau trên tập số thực $\\mathbb{R}$: $\\sqrt{3}\\sin 2x - \\cos 2x = \\sqrt{2}$.',
        maxPoints: 1.5,
        shortAnswerKey: 'x = 5pi/24 + kpi',
        rubric: [
          {
            step: 'Bước 1 (0.5 điểm)',
            description: 'Chia hai vế cho 2: $\\frac{\\sqrt{3}}{2}\\sin 2x - \\frac{1}{2}\\cos 2x = \\frac{\\sqrt{2}}{2}$.',
            points: 0.5,
          },
          {
            step: 'Bước 2 (0.5 điểm)',
            description: 'Đưa về dạng chuẩn sin tổng/hiệu: $\\sin\\left(2x - \\frac{\\pi}{6}\\right) = \\sin\\frac{\\pi}{4}$.',
            points: 0.5,
          },
          {
            step: 'Bước 3 (0.5 điểm)',
            description: 'Tìm hai họ nghiệm chuẩn: $x = \\frac{5\\pi}{24} + k\\pi$ hoặc $x = \\frac{11\\pi}{24} + k\\pi$ ($k \\in \\mathbb{Z}$).',
            points: 0.5,
          },
        ],
      },
      {
        id: 'essay_2',
        question: 'Cho cấp số cộng $(u_n)$ thoả mãn điều kiện: $\\begin{cases} u_2 + u_5 - u_3 = 10 \\\\ u_1 + u_6 = 17 \\end{cases}$. Tìm số hạng đầu $u_1$, công sai $d$ và tính tổng $S_{30}$ của 30 số hạng đầu tiên.',
        maxPoints: 1.5,
        shortAnswerKey: 'S_30 = 945',
        rubric: [
          {
            step: 'Bước 1 (0.5 điểm)',
            description: 'Biểu diễn qua $u_1, d$: Hệ tương đương $\\begin{cases} u_1 + 3d = 10 \\\\ 2u_1 + 5d = 17 \\end{cases}$.',
            points: 0.5,
          },
          {
            step: 'Bước 2 (0.5 điểm)',
            description: 'Giải hệ phương trình bậc nhất hai ẩn ta được: $u_1 = 1$ và $d = 3$.',
            points: 0.5,
          },
          {
            step: 'Bước 3 (0.5 điểm)',
            description: 'Tính tổng: $S_{30} = \\frac{30[2(1) + 29(3)]}{2} = 15(2 + 87) = 15 \\times 89 = 1335$.',
            points: 0.5,
          },
        ],
      },
    ];
  }

  return {
    id: `exam-${Date.now()}`,
    title: examTitle,
    examCode,
    grade: '11',
    durationMinutes: 45,
    totalPoints: 10,
    textbook,
    topic: topic || 'Hàm số lượng giác, Cấp số cộng/nhân, Giới hạn & Quan hệ song song',
    createdAt: new Date().toISOString().split('T')[0],
    part3Type,
    multipleChoice,
    trueFalseQuestions,
    essays,
  };
}

function buildGrade10Exam(
  part3Type: 'short_answer' | 'essay',
  textbook: string,
  suffix: number,
  fileName: string,
  topic: string = ''
): Exam {
  const examCode = `TOAN10-${suffix}`;
  const examTitle = topic
    ? `ĐỀ KIỂM TRA MÔN TOÁN LỚP 10 - ${topic.toUpperCase()}`
    : `ĐỀ KIỂM TRA MÔN TOÁN LỚP 10 - (THEO MA TRẬN ${fileName || 'GDPT 2018'})`;

  const multipleChoice: MultipleChoiceQuestion[] = [
    {
      id: 'mc_1',
      question: 'Mệnh đề phủ định của mệnh đề $P: \"\\forall x \\in \\mathbb{R}, x^2 + 1 > 0\"$ là:',
      options: [
        'A. $\\overline{P}: \"\\exists x \\in \\mathbb{R}, x^2 + 1 \\le 0\"$',
        'B. $\\overline{P}: \"\\forall x \\in \\mathbb{R}, x^2 + 1 \\le 0\"$',
        'C. $\\overline{P}: \"\\exists x \\in \\mathbb{R}, x^2 + 1 < 0\"$',
        'D. $\\overline{P}: \"\\exists x \\in \\mathbb{R}, x^2 + 1 = 0\"$',
      ],
      correctAnswer: 'A',
      points: 0.25,
      explanation: 'Phủ định của $\\forall$ là $\\exists$, phủ định của $>$ là $\\le$.',
    },
    {
      id: 'mc_2',
      question: 'Cho hai tập hợp $A = [-2; 3)$ và $B = (1; 5]$. Giao của hai tập hợp $A \\cap B$ là:',
      options: ['A. $(1; 3)$', 'B. $[-2; 5]$', 'C. $[1; 3)$', 'D. $(-2; 1)$'],
      correctAnswer: 'A',
      points: 0.25,
      explanation: 'Phần tử thuộc cả hai tập: $1 < x < 3$, do đó $A \\cap B = (1; 3)$.',
    },
    {
      id: 'mc_3',
      question: 'Cặp số nào sau đây là nghiệm của bất phương trình bậc nhất hai ẩn $2x - 3y + 6 \\le 0$?',
      options: ['A. $(0; 3)$', 'B. $(2; 1)$', 'C. $(0; 0)$', 'D. $(3; 0)$'],
      correctAnswer: 'A',
      points: 0.25,
      explanation: 'Thay $(0; 3)$: $2(0) - 3(3) + 6 = -3 \\le 0$ (thỏa mãn).',
    },
    {
      id: 'mc_4',
      question: 'Đỉnh của parabol $(P): y = x^2 - 4x + 3$ có tọa độ là:',
      options: ['A. $I(2; -1)$', 'B. $I(-2; 15)$', 'C. $I(2; 1)$', 'D. $I(1; 0)$'],
      correctAnswer: 'A',
      points: 0.25,
      explanation: '$x_I = -\\frac{b}{2a} = -\\frac{-4}{2(1)} = 2$. Thay vào $y_I = 4 - 8 + 3 = -1$. Đỉnh $I(2; -1)$.',
    },
    {
      id: 'mc_5',
      question: 'Tập nghiệm của bất phương trình bậc hai $x^2 - 5x + 6 < 0$ là:',
      options: ['A. $(2; 3)$', 'B. $(-\\infty; 2) \\cup (3; +\\infty)$', 'C. $[2; 3]$', 'D. $(-3; -2)$'],
      correctAnswer: 'A',
      points: 0.25,
      explanation: 'Phương trình $x^2 - 5x + 6 = 0$ có hai nghiệm $2$ và $3$. Hệ số $a = 1 > 0$, dấu âm ở trong khoảng hai nghiệm $(2; 3)$.',
    },
    {
      id: 'mc_6',
      question: 'Cho tam giác $ABC$ có $a = 6, b = 8, \\widehat{C} = 60^\\circ$. Độ dài cạnh $c$ bằng:',
      options: ['A. $2\\sqrt{13}$', 'B. $10$', 'C. $\\sqrt{52}$', 'D. $2\\sqrt{37}$'],
      correctAnswer: 'A',
      points: 0.25,
      explanation: 'Định lý côsin: $c^2 = a^2 + b^2 - 2ab\\cos C = 36 + 64 - 2(6)(8)(1/2) = 100 - 48 = 52 \\implies c = \\sqrt{52} = 2\\sqrt{13}$.',
    },
    {
      id: 'mc_7',
      question: 'Trong mặt phẳng $Oxy$, cho $\\vec{u} = (2; -3)$ và $\\vec{v} = (1; 4)$. Tọa độ vectơ $\\vec{w} = 2\\vec{u} + \\vec{v}$ là:',
      options: ['A. $(5; -2)$', 'B. $(3; 1)$', 'C. $(5; 2)$', 'D. $(4; -2)$'],
      correctAnswer: 'A',
      points: 0.25,
      explanation: '$\\vec{w} = (2(2) + 1; 2(-3) + 4) = (5; -2)$.',
    },
    {
      id: 'mc_8',
      question: 'Tích vô hướng của hai vectơ $\\vec{a} = (3; -1)$ và $\\vec{b} = (2; 5)$ bằng:',
      options: ['A. $1$', 'B. $11$', 'C. $-1$', 'D. $5$'],
      correctAnswer: 'A',
      points: 0.25,
      explanation: '$\\vec{a} \\cdot \\vec{b} = 3(2) + (-1)(5) = 6 - 5 = 1$.',
    },
    {
      id: 'mc_9',
      question: 'Khoảng cách từ điểm $M(1; -2)$ đến đường thẳng $\\Delta: 3x - 4y + 5 = 0$ bằng:',
      options: ['A. $\\frac{16}{5}$', 'B. $3$', 'C. $4$', 'D. $2$'],
      correctAnswer: 'A',
      points: 0.25,
      explanation: '$d(M, \\Delta) = \\frac{|3(1) - 4(-2) + 5|}{\\sqrt{3^2 + (-4)^2}} = \\frac{|3 + 8 + 5|}{5} = \\frac{16}{5}$.',
    },
    {
      id: 'mc_10',
      question: 'Góc giữa hai đường thẳng $d_1: x + 2y - 1 = 0$ và $d_2: 2x - y + 3 = 0$ bằng:',
      options: ['A. $90^\\circ$', 'B. $45^\\circ$', 'C. $60^\\circ$', 'D. $30^\\circ$'],
      correctAnswer: 'A',
      points: 0.25,
      explanation: 'Vectơ pháp tuyến $\\vec{n}_1 = (1; 2), \\vec{n}_2 = (2; -1)$. Ta có $\\vec{n}_1 \\cdot \\vec{n}_2 = 1(2) + 2(-1) = 0$. Hai đường thẳng vuông góc nên góc bằng $90^\\circ$.',
    },
    {
      id: 'mc_11',
      question: 'Mẫu số liệu có phương sai $s^2 = 16$. Độ lệch chuẩn $s$ của mẫu số liệu bằng:',
      options: ['A. $4$', 'B. $256$', 'C. $8$', 'D. $2$'],
      correctAnswer: 'A',
      points: 0.25,
      explanation: 'Độ lệch chuẩn là căn bậc hai của phương sai: $s = \\sqrt{s^2} = \\sqrt{16} = 4$.',
    },
    {
      id: 'mc_12',
      question: 'Gieo một con xúc xắc cân đối đồng chất hai lần. Xác suất để tổng số chấm xuất hiện trong hai lần gieo bằng $7$ là:',
      options: ['A. $\\frac{1}{6}$', 'B. $\\frac{7}{36}$', 'C. $\\frac{5}{36}$', 'D. $\\frac{1}{12}$'],
      correctAnswer: 'A',
      points: 0.25,
      explanation: 'Các cặp có tổng bằng 7: (1,6), (2,5), (3,4), (4,3), (5,2), (6,1) có 6 khả năng. Xác suất $6/36 = 1/6$.',
    },
  ];

  const trueFalseQuestions: TrueFalseQuestion[] = [
    {
      id: 'tf_1',
      prompt: 'Cho tam thức bậc hai $f(x) = x^2 - 2(m + 1)x + m^2 + 3$. Xét tính đúng/sai của các mệnh đề sau:',
      pointsPerSub: 0.25,
      items: [
        { key: 'a', statement: 'Biệt thức thu gọn của tam thức là $\\Delta\' = 2m - 2$.', isCorrect: true },
        { key: 'b', statement: 'Với $m = 2$, tam thức luôn nhận giá trị dương với mọi $x \\in \\mathbb{R}$.', isCorrect: false },
        { key: 'c', statement: 'Với $m = 0$, phương trình $f(x) = 0$ vô nghiệm.', isCorrect: true },
        { key: 'd', statement: 'Tam thức $f(x) > 0, \\forall x \\in \\mathbb{R}$ khi và chỉ khi $m < 1$.', isCorrect: true },
      ],
    },
    {
      id: 'tf_2',
      prompt: 'Trong mặt phẳng tọa độ $Oxy$, cho tam giác $ABC$ với $A(1; 2), B(-2; 3), C(4; 5)$. Xét các mệnh đề sau:',
      pointsPerSub: 0.25,
      items: [
        { key: 'a', statement: 'Tọa độ trọng tâm $G$ của tam giác $ABC$ là $G(1; \\frac{10}{3})$.', isCorrect: true },
        { key: 'b', statement: 'Vectơ $\\vec{AB} = (-3; 1)$ và độ dài $AB = \\sqrt{10}$.', isCorrect: true },
        { key: 'c', statement: 'Đường thẳng $BC$ có phương trình tổng quát là $x - 3y + 11 = 0$.', isCorrect: true },
        { key: 'd', statement: 'Tam giác $ABC$ là tam giác vuông tại đỉnh $A$.', isCorrect: false },
      ],
    },
    {
      id: 'tf_3',
      prompt: 'Một cửa hàng thời trang bán áo sơ mi với giá bán ban đầu 300 ngàn đồng/chiếc. Biết nếu giảm giá $x$ ngàn đồng (với $0 \\le x \\le 50$) thì mỗi ngày bán thêm được $2x$ chiếc. Doanh thu mỗi ngày là hàm số bậc hai $R(x)$. Xét các khẳng định:',
      pointsPerSub: 0.25,
      items: [
        { key: 'a', statement: 'Hàm doanh thu $R(x)$ đạt giá trị lớn nhất tại đỉnh của parabol.', isCorrect: true },
        { key: 'b', statement: 'Nếu không giảm giá ($x = 0$), doanh thu thấp hơn mức cực đại.', isCorrect: true },
        { key: 'c', statement: 'Giá trị tối ưu của việc giảm giá nằm trong khoảng cho phép.', isCorrect: true },
        { key: 'd', statement: 'Khi $x = 50$, doanh thu bằng 0.', isCorrect: false },
      ],
    },
    {
      id: 'tf_4',
      prompt: 'Cho mẫu số liệu điểm kiểm tra môn Toán của 20 học sinh: 6, 7, 7, 8, 8, 8, 9, 9, 10, ... Xét tính đúng sai:',
      pointsPerSub: 0.25,
      items: [
        { key: 'a', statement: 'Số trung bình của mẫu số liệu phản ánh mức độ học lực trung bình của lớp.', isCorrect: true },
        { key: 'b', statement: 'Mốt của mẫu số liệu là giá trị có tần số xuất hiện nhiều nhất.', isCorrect: true },
        { key: 'c', statement: 'Trung vị chia mẫu số liệu đã sắp xếp thành hai phần có số lượng quan sát bằng nhau.', isCorrect: true },
        { key: 'd', statement: 'Độ lệch chuẩn càng lớn chứng tỏ điểm số của lớp càng đồng đều.', isCorrect: false },
      ],
    },
  ];

  const essays: EssayQuestion[] = part3Type === 'short_answer'
    ? [
        {
          id: 'short_1',
          question: 'Tìm giá trị nhỏ nhất của hàm số bậc hai $y = 2x^2 - 8x + 5$ trên đoạn $[0; 3]$.',
          maxPoints: 0.5,
          shortAnswerKey: '-3',
          rubric: [{ step: 'Bước 1', description: 'Đỉnh parabol $x = 2 \\in [0; 3]$. $y(2) = 2(4) - 16 + 5 = -3$.', points: 0.5 }],
        },
        {
          id: 'short_2',
          question: 'Cho tam giác $ABC$ có $AB = 5, AC = 8$ và diện tích $S = 10\\sqrt{3}$. Tính số đo góc $A$ (đơn vị độ) biết góc $A$ là góc nhọn.',
          maxPoints: 0.5,
          shortAnswerKey: '60',
          rubric: [{ step: 'Bước 1', description: '$S = \\frac{1}{2}bc\\sin A \\implies \\sin A = \\frac{20\\sqrt{3}}{40} = \\frac{\\sqrt{3}}{2} \\implies A = 60^\\circ$.', points: 0.5 }],
        },
        {
          id: 'short_3',
          question: 'Tính khoảng cách từ gốc tọa độ $O(0; 0)$ đến đường thẳng $d: 4x - 3y + 15 = 0$.',
          maxPoints: 0.5,
          shortAnswerKey: '3',
          rubric: [{ step: 'Bước 1', description: '$d(O, d) = \\frac{|15|}{\\sqrt{16 + 9}} = \\frac{15}{5} = 3$.', points: 0.5 }],
        },
        {
          id: 'short_4',
          question: 'Một tổ gồm 6 học sinh nam và 4 học sinh nữ. Chọn ngẫu nhiên 3 học sinh. Tính xác suất để trong 3 học sinh được chọn có ít nhất 1 học sinh nữ. (Nhập dưới dạng số thập phân làm tròn 2 chữ số).',
          maxPoints: 0.5,
          shortAnswerKey: '0.83',
          rubric: [{ step: 'Bước 1', description: '$P = 1 - \\frac{C_6^3}{C_{10}^3} = 1 - \\frac{20}{120} = \\frac{5}{6} \\approx 0.83$.', points: 0.5 }],
        },
        {
          id: 'short_5',
          question: 'Tìm số nghiệm nguyên của bất phương trình $(x - 1)(5 - x) \\ge 0$.',
          maxPoints: 0.5,
          shortAnswerKey: '5',
          rubric: [{ step: 'Bước 1', description: 'Tập nghiệm $[1; 5]$ gồm các số nguyên: 1, 2, 3, 4, 5 (5 số).', points: 0.5 }],
        },
        {
          id: 'short_6',
          question: 'Cho hai vectơ $\\vec{a}$ và $\\vec{b}$ vuông góc với nhau, $|\vec{a}| = 3, |\vec{b}| = 4$. Tính độ dài vectơ tổng $|\vec{a} + \\vec{b}|$.',
          maxPoints: 0.5,
          shortAnswerKey: '5',
          rubric: [{ step: 'Bước 1', description: '$|\\vec{a} + \\vec{b}| = \\sqrt{3^2 + 4^2} = 5$.', points: 0.5 }],
        },
      ]
    : [
        {
          id: 'essay_1',
          question: 'Cho tam thức bậc hai $f(x) = (m - 1)x^2 - 2(m + 1)x + 2m - 1$. Tìm tất cả các giá trị của tham số $m$ để $f(x) > 0$ với mọi $x \\in \\mathbb{R}$.',
          maxPoints: 1.5,
          shortAnswerKey: 'm > 2',
          rubric: [
            { step: 'Bước 1', description: 'Điều kiện để tam thức luôn dương: $a = m - 1 > 0 \\iff m > 1$.', points: 0.5 },
            { step: 'Bước 2', description: 'Tính $\\Delta\' = (m + 1)^2 - (m - 1)(2m - 1) = -m^2 + 5m = -m(m - 5) < 0$.', points: 0.5 },
            { step: 'Bước 3', description: 'Kết hợp điều kiện tìm được tập giá trị của $m$.', points: 0.5 },
          ],
        },
        {
          id: 'essay_2',
          question: 'Trong mặt phẳng tọa độ $Oxy$, cho tam giác $ABC$ có đỉnh $A(2; 3)$ và đường cao $BH: x - 2y + 1 = 0$, đường trung tuyến $CM: 2x + y - 4 = 0$. Viết phương trình tổng quát của đường thẳng chứa cạnh $AC$.',
          maxPoints: 1.5,
          shortAnswerKey: '2x + y - 7 = 0',
          rubric: [
            { step: 'Bước 1', description: 'Cạnh $AC$ đi qua $A(2; 3)$ và vuông góc với đường cao $BH$.', points: 0.5 },
            { step: 'Bước 2', description: 'Vectơ pháp tuyến của $AC$ là vectơ chỉ phương của $BH$: $\\vec{n}_{AC} = (2; 1)$.', points: 0.5 },
            { step: 'Bước 3', description: 'Phương trình: $2(x - 2) + 1(y - 3) = 0 \\iff 2x + y - 7 = 0$.', points: 0.5 },
          ],
        },
      ];

  return {
    id: `exam-${Date.now()}`,
    title: examTitle,
    examCode,
    grade: '10',
    durationMinutes: 45,
    totalPoints: 10,
    textbook,
    topic: 'Mệnh đề - Tập hợp, Bất phương trình, Hàm số bậc 2 & Vectơ',
    createdAt: new Date().toISOString().split('T')[0],
    part3Type,
    multipleChoice,
    trueFalseQuestions,
    essays,
  };
}

function buildGrade12Exam(
  part3Type: 'short_answer' | 'essay',
  textbook: string,
  suffix: number,
  fileName: string,
  topic: string = ''
): Exam {
  const examCode = `TOAN12-${suffix}`;
  const examTitle = topic
    ? `ĐỀ KIỂM TRA MÔN TOÁN LỚP 12 - ${topic.toUpperCase()}`
    : `ĐỀ KIỂM TRA MÔN TOÁN LỚP 12 - (THEO MA TRẬN ${fileName || 'GDPT 2018'})`;

  const multipleChoice: MultipleChoiceQuestion[] = [
    {
      id: 'mc_1',
      question: 'Cho hàm số $y = f(x)$ có đạo hàm $f\'(x) = x(x - 1)(x + 2)^2$. Số điểm cực trị của hàm số là:',
      options: ['A. $2$', 'B. $3$', 'C. $1$', 'D. $0$'],
      correctAnswer: 'A',
      points: 0.25,
      explanation: 'Đạo hàm đổi dấu khi qua các nghiệm bội lẻ $x = 0$ và $x = 1$. Nghiệm $x = -2$ là bội chẵn không làm đổi dấu. Số điểm cực trị là 2.',
    },
    {
      id: 'mc_2',
      question: 'Đường tiệm cận đứng của đồ thị hàm số $y = \\frac{2x - 3}{x + 1}$ là đường thẳng:',
      options: ['A. $x = -1$', 'B. $y = 2$', 'C. $x = 1$', 'D. $y = -3$'],
      correctAnswer: 'A',
      points: 0.25,
      explanation: '$\\lim_{x \\to -1} y = \\infty$ nên đường tiệm cận đứng là $x = -1$.',
    },
    {
      id: 'mc_3',
      question: 'Giá trị nhỏ nhất của hàm số $y = x^3 - 3x + 2$ trên đoạn $[0; 2]$ bằng:',
      options: ['A. $0$', 'B. $2$', 'C. $4$', 'D. $-2$'],
      correctAnswer: 'A',
      points: 0.25,
      explanation: '$y\' = 3x^2 - 3 = 0 \\iff x = 1 \\in [0; 2]$. Ta có $y(0) = 2, y(1) = 0, y(2) = 4$. Do đó $\\min y = 0$ tại $x = 1$.',
    },
    {
      id: 'mc_4',
      question: 'Họ tất cả các nguyên hàm của hàm số $f(x) = e^{2x} + \\cos x$ là:',
      options: [
        'A. $\\frac{1}{2}e^{2x} + \\sin x + C$',
        'B. $2e^{2x} - \\sin x + C$',
        'C. $e^{2x} + \\sin x + C$',
        'D. $\\frac{1}{2}e^{2x} - \\sin x + C$',
      ],
      correctAnswer: 'A',
      points: 0.25,
      explanation: '$\\int (e^{2x} + \\cos x)\\,\\mathrm{d}x = \\frac{1}{2}e^{2x} + \\sin x + C$.',
    },
    {
      id: 'mc_5',
      question: 'Tích phân $\\int_0^1 (2x + 1)\\,\\mathrm{d}x$ có giá trị bằng:',
      options: ['A. $2$', 'B. $1$', 'C. $3$', 'D. $0$'],
      correctAnswer: 'A',
      points: 0.25,
      explanation: '$[x^2 + x]_0^1 = (1 + 1) - 0 = 2$.',
    },
    {
      id: 'mc_6',
      question: 'Trong không gian $Oxyz$, cho mặt phẳng $(P): 2x - y + 3z - 5 = 0$. Một vectơ pháp tuyến của $(P)$ là:',
      options: ['A. $\\vec{n} = (2; -1; 3)$', 'B. $\\vec{n} = (2; 1; 3)$', 'C. $\\vec{n} = (-1; 3; -5)$', 'D. $\\vec{n} = (2; -1; -5)$'],
      correctAnswer: 'A',
      points: 0.25,
      explanation: 'Các hệ số đứng trước $x, y, z$ cho vectơ pháp tuyến $\\vec{n} = (2; -1; 3)$.',
    },
    {
      id: 'mc_7',
      question: 'Trong không gian $Oxyz$, phương trình mặt cầu có tâm $I(1; -2; 3)$ và bán kính $R = 4$ là:',
      options: [
        'A. $(x - 1)^2 + (y + 2)^2 + (z - 3)^2 = 16$',
        'B. $(x + 1)^2 + (y - 2)^2 + (z + 3)^2 = 16$',
        'C. $(x - 1)^2 + (y + 2)^2 + (z - 3)^2 = 4$',
        'D. $(x + 1)^2 + (y - 2)^2 + (z + 3)^2 = 4$',
      ],
      correctAnswer: 'A',
      points: 0.25,
      explanation: 'Phương trình dạng $(x - a)^2 + (y - b)^2 + (z - c)^2 = R^2 = 16$.',
    },
    {
      id: 'mc_8',
      question: 'Đường thẳng đi qua $M(1; 0; -2)$ và nhận $\\vec{u} = (2; -1; 3)$ làm vectơ chỉ phương có phương trình chính tắc là:',
      options: [
        'A. $\\frac{x - 1}{2} = \\frac{y}{-1} = \\frac{z + 2}{3}$',
        'B. $\\frac{x + 1}{2} = \\frac{y}{-1} = \\frac{z - 2}{3}$',
        'C. $\\frac{x - 2}{1} = \\frac{y + 1}{0} = \\frac{z - 3}{-2}$',
        'D. $\\frac{x - 1}{2} = \\frac{y}{1} = \\frac{z + 2}{3}$',
      ],
      correctAnswer: 'A',
      points: 0.25,
      explanation: '$\\frac{x - x_0}{a} = \\frac{y - y_0}{b} = \\frac{z - z_0}{c} \\implies \\frac{x - 1}{2} = \\frac{y}{-1} = \\frac{z + 2}{3}$.',
    },
    {
      id: 'mc_9',
      question: 'Cho hai biến cố $A$ và $B$ độc lập nhau, $P(A) = 0.4$ và $P(B) = 0.5$. Xác suất của biến cố giao $P(AB)$ bằng:',
      options: ['A. $0.20$', 'B. $0.90$', 'C. $0.10$', 'D. $0.50$'],
      correctAnswer: 'A',
      points: 0.25,
      explanation: 'Vì $A$ và $B$ độc lập: $P(AB) = P(A) \\cdot P(B) = 0.4 \\times 0.5 = 0.20$.',
    },
    {
      id: 'mc_10',
      question: 'Đồ thị hàm số $y = \\frac{x^2 - 2x + 3}{x - 1}$ có tiệm cận xiên là đường thẳng:',
      options: ['A. $y = x - 1$', 'B. $y = x + 1$', 'C. $y = 2x - 1$', 'D. $y = x$'],
      correctAnswer: 'A',
      points: 0.25,
      explanation: 'Thực hiện phép chia đa thức: $\\frac{x^2 - 2x + 3}{x - 1} = x - 1 + \\frac{2}{x - 1}$. Do $\\lim_{x \\to \\infty} \\frac{2}{x - 1} = 0$, tiệm cận xiên là $y = x - 1$.',
    },
    {
      id: 'mc_11',
      question: 'Tính khoảng cách giữa hai mặt phẳng song song $(P): x + 2y - 2z + 1 = 0$ và $(Q): x + 2y - 2z - 5 = 0$:',
      options: ['A. $2$', 'B. $6$', 'C. $3$', 'D. $4$'],
      correctAnswer: 'A',
      points: 0.25,
      explanation: '$d((P), (Q)) = \\frac{|1 - (-5)|}{\\sqrt{1^2 + 2^2 + (-2)^2}} = \\frac{6}{3} = 2$.',
    },
    {
      id: 'mc_12',
      question: 'Diện tích hình phẳng giới hạn bởi đồ thị hàm số $y = x^2$ và đường thẳng $y = 2x$ bằng:',
      options: ['A. $\\frac{4}{3}$', 'B. $\\frac{2}{3}$', 'C. $2$', 'D. $\\frac{1}{3}$'],
      correctAnswer: 'A',
      points: 0.25,
      explanation: 'Hoành độ giao điểm $x^2 = 2x \\implies x = 0$ và $x = 2$. Diện tích $S = \\int_0^2 (2x - x^2)\\,\\mathrm{d}x = [x^2 - x^3/3]_0^2 = 4 - 8/3 = 4/3$.',
    },
  ];

  const trueFalseQuestions: TrueFalseQuestion[] = [
    {
      id: 'tf_1',
      prompt: 'Cho hàm số $y = f(x) = \\frac{2x - 1}{x + 1}$ có đồ thị $(C)$. Xét tính đúng sai của các khẳng định sau:',
      pointsPerSub: 0.25,
      items: [
        { key: 'a', statement: 'Đồ thị $(C)$ có tiệm cận đứng là $x = -1$ và tiệm cận ngang là $y = 2$.', isCorrect: true },
        { key: 'b', statement: 'Hàm số đồng biến trên từng khoảng xác định $(-\\infty; -1)$ và $(-1; +\\infty)$.', isCorrect: true },
        { key: 'c', statement: 'Giao điểm của hai đường tiệm cận là tâm đối xứng của đồ thị $(C)$.', isCorrect: true },
        { key: 'd', statement: 'Tiếp tuyến của $(C)$ tại điểm có hoành độ $x = 0$ có hệ số góc bằng $1$.', isCorrect: false },
      ],
    },
    {
      id: 'tf_2',
      prompt: 'Trong không gian $Oxyz$, cho bốn điểm $A(1; 0; 0), B(0; 2; 0), C(0; 0; 3)$ và $D(1; 2; 3)$. Xét tính đúng/sai:',
      pointsPerSub: 0.25,
      items: [
        { key: 'a', statement: 'Mặt phẳng $(ABC)$ có phương trình theo đoạn chắn là $\\frac{x}{1} + \\frac{y}{2} + \\frac{z}{3} = 1$.', isCorrect: true },
        { key: 'b', statement: 'Vectơ pháp tuyến của mặt phẳng $(ABC)$ là $\\vec{n} = (6; 3; 2)$.', isCorrect: true },
        { key: 'c', statement: 'Điểm $D(1; 2; 3)$ thuộc mặt phẳng $(ABC)$.', isCorrect: false },
        { key: 'd', statement: 'Bốn điểm $A, B, C, D$ tạo thành một tứ diện.', isCorrect: true },
      ],
    },
    {
      id: 'tf_3',
      prompt: 'Một bình kín chứa 10 viên bi gồm 6 bi đỏ và 4 bi xanh. Rút ngẫu nhiên lần lượt 2 viên không hoàn lại. Gọi $A$ là biến cố viên thứ nhất màu đỏ, $B$ là biến cố viên thứ hai màu đỏ. Xét các mệnh đề sau:',
      pointsPerSub: 0.25,
      items: [
        { key: 'a', statement: 'Xác suất để viên thứ nhất rút được là bi đỏ là $P(A) = 0.6$.', isCorrect: true },
        { key: 'b', statement: 'Xác suất có điều kiện $P(B|A) = \\frac{5}{9}$.', isCorrect: true },
        { key: 'c', statement: 'Xác suất để cả hai viên rút được đều là bi đỏ bằng $P(AB) = \\frac{1}{3}$.', isCorrect: true },
        { key: 'd', statement: 'Hai biến cố $A$ và $B$ là hai biến cố độc lập.', isCorrect: false },
      ],
    },
    {
      id: 'tf_4',
      prompt: 'Một vật chuyển động thẳng có vận tốc được mô tả bởi $v(t) = -t^2 + 6t$ (m/s) trong khoảng thời gian từ $t = 0$ đến khi dừng hẳn. Xét các nhận định:',
      pointsPerSub: 0.25,
      items: [
        { key: 'a', statement: 'Vật dừng hẳn tại thời điểm $t = 6$ giây.', isCorrect: true },
        { key: 'b', statement: 'Vận tốc lớn nhất của vật đạt được là $9$ m/s tại thời điểm $t = 3$ giây.', isCorrect: true },
        { key: 'c', statement: 'Gia tốc của vật tại thời điểm $t = 2$ giây bằng $a(2) = 2$ m/s$^2$.', isCorrect: true },
        { key: 'd', statement: 'Quãng đường vật đi được từ $t = 0$ đến khi dừng lại là $36$ mét.', isCorrect: true },
      ],
    },
  ];

  const essays: EssayQuestion[] = part3Type === 'short_answer'
    ? [
        {
          id: 'short_1',
          question: 'Biết đường thẳng $y = 3x + m$ tiếp xúc với đồ thị hàm số $y = x^3 - 3x^2 + 3$. Tìm giá trị lớn nhất của tham số $m$.',
          maxPoints: 0.5,
          shortAnswerKey: '3',
          rubric: [{ step: 'Bước 1', description: 'Giải hệ tiếp tuyến tìm được $m = 3$ hoặc $m = -1$.', points: 0.5 }],
        },
        {
          id: 'short_2',
          question: 'Tính diện tích hình phẳng giới hạn bởi parabol $y = x^2 - 4x + 3$ và trục hoành $Ox$. (Nhập phân số tối giản a/b hoặc số thập phân làm tròn 2 chữ số).',
          maxPoints: 0.5,
          shortAnswerKey: '1.33',
          rubric: [{ step: 'Bước 1', description: 'Tích phân $|\\int_1^3 (x^2 - 4x + 3)dx| = 4/3 \\approx 1.33$.', points: 0.5 }],
        },
        {
          id: 'short_3',
          question: 'Trong không gian $Oxyz$, tính khoảng cách từ điểm $A(1; 2; 3)$ đến mặt phẳng $(P): 2x - 2y + z + 5 = 0$.',
          maxPoints: 0.5,
          shortAnswerKey: '2',
          rubric: [{ step: 'Bước 1', description: '$d = \\frac{|2 - 4 + 3 + 5|}{3} = \\frac{6}{3} = 2$.', points: 0.5 }],
        },
        {
          id: 'short_4',
          question: 'Một chất điểm chuyển động với gia tốc $a(t) = 6t + 2$ (m/s$^2$). Vận tốc ban đầu $v(0) = 5$ m/s. Tính vận tốc của chất điểm tại $t = 3$ giây.',
          maxPoints: 0.5,
          shortAnswerKey: '38',
          rubric: [{ step: 'Bước 1', description: '$v(t) = 3t^2 + 2t + 5$. Với $t = 3$, $v(3) = 27 + 6 + 5 = 38$.', points: 0.5 }],
        },
        {
          id: 'short_5',
          question: 'Xác suất để một xạ thủ bắn trúng bia là $0.8$. Xạ thủ bắn độc lập 3 phát. Tính xác suất để xạ thủ bắn trúng đúng 2 phát.',
          maxPoints: 0.5,
          shortAnswerKey: '0.384',
          rubric: [{ step: 'Bước 1', description: '$C_3^2 (0.8)^2 (0.2)^1 = 3 \\times 0.64 \\times 0.2 = 0.384$.', points: 0.5 }],
        },
        {
          id: 'short_6',
          question: 'Trong không gian $Oxyz$, mặt cầu $(S)$ đi qua $4$ điểm $O(0;0;0), A(2;0;0), B(0;4;0), C(0;0;6)$ có bán kính $R$ bằng bao nhiêu? (Làm tròn 2 chữ số thập phân).',
          maxPoints: 0.5,
          shortAnswerKey: '3.74',
          rubric: [{ step: 'Bước 1', description: 'Tâm $I(1; 2; 3)$, $R = \\sqrt{1 + 4 + 9} = \\sqrt{14} \\approx 3.74$.', points: 0.5 }],
        },
      ]
    : [
        {
          id: 'essay_1',
          question: 'Cho hàm số $y = f(x) = x^3 - 3x^2 + 2$. Tìm tất cả các giá trị thực của tham số $m$ để phương trình $|x^3 - 3x^2 + 2| = m$ có đúng 6 nghiệm thực phân biệt.',
          maxPoints: 1.5,
          shortAnswerKey: '0 < m < 2',
          rubric: [
            { step: 'Bước 1 (0.5 điểm)', description: 'Khảo sát và vẽ đồ thị hàm số $y = x^3 - 3x^2 + 2$. Cực đại tại $(0; 2)$, cực tiểu tại $(2; -2)$.', points: 0.5 },
            { step: 'Bước 2 (0.5 điểm)', description: 'Từ đồ thị $(C)$, suy ra đồ thị hàm số $y = |x^3 - 3x^2 + 2|$ bằng cách giữ phần trên trục hoành và lấy đối xứng phần dưới qua trục hoành.', points: 0.5 },
            { step: 'Bước 3 (0.5 điểm)', description: 'Biện luận số nghiệm: Đường thẳng $y = m$ cắt đồ thị tại 6 điểm phân biệt khi và chỉ khi $0 < m < 2$.', points: 0.5 },
          ],
        },
        {
          id: 'essay_2',
          question: 'Trong không gian với hệ tọa độ $Oxyz$, cho điểm $A(1; 2; -1)$ và mặt phẳng $(P): x + y - 2z + 3 = 0$. Tìm tọa độ hình chiếu vuông góc $H$ của điểm $A$ lên mặt phẳng $(P)$ và viết phương trình mặt cầu có tâm $A$ tiếp xúc với mặt phẳng $(P)$.',
          maxPoints: 1.5,
          shortAnswerKey: 'H(0; 1; 1), (x-1)^2 + (y-2)^2 + (z+1)^2 = 6',
          rubric: [
            { step: 'Bước 1 (0.5 điểm)', description: 'Đường thẳng qua $A$ vuông góc với $(P)$ có PT: $x = 1 + t, y = 2 + t, z = -1 - 2t$. Thay vào $(P)$ tìm $t = -1 \\implies H(0; 1; 1)$.', points: 0.5 },
            { step: 'Bước 2 (0.5 điểm)', description: 'Khoảng cách $R = AH = \\sqrt{(0-1)^2 + (1-2)^2 + (1+1)^2} = \\sqrt{1 + 1 + 4} = \\sqrt{6}$.', points: 0.5 },
            { step: 'Bước 3 (0.5 điểm)', description: 'Phương trình mặt cầu tâm $A$: $(x - 1)^2 + (y - 2)^2 + (z + 1)^2 = 6$.', points: 0.5 },
          ],
        },
      ];

  return {
    id: `exam-${Date.now()}`,
    title: examTitle,
    examCode,
    grade: '12',
    durationMinutes: 45,
    totalPoints: 10,
    textbook,
    topic: topic || 'Khảo sát hàm số, Nguyên hàm - Tích phân & Tọa độ Oxyz',
    createdAt: new Date().toISOString().split('T')[0],
    part3Type,
    multipleChoice,
    trueFalseQuestions,
    essays,
  };
}

function buildGrade12OxyzExam(
  part3Type: 'short_answer' | 'essay',
  textbook: string,
  suffix: number,
  fileName: string,
  topic: string = ''
): Exam {
  const examCode = `OXYZ12-${suffix}`;
  const cleanTopic = topic && !topic.includes('Khảo sát') ? topic : 'Phương Pháp Tọa Độ Trong Không Gian Oxyz';
  const examTitle = fileName
    ? `ĐỀ KIỂM TRA HÌNH HỌC KHÔNG GIAN OXYZ LỚP 12 - (${cleanTopic.toUpperCase()})`
    : `ĐỀ KIỂM TRA MÔN TOÁN LỚP 12 - ${cleanTopic.toUpperCase()}`;

  const multipleChoice: MultipleChoiceQuestion[] = [
    {
      id: 'mc_1',
      question: 'Trong không gian $Oxyz$, cho hai điểm $A(1; -2; 3)$ và $B(3; 0; -1)$. Tọa độ của vectơ $\\overrightarrow{AB}$ là:',
      options: ['A. $(4; -2; 2)$', 'B. $(2; 2; -4)$', 'C. $(-2; -2; 4)$', 'D. $(2; -2; 2)$'],
      correctAnswer: 'B',
      points: 0.25,
      explanation: '$\\overrightarrow{AB} = (3 - 1; 0 - (-2); -1 - 3) = (2; 2; -4)$.',
    },
    {
      id: 'mc_2',
      question: 'Trong không gian $Oxyz$, tọa độ trung điểm $I$ của đoạn thẳng $AB$ với $A(2; -4; 6)$ và $B(-4; 2; 0)$ là:',
      options: ['A. $I(-1; -1; 3)$', 'B. $I(-2; -2; 6)$', 'C. $I(3; -3; 3)$', 'D. $I(-1; 1; 3)$'],
      correctAnswer: 'A',
      points: 0.25,
      explanation: '$x_I = \\frac{2-4}{2} = -1$, $y_I = \\frac{-4+2}{2} = -1$, $z_I = \\frac{6+0}{2} = 3$.',
    },
    {
      id: 'mc_3',
      question: 'Trong không gian $Oxyz$, cho tam giác $ABC$ có $A(1; 2; 3), B(2; -1; 4), C(3; 5; -1)$. Tọa độ trọng tâm $G$ của tam giác $ABC$ là:',
      options: ['A. $G(6; 6; 6)$', 'B. $G(2; 2; 3)$', 'C. $G(2; 2; 2)$', 'D. $G(3; 2; 2)$'],
      correctAnswer: 'C',
      points: 0.25,
      explanation: '$G\\left(\\frac{1+2+3}{3}; \\frac{2-1+5}{3}; \\frac{3+4-1}{3}\\right) = G(2; 2; 2)$.',
    },
    {
      id: 'mc_4',
      question: 'Trong không gian $Oxyz$, độ dài của vectơ $\\vec{a} = (1; -2; 2)$ bằng:',
      options: ['A. $9$', 'B. $3$', 'C. $\\sqrt{5}$', 'D. $1$'],
      correctAnswer: 'B',
      points: 0.25,
      explanation: '$|\\vec{a}| = \\sqrt{1^2 + (-2)^2 + 2^2} = \\sqrt{9} = 3$.',
    },
    {
      id: 'mc_5',
      question: 'Trong không gian $Oxyz$, hình chiếu vuông góc của điểm $M(3; -2; 5)$ lên mặt phẳng tọa độ $(Oxy)$ có tọa độ là:',
      options: ['A. $(0; -2; 5)$', 'B. $(3; 0; 5)$', 'C. $(0; 0; 5)$', 'D. $(3; -2; 0)$'],
      correctAnswer: 'D',
      points: 0.25,
      explanation: 'Hình chiếu lên mặt phẳng $(Oxy)$ giữ nguyên hoành độ, tung độ và cho cao độ $z = 0$: $(3; -2; 0)$.',
    },
    {
      id: 'mc_6',
      question: 'Trong không gian $Oxyz$, điểm đối xứng với điểm $M(1; -3; 2)$ qua trục $Oz$ là:',
      options: ['A. $M\'(-1; 3; 2)$', 'B. $M\'(1; -3; -2)$', 'C. $M\'(-1; -3; 2)$', 'D. $M\'(-1; 3; -2)$'],
      correctAnswer: 'A',
      points: 0.25,
      explanation: 'Đối xứng qua trục $Oz$ giữ nguyên $z$, đổi dấu $x$ và $y$: $M\'(-1; 3; 2)$.',
    },
    {
      id: 'mc_7',
      question: 'Trong không gian $Oxyz$, cho hai vectơ $\\vec{u} = (2; -1; 3)$ và $\\vec{v} = (1; 4; -2)$. Tích vô hướng $\\vec{u} \\cdot \\vec{v}$ bằng:',
      options: ['A. $4$', 'B. $0$', 'C. $-8$', 'D. $-4$'],
      correctAnswer: 'C',
      points: 0.25,
      explanation: '$\\vec{u} \\cdot \\vec{v} = 2 \\cdot 1 + (-1) \\cdot 4 + 3 \\cdot (-2) = 2 - 4 - 6 = -8$.',
    },
    {
      id: 'mc_8',
      question: 'Trong không gian $Oxyz$, cho $\\vec{u} = (1; 0; 2)$ và $\\vec{v} = (0; 1; -1)$. Tích có hướng $[\\vec{u}, \\vec{v}]$ là:',
      options: ['A. $(2; -1; 1)$', 'B. $(-2; 1; 1)$', 'C. $(-2; -1; 1)$', 'D. $(2; 1; -1)$'],
      correctAnswer: 'B',
      points: 0.25,
      explanation: '$[\\vec{u}, \\vec{v}] = (0\\cdot(-1) - 2\\cdot 1; 2\\cdot 0 - 1\\cdot(-1); 1\\cdot 1 - 0\\cdot 0) = (-2; 1; 1)$.',
    },
    {
      id: 'mc_9',
      question: 'Trong không gian $Oxyz$, cho mặt phẳng $(P): 3x - 2y + z - 7 = 0$. Một vectơ pháp tuyến của mặt phẳng $(P)$ là:',
      options: ['A. $\\vec{n} = (3; -2; 1)$', 'B. $\\vec{n} = (3; 2; 1)$', 'C. $\\vec{n} = (-2; 1; -7)$', 'D. $\\vec{n} = (3; -2; -7)$'],
      correctAnswer: 'A',
      points: 0.25,
      explanation: 'Các hệ số của $x, y, z$ trong phương trình mặt phẳng cho vectơ pháp tuyến $\\vec{n} = (3; -2; 1)$.',
    },
    {
      id: 'mc_10',
      question: 'Trong không gian $Oxyz$, mặt phẳng đi qua $M(1; 2; -1)$ và nhận $\\vec{n} = (2; -1; 3)$ làm vectơ pháp tuyến có phương trình là:',
      options: [
        'A. $2x - y + 3z - 3 = 0$',
        'B. $x + 2y - z + 3 = 0$',
        'C. $2x - y + 3z + 1 = 0$',
        'D. $2x - y + 3z + 3 = 0$',
      ],
      correctAnswer: 'D',
      points: 0.25,
      explanation: '$2(x - 1) - 1(y - 2) + 3(z + 1) = 0 \\iff 2x - y + 3z + 3 = 0$.',
    },
    {
      id: 'mc_11',
      question: 'Trong không gian $Oxyz$, mặt phẳng đi qua ba điểm $A(2; 0; 0), B(0; -3; 0), C(0; 0; 4)$ có phương trình là:',
      options: [
        'A. $\\frac{x}{2} + \\frac{y}{3} + \\frac{z}{4} = 1$',
        'B. $\\frac{x}{2} - \\frac{y}{3} + \\frac{z}{4} = 0$',
        'C. $\\frac{x}{2} - \\frac{y}{3} + \\frac{z}{4} = 1$',
        'D. $2x - 3y + 4z = 1$',
      ],
      correctAnswer: 'C',
      points: 0.25,
      explanation: 'Phương trình mặt phẳng theo đoạn chắn là $\\frac{x}{2} + \\frac{y}{-3} + \\frac{z}{4} = 1$.',
    },
    {
      id: 'mc_12',
      question: 'Trong không gian $Oxyz$, khoảng cách từ điểm $M(1; 2; -1)$ đến mặt phẳng $(P): 2x - y + 2z + 5 = 0$ bằng:',
      options: ['A. $3$', 'B. $1$', 'C. $\\frac{5}{3}$', 'D. $2$'],
      correctAnswer: 'B',
      points: 0.25,
      explanation: '$d(M, (P)) = \\frac{|2(1) - 2 + 2(-1) + 5|}{\\sqrt{2^2 + (-1)^2 + 2^2}} = \\frac{3}{3} = 1$.',
    },
    {
      id: 'mc_13',
      question: 'Trong không gian $Oxyz$, khoảng cách giữa hai mặt phẳng song song $(P): x + 2y - 2z + 1 = 0$ và $(Q): x + 2y - 2z - 5 = 0$ bằng:',
      options: ['A. $2$', 'B. $6$', 'C. $3$', 'D. $4$'],
      correctAnswer: 'A',
      points: 0.25,
      explanation: '$d((P), (Q)) = \\frac{|1 - (-5)|}{\\sqrt{1^2 + 2^2 + (-2)^2}} = \\frac{6}{3} = 2$.',
    },
    {
      id: 'mc_14',
      question: 'Trong không gian $Oxyz$, một vectơ chỉ phương của đường thẳng $d: \\frac{x - 1}{2} = \\frac{y + 3}{-1} = \\frac{z}{4}$ là:',
      options: ['A. $\\vec{u} = (1; -3; 0)$', 'B. $\\vec{u} = (2; 1; 4)$', 'C. $\\vec{u} = (2; -1; 4)$', 'D. $\\vec{u} = (-1; 3; 0)$'],
      correctAnswer: 'C',
      points: 0.25,
      explanation: 'Vectơ chỉ phương nằm ở mẫu số của phương trình chính tắc: $\\vec{u} = (2; -1; 4)$.',
    },
    {
      id: 'mc_15',
      question: 'Trong không gian $Oxyz$, đường thẳng đi qua $A(1; 0; -2)$ và có vectơ chỉ phương $\\vec{u} = (3; -2; 1)$ có phương trình tham số là:',
      options: [
        'A. $\\begin{cases} x = 3 + t \\\\ y = -2 \\\\ z = 1 - 2t \\end{cases}$',
        'B. $\\begin{cases} x = 1 + 3t \\\\ y = 2t \\\\ z = -2 + t \\end{cases}$',
        'C. $\\begin{cases} x = -1 + 3t \\\\ y = -2t \\\\ z = 2 + t \\end{cases}$',
        'D. $\\begin{cases} x = 1 + 3t \\\\ y = -2t \\\\ z = -2 + t \\end{cases}$',
      ],
      correctAnswer: 'D',
      points: 0.25,
      explanation: 'Áp dụng dạng $x = x_0 + at, y = y_0 + bt, z = z_0 + ct$ ta được $x = 1 + 3t, y = -2t, z = -2 + t$.',
    },
    {
      id: 'mc_16',
      question: 'Trong không gian $Oxyz$, tọa độ giao điểm $M$ của đường thẳng $d: \\begin{cases} x = 1 + t \\\\ y = 2 - t \\\\ z = 1 + 2t \\end{cases}$ và mặt phẳng $(P): x + y + z - 6 = 0$ là:',
      options: ['A. $M(1; 2; 1)$', 'B. $M(2; 1; 3)$', 'C. $M(0; 3; -1)$', 'D. $M(3; 0; 5)$'],
      correctAnswer: 'B',
      points: 0.25,
      explanation: 'Thay vào $(P)$: $(1+t) + (2-t) + (1+2t) - 6 = 0 \\iff 2t - 2 = 0 \\iff t = 1 \\implies M(2; 1; 3)$.',
    },
    {
      id: 'mc_17',
      question: 'Trong không gian $Oxyz$, mặt cầu $(S): (x + 2)^2 + (y - 1)^2 + (z - 3)^2 = 25$ có tâm $I$ và bán kính $R$ là:',
      options: ['A. $I(-2; 1; 3), R = 5$', 'B. $I(2; -1; -3), R = 5$', 'C. $I(-2; 1; 3), R = 25$', 'D. $I(2; -1; -3), R = 25$'],
      correctAnswer: 'A',
      points: 0.25,
      explanation: 'Tâm $I(-2; 1; 3)$ và bán kính $R = \\sqrt{25} = 5$.',
    },
    {
      id: 'mc_18',
      question: 'Trong không gian $Oxyz$, mặt cầu có phương trình $x^2 + y^2 + z^2 - 2x + 4y - 6z + 5 = 0$ có bán kính bằng:',
      options: ['A. $9$', 'B. $\\sqrt{5}$', 'C. $3$', 'D. $5$'],
      correctAnswer: 'C',
      points: 0.25,
      explanation: 'Tâm $I(1; -2; 3)$, $R = \\sqrt{1^2 + (-2)^2 + 3^2 - 5} = \\sqrt{1 + 4 + 9 - 5} = 3$.',
    },
    {
      id: 'mc_19',
      question: 'Trong không gian $Oxyz$, côsin của góc giữa hai mặt phẳng $(P): x + 2y + 2z - 1 = 0$ và $(Q): 2x - y + 2z + 3 = 0$ bằng:',
      options: ['A. $\\frac{2}{9}$', 'B. $\\frac{5}{9}$', 'C. $\\frac{1}{3}$', 'D. $\\frac{4}{9}$'],
      correctAnswer: 'D',
      points: 0.25,
      explanation: '$\\cos\\alpha = \\frac{|1\\cdot 2 + 2\\cdot(-1) + 2\\cdot 2|}{\\sqrt{1+4+4}\\cdot\\sqrt{4+1+4}} = \\frac{4}{3\\cdot 3} = \\frac{4}{9}$.',
    },
    {
      id: 'mc_20',
      question: 'Trong không gian $Oxyz$, mặt cầu tâm $I(1; -1; 2)$ và tiếp xúc với mặt phẳng $(P): x + 2y - 2z + 3 = 0$ có bán kính bằng:',
      options: ['A. $\\frac{4}{3}$', 'B. $\\frac{2}{3}$', 'C. $2$', 'D. $\\frac{1}{3}$'],
      correctAnswer: 'B',
      points: 0.25,
      explanation: 'Vì mặt cầu tiếp xúc $(P)$ nên $R = d(I, (P)) = \\frac{|1 + 2(-1) - 2(2) + 3|}{\\sqrt{1 + 4 + 4}} = \\frac{|-2|}{3} = \\frac{2}{3}$.',
    },
  ];

  const trueFalseQuestions: TrueFalseQuestion[] = [
    {
      id: 'tf_1',
      prompt: 'Trong không gian $Oxyz$, cho bốn điểm $A(1; 0; 0), B(0; 2; 0), C(0; 0; 3)$ và $D(1; 2; 3)$. Xét tính đúng/sai của các mệnh đề sau:',
      pointsPerSub: 0.25,
      items: [
        { key: 'a', statement: 'Mặt phẳng $(ABC)$ có phương trình theo đoạn chắn là $\\frac{x}{1} + \\frac{y}{2} + \\frac{z}{3} = 1$.', isCorrect: true },
        { key: 'b', statement: 'Một vectơ pháp tuyến của mặt phẳng $(ABC)$ là $\\vec{n} = (6; 3; 2)$.', isCorrect: true },
        { key: 'c', statement: 'Điểm $D(1; 2; 3)$ thuộc mặt phẳng $(ABC)$.', isCorrect: false },
        { key: 'd', statement: 'Bốn điểm $A, B, C, D$ tạo thành một tứ diện.', isCorrect: true },
      ],
    },
    {
      id: 'tf_2',
      prompt: 'Trong không gian $Oxyz$, cho đường thẳng $d: \\frac{x - 1}{2} = \\frac{y + 1}{-1} = \\frac{z - 2}{2}$ và mặt phẳng $(P): 2x + 2y - z + 3 = 0$. Xét các khẳng định sau:',
      pointsPerSub: 0.25,
      items: [
        { key: 'a', statement: 'Đường thẳng $d$ có vectơ chỉ phương $\\vec{u} = (2; -1; 2)$ và mặt phẳng $(P)$ có vectơ pháp tuyến $\\vec{n} = (2; 2; -1)$.', isCorrect: true },
        { key: 'b', statement: 'Ta có $\\vec{u} \\cdot \\vec{n} = 0$.', isCorrect: true },
        { key: 'c', statement: 'Điểm $M(1; -1; 2)$ thuộc cả đường thẳng $d$ và mặt phẳng $(P)$.', isCorrect: false },
        { key: 'd', statement: 'Đường thẳng $d$ song song với mặt phẳng $(P)$ và khoảng cách từ $d$ đến $(P)$ bằng $\\frac{1}{3}$.', isCorrect: true },
      ],
    },
    {
      id: 'tf_3',
      prompt: 'Trong không gian $Oxyz$, cho mặt cầu $(S): x^2 + y^2 + z^2 - 4x + 2y - 6z + 5 = 0$. Xét các mệnh đề sau:',
      pointsPerSub: 0.25,
      items: [
        { key: 'a', statement: 'Tâm của mặt cầu $(S)$ có tọa độ là $I(2; -1; 3)$.', isCorrect: true },
        { key: 'b', statement: 'Bán kính của mặt cầu $(S)$ bằng $R = 3$.', isCorrect: true },
        { key: 'c', statement: 'Điểm $M(2; -1; 0)$ nằm trên mặt cầu $(S)$.', isCorrect: true },
        { key: 'd', statement: 'Mặt phẳng $(Oxy)$ cắt mặt cầu $(S)$ theo giao tuyến là đường tròn có bán kính $r = 3$.', isCorrect: false },
      ],
    },
    {
      id: 'tf_4',
      prompt: 'Trong không gian $Oxyz$, cho ba điểm $A(1; 2; -1), B(3; 0; 1)$ và $C(2; -1; 2)$. Xét tính đúng/sai:',
      pointsPerSub: 0.25,
      items: [
        { key: 'a', statement: 'Trung điểm của đoạn thẳng $AB$ là $M(2; 1; 0)$.', isCorrect: true },
        { key: 'b', statement: 'Tích vô hướng $\\overrightarrow{AB} \\cdot \\overrightarrow{AC} = 14$.', isCorrect: true },
        { key: 'c', statement: 'Độ dài đoạn thẳng $AB$ bằng $2\\sqrt{3}$.', isCorrect: true },
        { key: 'd', statement: 'Ba điểm $A, B, C$ thẳng hàng.', isCorrect: false },
      ],
    },
  ];

  const oxyzEssayQuestions: EssayQuestion[] = [
    {
      id: 'essay_oxyz_1',
      type: 'essay',
      question: 'Trong không gian với hệ tọa độ $Oxyz$, cho điểm $A(1; 2; -1)$ và mặt phẳng $(P): x + y - 2z + 3 = 0$. Tìm tọa độ hình chiếu vuông góc $H$ của điểm $A$ lên mặt phẳng $(P)$ và viết phương trình mặt cầu có tâm $A$ tiếp xúc với mặt phẳng $(P)$.',
      maxPoints: 1.5,
      shortAnswerKey: '6',
      rubric: [
        { step: 'Bước 1 (0.5 điểm)', description: 'Đường thẳng qua $A$ vuông góc với $(P)$ có PT: $x = 1 + t, y = 2 + t, z = -1 - 2t$. Thay vào $(P)$ tìm $t = -1 \\implies H(0; 1; 1)$.', points: 0.5 },
        { step: 'Bước 2 (0.5 điểm)', description: 'Khoảng cách $R = AH = \\sqrt{(0-1)^2 + (1-2)^2 + (1+1)^2} = \\sqrt{6}$.', points: 0.5 },
        { step: 'Bước 3 (0.5 điểm)', description: 'Phương trình mặt cầu tâm $A$: $(x - 1)^2 + (y - 2)^2 + (z + 1)^2 = 6$.', points: 0.5 },
      ],
    },
    {
      id: 'essay_oxyz_2',
      type: 'essay',
      question: 'Trong không gian $Oxyz$, cho ba điểm $A(1; 0; -1), B(2; 3; 0), C(0; 1; 2)$ và đường thẳng $\\Delta: \\frac{x - 1}{1} = \\frac{y}{-1} = \\frac{z + 2}{2}$. Viết phương trình tổng quát mặt phẳng $(ABC)$ và tìm tọa độ giao điểm của $\\Delta$ với $(ABC)$.',
      maxPoints: 1.5,
      shortAnswerKey: '0.2',
      rubric: [
        { step: 'Bước 1 (0.5 điểm)', description: 'Tính $\\overrightarrow{AB} = (1; 3; 1), \\overrightarrow{AC} = (-1; 1; 3)$ và $[\\overrightarrow{AB}, \\overrightarrow{AC}] = (8; -4; 4) = 4(2; -1; 1)$.', points: 0.5 },
        { step: 'Bước 2 (0.5 điểm)', description: 'Phương trình mặt phẳng $(ABC)$: $2(x - 1) - y + (z + 1) = 0 \\iff 2x - y + z - 1 = 0$.', points: 0.5 },
        { step: 'Bước 3 (0.5 điểm)', description: 'Thay tham số $x = 1 + t, y = -t, z = -2 + 2t$ vào $(ABC)$ tìm được $t = \\frac{1}{5} \\implies M\\left(\\frac{6}{5}; -\\frac{1}{5}; -\\frac{8}{5}\\right)$.', points: 0.5 },
      ],
    },
  ];

  const oxyzShortAnswers: EssayQuestion[] = [
    {
      id: 'short_1',
      type: 'short_answer',
      question: 'Trong không gian $Oxyz$, tính khoảng cách từ điểm $A(1; 2; 3)$ đến mặt phẳng $(P): 2x - 2y + z + 5 = 0$.',
      maxPoints: 0.5,
      shortAnswerKey: '2',
      rubric: [{ step: 'Bước 1', description: '$d = \\frac{|2(1) - 2(2) + 3 + 5|}{\\sqrt{2^2 + (-2)^2 + 1^2}} = \\frac{6}{3} = 2$.', points: 0.5 }],
    },
    {
      id: 'short_2',
      type: 'short_answer',
      question: 'Trong không gian $Oxyz$, mặt cầu $(S)$ đi qua $4$ điểm $O(0;0;0), A(2;0;0), B(0;4;0), C(0;0;6)$ có bán kính $R$ bằng bao nhiêu? (Làm tròn đến hàng phần trăm).',
      maxPoints: 0.5,
      shortAnswerKey: '3.74',
      rubric: [{ step: 'Bước 1', description: 'Tâm $I(1; 2; 3)$, bán kính $R = \\sqrt{1 + 4 + 9} = \\sqrt{14} \\approx 3.74$.', points: 0.5 }],
    },
    {
      id: 'short_3',
      type: 'short_answer',
      question: 'Trong không gian $Oxyz$, mặt phẳng $(P)$ đi qua $M(1; -2; 3)$ và song song với mặt phẳng $(Q): 2x + y - 2z + 5 = 0$ có phương trình $2x + by + cz + d = 0$. Giá trị của biểu thức $T = b + c + d$ bằng bao nhiêu?',
      maxPoints: 0.5,
      shortAnswerKey: '5',
      rubric: [{ step: 'Bước 1', description: '$(P): 2(x - 1) + (y + 2) - 2(z - 3) = 0 \\iff 2x + y - 2z + 6 = 0 \\implies T = 1 - 2 + 6 = 5$.', points: 0.5 }],
    },
    {
      id: 'short_4',
      type: 'short_answer',
      question: 'Trong không gian $Oxyz$, hình chiếu vuông góc của điểm $A(3; -1; 5)$ lên đường thẳng $d: \\frac{x - 1}{2} = \\frac{y}{1} = \\frac{z - 2}{1}$ là điểm $H(a; b; c)$. Tổng $S = a + b + c$ bằng bao nhiêu?',
      maxPoints: 0.5,
      shortAnswerKey: '7',
      rubric: [{ step: 'Bước 1', description: '$H(1 + 2t; t; 2 + t)$. Từ $\\overrightarrow{AH} \\cdot \\vec{u}_d = 0 \\implies 6t - 6 = 0 \\implies t = 1 \\implies H(3; 1; 3), S = 7$.', points: 0.5 }],
    },
    {
      id: 'short_5',
      type: 'short_answer',
      question: 'Trong không gian $Oxyz$, cho hai mặt phẳng $(P): x + 2y - 2z + 3 = 0$ và $(Q): 2x - y + 2z - 1 = 0$. Tính $\\cos\\varphi$ với $\\varphi$ là góc giữa hai mặt phẳng $(P)$ và $(Q)$ (làm tròn kết quả đến hàng phần trăm).',
      maxPoints: 0.5,
      shortAnswerKey: '0.44',
      rubric: [{ step: 'Bước 1', description: '$\\cos\\varphi = \\frac{|1\\cdot 2 + 2(-1) + (-2)(2)|}{3 \\cdot 3} = \\frac{4}{9} \\approx 0.44$.', points: 0.5 }],
    },
    {
      id: 'short_6',
      type: 'short_answer',
      question: 'Trong không gian $Oxyz$, cho hai điểm $A(1; -2; 3)$ và $B(5; 2; 1)$. Bán kính của mặt cầu có đường kính $AB$ bằng bao nhiêu?',
      maxPoints: 0.5,
      shortAnswerKey: '3',
      rubric: [{ step: 'Bước 1', description: '$AB = \\sqrt{4^2 + 4^2 + (-2)^2} = \\sqrt{36} = 6 \\implies R = \\frac{AB}{2} = 3$.', points: 0.5 }],
    },
  ];

  const essays: EssayQuestion[] = part3Type === 'short_answer' ? oxyzShortAnswers : oxyzEssayQuestions;

  return {
    id: `exam-${Date.now()}`,
    title: examTitle,
    examCode,
    grade: '12',
    durationMinutes: 45,
    totalPoints: 10,
    textbook,
    topic: cleanTopic,
    createdAt: new Date().toISOString().split('T')[0],
    part3Type,
    multipleChoice,
    trueFalseQuestions,
    essays,
    part4: oxyzEssayQuestions,
  };
}

function buildGrade12FunctionsExam(
  part3Type: 'short_answer' | 'essay',
  textbook: string,
  suffix: number,
  fileName: string,
  topic: string = ''
): Exam {
  const examCode = `HAMSO12-${suffix}`;
  const cleanTopic = topic && !topic.includes('Tích phân') && !topic.includes('Oxyz') ? topic : 'Khảo Sát Hàm Số & Ứng Dụng Đạo Hàm';
  const examTitle = fileName
    ? `ĐỀ KIỂM TRA CHUYÊN ĐỀ HÀM SỐ LỚP 12 - (${cleanTopic.toUpperCase()})`
    : `ĐỀ KIỂM TRA MÔN TOÁN LỚP 12 - ${cleanTopic.toUpperCase()}`;

  const multipleChoice: MultipleChoiceQuestion[] = [
    {
      id: 'mc_1',
      question: 'Cho hàm số $y = f(x)$ có đạo hàm $f\'(x) = x(x - 1)(x + 2)^2$. Số điểm cực trị của hàm số là:',
      options: ['A. $2$', 'B. $3$', 'C. $1$', 'D. $0$'],
      correctAnswer: 'A',
      points: 0.25,
      explanation: 'Đạo hàm $f\'(x)$ đổi dấu khi qua hai nghiệm bội lẻ $x = 0$ và $x = 1$. Nghiệm $x = -2$ là nghiệm bội chẵn nên không phải điểm cực trị.',
    },
    {
      id: 'mc_2',
      question: 'Đường tiệm cận đứng của đồ thị hàm số $y = \\dfrac{2x - 3}{x + 1}$ là đường thẳng:',
      options: ['A. $x = -1$', 'B. $y = 2$', 'C. $x = 1$', 'D. $y = -3$'],
      correctAnswer: 'A',
      points: 0.25,
      explanation: 'Vì $\\lim_{x \\to -1^+} y = -\\infty$ và $\\lim_{x \\to -1^-} y = +\\infty$ nên đường tiệm cận đứng là $x = -1$.',
    },
    {
      id: 'mc_3',
      question: 'Giá trị nhỏ nhất của hàm số $y = x^3 - 3x + 2$ trên đoạn $[0; 2]$ bằng:',
      options: ['A. $0$', 'B. $2$', 'C. $4$', 'D. $-2$'],
      correctAnswer: 'A',
      points: 0.25,
      explanation: '$y\' = 3x^2 - 3 = 0 \\iff x = 1 \\in [0; 2]$. Ta có $y(0) = 2$, $y(1) = 0$, $y(2) = 4$. Vậy $\\min_{[0;2]} y = 0$.',
    },
    {
      id: 'mc_4',
      question: 'Hàm số $y = x^3 - 3x^2 + 1$ nghịch biến trên khoảng nào dưới đây?',
      options: ['A. $(0; 2)$', 'B. $(-\\infty; 0)$', 'C. $(2; +\\infty)$', 'D. $(-1; 1)$'],
      correctAnswer: 'A',
      points: 0.25,
      explanation: '$y\' = 3x^2 - 6x < 0 \\iff 0 < x < 2$. Hàm số nghịch biến trên khoảng $(0; 2)$.',
    },
    {
      id: 'mc_5',
      question: 'Đồ thị hàm số $y = \\dfrac{x^2 - 2x + 3}{x - 1}$ có đường tiệm cận xiên là:',
      options: ['A. $y = x - 1$', 'B. $y = x + 1$', 'C. $y = 2x - 1$', 'D. $y = x$'],
      correctAnswer: 'A',
      points: 0.25,
      explanation: 'Ta có $\\dfrac{x^2 - 2x + 3}{x - 1} = x - 1 + \\dfrac{2}{x - 1}$. Khi $x \\to \\pm\\infty$, $\\dfrac{2}{x - 1} \\to 0$ nên tiệm cận xiên là $y = x - 1$.',
    },
    {
      id: 'mc_6',
      question: 'Đường tiệm cận ngang của đồ thị hàm số $y = \\dfrac{3x - 1}{2x + 5}$ là đường thẳng:',
      options: ['A. $y = \\dfrac{3}{2}$', 'B. $x = -\\dfrac{5}{2}$', 'C. $y = -\\dfrac{1}{5}$', 'D. $y = \\dfrac{2}{3}$'],
      correctAnswer: 'A',
      points: 0.25,
      explanation: '$\\lim_{x \\to \\pm\\infty} \\dfrac{3x - 1}{2x + 5} = \\dfrac{3}{2}$ nên đường tiệm cận ngang là $y = \\dfrac{3}{2}$.',
    },
    {
      id: 'mc_7',
      question: 'Cho hàm số $y = -x^3 + 3x^2 - 4$. Giá trị cực đại của hàm số bằng:',
      options: ['A. $0$', 'B. $-4$', 'C. $2$', 'D. $4$'],
      correctAnswer: 'A',
      points: 0.25,
      explanation: '$y\' = -3x^2 + 6x = 0 \\iff x = 0$ hoặc $x = 2$. Đạo hàm đổi dấu từ âm sang dương qua $0$ và từ dương sang âm qua $2$, nên $y_{CĐ} = y(2) = -8 + 12 - 4 = 0$.',
    },
    {
      id: 'mc_8',
      question: 'Cho hàm số $y = f(x)$ có bảng biến thiên như hình vẽ. Hàm số đồng biến trên khoảng nào dưới đây?',
      options: ['A. $(-1; 1)$', 'B. $(-\\infty; -1)$', 'C. $(1; +\\infty)$', 'D. $(-1; +\\infty)$'],
      correctAnswer: 'A',
      points: 0.25,
      visualType: 'variation_table_cubic',
      explanation: 'Dựa vào bảng biến thiên, trên khoảng $(-1; 1)$ đạo hàm mang dấu dương và đồ thị đi lên nên hàm số đồng biến.',
    },
    {
      id: 'mc_9',
      question: 'Cho hàm số bậc ba $y = f(x)$ có đồ thị như hình vẽ. Số nghiệm thực phân biệt của phương trình $f(x) = 1$ là:',
      options: ['A. $3$', 'B. $2$', 'C. $1$', 'D. $0$'],
      correctAnswer: 'A',
      points: 0.25,
      visualType: 'plot_cubic',
      explanation: 'Đường thẳng $y = 1$ cắt đồ thị hàm số bậc ba tại $3$ điểm phân biệt.',
    },
    {
      id: 'mc_10',
      question: 'Hàm số $y = \\dfrac{x + 2}{x - 1}$ có tính chất đơn điệu nào sau đây?',
      options: [
        'A. Nghịch biến trên mỗi khoảng $(-\\infty; 1)$ và $(1; +\\infty)$',
        'B. Đồng biến trên $\\mathbb{R} \\setminus \\{1\\}$',
        'C. Nghịch biến trên $\\mathbb{R}$',
        'D. Đồng biến trên mỗi khoảng $(-\\infty; 1)$ và $(1; +\\infty)$',
      ],
      correctAnswer: 'A',
      points: 0.25,
      explanation: '$y\' = \\dfrac{-1 - 2}{(x - 1)^2} = \\dfrac{-3}{(x - 1)^2} < 0$ với mọi $x \\ne 1$, nên hàm số nghịch biến trên từng khoảng xác định.',
    },
    {
      id: 'mc_11',
      question: 'Giá trị lớn nhất của hàm số $y = \\dfrac{2x + 1}{x + 2}$ trên đoạn $[0; 2]$ bằng:',
      options: ['A. $\\dfrac{5}{4}$', 'B. $\\dfrac{1}{2}$', 'C. $2$', 'D. $1$'],
      correctAnswer: 'A',
      points: 0.25,
      explanation: '$y\' = \\dfrac{3}{(x + 2)^2} > 0$ nên hàm số đồng biến trên $[0; 2]$. Vậy $\\max_{[0;2]} y = y(2) = \\dfrac{5}{4}$.',
    },
    {
      id: 'mc_12',
      question: 'Tổng số đường tiệm cận đứng và tiệm cận ngang của đồ thị hàm số $y = \\dfrac{x + 1}{x^2 - 1}$ là:',
      options: ['A. $2$', 'B. $3$', 'C. $1$', 'D. $0$'],
      correctAnswer: 'A',
      points: 0.25,
      explanation: 'Rút gọn $y = \\dfrac{1}{x - 1}$ ($x \\ne -1$). Đồ thị có $1$ TCĐ là $x = 1$ và $1$ TCN là $y = 0$. Tổng cộng $2$ đường tiệm cận.',
    },
    {
      id: 'mc_13',
      question: 'Cho hàm số $y = x^4 - 2x^2 + 3$. Số điểm cực tiểu của hàm số đã cho là:',
      options: ['A. $2$', 'B. $1$', 'C. $3$', 'D. $0$'],
      correctAnswer: 'A',
      points: 0.25,
      explanation: '$y\' = 4x^3 - 4x = 0 \\iff x = 0, x = \\pm 1$. Vì $a = 1 > 0$ nên hàm trùng phương đạt cực tiểu tại $x = -1$ và $x = 1$ ($2$ điểm cực tiểu).',
    },
    {
      id: 'mc_14',
      question: 'Tâm đối xứng của đồ thị hàm số phân thức $y = \\dfrac{3x - 2}{x + 4}$ có tọa độ là:',
      options: ['A. $I(-4; 3)$', 'B. $I(4; 3)$', 'C. $I(-4; -2)$', 'D. $I(3; -4)$'],
      correctAnswer: 'A',
      points: 0.25,
      explanation: 'Tâm đối xứng là giao điểm hai tiệm cận $x = -4$ và $y = 3$, nên $I(-4; 3)$.',
    },
    {
      id: 'mc_15',
      question: 'Tìm tất cả giá trị của tham số $m$ để hàm số $y = x^3 - 3mx^2 + 3(m^2 - 1)x$ đạt cực đại tại $x = 1$:',
      options: ['A. $m = 2$', 'B. $m = 0$', 'C. $m = 1$', 'D. $m = -2$'],
      correctAnswer: 'A',
      points: 0.25,
      explanation: '$y\'(1) = 3 - 6m + 3m^2 - 3 = 3m^2 - 6m = 0 \\iff m = 0$ hoặc $m = 2$. Thử $y\'\'(1) = 6 - 6m < 0 \\iff m > 1 \\implies m = 2$.',
    },
    {
      id: 'mc_16',
      question: 'Cho hàm số $y = \\sqrt{8 - x^2}$. Giá trị lớn nhất của hàm số bằng:',
      options: ['A. $2\\sqrt{2}$', 'B. $8$', 'C. $4$', 'D. $0$'],
      correctAnswer: 'A',
      points: 0.25,
      explanation: 'Tập xác định $D = [-2\\sqrt{2}; 2\\sqrt{2}]$. Vì $8 - x^2 \\le 8$ với mọi $x \\in D$, nên $\\max y = \\sqrt{8} = 2\\sqrt{2}$ tại $x = 0$.',
    },
    {
      id: 'mc_17',
      question: 'Đồ thị hàm số $y = \\dfrac{x^2 + 2x - 2}{x - 1}$ có tâm đối xứng là giao điểm của hai đường tiệm cận. Tung độ của tâm đối xứng là:',
      options: ['A. $4$', 'B. $1$', 'C. $3$', 'D. $-2$'],
      correctAnswer: 'A',
      points: 0.25,
      explanation: 'Ta có $y = x + 3 + \\dfrac{1}{x - 1}$, suy ra TCĐ $x = 1$ và TCX $y = x + 3$. Giao điểm $I(1; 4)$ có tung độ bằng $4$.',
    },
    {
      id: 'mc_18',
      question: 'Phương trình tiếp tuyến của đồ thị hàm số $y = x^3 - 2x + 3$ tại điểm có hoành độ $x_0 = 1$ là:',
      options: ['A. $y = x + 1$', 'B. $y = x - 1$', 'C. $y = 3x - 1$', 'D. $y = x + 2$'],
      correctAnswer: 'A',
      points: 0.25,
      explanation: '$y(1) = 2$, $y\'(x) = 3x^2 - 2 \\implies y\'(1) = 1$. Phương trình tiếp tuyến: $y = 1(x - 1) + 2 = x + 1$.',
    },
    {
      id: 'mc_19',
      question: 'Cho hàm số $y = \\dfrac{x - m}{x + 2}$ đồng biến trên từng khoảng xác định khi và chỉ khi:',
      options: ['A. $m > -2$', 'B. $m < -2$', 'C. $m \\ge -2$', 'D. $m \\le -2$'],
      correctAnswer: 'A',
      points: 0.25,
      explanation: '$y\' = \\dfrac{2 + m}{(x + 2)^2}$. Để hàm số đồng biến trên từng khoảng xác định thì $2 + m > 0 \\iff m > -2$.',
    },
    {
      id: 'mc_20',
      question: 'Giá trị cực tiểu của hàm số $y = x + \\dfrac{4}{x}$ trên khoảng $(0; +\\infty)$ bằng:',
      options: ['A. $4$', 'B. $2$', 'C. $-4$', 'D. $5$'],
      correctAnswer: 'A',
      points: 0.25,
      explanation: 'Trên $(0; +\\infty)$, $y\' = 1 - \\dfrac{4}{x^2} = 0 \\iff x = 2$. Vậy $y_{CT} = y(2) = 2 + 2 = 4$.',
    },
  ];

  const trueFalseQuestions: TrueFalseQuestion[] = [
    {
      id: 'tf_1',
      prompt: 'Cho hàm số $y = f(x) = \\dfrac{2x - 1}{x + 1}$ có đồ thị $(C)$. Xét tính đúng sai của các khẳng định sau:',
      pointsPerSub: 0.25,
      visualType: 'plot_rational',
      items: [
        { key: 'a', statement: 'Đồ thị $(C)$ có tiệm cận đứng là $x = -1$ và tiệm cận ngang là $y = 2$.', isCorrect: true, explanation: '$\\lim_{x \\to -1} y = \\infty$ và $\\lim_{x \\to \\infty} y = 2$.' },
        { key: 'b', statement: 'Hàm số đồng biến trên từng khoảng xác định $(-\\infty; -1)$ và $(-1; +\\infty)$.', isCorrect: true, explanation: '$y\' = \\dfrac{3}{(x + 1)^2} > 0, \\forall x \\ne -1$.' },
        { key: 'c', statement: 'Giao điểm $I(-1; 2)$ của hai đường tiệm cận là tâm đối xứng của đồ thị $(C)$.', isCorrect: true, explanation: 'Tính chất đồ thị hàm phân thức bậc nhất trên bậc nhất.' },
        { key: 'd', statement: 'Tiếp tuyến của $(C)$ tại điểm có hoành độ $x = 0$ có hệ số góc bằng $1$.', isCorrect: false, explanation: 'Hệ số góc $k = y\'(0) = \\dfrac{3}{(0 + 1)^2} = 3 \\ne 1$.' },
      ],
    },
    {
      id: 'tf_2',
      prompt: 'Cho hàm số bậc ba $y = f(x) = x^3 - 3x^2 + 2$ có đồ thị $(C)$. Xét các mệnh đề sau:',
      pointsPerSub: 0.25,
      items: [
        { key: 'a', statement: 'Hàm số đồng biến trên các khoảng $(-\\infty; 0)$ và $(2; +\\infty)$.', isCorrect: true, explanation: '$f\'(x) = 3x^2 - 6x > 0 \\iff x < 0$ hoặc $x > 2$.' },
        { key: 'b', statement: 'Hàm số đạt cực đại tại $x = 0$ với $y_{CĐ} = 2$ và đạt cực tiểu tại $x = 2$ với $y_{CT} = -2$.', isCorrect: true, explanation: 'Thay $x = 0, x = 2$ vào $f(x)$ và xét dấu $f\'(x)$.' },
        { key: 'c', statement: 'Giá trị lớn nhất của hàm số trên đoạn $[-1; 2]$ bằng $2$.', isCorrect: true, explanation: '$f(-1) = -2$, $f(0) = 2$, $f(2) = -2$, nên $\\max_{[-1;2]} f(x) = 2$.' },
        { key: 'd', statement: 'Điểm uốn của đồ thị $(C)$ là điểm $U(1; 2)$.', isCorrect: false, explanation: '$f\'\'(x) = 6x - 6 = 0 \\iff x = 1 \\implies f(1) = 0$, tâm đối xứng là $U(1; 0)$.' },
      ],
    },
    {
      id: 'tf_3',
      prompt: 'Cho hàm số $y = f(x) = \\dfrac{x^2 - 2x + 2}{x - 1}$ có đồ thị $(C)$. Xét tính đúng sai của các nhận định sau:',
      pointsPerSub: 0.25,
      items: [
        { key: 'a', statement: 'Tập xác định của hàm số là $\\mathcal{D} = \\mathbb{R} \\setminus \\{1\\}$.', isCorrect: true, explanation: 'Mẫu số $x - 1 \\ne 0 \\iff x \\ne 1$.' },
        { key: 'b', statement: 'Đồ thị hàm số có tiệm cận đứng $x = 1$ và tiệm cận xiên $y = x - 1$.', isCorrect: true, explanation: '$f(x) = x - 1 + \\dfrac{1}{x - 1}$.' },
        { key: 'c', statement: 'Hàm số đạt cực tiểu tại $x = 2$ và cực đại tại $x = 0$.', isCorrect: true, explanation: '$f\'(x) = 1 - \\dfrac{1}{(x - 1)^2} = 0 \\iff x = 0$ hoặc $x = 2$; $f\'$ đổi dấu $(+)$ sang $(-)$ tại $0$ và $(-)$ sang $(+)$ tại $2$.' },
        { key: 'd', statement: 'Giá trị nhỏ nhất của hàm số trên khoảng $(1; +\\infty)$ bằng $1$.', isCorrect: false, explanation: 'Trên $(1; +\\infty)$, $f(x) \\ge f(2) = 2$, giá trị nhỏ nhất là $2$.' },
      ],
    },
    {
      id: 'tf_4',
      prompt: 'Chi phí để sản xuất $x$ sản phẩm mỗi ngày ($1 \\le x \\le 100$) của một xưởng được cho bởi hàm số $C(x) = x^2 + 20x + 400$ (nghìn đồng). Chi phí trung bình cho mỗi sản phẩm là $\\overline{C}(x) = \\dfrac{C(x)}{x}$. Xét các khẳng định sau:',
      pointsPerSub: 0.25,
      items: [
        { key: 'a', statement: 'Hàm chi phí trung bình là $\\overline{C}(x) = x + 20 + \\dfrac{400}{x}$.', isCorrect: true, explanation: 'Chia từng hạng tử của $C(x)$ cho $x$.' },
        { key: 'b', statement: 'Đạo hàm của hàm số $\\overline{C}(x)$ là $\\overline{C}\'(x) = 1 - \\dfrac{400}{x^2}$.', isCorrect: true, explanation: 'Áp dụng công thức đạo hàm cơ bản.' },
        { key: 'c', statement: 'Chi phí trung bình đạt giá trị nhỏ nhất khi xưởng sản xuất $x = 20$ sản phẩm mỗi ngày.', isCorrect: true, explanation: '$\\overline{C}\'(x) = 0 \\iff x = 20 \\in [1; 100]$ và $\\overline{C}\'$ đổi dấu từ âm sang dương.' },
        { key: 'd', statement: 'Giá trị nhỏ nhất của chi phí trung bình bằng $50$ nghìn đồng/sản phẩm.', isCorrect: false, explanation: '$\\overline{C}(20) = 20 + 20 + 20 = 60$ nghìn đồng.' },
      ],
    },
  ];

  const fnShortAnswers: EssayQuestion[] = [
    {
      id: 'short_1',
      type: 'short_answer',
      question: 'Cho hàm số $y = x^3 - 3x^2 + 2$ có đồ thị $(C)$ với hai điểm cực trị là $A$ và $B$. Tính bình phương độ dài đoạn thẳng $AB$ (tức tính $AB^2$).',
      maxPoints: 0.5,
      shortAnswerKey: '20',
      rubric: [{ step: 'Bước 1', description: 'Hai điểm cực trị là $A(0; 2)$ và $B(2; -2) \\implies AB^2 = (2 - 0)^2 + (-2 - 2)^2 = 4 + 16 = 20$.', points: 0.5 }],
    },
    {
      id: 'short_2',
      type: 'short_answer',
      question: 'Tìm giá trị nhỏ nhất của hàm số $y = x + \\dfrac{9}{x}$ trên đoạn $[1; 4]$.',
      maxPoints: 0.5,
      shortAnswerKey: '6',
      rubric: [{ step: 'Bước 1', description: '$y\' = 1 - \\dfrac{9}{x^2} = 0 \\iff x = 3 \\in [1; 4]$. Ta có $y(1) = 10, y(3) = 6, y(4) = 6.25 \\implies \\min = 6$.', points: 0.5 }],
    },
    {
      id: 'short_3',
      type: 'short_answer',
      question: 'Đồ thị hàm số $y = \\dfrac{x^2 + 3x + 5}{x + 1}$ có đường tiệm cận xiên là $y = ax + b$. Tính giá trị biểu thức $T = a + 2b$.',
      maxPoints: 0.5,
      shortAnswerKey: '5',
      rubric: [{ step: 'Bước 1', description: '$y = x + 2 + \\dfrac{3}{x + 1} \\implies a = 1, b = 2 \\implies T = 1 + 2(2) = 5$.', points: 0.5 }],
    },
    {
      id: 'short_4',
      type: 'short_answer',
      question: 'Có bao nhiêu giá trị nguyên của tham số $m$ để hàm số $y = \\dfrac{1}{3}x^3 - mx^2 + (2m + 3)x + 1$ đồng biến trên $\\mathbb{R}$?',
      maxPoints: 0.5,
      shortAnswerKey: '5',
      rubric: [{ step: 'Bước 1', description: '$y\' = x^2 - 2mx + 2m + 3 \\ge 0, \\forall x \\in \\mathbb{R} \\iff \\Delta\' = m^2 - 2m - 3 \\le 0 \\iff -1 \\le m \\le 3$. Có $5$ giá trị nguyên: $-1, 0, 1, 2, 3$.', points: 0.5 }],
    },
    {
      id: 'short_5',
      type: 'short_answer',
      question: 'Từ một tấm tôn hình vuông cạnh $12$ cm, người ta cắt ở bốn góc bốn hình vuông bằng nhau cạnh $x$ ($0 < x < 6$) rồi gập lên thành một cái hộp không nắp có thể tích $V(x) = x(12 - 2x)^2$. Tìm $x$ (cm) để thể tích của hộp là lớn nhất.',
      maxPoints: 0.5,
      shortAnswerKey: '2',
      rubric: [{ step: 'Bước 1', description: '$V\'(x) = (12 - 2x)(12 - 6x) = 0 \\iff x = 2 \\in (0; 6)$. Tại $x = 2$, $V$ đạt giá trị lớn nhất $V(2) = 128\\text{ cm}^3$.', points: 0.5 }],
    },
    {
      id: 'short_6',
      type: 'short_answer',
      question: 'Tìm tổng số đường tiệm cận đứng và tiệm cận ngang của đồ thị hàm số $y = \\dfrac{x - 1}{x^2 - 4}$.',
      maxPoints: 0.5,
      shortAnswerKey: '3',
      rubric: [{ step: 'Bước 1', description: 'Đồ thị có $2$ tiệm cận đứng $x = 2, x = -2$ và $1$ tiệm cận ngang $y = 0$. Tổng cộng $3$ tiệm cận.', points: 0.5 }],
    },
  ];

  const fnEssayQuestions: EssayQuestion[] = [
    {
      id: 'essay_fn_1',
      type: 'essay',
      question: 'Cho hàm số $y = f(x) = x^3 - 3x^2 + 2$. Khảo sát sự biến thiên, tìm cực trị và tìm tất cả các giá trị thực của tham số $m$ để phương trình $|x^3 - 3x^2 + 2| = m$ có đúng $6$ nghiệm thực phân biệt.',
      maxPoints: 1.5,
      shortAnswerKey: '0 < m < 2',
      rubric: [
        { step: 'Bước 1 (0.5 điểm)', description: 'Tính $y\' = 3x^2 - 6x = 0 \\iff x = 0$ ($y_{CĐ} = 2$) hoặc $x = 2$ ($y_{CT} = -2$).', points: 0.5 },
        { step: 'Bước 2 (0.5 điểm)', description: 'Suy ra đồ thị $y = |f(x)|$ bằng cách giữ nguyên phần trên $Ox$ và lấy đối xứng phần dưới $Ox$ lên trên.', points: 0.5 },
        { step: 'Bước 3 (0.5 điểm)', description: 'Đường thẳng $y = m$ cắt đồ thị tại $6$ điểm phân biệt khi và chỉ khi $0 < m < 2$.', points: 0.5 },
      ],
    },
    {
      id: 'essay_fn_2',
      type: 'essay',
      question: 'Một hồ bơi hình chữ nhật có chu vi $120$ mét. Thiết lập hàm số biểu diễn diện tích mặt nước theo chiều rộng $x$ ($0 < x < 60$) và tìm kích thước của hồ bơi để diện tích mặt nước đạt giá trị lớn nhất.',
      maxPoints: 1.5,
      shortAnswerKey: '900',
      rubric: [
        { step: 'Bước 1 (0.5 điểm)', description: 'Chiều dài là $60 - x$. Diện tích $S(x) = x(60 - x) = -x^2 + 60x$ với $x \\in (0; 60)$.', points: 0.5 },
        { step: 'Bước 2 (0.5 điểm)', description: '$S\'(x) = -2x + 60 = 0 \\iff x = 30$.', points: 0.5 },
        { step: 'Bước 3 (0.5 điểm)', description: 'Kết luận hồ bơi là hình vuông cạnh $30\\text{ m} \\times 30\\text{ m}$ có diện tích lớn nhất bằng $900\\text{ m}^2$.', points: 0.5 },
      ],
    },
  ];

  const essays: EssayQuestion[] = part3Type === 'short_answer' ? fnShortAnswers : fnEssayQuestions;

  return {
    id: `exam-${Date.now()}`,
    title: examTitle,
    examCode,
    grade: '12',
    durationMinutes: 45,
    totalPoints: 10,
    textbook,
    topic: cleanTopic,
    createdAt: new Date().toISOString().split('T')[0],
    part3Type,
    multipleChoice,
    trueFalseQuestions,
    essays,
    part4: fnEssayQuestions,
  };
}

function buildGrade12IntegralsExam(
  part3Type: 'short_answer' | 'essay',
  textbook: string,
  suffix: number,
  fileName: string,
  topic: string = ''
): Exam {
  const examCode = `TICHPHAN12-${suffix}`;
  const cleanTopic = topic || 'Nguyên Hàm, Tích Phân & Ứng Dụng';
  const examTitle = fileName
    ? `ĐỀ KIỂM TRA NGUYÊN HÀM & TÍCH PHÂN LỚP 12 - (${cleanTopic.toUpperCase()})`
    : `ĐỀ KIỂM TRA MÔN TOÁN LỚP 12 - ${cleanTopic.toUpperCase()}`;

  const multipleChoice: MultipleChoiceQuestion[] = [
    {
      id: 'mc_1',
      question: 'Họ tất cả các nguyên hàm của hàm số $f(x) = e^{2x} + \\cos x$ là:',
      options: ['A. $\\dfrac{1}{2}e^{2x} + \\sin x + C$', 'B. $2e^{2x} - \\sin x + C$', 'C. $e^{2x} + \\sin x + C$', 'D. $\\dfrac{1}{2}e^{2x} - \\sin x + C$'],
      correctAnswer: 'A',
      points: 0.25,
      explanation: '$\\int (e^{2x} + \\cos x)\\,\\mathrm{d}x = \\dfrac{1}{2}e^{2x} + \\sin x + C$.',
    },
    {
      id: 'mc_2',
      question: 'Giá trị của tích phân $I = \\int_0^1 (2x + 1)\\,\\mathrm{d}x$ bằng:',
      options: ['A. $2$', 'B. $1$', 'C. $3$', 'D. $0$'],
      correctAnswer: 'A',
      points: 0.25,
      explanation: '$I = [x^2 + x]_0^1 = 2$.',
    },
    {
      id: 'mc_3',
      question: 'Diện tích hình phẳng giới hạn bởi đồ thị hàm số $y = x^2$ và đường thẳng $y = 2x$ bằng:',
      options: ['A. $\\dfrac{4}{3}$', 'B. $\\dfrac{2}{3}$', 'C. $2$', 'D. $\\dfrac{1}{3}$'],
      correctAnswer: 'A',
      points: 0.25,
      explanation: '$S = \\int_0^2 (2x - x^2)\\,\\mathrm{d}x = \\left[x^2 - \\dfrac{x^3}{3}\\right]_0^2 = \\dfrac{4}{3}$.',
    },
    {
      id: 'mc_4',
      question: 'Nguyên hàm của hàm số $f(x) = \\dfrac{1}{x} + 3x^2$ trên khoảng $(0; +\\infty)$ là:',
      options: ['A. $\\ln x + x^3 + C$', 'B. $-\\dfrac{1}{x^2} + 6x + C$', 'C. $\\ln x + 3x^3 + C$', 'D. $\\ln|x| + \\dfrac{x^3}{3} + C$'],
      correctAnswer: 'A',
      points: 0.25,
      explanation: '$\\int \\left(\\dfrac{1}{x} + 3x^2\\right)\\,\\mathrm{d}x = \\ln x + x^3 + C$ với $x > 0$.',
    },
    {
      id: 'mc_5',
      question: 'Biết $\\int_1^3 f(x)\\,\\mathrm{d}x = 5$ và $\\int_1^3 g(x)\\,\\mathrm{d}x = -2$. Khi đó $\\int_1^3 [2f(x) - g(x)]\\,\\mathrm{d}x$ bằng:',
      options: ['A. $12$', 'B. $8$', 'C. $3$', 'D. $7$'],
      correctAnswer: 'A',
      points: 0.25,
      explanation: '$2(5) - (-2) = 12$.',
    },
    {
      id: 'mc_6',
      question: 'Thể tích khối tròn xoay thu được khi quay hình phẳng giới hạn bởi $y = \\sqrt{x}$, $y = 0$, $x = 0$, $x = 4$ quanh trục $Ox$ là:',
      options: ['A. $8\\pi$', 'B. $4\\pi$', 'C. $16\\pi$', 'D. $8$'],
      correctAnswer: 'A',
      points: 0.25,
      explanation: '$V = \\pi \\int_0^4 x\\,\\mathrm{d}x = \\pi \\left[\\dfrac{x^2}{2}\\right]_0^4 = 8\\pi$.',
    },
    {
      id: 'mc_7',
      question: 'Tìm nguyên hàm $F(x)$ của hàm số $f(x) = 4x^3 - 2x$ thỏa mãn $F(1) = 3$:',
      options: ['A. $F(x) = x^4 - x^2 + 3$', 'B. $F(x) = x^4 - x^2 + 2$', 'C. $F(x) = x^4 - 2x^2 + 4$', 'D. $F(x) = 12x^2 - 2$'],
      correctAnswer: 'A',
      points: 0.25,
      explanation: '$F(x) = x^4 - x^2 + C$, vì $F(1) = 1 - 1 + C = 3 \\implies C = 3$.',
    },
    {
      id: 'mc_8',
      question: 'Giá trị của tích phân $\\int_0^{\\frac{\\pi}{2}} \\sin x\\,\\mathrm{d}x$ bằng:',
      options: ['A. $1$', 'B. $0$', 'C. $-1$', 'D. $2$'],
      correctAnswer: 'A',
      points: 0.25,
      explanation: '$[-\\cos x]_0^{\\pi/2} = 0 - (-1) = 1$.',
    },
    {
      id: 'mc_9',
      question: 'Biết $\\int_0^2 f(x)\\,\\mathrm{d}x = 3$ và $\\int_2^5 f(x)\\,\\mathrm{d}x = 7$. Khi đó $\\int_0^5 f(x)\\,\\mathrm{d}x$ bằng:',
      options: ['A. $10$', 'B. $4$', 'C. $-4$', 'D. $21$'],
      correctAnswer: 'A',
      points: 0.25,
      explanation: '$\\int_0^5 f(x)\\,\\mathrm{d}x = \\int_0^2 f(x)\\,\\mathrm{d}x + \\int_2^5 f(x)\\,\\mathrm{d}x = 3 + 7 = 10$.',
    },
    {
      id: 'mc_10',
      question: 'Họ nguyên hàm của hàm số $f(x) = \\dfrac{1}{2x + 1}$ là:',
      options: ['A. $\\dfrac{1}{2}\\ln|2x + 1| + C$', 'B. $\\ln|2x + 1| + C$', 'C. $2\\ln|2x + 1| + C$', 'D. $-\\dfrac{2}{(2x + 1)^2} + C$'],
      correctAnswer: 'A',
      points: 0.25,
      explanation: '$\\int \\dfrac{\\mathrm{d}x}{2x + 1} = \\dfrac{1}{2}\\ln|2x + 1| + C$.',
    },
    {
      id: 'mc_11',
      question: 'Tính tích phân $I = \\int_1^e \\dfrac{1}{x}\\,\\mathrm{d}x$:',
      options: ['A. $1$', 'B. $e$', 'C. $e - 1$', 'D. $0$'],
      correctAnswer: 'A',
      points: 0.25,
      explanation: '$I = [\\ln x]_1^e = \\ln e - \\ln 1 = 1$.',
    },
    {
      id: 'mc_12',
      question: 'Công thức tính diện tích hình phẳng giới hạn bởi hai đồ thị $y = f(x)$, $y = g(x)$ và hai đường thẳng $x = a$, $x = b$ ($a < b$) là:',
      options: [
        'A. $S = \\int_a^b |f(x) - g(x)|\\,\\mathrm{d}x$',
        'B. $S = \\int_a^b [f(x) - g(x)]\\,\\mathrm{d}x$',
        'C. $S = \\pi\\int_a^b [f(x) - g(x)]^2\\,\\mathrm{d}x$',
        'D. $S = \\left|\\int_a^b [f(x) + g(x)]\\,\\mathrm{d}x\\right|$',
      ],
      correctAnswer: 'A',
      points: 0.25,
      explanation: 'Theo SGK GDPT 2018: $S = \\int_a^b |f(x) - g(x)|\\,\\mathrm{d}x$.',
    },
  ];

  const trueFalseQuestions: TrueFalseQuestion[] = [
    {
      id: 'tf_1',
      prompt: 'Một vật chuyển động thẳng với vận tốc $v(t) = -t^2 + 6t$ (m/s) trong khoảng thời gian từ $t = 0$ đến khi dừng hẳn ($t > 0$). Xét các khẳng định sau:',
      pointsPerSub: 0.25,
      items: [
        { key: 'a', statement: 'Vật dừng hẳn tại thời điểm $t = 6$ giây.', isCorrect: true, explanation: '$v(t) = 0 \\iff t = 6$.' },
        { key: 'b', statement: 'Quãng đường vật đi được trong $3$ giây đầu tiên là $18$ mét.', isCorrect: true, explanation: '$s = \\int_0^3 (-t^2 + 6t)\\,\\mathrm{d}t = [-t^3/3 + 3t^2]_0^3 = -9 + 27 = 18$.' },
        { key: 'c', statement: 'Quãng đường vật đi được từ $t = 0$ đến khi dừng hẳn là $36$ mét.', isCorrect: true, explanation: '$\\int_0^6 (-t^2 + 6t)\\,\\mathrm{d}t = -72 + 108 = 36$.' },
        { key: 'd', statement: 'Quãng đường đi được trong $6$ giây bằng $72$ mét.', isCorrect: false, explanation: 'Kết quả đúng là $36$ mét.' },
      ],
    },
    {
      id: 'tf_2',
      prompt: 'Cho hàm số $f(x) = 3x^2 - 2x + 1$ và $F(x)$ là một nguyên hàm của $f(x)$ thỏa mãn $F(0) = 2$. Xét tính đúng sai:',
      pointsPerSub: 0.25,
      items: [
        { key: 'a', statement: '$F(x) = x^3 - x^2 + x + 2$.', isCorrect: true },
        { key: 'b', statement: '$F(1) = 3$.', isCorrect: true },
        { key: 'c', statement: '$\\int_0^2 f(x)\\,\\mathrm{d}x = F(2) - F(0) = 6$.', isCorrect: true },
        { key: 'd', statement: '$\\int_0^1 f(x)\\,\\mathrm{d}x = 3$.', isCorrect: false },
      ],
    },
    {
      id: 'tf_3',
      prompt: 'Cho hình phẳng $(H)$ giới hạn bởi đồ thị hàm số $y = x^2$, trục hoành và đường thẳng $x = 2$. Xét các mệnh đề:',
      pointsPerSub: 0.25,
      items: [
        { key: 'a', statement: 'Diện tích hình phẳng $(H)$ bằng $S = \\int_0^2 x^2\\,\\mathrm{d}x = \\dfrac{8}{3}$.', isCorrect: true },
        { key: 'b', statement: 'Thể tích khối tròn xoay khi quay $(H)$ quanh trục $Ox$ là $V = \\pi\\int_0^2 x^4\\,\\mathrm{d}x$.', isCorrect: true },
        { key: 'c', statement: 'Giá trị thể tích $V$ bằng $\\dfrac{32\\pi}{5}$.', isCorrect: true },
        { key: 'd', statement: 'Diện tích hình phẳng $(H)$ lớn hơn $3$.', isCorrect: false },
      ],
    },
    {
      id: 'tf_4',
      prompt: 'Cho tích phân $I = \\int_0^1 (e^x + 2x)\\,\\mathrm{d}x$. Xét các khẳng định:',
      pointsPerSub: 0.25,
      items: [
        { key: 'a', statement: 'Một nguyên hàm của $e^x + 2x$ là $e^x + x^2$.', isCorrect: true },
        { key: 'b', statement: '$I = e$.', isCorrect: true },
        { key: 'c', statement: 'Tích phân $\\int_0^1 2x\\,\\mathrm{d}x = 1$.', isCorrect: true },
        { key: 'd', statement: '$\\int_0^1 e^x\\,\\mathrm{d}x = e$.', isCorrect: false },
      ],
    },
  ];

  const intShort: EssayQuestion[] = [
    {
      id: 'short_1',
      type: 'short_answer',
      question: 'Tính diện tích hình phẳng giới hạn bởi parabol $y = x^2 - 4x + 3$ và trục hoành $Ox$ (làm tròn đến hàng phần trăm).',
      maxPoints: 0.5,
      shortAnswerKey: '1.33',
      rubric: [{ step: 'Bước 1', description: '$S = \\int_1^3 |x^2 - 4x + 3|\\,\\mathrm{d}x = \\dfrac{4}{3} \\approx 1.33$.', points: 0.5 }],
    },
    {
      id: 'short_2',
      type: 'short_answer',
      question: 'Một chất điểm chuyển động với gia tốc $a(t) = 6t + 2$ (m/s$^2$). Vận tốc ban đầu $v(0) = 5$ m/s. Tính vận tốc của chất điểm tại thời điểm $t = 3$ giây.',
      maxPoints: 0.5,
      shortAnswerKey: '38',
      rubric: [{ step: 'Bước 1', description: '$v(t) = 3t^2 + 2t + 5 \\implies v(3) = 27 + 6 + 5 = 38$.', points: 0.5 }],
    },
    {
      id: 'short_3',
      type: 'short_answer',
      question: 'Tính giá trị tích phân $I = \\int_0^2 (3x^2 + 4x + 1)\\,\\mathrm{d}x$.',
      maxPoints: 0.5,
      shortAnswerKey: '18',
      rubric: [{ step: 'Bước 1', description: '$I = [x^3 + 2x^2 + x]_0^2 = 8 + 8 + 2 = 18$.', points: 0.5 }],
    },
    {
      id: 'short_4',
      type: 'short_answer',
      question: 'Biết $F(x)$ là nguyên hàm của $f(x) = 2x + 3$ thỏa mãn $F(1) = 6$. Tính $F(4)$.',
      maxPoints: 0.5,
      shortAnswerKey: '30',
      rubric: [{ step: 'Bước 1', description: '$F(x) = x^2 + 3x + 2 \\implies F(4) = 16 + 12 + 2 = 30$.', points: 0.5 }],
    },
    {
      id: 'short_5',
      type: 'short_answer',
      question: 'Quay hình phẳng giới hạn bởi $y = \\sqrt{3}x$, trục $Ox$ và $x = 2$ quanh trục $Ox$ tạo thành khối tròn xoay có thể tích $V = k\\pi$. Tìm giá trị của $k$.',
      maxPoints: 0.5,
      shortAnswerKey: '8',
      rubric: [{ step: 'Bước 1', description: '$V = \\pi \\int_0^2 3x^2\\,\\mathrm{d}x = \\pi [x^3]_0^2 = 8\\pi \\implies k = 8$.', points: 0.5 }],
    },
    {
      id: 'short_6',
      type: 'short_answer',
      question: 'Biết $\\int_1^3 f(x)\\,\\mathrm{d}x = 6$ và $\\int_3^7 f(x)\\,\\mathrm{d}x = 14$. Tính $\\int_1^7 2f(x)\\,\\mathrm{d}x$.',
      maxPoints: 0.5,
      shortAnswerKey: '40',
      rubric: [{ step: 'Bước 1', description: '$2(6 + 14) = 40$.', points: 0.5 }],
    },
  ];

  const intEssays: EssayQuestion[] = [
    {
      id: 'essay_int_1',
      type: 'essay',
      question: 'Tính diện tích hình phẳng giới hạn bởi hai đường cong $y = x^2 - 2x$ và $y = x + 4$.',
      maxPoints: 1.5,
      shortAnswerKey: '20.83',
      rubric: [
        { step: 'Bước 1 (0.5 điểm)', description: 'Phương trình hoành độ giao điểm: $x^2 - 3x - 4 = 0 \\iff x = -1$ hoặc $x = 4$.', points: 0.5 },
        { step: 'Bước 2 (1.0 điểm)', description: '$S = \\int_{-1}^4 |x^2 - 3x - 4|\\,\\mathrm{d}x = \\dfrac{125}{6}$.', points: 1.0 },
      ],
    },
    {
      id: 'essay_int_2',
      type: 'essay',
      question: 'Một vật bắt đầu chuyển động với vận tốc $v(t) = 4t + 3$ (m/s). Tính quãng đường vật đi được sau $5$ giây đầu tiên.',
      maxPoints: 1.5,
      shortAnswerKey: '65',
      rubric: [
        { step: 'Bước 1 (0.5 điểm)', description: 'Thiết lập công thức quãng đường $S = \\int_0^5 (4t + 3)\\,\\mathrm{d}t$.', points: 0.5 },
        { step: 'Bước 2 (1.0 điểm)', description: '$S = [2t^2 + 3t]_0^5 = 50 + 15 = 65$ (m).', points: 1.0 },
      ],
    },
  ];

  return {
    id: `exam-${Date.now()}`,
    title: examTitle,
    examCode,
    grade: '12',
    durationMinutes: 45,
    totalPoints: 10,
    textbook,
    topic: cleanTopic,
    createdAt: new Date().toISOString().split('T')[0],
    part3Type,
    multipleChoice,
    trueFalseQuestions,
    essays: part3Type === 'short_answer' ? intShort : intEssays,
    part4: intEssays,
  };
}

function buildGrade12StatisticsExam(
  part3Type: 'short_answer' | 'essay',
  textbook: string,
  suffix: number,
  fileName: string,
  topic: string = ''
): Exam {
  const examCode = `TK12-${suffix}`;
  const cleanTopic = topic || 'Thống Kê & Mẫu Số Liệu Ghép Nhóm';
  const examTitle = fileName
    ? `ĐỀ KIỂM TRA THỐNG KÊ LỚP 12 - (${cleanTopic.toUpperCase()})`
    : `ĐỀ KIỂM TRA MÔN TOÁN LỚP 12 - ${cleanTopic.toUpperCase()}`;

  const multipleChoice: MultipleChoiceQuestion[] = [
    {
      id: 'mc_1',
      question:
        'Cho bảng tần số ghép nhóm thời gian tự học (phút/ngày) của $40$ học sinh:\n\n| Nhóm | Tần số |\n| :--- | :---: |\n| $[30; 45)$ | $6$ |\n| $[45; 60)$ | $14$ |\n| $[60; 75)$ | $12$ |\n| $[75; 90)$ | $8$ |\n\nKhoảng biến thiên của mẫu số liệu ghép nhóm bằng:',
      options: ['A. $60$', 'B. $45$', 'C. $40$', 'D. $15$'],
      correctAnswer: 'A',
      points: 0.25,
      explanation: 'Khoảng biến thiên $R = 90 - 30 = 60$.',
    },
    {
      id: 'mc_2',
      question:
        'Thống kê chiều cao (cm) của $40$ cây keo giống cho bởi bảng tần số ghép nhóm sau:\n\n| Nhóm | Tần số |\n| :--- | :---: |\n| $[150; 155)$ | $4$ |\n| $[155; 160)$ | $10$ |\n| $[160; 165)$ | $16$ |\n| $[165; 170)$ | $7$ |\n| $[170; 175)$ | $3$ |\n\nNhóm chứa mốt của mẫu số liệu ghép nhóm trên là:',
      options: ['A. $[160; 165)$', 'B. $[155; 160)$', 'C. $[165; 170)$', 'D. $[150; 155)$'],
      correctAnswer: 'A',
      points: 0.25,
      explanation: 'Nhóm $[160; 165)$ có tần số lớn nhất là $16$.',
    },
    {
      id: 'mc_3',
      question: 'Số trung bình $\\overline{x}$ của mẫu số liệu ghép nhóm có cỡ mẫu $n$ được tính bằng công thức nào sau đây?',
      options: [
        'A. $\\overline{x} = \\dfrac{\\sum n_i x_i}{n}$',
        'B. $\\overline{x} = \\dfrac{\\sum n_i}{n}$',
        'C. $\\overline{x} = \\sum n_i x_i$',
        'D. $\\overline{x} = \\dfrac{\\sum x_i}{n}$',
      ],
      correctAnswer: 'A',
      points: 0.25,
      explanation: 'Số trung bình mẫu ghép nhóm là $\\overline{x} = \\dfrac{\\sum n_i x_i}{n}$ với $x_i$ là giá trị đại diện mỗi nhóm.',
    },
    {
      id: 'mc_4',
      question: 'Giá trị đại diện của nhóm $[a; b)$ trong bảng tần số ghép nhóm là:',
      options: ['A. $\\dfrac{a + b}{2}$', 'B. $a + b$', 'C. $b - a$', 'D. $a$'],
      correctAnswer: 'A',
      points: 0.25,
      explanation: 'Giá trị đại diện của nhóm $[a; b)$ bằng trung bình cộng hai đầu mút $\\dfrac{a + b}{2}$.',
    },
    {
      id: 'mc_5',
      question: 'Tứ phân vị thứ ba $Q_3$ trong mẫu số liệu ghép nhóm có cỡ mẫu $n$ tương ứng với vị trí nào?',
      options: ['A. $\\dfrac{3n}{4}$', 'B. $\\dfrac{n}{4}$', 'C. $\\dfrac{n}{2}$', 'D. $n$'],
      correctAnswer: 'A',
      points: 0.25,
      explanation: 'Tứ phân vị thứ ba chia $75\\%$ số liệu, tương ứng vị trí $\\dfrac{3n}{4}$.',
    },
    {
      id: 'mc_6',
      question:
        'Khảo sát lượng điện tiêu thụ (kWh) của $40$ hộ gia đình trong một tháng thu được bảng số liệu:\n\n| Nhóm | Tần số |\n| :--- | :---: |\n| $[100; 150)$ | $8$ |\n| $[150; 200)$ | $14$ |\n| $[200; 250)$ | $12$ |\n| $[250; 300)$ | $6$ |\n\nNhóm chứa trung vị của mẫu số liệu ghép nhóm là:',
      options: ['A. $[150; 200)$', 'B. $[200; 250)$', 'C. $[100; 150)$', 'D. $[250; 300)$'],
      correctAnswer: 'A',
      points: 0.25,
      explanation: 'Ta có $\\dfrac{n}{2} = 20$. Tần số tích lũy đến hết nhóm $2$ là $8 + 14 = 22 > 20$, nên trung vị thuộc nhóm $[150; 200)$.',
    },
    {
      id: 'mc_7',
      question: 'Phương sai $s^2$ của mẫu số liệu ghép nhóm được tính bằng công thức nào?',
      options: [
        'A. $s^2 = \\dfrac{\\sum n_i (x_i - \\overline{x})^2}{n}$',
        'B. $s^2 = \\dfrac{\\sum n_i (x_i - \\overline{x})}{n}$',
        'C. $s^2 = \\dfrac{\\sum (x_i - \\overline{x})^2}{n}$',
        'D. $s^2 = \\sum n_i (x_i - \\overline{x})^2$',
      ],
      correctAnswer: 'A',
      points: 0.25,
      explanation: 'Phương sai mẫu số liệu ghép nhóm: $s^2 = \\dfrac{\\sum n_i (x_i - \\overline{x})^2}{n}$.',
    },
    {
      id: 'mc_8',
      question: 'Nếu tất cả các giá trị trong mẫu số liệu đều bằng nhau thì độ lệch chuẩn của mẫu bằng bao nhiêu?',
      options: ['A. $0$', 'B. $1$', 'C. $-1$', 'D. Không xác định'],
      correctAnswer: 'A',
      points: 0.25,
      explanation: 'Khi mọi giá trị bằng số trung bình, độ lệch bằng $0$ nên phương sai và độ lệch chuẩn đều bằng $0$.',
    },
    {
      id: 'mc_9',
      question: 'Cho mẫu số liệu gồm các giá trị $2; 4; 6; 8$. Phương sai của mẫu số liệu bằng:',
      options: ['A. $5$', 'B. $4$', 'C. $2$', 'D. $2.5$'],
      correctAnswer: 'A',
      points: 0.25,
      explanation: 'Số trung bình $\\overline{x} = 5$. Phương sai $s^2 = \\dfrac{9 + 1 + 1 + 9}{4} = 5$.',
    },
    {
      id: 'mc_10',
      question:
        'Kiểm tra tuổi thọ (năm) của $40$ viên pin thu được mẫu số liệu ghép nhóm:\n\n| Nhóm | Tần số |\n| :--- | :---: |\n| $[2; 4)$ | $5$ |\n| $[4; 6)$ | $11$ |\n| $[6; 8)$ | $16$ |\n| $[8; 10)$ | $8$ |\n\nSố trung bình cộng của mẫu số liệu ghép nhóm trên bằng:',
      options: ['A. $6.35$', 'B. $6.15$', 'C. $6.50$', 'D. $6.25$'],
      correctAnswer: 'A',
      points: 0.25,
      explanation: '$\\overline{x} = \\dfrac{5\\cdot 3 + 11\\cdot 5 + 16\\cdot 7 + 8\\cdot 9}{40} = \\dfrac{254}{40} = 6.35$.',
    },
    {
      id: 'mc_11',
      question: 'Khoảng tứ phân vị $\\Delta_Q$ được tính bởi công thức nào?',
      options: ['A. $Q_3 - Q_1$', 'B. $Q_3 + Q_1$', 'C. $Q_2 - Q_1$', 'D. $\\dfrac{Q_3 - Q_1}{2}$'],
      correctAnswer: 'A',
      points: 0.25,
      explanation: 'Khoảng tứ phân vị $\\Delta_Q = Q_3 - Q_1$.',
    },
    {
      id: 'mc_12',
      question: 'Độ dài của nhóm $[15; 25)$ bằng:',
      options: ['A. $10$', 'B. $20$', 'C. $40$', 'D. $5$'],
      correctAnswer: 'A',
      points: 0.25,
      explanation: 'Độ dài nhóm $[a; b)$ bằng $b - a = 25 - 15 = 10$.',
    },
  ];

  const trueFalseQuestions: TrueFalseQuestion[] = [
    {
      id: 'tf_1',
      prompt:
        'Xét bảng tần số ghép nhóm biểu diễn kết quả đo cân nặng (kg) của $40$ học sinh khối 12:\n\n| Nhóm | Tần số |\n| :--- | :---: |\n| $[45; 50)$ | $5$ |\n| $[50; 55)$ | $12$ |\n| $[55; 60)$ | $15$ |\n| $[60; 65)$ | $8$ |\n\nXét tính đúng sai của các khẳng định sau:',
      pointsPerSub: 0.25,
      items: [
        { key: 'a', statement: 'Nhóm chứa mốt của mẫu số liệu ghép nhóm trên là $[55; 60)$.', isCorrect: true },
        { key: 'b', statement: 'Khoảng biến thiên của mẫu số liệu ghép nhóm bằng $20$.', isCorrect: true },
        { key: 'c', statement: 'Giá trị đại diện của nhóm $[50; 55)$ bằng $52.5$.', isCorrect: true },
        { key: 'd', statement: 'Phương sai của một mẫu số liệu có thể nhận giá trị âm.', isCorrect: false },
      ],
    },
    {
      id: 'tf_2',
      prompt:
        'Thành tích chạy $100\\text{ m}$ (giây) của $24$ vận động viên được ghi lại trong bảng sau:\n\n| Nhóm | Tần số |\n| :--- | :---: |\n| $[11.0; 11.5)$ | $4$ |\n| $[11.5; 12.0)$ | $10$ |\n| $[12.0; 12.5)$ | $8$ |\n| $[12.5; 13.0)$ | $2$ |\n\nXét các mệnh đề sau:',
      pointsPerSub: 0.25,
      items: [
        { key: 'a', statement: 'Cỡ mẫu của bảng số liệu trên là $n = 24$.', isCorrect: true },
        { key: 'b', statement: 'Nhóm chứa trung vị là $[11.5; 12.0)$.', isCorrect: true },
        { key: 'c', statement: 'Khoảng biến thiên của mẫu số liệu bằng $2$.', isCorrect: true },
        { key: 'd', statement: 'Độ lệch chuẩn có đơn vị khác với đơn vị đo thời gian ban đầu.', isCorrect: false },
      ],
    },
    {
      id: 'tf_3',
      prompt: 'Xét các đặc trưng đo xu thế trung tâm và độ phân tán của mẫu số liệu ghép nhóm có cỡ mẫu $n = 100$:',
      pointsPerSub: 0.25,
      items: [
        { key: 'a', statement: 'Số trung bình cộng bị ảnh hưởng bởi giá trị bất thường (ngoại lệ).', isCorrect: true },
        { key: 'b', statement: 'Độ lệch chuẩn của mẫu số liệu luôn không âm.', isCorrect: true },
        { key: 'c', statement: 'Tứ phân vị thứ hai $Q_2$ trùng với trung vị $M_e$ của mẫu số liệu.', isCorrect: true },
        { key: 'd', statement: 'Khoảng tứ phân vị được tính bằng $\\Delta_Q = Q_3 + Q_1$.', isCorrect: false },
      ],
    },
    {
      id: 'tf_4',
      prompt:
        'Khảo sát mức thu nhập hàng tháng (triệu đồng) của $40$ nhân viên văn phòng cho kết quả:\n\n| Nhóm | Tần số |\n| :--- | :---: |\n| $[5; 10)$ | $6$ |\n| $[10; 15)$ | $14$ |\n| $[15; 20)$ | $12$ |\n| $[20; 25)$ | $8$ |\n\nXét các khẳng định sau:',
      pointsPerSub: 0.25,
      items: [
        { key: 'a', statement: 'Số nhân viên có thu nhập từ $10$ đến dưới $20$ triệu đồng là $26$.', isCorrect: true },
        { key: 'b', statement: 'Tứ phân vị thứ nhất $Q_1$ thuộc nhóm $[10; 15)$.', isCorrect: true },
        { key: 'c', statement: 'Tứ phân vị thứ ba $Q_3$ thuộc nhóm $[15; 20)$.', isCorrect: true },
        { key: 'd', statement: 'Độ dài của mỗi nhóm số liệu trên đều bằng $10$.', isCorrect: false },
      ],
    },
  ];

  const statsShort: EssayQuestion[] = [
    {
      id: 'short_1',
      type: 'short_answer',
      question: 'Tính phương sai của mẫu số liệu gồm $5$ giá trị: $4; 6; 8; 10; 12$.',
      maxPoints: 0.5,
      shortAnswerKey: '8',
      rubric: [{ step: 'Bước 1', description: '$\\overline{x} = 8 \\implies s^2 = \\dfrac{16 + 4 + 0 + 4 + 16}{5} = 8$.', points: 0.5 }],
    },
    {
      id: 'short_2',
      type: 'short_answer',
      question:
        'Cho bảng tần số ghép nhóm điểm kiểm tra Toán của $40$ học sinh:\n\n| Nhóm | Tần số |\n| :--- | :---: |\n| $[4; 5.5)$ | $4$ |\n| $[5.5; 7.0)$ | $12$ |\n| $[7.0; 8.5)$ | $18$ |\n| $[8.5; 10.0]$ | $6$ |\n\nTính khoảng biến thiên $R$ của mẫu số liệu ghép nhóm trên.',
      maxPoints: 0.5,
      shortAnswerKey: '6',
      rubric: [{ step: 'Bước 1', description: '$R = 10.0 - 4 = 6$.', points: 0.5 }],
    },
    {
      id: 'short_3',
      type: 'short_answer',
      question: 'Một mẫu số liệu ghép nhóm có phương sai $s^2 = 12.25$. Tính độ lệch chuẩn $s$ của mẫu số liệu đó.',
      maxPoints: 0.5,
      shortAnswerKey: '3.5',
      rubric: [{ step: 'Bước 1', description: '$s = \\sqrt{12.25} = 3.5$.', points: 0.5 }],
    },
    {
      id: 'short_4',
      type: 'short_answer',
      question:
        'Thời gian đi học (phút) của $20$ học sinh được thống kê ở bảng sau:\n\n| Nhóm | Tần số |\n| :--- | :---: |\n| $[10; 20)$ | $5$ |\n| $[20; 30)$ | $10$ |\n| $[30; 40)$ | $5$ |\n\nTính số trung bình cộng $\\overline{x}$ của mẫu số liệu ghép nhóm trên.',
      maxPoints: 0.5,
      shortAnswerKey: '25',
      rubric: [{ step: 'Bước 1', description: '$\\overline{x} = \\dfrac{5\\cdot 15 + 10\\cdot 25 + 5\\cdot 35}{20} = 25$.', points: 0.5 }],
    },
    {
      id: 'short_5',
      type: 'short_answer',
      question: 'Một mẫu số liệu ghép nhóm có tứ phân vị thứ nhất $Q_1 = 42.5$ và tứ phân vị thứ ba $Q_3 = 58.25$. Tính khoảng tứ phân vị $\\Delta_Q$.',
      maxPoints: 0.5,
      shortAnswerKey: '15.75',
      rubric: [{ step: 'Bước 1', description: '$\\Delta_Q = Q_3 - Q_1 = 58.25 - 42.5 = 15.75$.', points: 0.5 }],
    },
    {
      id: 'short_6',
      type: 'short_answer',
      question:
        'Thời gian ngủ mỗi đêm (giờ) của $40$ người trưởng thành được ghi lại như sau:\n\n| Nhóm | Tần số |\n| :--- | :---: |\n| $[5; 6)$ | $5$ |\n| $[6; 7)$ | $9$ |\n| $[7; 8)$ | $15$ |\n| $[8; 9)$ | $11$ |\n\nTính mốt $M_o$ của mẫu số liệu ghép nhóm trên.',
      maxPoints: 0.5,
      shortAnswerKey: '7.6',
      rubric: [{ step: 'Bước 1', description: '$M_o = 7 + \\dfrac{15 - 9}{(15 - 9) + (15 - 11)}\\cdot 1 = 7 + \\dfrac{6}{10} = 7.6$.', points: 0.5 }],
    },
  ];

  const statsEssays: EssayQuestion[] = [
    {
      id: 'essay_stats_1',
      type: 'essay',
      question:
        'Thống kê quãng đường đi bộ mỗi ngày (km) của $40$ người cao tuổi thu được bảng sau:\n\n| Nhóm | Tần số |\n| :--- | :---: |\n| $[2; 4)$ | $8$ |\n| $[4; 6)$ | $16$ |\n| $[6; 8)$ | $12$ |\n| $[8; 10)$ | $4$ |\n\nHãy tính số trung bình cộng $\\overline{x}$ và xác định nhóm chứa trung vị $M_e$.',
      maxPoints: 1.5,
      shortAnswerKey: '5.6',
      rubric: [
        { step: 'Bước 1 (0.75 điểm)', description: 'Giá trị đại diện là $3; 5; 7; 9$. Tính $\\overline{x} = \\dfrac{8\\cdot 3 + 16\\cdot 5 + 12\\cdot 7 + 4\\cdot 9}{40} = 5.6$.', points: 0.75 },
        { step: 'Bước 2 (0.75 điểm)', description: '$\\dfrac{n}{2} = 20$, tần số tích lũy đến hết $[4; 6)$ là $24 > 20$ nên trung vị thuộc nhóm $[4; 6)$.', points: 0.75 },
      ],
    },
    {
      id: 'essay_stats_2',
      type: 'essay',
      question:
        'Xét mẫu số liệu ghép nhóm về chiều cao (cm) của $20$ cây xanh:\n\n| Nhóm | Tần số |\n| :--- | :---: |\n| $[10; 20)$ | $4$ |\n| $[20; 30)$ | $12$ |\n| $[30; 40)$ | $4$ |\n\nTính phương sai $s^2$ và độ lệch chuẩn $s$ của mẫu số liệu ghép nhóm trên.',
      maxPoints: 1.5,
      shortAnswerKey: '40',
      rubric: [
        { step: 'Bước 1 (0.5 điểm)', description: 'Tính số trung bình $\\overline{x} = 25$.', points: 0.5 },
        { step: 'Bước 2 (1.0 điểm)', description: '$s^2 = \\dfrac{4(15-25)^2 + 12(25-25)^2 + 4(35-25)^2}{20} = 40 \\implies s = 2\\sqrt{10} \\approx 6.32$.', points: 1.0 },
      ],
    },
  ];

  return {
    id: `exam-${Date.now()}`,
    title: examTitle,
    examCode,
    grade: '12',
    durationMinutes: 45,
    totalPoints: 10,
    textbook,
    topic: cleanTopic,
    createdAt: new Date().toISOString().split('T')[0],
    part3Type,
    multipleChoice,
    trueFalseQuestions,
    essays: part3Type === 'short_answer' ? statsShort : statsEssays,
    part4: statsEssays,
  };
}

function buildGrade12ProbabilityExam(
  part3Type: 'short_answer' | 'essay',
  textbook: string,
  suffix: number,
  fileName: string,
  topic: string = ''
): Exam {
  const examCode = `XS12-${suffix}`;
  const cleanTopic = topic || 'Xác Suất Có Điều Kiện & Công Thức Bayes';
  const examTitle = fileName
    ? `ĐỀ KIỂM TRA XÁC SUẤT LỚP 12 - (${cleanTopic.toUpperCase()})`
    : `ĐỀ KIỂM TRA MÔN TOÁN LỚP 12 - ${cleanTopic.toUpperCase()}`;

  const multipleChoice: MultipleChoiceQuestion[] = [
    {
      id: 'mc_1',
      question: 'Cho hai biến cố $A$ và $B$ độc lập nhau, $P(A) = 0.4$ và $P(B) = 0.5$. Xác suất của biến cố giao $P(AB)$ bằng:',
      options: ['A. $0.20$', 'B. $0.90$', 'C. $0.10$', 'D. $0.50$'],
      correctAnswer: 'A',
      points: 0.25,
      explanation: 'Vì $A, B$ độc lập nên $P(AB) = P(A)P(B) = 0.20$.',
    },
    {
      id: 'mc_2',
      question: 'Cho hai biến cố $A$ và $B$ với $P(B) > 0$. Công thức tính xác suất có điều kiện $P(A|B)$ là:',
      options: ['A. $\\dfrac{P(AB)}{P(B)}$', 'B. $\\dfrac{P(AB)}{P(A)}$', 'C. $P(A) + P(B)$', 'D. $P(A) \\cdot P(B)$'],
      correctAnswer: 'A',
      points: 0.25,
      explanation: 'Theo định nghĩa xác suất có điều kiện: $P(A|B) = \\dfrac{P(AB)}{P(B)}$.',
    },
    {
      id: 'mc_3',
      question: 'Cho biến cố $A$ có xác suất $P(A) = 0.7$. Xác suất của biến cố đối $\\overline{A}$ bằng:',
      options: ['A. $0.3$', 'B. $0.7$', 'C. $1.7$', 'D. $0.49$'],
      correctAnswer: 'A',
      points: 0.25,
      explanation: '$P(\\overline{A}) = 1 - P(A) = 1 - 0.7 = 0.3$.',
    },
    {
      id: 'mc_4',
      question: 'Với hai biến cố $A$ và $B$ bất kỳ, công thức cộng xác suất nào sau đây luôn đúng?',
      options: [
        'A. $P(A \\cup B) = P(A) + P(B) - P(AB)$',
        'B. $P(A \\cup B) = P(A) + P(B)$',
        'C. $P(A \\cup B) = P(A) \\cdot P(B)$',
        'D. $P(A \\cup B) = P(A) + P(B) + P(AB)$',
      ],
      correctAnswer: 'A',
      points: 0.25,
      explanation: 'Theo quy tắc cộng xác suất tổng quát: $P(A \\cup B) = P(A) + P(B) - P(AB)$.',
    },
    {
      id: 'mc_5',
      question: 'Công thức xác suất toàn phần cho hai biến cố $A, B$ với $0 < P(A) < 1$ là:',
      options: [
        'A. $P(B) = P(A)P(B|A) + P(\\overline{A})P(B|\\overline{A})$',
        'B. $P(B) = P(A) + P(\\overline{A})$',
        'C. $P(B) = P(B|A) + P(B|\\overline{A})$',
        'D. $P(B) = P(A)P(A|B) + P(\\overline{A})P(\\overline{A}|B)$',
      ],
      correctAnswer: 'A',
      points: 0.25,
      explanation: 'Đây là phát biểu chuẩn của công thức xác suất toàn phần.',
    },
    {
      id: 'mc_6',
      question: 'Cho $P(A) = 0.6$, $P(B|A) = 0.5$. Giá trị của $P(AB)$ bằng:',
      options: ['A. $0.3$', 'B. $1.1$', 'C. $0.83$', 'D. $0.1$'],
      correctAnswer: 'A',
      points: 0.25,
      explanation: '$P(AB) = P(A) \\cdot P(B|A) = 0.6 \\times 0.5 = 0.3$.',
    },
    {
      id: 'mc_7',
      question: 'Theo công thức Bayes với $P(B) > 0$, xác suất có điều kiện $P(A|B)$ bằng:',
      options: [
        'A. $\\dfrac{P(A)P(B|A)}{P(B)}$',
        'B. $\\dfrac{P(B)P(B|A)}{P(A)}$',
        'C. $\\dfrac{P(A) + P(B|A)}{P(B)}$',
        'D. $P(A)P(B|A)$',
      ],
      correctAnswer: 'A',
      points: 0.25,
      explanation: 'Công thức Bayes: $P(A|B) = \\dfrac{P(A)P(B|A)}{P(B)}$.',
    },
    {
      id: 'mc_8',
      question: 'Một hộp chứa $5$ viên bi đỏ và $3$ viên bi xanh. Chọn ngẫu nhiên $1$ viên bi. Xác suất để lấy được viên bi đỏ bằng:',
      options: ['A. $\\dfrac{5}{8}$', 'B. $\\dfrac{3}{8}$', 'C. $\\dfrac{1}{5}$', 'D. $\\dfrac{5}{3}$'],
      correctAnswer: 'A',
      points: 0.25,
      explanation: 'Không gian mẫu có $8$ phần tử, biến cố có $5$ phần tử nên xác suất là $\\dfrac{5}{8}$.',
    },
    {
      id: 'mc_9',
      question: 'Biết $P(A) = 0.3$, $P(A^c) = 0.7$, $P(B|A) = 0.8$ và $P(B|A^c) = 0.4$. Theo công thức xác suất toàn phần, $P(B)$ bằng:',
      options: ['A. $0.52$', 'B. $0.24$', 'C. $0.28$', 'D. $0.60$'],
      correctAnswer: 'A',
      points: 0.25,
      explanation: '$P(B) = 0.3 \\times 0.8 + 0.7 \\times 0.4 = 0.24 + 0.28 = 0.52$.',
    },
    {
      id: 'mc_10',
      question: 'Gieo một con xúc xắc cân đối đồng chất hai lần. Xác suất để tổng số chấm bằng $7$ là:',
      options: ['A. $\\dfrac{1}{6}$', 'B. $\\dfrac{5}{36}$', 'C. $\\dfrac{7}{36}$', 'D. $\\dfrac{1}{12}$'],
      correctAnswer: 'A',
      points: 0.25,
      explanation: 'Có $6$ cặp thỏa mãn trên tổng $36$ khả năng, xác suất là $\\dfrac{1}{6}$.',
    },
    {
      id: 'mc_11',
      question: 'Cho hai biến cố $A$ và $B$ độc lập nhau với $P(A) = 0.4$ và $P(B) = 0.5$. Giá trị $P(A \\cup B)$ bằng:',
      options: ['A. $0.7$', 'B. $0.9$', 'C. $0.2$', 'D. $0.6$'],
      correctAnswer: 'A',
      points: 0.25,
      explanation: '$P(AB) = 0.2 \\implies P(A \\cup B) = 0.4 + 0.5 - 0.2 = 0.7$.',
    },
    {
      id: 'mc_12',
      question: 'Cho hai biến cố $A$ và $B$ xung khắc, biết $P(A) = 0.3$ và $P(B) = 0.4$. Xác suất $P(A \\cup B)$ bằng:',
      options: ['A. $0.7$', 'B. $0.12$', 'C. $0.1$', 'D. $0.58$'],
      correctAnswer: 'A',
      points: 0.25,
      explanation: 'Vì $A, B$ xung khắc nên $P(A \\cup B) = P(A) + P(B) = 0.3 + 0.4 = 0.7$.',
    },
  ];

  const trueFalseQuestions: TrueFalseQuestion[] = [
    {
      id: 'tf_1',
      prompt: 'Một hộp chứa $10$ viên bi gồm $6$ bi đỏ và $4$ bi xanh. Rút ngẫu nhiên lần lượt $2$ viên không hoàn lại. Gọi $A$ là biến cố viên thứ nhất màu đỏ, $B$ là biến cố viên thứ hai màu đỏ. Xét các mệnh đề sau:',
      pointsPerSub: 0.25,
      items: [
        { key: 'a', statement: 'Xác suất để viên thứ nhất màu đỏ là $P(A) = 0.6$.', isCorrect: true },
        { key: 'b', statement: 'Xác suất có điều kiện $P(B|A) = \\dfrac{5}{9}$.', isCorrect: true },
        { key: 'c', statement: 'Xác suất để cả hai viên đều màu đỏ bằng $P(AB) = \\dfrac{1}{3}$.', isCorrect: true },
        { key: 'd', statement: 'Hai biến cố $A$ và $B$ là hai biến cố độc lập.', isCorrect: false },
      ],
    },
    {
      id: 'tf_2',
      prompt: 'Trong một nhà máy, dây chuyền I sản xuất $60\\%$ sản phẩm với tỉ lệ phế phẩm $2\\%$, dây chuyền II sản xuất $40\\%$ sản phẩm với tỉ lệ phế phẩm $5\\%$. Chọn ngẫu nhiên một sản phẩm. Xét các khẳng định:',
      pointsPerSub: 0.25,
      items: [
        { key: 'a', statement: 'Xác suất chọn được sản phẩm do dây chuyền I sản xuất là $0.6$.', isCorrect: true },
        { key: 'b', statement: 'Xác suất chọn được phế phẩm từ dây chuyền II là $0.05$.', isCorrect: true },
        { key: 'c', statement: 'Xác suất chọn được phế phẩm của nhà máy là $0.032$.', isCorrect: true },
        { key: 'd', statement: 'Nếu sản phẩm lấy ra là phế phẩm thì xác suất nó thuộc dây chuyền I lớn hơn $0.5$.', isCorrect: false },
      ],
    },
    {
      id: 'tf_3',
      prompt: 'Một nhà máy có hai máy I và II cùng sản xuất một loại linh kiện. Máy I sản xuất $55\\%$ số linh kiện với tỉ lệ lỗi $2\\%$; máy II sản xuất $45\\%$ số linh kiện với tỉ lệ lỗi $4\\%$. Xét tính đúng sai:',
      pointsPerSub: 0.25,
      items: [
        { key: 'a', statement: 'Xác suất một linh kiện chọn ngẫu nhiên do máy II sản xuất là $0.45$.', isCorrect: true },
        { key: 'b', statement: 'Xác suất chọn được linh kiện bị lỗi của nhà máy là $0.029$.', isCorrect: true },
        { key: 'c', statement: 'Xác suất chọn được linh kiện đạt chuẩn từ máy I là $0.98$.', isCorrect: true },
        { key: 'd', statement: 'Hai biến cố chọn linh kiện do máy I và chọn linh kiện do máy II không xung khắc.', isCorrect: false },
      ],
    },
    {
      id: 'tf_4',
      prompt: 'Cho hai biến cố $A, B$ thỏa mãn $P(A) = 0.5$, $P(B) = 0.4$ và $P(AB) = 0.2$. Xét tính đúng sai:',
      pointsPerSub: 0.25,
      items: [
        { key: 'a', statement: '$A$ và $B$ là hai biến cố độc lập.', isCorrect: true },
        { key: 'b', statement: '$P(A|B) = 0.5$.', isCorrect: true },
        { key: 'c', statement: '$P(A \\cup B) = 0.7$.', isCorrect: true },
        { key: 'd', statement: '$A$ và $B$ là hai biến cố xung khắc.', isCorrect: false },
      ],
    },
  ];

  const probShort: EssayQuestion[] = [
    {
      id: 'short_1',
      type: 'short_answer',
      question: 'Xác suất bắn trúng bia của một xạ thủ là $0.8$. Xạ thủ bắn độc lập $3$ phát. Tính xác suất để xạ thủ bắn trúng đúng $2$ phát.',
      maxPoints: 0.5,
      shortAnswerKey: '0.384',
      rubric: [{ step: 'Bước 1', description: '$C_3^2 (0.8)^2 (0.2) = 0.384$.', points: 0.5 }],
    },
    {
      id: 'short_2',
      type: 'short_answer',
      question: 'Cho $P(A) = 0.4$, $P(B) = 0.5$ và $P(A \\cup B) = 0.7$. Tính $P(A|B)$.',
      maxPoints: 0.5,
      shortAnswerKey: '0.4',
      rubric: [{ step: 'Bước 1', description: '$P(AB) = 0.4 + 0.5 - 0.7 = 0.2 \\implies P(A|B) = 0.2 / 0.5 = 0.4$.', points: 0.5 }],
    },
    {
      id: 'short_3',
      type: 'short_answer',
      question: 'Một lớp có $25$ học sinh nam và $15$ học sinh nữ. Chọn ngẫu nhiên $2$ học sinh. Tính xác suất cả $2$ học sinh được chọn đều là nữ (làm tròn kết quả đến hàng phần trăm).',
      maxPoints: 0.5,
      shortAnswerKey: '0.13',
      rubric: [{ step: 'Bước 1', description: '$\\dfrac{C_{15}^2}{C_{40}^2} = \\dfrac{105}{780} \\approx 0.13$.', points: 0.5 }],
    },
    {
      id: 'short_4',
      type: 'short_answer',
      question: 'Tung một đồng xu cân đối đồng chất $3$ lần liên tiếp. Tính xác suất để có ít nhất $1$ lần xuất hiện mặt sấp.',
      maxPoints: 0.5,
      shortAnswerKey: '0.875',
      rubric: [{ step: 'Bước 1', description: '$P = 1 - \\left(\\dfrac{1}{2}\\right)^3 = 1 - 0.125 = 0.875$.', points: 0.5 }],
    },
    {
      id: 'short_5',
      type: 'short_answer',
      question: 'Một lô hàng có $70\\%$ sản phẩm loại I và $30\\%$ sản phẩm loại II. Tỉ lệ sản phẩm lỗi ở loại I là $1\\%$ và loại II là $4\\%$. Tính xác suất lấy ngẫu nhiên $1$ sản phẩm bị lỗi.',
      maxPoints: 0.5,
      shortAnswerKey: '0.019',
      rubric: [{ step: 'Bước 1', description: '$0.7 \\times 0.01 + 0.3 \\times 0.04 = 0.019$.', points: 0.5 }],
    },
    {
      id: 'short_6',
      type: 'short_answer',
      question: 'Cho $P(A) = 0.6$, $P(B|A) = 0.5$ và $P(B|\\overline{A}) = 0.25$. Áp dụng công thức Bayes, tính xác suất $P(A|B)$.',
      maxPoints: 0.5,
      shortAnswerKey: '0.75',
      rubric: [{ step: 'Bước 1', description: '$P(B) = 0.6\\times 0.5 + 0.4\\times 0.25 = 0.4 \\implies P(A|B) = \\dfrac{0.3}{0.4} = 0.75$.', points: 0.5 }],
    },
  ];

  const probEssays: EssayQuestion[] = [
    {
      id: 'essay_prob_1',
      type: 'essay',
      question: 'Hai máy A và B cùng sản xuất một loại linh kiện. Máy A sản xuất $65\\%$ tổng sản lượng với tỉ lệ phế phẩm $2\\%$, máy B sản xuất $35\\%$ tổng sản lượng với tỉ lệ phế phẩm $4\\%$. Lấy ngẫu nhiên một linh kiện và thấy nó là phế phẩm. Tính xác suất để linh kiện đó do máy B sản xuất.',
      maxPoints: 1.5,
      shortAnswerKey: '0.52',
      rubric: [
        { step: 'Bước 1 (0.5 điểm)', description: 'Xác suất phế phẩm toàn phần: $P(E) = 0.65 \\times 0.02 + 0.35 \\times 0.04 = 0.027$.', points: 0.5 },
        { step: 'Bước 2 (1.0 điểm)', description: 'Theo công thức Bayes: $P(B|E) = \\dfrac{0.014}{0.027} = \\dfrac{14}{27} \\approx 0.52$.', points: 1.0 },
      ],
    },
    {
      id: 'essay_prob_2',
      type: 'essay',
      question: 'Một học sinh trả lời ngẫu nhiên $4$ câu hỏi trắc nghiệm khách quan, mỗi câu có $4$ phương án trong đó chỉ có $1$ phương án đúng. Tính xác suất để học sinh trả lời đúng ít nhất $1$ câu.',
      maxPoints: 1.5,
      shortAnswerKey: '0.68',
      rubric: [
        { step: 'Bước 1 (0.5 điểm)', description: 'Xác suất trả lời sai cả $4$ câu là $(3/4)^4 = \\dfrac{81}{256}$.', points: 0.5 },
        { step: 'Bước 2 (1.0 điểm)', description: 'Xác suất đúng ít nhất $1$ câu là $1 - \\dfrac{81}{256} = \\dfrac{175}{256} \\approx 0.68$.', points: 1.0 },
      ],
    },
  ];

  return {
    id: `exam-${Date.now()}`,
    title: examTitle,
    examCode,
    grade: '12',
    durationMinutes: 45,
    totalPoints: 10,
    textbook,
    topic: cleanTopic,
    createdAt: new Date().toISOString().split('T')[0],
    part3Type,
    multipleChoice,
    trueFalseQuestions,
    essays: part3Type === 'short_answer' ? probShort : probEssays,
    part4: probEssays,
  };
}

function buildGrade12MultiModuleExam(
  allowedModules: MathModuleKey[],
  part3Type: 'short_answer' | 'essay',
  textbook: string,
  suffix: number,
  fileName: string,
  topic: string = ''
): Exam {
  const pools: Exam[] = [];
  if (allowedModules.includes('functions')) pools.push(buildGrade12FunctionsExam(part3Type, textbook, suffix, fileName, topic));
  if (allowedModules.includes('integrals')) pools.push(buildGrade12IntegralsExam(part3Type, textbook, suffix, fileName, topic));
  if (allowedModules.includes('geometry_oxyz')) pools.push(buildGrade12OxyzExam(part3Type, textbook, suffix, fileName, topic));
  if (allowedModules.includes('statistics')) pools.push(buildGrade12StatisticsExam(part3Type, textbook, suffix, fileName, topic));
  if (allowedModules.includes('probability')) pools.push(buildGrade12ProbabilityExam(part3Type, textbook, suffix, fileName, topic));

  if (pools.length === 0) {
    return buildGrade12Exam(part3Type, textbook, suffix, fileName, topic);
  }
  if (pools.length === 1) {
    return pools[0];
  }

  // Round-robin interleave across only the allowed modules
  const mc: MultipleChoiceQuestion[] = [];
  const tf: TrueFalseQuestion[] = [];
  const sa: EssayQuestion[] = [];
  const p4: EssayQuestion[] = [];
  const maxLen = Math.max(...pools.map((p) => p.multipleChoice.length));
  for (let i = 0; i < maxLen; i++) {
    for (const p of pools) {
      if (p.multipleChoice[i]) mc.push({ ...p.multipleChoice[i], id: `mc_${mc.length + 1}` });
    }
  }
  for (let i = 0; i < 4; i++) {
    for (const p of pools) {
      if (p.trueFalseQuestions[i]) tf.push({ ...p.trueFalseQuestions[i], id: `tf_${tf.length + 1}` });
    }
  }
  for (let i = 0; i < 6; i++) {
    for (const p of pools) {
      if (p.essays[i]) sa.push({ ...p.essays[i], id: `${part3Type === 'short_answer' ? 'short' : 'essay'}_${sa.length + 1}` });
      if (p.part4?.[i]) p4.push({ ...p.part4[i], id: `essay_p4_${p4.length + 1}` });
    }
  }

  return {
    id: `exam-${Date.now()}`,
    title: topic ? `ĐỀ KIỂM TRA MÔN TOÁN LỚP 12 - ${topic.toUpperCase()}` : `ĐỀ KIỂM TRA MÔN TOÁN LỚP 12`,
    examCode: `TOAN12-${suffix}`,
    grade: '12',
    durationMinutes: 45,
    totalPoints: 10,
    textbook,
    topic: topic || pools.map((p) => p.topic).join(', '),
    createdAt: new Date().toISOString().split('T')[0],
    part3Type,
    multipleChoice: mc.slice(0, 20),
    trueFalseQuestions: tf.slice(0, 4),
    essays: sa.slice(0, 6),
    part4: p4.slice(0, 2),
  };
}

/**
 * Enforces topic purity on any AI-generated or digitized exam:
 * Filters out any question leaking a forbidden topic and backfills missing slots
 * with topic-pure questions matching the requested structure.
 */
export function enforceExamTopicScope(
  exam: Exam,
  scopeInput: {
    grade?: string;
    topic?: string;
    promptCustom?: string;
    fileName?: string;
    extractedText?: string;
    detailedTopics?: string;
    rawMatrixText?: string;
  },
  fallbackOptions?: {
    textbook?: string;
    part3Type?: 'short_answer' | 'essay';
    partsStructure?: '1_part' | '2_parts' | '3_parts' | '4_parts' | 'auto';
    matrix?: ExamMatrixData;
  }
): Exam {
  const scope = analyzeTopicScope({
    grade: scopeInput.grade || exam.grade,
    topic: scopeInput.topic || exam.topic,
    promptCustom: scopeInput.promptCustom,
    fileName: scopeInput.fileName,
    extractedText: scopeInput.extractedText,
    detailedTopics: scopeInput.detailedTopics,
    rawMatrixText: scopeInput.rawMatrixText,
  });

  if (!scope.isSingleOrRestrictedScope) {
    return exam;
  }

  const origMc = Array.isArray(exam.multipleChoice) ? exam.multipleChoice : (Array.isArray(exam.part1) ? exam.part1 : []);
  const origTf = Array.isArray(exam.trueFalseQuestions) ? exam.trueFalseQuestions : (Array.isArray(exam.part2) ? exam.part2 : []);
  const origP3 = Array.isArray(exam.part3) && exam.part3.length > 0
    ? exam.part3
    : (Array.isArray(exam.essays) ? exam.essays.filter((e) => !Array.isArray(exam.part4) || !exam.part4.some((p4) => p4.id === e.id)) : []);
  const origP4 = Array.isArray(exam.part4) ? exam.part4 : [];

  const filteredMc = origMc.filter((q) => scope.isQuestionAllowed(serializeQuestionForScope(q), q.visualType));
  const filteredTf = origTf.filter((q) => scope.isQuestionAllowed(serializeQuestionForScope(q), q.visualType));
  const filteredP3 = origP3.filter((q) => scope.isQuestionAllowed(serializeQuestionForScope(q), q.visualType));
  const filteredP4 = origP4.filter((q) => scope.isQuestionAllowed(serializeQuestionForScope(q), q.visualType));

  const hadLeak =
    filteredMc.length < origMc.length ||
    filteredTf.length < origTf.length ||
    filteredP3.length < origP3.length ||
    filteredP4.length < origP4.length;

  const targetStructure = (fallbackOptions?.partsStructure || exam.partsStructure || '3_parts') as '1_part' | '2_parts' | '3_parts' | '4_parts' | 'auto';
  const part3Type = fallbackOptions?.part3Type || exam.part3Type || 'short_answer';

  if (!hadLeak) {
    return {
      ...exam,
      topic:
        exam.topic && !exam.topic.startsWith('Ma trận')
          ? exam.topic
          : scope.allowedTopicLabel,
    };
  }

  // Generate clean topic-pure pool to refill exactly the removed slots
  const pureExam = buildStandardGdptExam({
    grade: scope.grade,
    subject: exam.subject || 'Toán học',
    topic: scopeInput.topic || scope.allowedTopicLabel,
    textbook: fallbackOptions?.textbook || exam.textbook,
    part3Type,
    partsStructure: targetStructure,
    matrix: fallbackOptions?.matrix,
    matrixFileName: scopeInput.fileName,
    promptCustom: scopeInput.promptCustom,
    extractedText: scopeInput.extractedText,
  });

  const refill = <T extends { id?: string }>(kept: T[], pool: T[], targetCount: number): T[] => {
    const seenTexts = new Set(kept.map((item) => serializeQuestionForScope(item).slice(0, 80)));
    const result = [...kept];
    for (const candidate of pool) {
      if (result.length >= targetCount) break;
      const sig = serializeQuestionForScope(candidate).slice(0, 80);
      if (!seenTexts.has(sig)) {
        seenTexts.add(sig);
        result.push(candidate);
      }
    }
    return result.slice(0, targetCount);
  };

  const nextMc = refill(filteredMc, pureExam.multipleChoice || [], origMc.length).map((q, i) => ({ ...q, id: q.id || `mc_${i + 1}` }));
  const nextTf = refill(filteredTf, pureExam.trueFalseQuestions || [], origTf.length).map((q, i) => ({ ...q, id: q.id || `tf_${i + 1}` }));
  const pureP3 = pureExam.part3 && pureExam.part3.length > 0 ? pureExam.part3 : pureExam.essays || [];
  const nextP3 = refill(filteredP3, pureP3, origP3.length).map((q, i) => ({ ...q, id: q.id || `sa_${i + 1}` }));
  const pureP4 = pureExam.part4 && pureExam.part4.length > 0 ? pureExam.part4 : [];
  const nextP4 = refill(filteredP4, pureP4, origP4.length).map((q, i) => ({ ...q, id: q.id || `essay_p4_${i + 1}` }));

  return {
    ...exam,
    topic: scope.allowedTopicLabel,
    multipleChoice: nextMc,
    trueFalseQuestions: nextTf,
    part1: nextMc,
    part2: nextTf,
    part3: nextP3,
    part4: nextP4,
    essays: [...nextP3, ...nextP4],
  };
}

/**
 * Transforms an exam into a 1-part, 2-part, 3-part, or 4-part structure
 * adhering to teacher selections or the extracted matrix specification.
 */
export function applyPartsStructure(
  exam: Exam,
  structure: '1_part' | '2_parts' | '3_parts' | '4_parts' | 'auto' = '3_parts',
  matrix?: ExamMatrixData,
  _part3Type: 'short_answer' | 'essay' = 'short_answer',
  scope?: TopicScopeAnalysis
): Exam {
  const numOr = (v: any, fb: number) =>
    v !== undefined && v !== null && !Number.isNaN(Number(v)) ? Number(v) : fb;

  let effectiveStructure = structure;
  if (effectiveStructure === 'auto' || !effectiveStructure) {
    const p2Cnt = numOr(matrix?.part2?.totalQuestions, 0);
    const p3Cnt = numOr(matrix?.part3?.totalQuestions, 0);
    const p4Cnt = numOr(matrix?.part4?.totalQuestions, 0);
    if (matrix?.partsStructure && matrix.partsStructure !== 'auto') {
      effectiveStructure = matrix.partsStructure;
    } else if (matrix?.partsCount === 1 || (matrix?.part1 && p2Cnt === 0 && p3Cnt === 0 && p4Cnt === 0)) {
      effectiveStructure = '1_part';
    } else if (matrix?.partsCount === 2 || (matrix?.part1 && (p2Cnt === 0 || p3Cnt === 0) && p4Cnt === 0)) {
      effectiveStructure = '2_parts';
    } else if (matrix?.partsCount === 4 || p4Cnt > 0) {
      effectiveStructure = '4_parts';
    } else {
      effectiveStructure = '3_parts';
    }
  }

  const mcTarget = numOr(
    matrix?.part1?.totalQuestions,
    effectiveStructure === '1_part' ? Math.min(20, exam.multipleChoice?.length || 20) : Math.min(12, exam.multipleChoice?.length || 12)
  );
  const tfTarget = numOr(matrix?.part2?.totalQuestions, Math.min(4, exam.trueFalseQuestions?.length || 4));
  const p3Target = numOr(matrix?.part3?.totalQuestions, exam.essays?.length || 2);
  const p4Target = numOr(matrix?.part4?.totalQuestions, 2);

  const trimMc = (pool: MultipleChoiceQuestion[], count: number, totalPts: number) => {
    const sliced = pool.slice(0, Math.max(0, count));
    const pt = Number((totalPts / (sliced.length || 1)).toFixed(2));
    return sliced.map((q) => ({ ...q, points: pt }));
  };

  const trimTf = (pool: TrueFalseQuestion[], count: number) =>
    pool.slice(0, Math.max(0, count)).map((q) => ({ ...q }));

  // 1 PHẦN: Trắc nghiệm 4 lựa chọn 100%
  if (effectiveStructure === '1_part') {
    const p1Pts = numOr(matrix?.part1?.points, 10.0);
    const mc = trimMc(exam.multipleChoice || [], mcTarget, p1Pts);
    return {
      ...exam,
      partsCount: 1,
      partsStructure: '1_part',
      totalPoints: numOr(matrix?.totalPoints, 10),
      multipleChoice: mc,
      trueFalseQuestions: [],
      essays: [],
      part1: mc,
      part2: [],
      part3: [],
      part4: [],
    };
  }

  // 2 PHẦN: Phần I + Phần II/III
  if (effectiveStructure === '2_parts') {
    const p1Pts = numOr(matrix?.part1?.points, 7.0);
    const mc = trimMc(exam.multipleChoice || [], mcTarget, p1Pts);

    if (tfTarget > 0 && p3Target === 0) {
      const tf = trimTf(exam.trueFalseQuestions || [], tfTarget);
      return {
        ...exam,
        partsCount: 2,
        partsStructure: '2_parts',
        totalPoints: numOr(matrix?.totalPoints, 10),
        multipleChoice: mc,
        trueFalseQuestions: tf,
        essays: [],
        part1: mc,
        part2: tf,
        part3: [],
        part4: [],
      };
    }

    const p3Pts = numOr(matrix?.part3?.points, 3.0);
    const slicedEssays = (exam.essays || []).slice(0, Math.max(0, p3Target));
    const pointsPerEssay = Number((p3Pts / (slicedEssays.length || 1)).toFixed(2));
    const essays = slicedEssays.map((q) => ({ ...q, maxPoints: pointsPerEssay }));
    return {
      ...exam,
      partsCount: 2,
      partsStructure: '2_parts',
      totalPoints: numOr(matrix?.totalPoints, 10),
      multipleChoice: mc,
      trueFalseQuestions: [],
      essays,
      part1: mc,
      part2: [],
      part3: essays,
      part4: [],
    };
  }

  // 4 PHẦN
  if (effectiveStructure === '4_parts') {
    const p1Pts = numOr(matrix?.part1?.points, 3.0);
    const p3Pts = numOr(matrix?.part3?.points, 2.0);
    const p4Pts = numOr(matrix?.part4?.points, 2.0);
    const mc = trimMc(exam.multipleChoice || [], mcTarget, p1Pts);
    const tf = trimTf(exam.trueFalseQuestions || [], tfTarget);

    const rawShort = exam.essays.filter((e) => e.type === 'short_answer' || (!e.type && e.shortAnswerKey));
    const shortPool = rawShort.length > 0 ? rawShort : exam.essays;
    const slicedShort = shortPool.slice(0, Math.max(0, p3Target));
    const p3PtEach = Number((p3Pts / (slicedShort.length || 1)).toFixed(2));
    const shortAnswers: EssayQuestion[] = slicedShort.map((q, idx) => ({
      ...q,
      id: `sa_${idx + 1}`,
      type: 'short_answer' as const,
      maxPoints: p3PtEach,
    }));

    const p4PtEach = Number((p4Pts / (Math.max(1, p4Target))).toFixed(2));
    const prebuiltP4 = Array.isArray(exam.part4) && exam.part4.length > 0
      ? exam.part4.map((q) => ({ ...q, maxPoints: p4PtEach }))
      : [];

    const allowClassicGeoP4 = !scope?.isSingleOrRestrictedScope || scope.allowedModules.includes('geometry_space') || scope.allowedModules.includes('geometry_oxyz') || scope.allowedModules.includes('oxy_vectors');

    const defaultP4: EssayQuestion[] = [
      {
        id: 'essay_p4_1',
        type: 'essay' as const,
        question:
          exam.grade === '11'
            ? 'Giải bài toán thực tế: Một người gửi tiết kiệm ngân hàng số tiền 100 triệu đồng với lãi suất kép 6.5%/năm. Hỏi sau ít nhất bao nhiêu năm người đó nhận được số tiền cả gốc lẫn lãi vượt quá 200 triệu đồng?'
            : exam.grade === '10'
            ? 'Một cổng chào hình parabol có chiều cao 8 mét và khoảng cách giữa hai chân cổng là 12 mét. Người ta muốn thiết kế một khung pano hình chữ nhật đặt phía trong cổng. Tìm diện tích lớn nhất của khung chữ nhật đó.'
            : 'Một hồ bơi hình chữ nhật có chu vi 120 mét. Tìm kích thước của hồ bơi để diện tích mặt nước là lớn nhất.',
        maxPoints: p4PtEach,
        shortAnswerKey: exam.grade === '11' ? '12' : exam.grade === '10' ? '48' : '900',
        rubric: [
          { step: 'Bước 1', description: 'Thiết lập mô hình hàm số hoặc phương trình tương ứng.', points: Number((p4PtEach / 2).toFixed(2)) },
          { step: 'Bước 2', description: 'Giải và tìm giá trị tối ưu, kết luận đáp số.', points: Number((p4PtEach / 2).toFixed(2)) },
        ],
      },
      ...(allowClassicGeoP4
        ? [
            {
              id: 'essay_p4_2',
              type: 'essay' as const,
              question:
                exam.grade === '11'
                  ? 'Cho hình chóp $S.ABCD$ có đáy $ABCD$ là hình vuông cạnh $a$, tam giác $SAB$ đều và nằm trong mặt phẳng vuông góc với đáy. Gọi $H$ là trung điểm của $AB$. Chứng minh $SH \\perp (ABCD)$ và tính khoảng cách từ $H$ đến mặt phẳng $(SCD)$.'
                  : exam.grade === '10'
                  ? 'Trong mặt phẳng tọa độ $Oxy$, cho tam giác $ABC$ có $A(1; 3), B(-2; 1), C(4; -1)$. Tìm tọa độ trực tâm $H$ của tam giác $ABC$ và tính diện tích tam giác $ABC$.'
                  : 'Cho hình lăng trụ tam giác đều $ABC.A\'B\'C\'$ có cạnh đáy bằng $a$, khoảng cách từ $A$ đến mặt phẳng $(A\'BC)$ bằng $\\frac{a\\sqrt{3}}{4}$. Tính thể tích khối lăng trụ đã cho.',
              maxPoints: p4PtEach,
              shortAnswerKey: 'a*sqrt(3)/4',
              rubric: [
                { step: 'Bước 1', description: 'Dựng hình, xác định đường cao và khoảng cách.', points: Number((p4PtEach / 2).toFixed(2)) },
                { step: 'Bước 2', description: 'Tính toán ra kết quả chính xác theo công thức.', points: Number((p4PtEach / 2).toFixed(2)) },
              ],
            },
          ]
        : [
            {
              id: 'essay_p4_2',
              type: 'essay' as const,
              question: 'Cho hàm số $y = x^3 - 3x^2 + 2$. Khảo sát sự biến thiên và tìm tất cả các giá trị của tham số $m$ để phương trình $|x^3 - 3x^2 + 2| = m$ có đúng $6$ nghiệm thực phân biệt.',
              maxPoints: p4PtEach,
              shortAnswerKey: '0 < m < 2',
              rubric: [
                { step: 'Bước 1', description: 'Tìm cực trị và vẽ bảng biến thiên hàm số $y = x^3 - 3x^2 + 2$.', points: Number((p4PtEach / 2).toFixed(2)) },
                { step: 'Bước 2', description: 'Suy ra đồ thị $|f(x)|$ và biện luận $0 < m < 2$.', points: Number((p4PtEach / 2).toFixed(2)) },
              ],
            },
          ]),
    ];
    const essayQuestions = (prebuiltP4.length > 0 ? prebuiltP4 : defaultP4).slice(0, Math.max(0, p4Target));

    return {
      ...exam,
      partsCount: 4,
      partsStructure: '4_parts',
      totalPoints: numOr(matrix?.totalPoints, 10),
      multipleChoice: mc,
      trueFalseQuestions: tf,
      essays: [...shortAnswers, ...essayQuestions],
      part1: mc,
      part2: tf,
      part3: shortAnswers,
      part4: essayQuestions,
    };
  }

  // 3 PHẦN: Chuẩn Bộ GD&ĐT (Phần I + Phần II + Phần III)
  const p1Pts = numOr(matrix?.part1?.points, 3.0);
  const p3Pts = numOr(matrix?.part3?.points, 3.0);
  const mc = trimMc(exam.multipleChoice || [], mcTarget, p1Pts);
  const tf = trimTf(exam.trueFalseQuestions || [], tfTarget);
  const p3Sliced = (exam.essays || []).slice(0, Math.max(0, p3Target));
  const p3PtEach = Number((p3Pts / (p3Sliced.length || 1)).toFixed(2));
  const p3Final = p3Sliced.map((q) => ({ ...q, maxPoints: p3PtEach }));

  return {
    ...exam,
    partsCount: 3,
    partsStructure: '3_parts',
    totalPoints: numOr(matrix?.totalPoints, 10),
    multipleChoice: mc,
    trueFalseQuestions: tf,
    essays: p3Final,
    part1: mc,
    part2: tf,
    part3: p3Final,
    part4: [],
  };
}

function buildNonMathSubjectExam(
  subject: string,
  grade: string,
  part3Type: 'short_answer' | 'essay',
  textbook: string,
  suffix: number,
  topic: string
): Exam {
  const sLower = subject.toLowerCase();
  const cleanTopic = topic?.trim() || `Ôn tập tổng hợp môn ${subject}`;
  const prefix = sLower.includes('vật')
    ? 'LY'
    : sLower.includes('hóa')
    ? 'HOA'
    : sLower.includes('sinh')
    ? 'SINH'
    : sLower.includes('anh')
    ? 'ANH'
    : sLower.includes('văn')
    ? 'VAN'
    : sLower.includes('sử')
    ? 'SU'
    : sLower.includes('địa')
    ? 'DIA'
    : sLower.includes('tin')
    ? 'TIN'
    : 'ONTAP';
  const examCode = `${prefix}${grade}-${suffix}`;
  const examTitle = `ĐỀ ÔN TẬP MÔN ${subject.toUpperCase()} LỚP ${grade} - ${cleanTopic.toUpperCase()}`;

  const bankBySubject = (): {
    mc: MultipleChoiceQuestion[];
    tf: TrueFalseQuestion[];
    es: EssayQuestion[];
  } => {
    if (sLower.includes('vật')) {
      return {
        mc: [
          {
            id: 'mc_1',
            question: 'Trong dao động điều hòa với phương trình $x = A\\cos(\\omega t + \\varphi)$, đại lượng nào sau đây luôn dương?',
            options: ['A. Biên độ $A$', 'B. Li độ $x$', 'C. Vận tốc $v$', 'D. Pha ban đầu $\\varphi$'],
            correctAnswer: 'A',
            points: 0.5,
            explanation: 'Biên độ dao động $A > 0$ đặc trưng cho độ lệch cực đại so với vị trí cân bằng.',
          },
          {
            id: 'mc_2',
            question: 'Chu kì dao động nhỏ của con lắc đơn chiều dài $\\ell$ tại nơi có gia tốc trọng trường $g$ là:',
            options: ['A. $T = 2\\pi\\sqrt{\\frac{\\ell}{g}}$', 'B. $T = 2\\pi\\sqrt{\\frac{g}{\\ell}}$', 'C. $T = \\frac{1}{2\\pi}\\sqrt{\\frac{g}{\\ell}}$', 'D. $T = \\pi\\sqrt{\\frac{\\ell}{g}}$'],
            correctAnswer: 'A',
            points: 0.5,
            explanation: 'Công thức chu kì con lắc đơn: $T = 2\\pi\\sqrt{\\ell / g}$.',
          },
          {
            id: 'mc_3',
            question: 'Sóng cơ truyền được trong các môi trường nào sau đây?',
            options: ['A. Rắn, lỏng, khí', 'B. Chỉ chất rắn và chân không', 'C. Rắn, lỏng, chân không', 'D. Chỉ chất khí và lỏng'],
            correctAnswer: 'A',
            points: 0.5,
            explanation: 'Sóng cơ không truyền được trong chân không.',
          },
          {
            id: 'mc_4',
            question: 'Đơn vị của cường độ điện trường trong hệ SI là:',
            options: ['A. $\\mathrm{V/m}$', 'B. $\\mathrm{C}$', 'C. $\\mathrm{J}$', 'D. $\\mathrm{W}$'],
            correctAnswer: 'A',
            points: 0.5,
            explanation: 'Cường độ điện trường $E = F/q$ hay $U/d$ có đơn vị là Vôn trên mét ($\\mathrm{V/m}$).',
          },
        ],
        tf: [
          {
            id: 'tf_1',
            prompt: 'Một vật dao động điều hòa với phương trình $x = 5\\cos(4\\pi t)\\,(\\mathrm{cm})$. Xét các khẳng định sau:',
            pointsPerSub: 0.25,
            items: [
              { key: 'a', statement: 'Biên độ dao động của vật là $5\\,\\mathrm{cm}$.', isCorrect: true },
              { key: 'b', statement: 'Tần số góc của dao động là $4\\pi\\,\\mathrm{rad/s}$.', isCorrect: true },
              { key: 'c', statement: 'Chu kì dao động của vật bằng $2\\,\\mathrm{s}$.', isCorrect: false },
              { key: 'd', statement: 'Tốc độ cực đại của vật là $20\\pi\\,\\mathrm{cm/s}$.', isCorrect: true },
            ],
          },
        ],
        es: [
          {
            id: 'short_1',
            type: part3Type === 'short_answer' ? 'short_answer' : 'essay',
            question: 'Một sóng cơ có tần số $25\\,\\mathrm{Hz}$ truyền với tốc độ $10\\,\\mathrm{m/s}$. Bước sóng của sóng này tính theo mét là bao nhiêu?',
            maxPoints: 1.0,
            shortAnswerKey: '0.4',
            rubric: [{ step: 'Bước 1', description: '$\\lambda = v / f = 10 / 25 = 0.4\\,\\mathrm{m}$.', points: 1.0 }],
          },
        ],
      };
    }

    if (sLower.includes('hóa')) {
      return {
        mc: [
          {
            id: 'mc_1',
            question: 'Công thức tổng quát của este no, đơn chức, mạch hở là:',
            options: ['A. $\\mathrm{C}_n\\mathrm{H}_{2n}\\mathrm{O}_2\\,(n \\ge 2)$', 'B. $\\mathrm{C}_n\\mathrm{H}_{2n+2}\\mathrm{O}_2\\,(n \\ge 2)$', 'C. $\\mathrm{C}_n\\mathrm{H}_{2n-2}\\mathrm{O}_2\\,(n \\ge 2)$', 'D. $\\mathrm{C}_n\\mathrm{H}_{2n}\\mathrm{O}\\,(n \\ge 2)$'],
            correctAnswer: 'A',
            points: 0.5,
            explanation: 'Este no, đơn chức, mạch hở có dạng $\\mathrm{C}_n\\mathrm{H}_{2n}\\mathrm{O}_2$ với $n \\ge 2$.',
          },
          {
            id: 'mc_2',
            question: 'Kim loại nào sau đây có tính dẫn điện tốt nhất ở điều kiện thường?',
            options: ['A. $\\mathrm{Ag}$', 'B. $\\mathrm{Cu}$', 'C. $\\mathrm{Au}$', 'D. $\\mathrm{Al}$'],
            correctAnswer: 'A',
            points: 0.5,
            explanation: 'Thứ tự dẫn điện giảm dần: $\\mathrm{Ag > Cu > Au > Al > Fe}$.',
          },
          {
            id: 'mc_3',
            question: 'Dung dịch làm quỳ tím hóa xanh là:',
            options: ['A. Metylamin ($\\mathrm{CH_3NH_2}$)', 'B. Anilin ($\\mathrm{C_6H_5NH_2}$)', 'C. Axit axetic', 'D. Glucozơ'],
            correctAnswer: 'A',
            points: 0.5,
            explanation: 'Metylamin có tính bazơ mạnh hơn amoniac nên làm xanh quỳ tím.',
          },
        ],
        tf: [
          {
            id: 'tf_1',
            prompt: 'Xét tính chất hóa học của hợp chất etyl axetat ($\\mathrm{CH_3COOC_2H_5}$):',
            pointsPerSub: 0.25,
            items: [
              { key: 'a', statement: 'Etyl axetat ít tan trong nước và có mùi thơm dễ chịu.', isCorrect: true },
              { key: 'b', statement: 'Thủy phân hoàn toàn etyl axetat trong dung dịch $\\mathrm{NaOH}$ thu được muối $\\mathrm{CH_3COONa}$.', isCorrect: true },
              { key: 'c', statement: 'Phản ứng este hóa giữa $\\mathrm{CH_3COOH}$ và $\\mathrm{C_2H_5OH}$ là phản ứng một chiều.', isCorrect: false },
              { key: 'd', statement: 'Phân tử khối của etyl axetat là $88\\,\\mathrm{amu}$.', isCorrect: true },
            ],
          },
        ],
        es: [
          {
            id: 'short_1',
            type: part3Type === 'short_answer' ? 'short_answer' : 'essay',
            question: 'Cho $8.8\\,\\mathrm{gam}$ etyl axetat tác dụng vừa đủ với dung dịch $\\mathrm{NaOH}$ đun nóng. Khối lượng muối $\\mathrm{CH_3COONa}$ thu được là bao nhiêu gam?',
            maxPoints: 1.0,
            shortAnswerKey: '8.2',
            rubric: [{ step: 'Bước 1', description: '$n_{\\text{este}} = 8.8 / 88 = 0.1\\,\\mathrm{mol} \\implies m_{\\mathrm{CH_3COONa}} = 0.1 \\times 82 = 8.2\\,\\mathrm{g}$.', points: 1.0 }],
          },
        ],
      };
    }

    if (sLower.includes('anh')) {
      return {
        mc: [
          {
            id: 'mc_1',
            question: 'Choose the word whose underlined part differs from the other three in pronunciation: **A.** book<u>s</u> **B.** pen<u>s</u> **C.** bag<u>s</u> **D.** ruler<u>s</u>',
            options: ['A. books', 'B. pens', 'C. bags', 'D. rulers'],
            correctAnswer: 'A',
            points: 0.5,
            explanation: 'Ending "-s" in "books" is pronounced /s/, while the others are /z/.',
          },
          {
            id: 'mc_2',
            question: 'By the time we arrived at the station, the train ______ already.',
            options: ['A. had left', 'B. leaves', 'C. is leaving', 'D. will leave'],
            correctAnswer: 'A',
            points: 0.5,
            explanation: 'Past perfect tense ("had left") describes an action completed before another past event.',
          },
          {
            id: 'mc_3',
            question: 'If she ______ harder, she would pass the final examination easily.',
            options: ['A. studied', 'B. studies', 'C. will study', 'D. has studied'],
            correctAnswer: 'A',
            points: 0.5,
            explanation: 'Second conditional uses past simple in the "if" clause.',
          },
        ],
        tf: [
          {
            id: 'tf_1',
            prompt: 'Read the short statement: "Renewable energy sources such as solar and wind power help reduce greenhouse gas emissions and protect our planet." Decide whether the following statements are True or False:',
            pointsPerSub: 0.25,
            items: [
              { key: 'a', statement: 'Solar and wind power are examples of renewable energy.', isCorrect: true },
              { key: 'b', statement: 'Renewable energy increases greenhouse gas emissions.', isCorrect: false },
              { key: 'c', statement: 'Using clean energy helps protect the Earth.', isCorrect: true },
              { key: 'd', statement: 'Coal is mentioned in the sentence as a renewable source.', isCorrect: false },
            ],
          },
        ],
        es: [
          {
            id: 'short_1',
            type: part3Type === 'short_answer' ? 'short_answer' : 'essay',
            question: 'Fill in the blank with ONE suitable word: "English is spoken ______ millions of people all over the world."',
            maxPoints: 1.0,
            shortAnswerKey: 'by',
            rubric: [{ step: 'Step 1', description: 'Passive voice requires preposition "by".', points: 1.0 }],
          },
        ],
      };
    }

    return {
      mc: [
        {
          id: 'mc_1',
          question: `Câu hỏi trọng tâm thuộc chuyên đề "${cleanTopic}" (môn ${subject} lớp ${grade}): Nội dung cốt lõi cần nắm vững khi ôn tập là gì?`,
          options: [
            'A. Hệ thống hóa khái niệm cơ bản và phương pháp giải quyết vấn đề theo chương trình GDPT 2018',
            'B. Chỉ học thuộc lòng máy móc không cần vận dụng thực tiễn',
            'C. Bỏ qua kiến thức nền tảng của bài học trong SGK',
            'D. Không cần liên hệ với nội dung các bài cùng chương',
          ],
          correctAnswer: 'A',
          points: 0.5,
          explanation: `Theo định hướng GDPT 2018 môn ${subject}, học sinh cần nắm chắc khái niệm cốt lõi và biết vận dụng giải quyết tình huống thực tiễn.`,
        },
        {
          id: 'mc_2',
          question: `Khi phân tích bài tập thuộc nội dung "${cleanTopic}" (${subject} ${grade}), bước tiếp cận chuẩn xác đầu tiên là:`,
          options: [
            'A. Đọc kỹ đề bài, xác định dữ kiện giả thiết và yêu cầu cần giải quyết',
            'B. Đoán ngẫu nhiên đáp án mà không kiểm chứng',
            'C. Áp dụng công thức của chuyên đề khác không liên quan',
            'D. Bỏ qua các điều kiện ràng buộc của đề bài',
          ],
          correctAnswer: 'A',
          points: 0.5,
          explanation: 'Xác định đúng giả thiết và yêu cầu trọng tâm giúp lựa chọn phương pháp làm bài chính xác.',
        },
        {
          id: 'mc_3',
          question: `Trong chương trình ${subject} lớp ${grade} (${textbook}), việc ôn tập theo từng bài và tổng hợp chương giúp học sinh:`,
          options: [
            'A. Kết nối logic kiến thức, nâng cao năng lực tự học và sẵn sàng cho kỳ thi giữa kỳ, cuối kỳ',
            'B. Làm giảm sự tập trung vào nội dung chính',
            'C. Không có tác dụng đối với bài kiểm tra định kỳ',
            'D. Chỉ áp dụng cho một câu hỏi duy nhất',
          ],
          correctAnswer: 'A',
          points: 0.5,
          explanation: 'Ôn tập có hệ thống theo bài và chương giúp củng cố vững chắc kiến thức toàn diện.',
        },
      ],
      tf: [
        {
          id: 'tf_1',
          prompt: `Đánh giá nhận định ôn tập về chủ đề "${cleanTopic}" môn ${subject} lớp ${grade}:`,
          pointsPerSub: 0.25,
          items: [
            { key: 'a', statement: `Nội dung ôn tập bám sát chuẩn kiến thức, kỹ năng môn ${subject} lớp ${grade}.`, isCorrect: true },
            { key: 'b', statement: 'Học sinh cần đọc kỹ yêu cầu câu hỏi và giải thích rõ ràng khi làm bài tự luận/trả lời ngắn.', isCorrect: true },
            { key: 'c', statement: 'Kiến thức các bài trong cùng một chương hoàn toàn tách rời, không liên hệ với nhau.', isCorrect: false },
            { key: 'd', statement: 'Luyện tập thường xuyên qua ngân hàng câu hỏi giúp cải thiện tốc độ và độ chính xác.', isCorrect: true },
          ],
        },
      ],
      es: [
        {
          id: 'essay_1',
          type: 'essay',
          question: `Trình bày tóm tắt các ý trọng tâm của chuyên đề "${cleanTopic}" trong chương trình ${subject} lớp ${grade} và nêu một ví dụ minh họa cụ thể.`,
          maxPoints: 2.0,
          shortAnswerKey: cleanTopic,
          rubric: [
            { step: 'Ý 1 (1.0 điểm)', description: `Nêu đúng các nội dung, khái niệm hoặc quy luật trọng tâm của chuyên đề ${cleanTopic}.`, points: 1.0 },
            { step: 'Ý 2 (1.0 điểm)', description: 'Trình bày ví dụ minh họa hợp lý, lập luận rõ ràng theo chuẩn SGK.', points: 1.0 },
          ],
        },
      ],
    };
  };

  const bank = bankBySubject();
  return {
    id: `exam-${Date.now()}`,
    title: examTitle,
    examCode,
    subject,
    grade,
    durationMinutes: 45,
    totalPoints: 10,
    textbook,
    topic: cleanTopic,
    createdAt: new Date().toISOString().split('T')[0],
    part3Type,
    multipleChoice: bank.mc,
    trueFalseQuestions: bank.tf,
    essays: bank.es,
    part4: bank.es,
  };
}

