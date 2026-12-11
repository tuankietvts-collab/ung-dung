import { Exam, MultipleChoiceQuestion, TrueFalseQuestion, EssayQuestion, ExamMatrixData } from '../types/exam';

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
  const combined = [
    options.topic || '',
    options.promptCustom || '',
    options.matrixFileName || '',
    options.extractedText || '',
    options.matrix?.topic || '',
    options.matrix?.detailedTopics || '',
    options.matrix?.rawMatrixText || '',
  ]
    .join(' ')
    .toLowerCase();

  const mentionsOxyz =
    combined.includes('oxyz') ||
    combined.includes('tọa độ trong không gian') ||
    combined.includes('toa do trong khong gian') ||
    combined.includes('tọa độ không gian') ||
    combined.includes('hình học oxyz') ||
    combined.includes('hinh hoc oxyz');

  if (!mentionsOxyz) return false;

  const mentionsOtherChapters =
    combined.includes('khảo sát hàm số') ||
    combined.includes('khao sat ham so') ||
    combined.includes('nguyên hàm') ||
    combined.includes('nguyen ham') ||
    combined.includes('tích phân') ||
    combined.includes('tich phan') ||
    combined.includes('xác suất có điều kiện');

  return !mentionsOtherChapters;
}

/**
 * Builds a 100% compliant GDPT 2018 Vietnamese High School Math Exam (Toán 10, 11, 12).
 * Formatted flexibly according to 1, 2, 3, or 4 parts as requested by teacher or matrix.
 * Respects single-topic outlines (such as Hình học Oxyz).
 */
export function buildStandardGdptExam(options: StandardExamBuildOptions): Exam {
  const isOxyz = isOxyzFocusedContext(options);
  const gradeStr = String(options.grade || (isOxyz ? '12' : '11')).trim();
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
  const userTopic = options.topic || '';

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
      ...applyPartsStructure(nonMathBase, partsStructure, options.matrix, part3Type),
      subject: effectiveSubject,
    };
  }

  let baseExam: Exam;
  if (effectiveGrade === '11') {
    baseExam = buildGrade11Exam(isMidterm1, isFinal1, isMidterm2, part3Type, textbook, randomSuffix, fileName, userTopic);
  } else if (effectiveGrade === '10') {
    baseExam = buildGrade10Exam(part3Type, textbook, randomSuffix, fileName, userTopic);
  } else if (isOxyz) {
    baseExam = buildGrade12OxyzExam(part3Type, textbook, randomSuffix, fileName, userTopic);
  } else {
    baseExam = buildGrade12Exam(part3Type, textbook, randomSuffix, fileName, userTopic);
  }

  const built = applyPartsStructure(baseExam, partsStructure, options.matrix, part3Type);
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

/**
 * Transforms an exam into a 1-part, 2-part, 3-part, or 4-part structure
 * adhering to teacher selections or the extracted matrix specification.
 */
export function applyPartsStructure(
  exam: Exam,
  structure: '1_part' | '2_parts' | '3_parts' | '4_parts' | 'auto' = '3_parts',
  matrix?: ExamMatrixData,
  _part3Type: 'short_answer' | 'essay' = 'short_answer'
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

