export type MathModuleKey =
  | 'functions'
  | 'integrals'
  | 'geometry_oxyz'
  | 'geometry_space'
  | 'probability_stats'
  | 'trig'
  | 'sequences'
  | 'limits'
  | 'exp_log'
  | 'sets_logic'
  | 'quad_functions'
  | 'oxy_vectors';

export interface TopicScopeInput {
  grade?: string;
  topic?: string;
  promptCustom?: string;
  fileName?: string;
  extractedText?: string;
  detailedTopics?: string;
  rawMatrixText?: string;
}

export interface TopicScopeAnalysis {
  grade: '10' | '11' | '12';
  isSingleOrRestrictedScope: boolean;
  allowedModules: MathModuleKey[];
  forbiddenModules: MathModuleKey[];
  allowedTopicLabel: string;
  strictPromptDirective: string;
  detectQuestionModule: (text: string, visualType?: string) => MathModuleKey | null;
  isQuestionAllowed: (text: string, visualType?: string) => boolean;
}

const MODULE_LABELS: Record<MathModuleKey, string> = {
  functions: 'Hàm số & Ứng dụng đạo hàm (đơn điệu, cực trị, GTLN/GTNN, tiệm cận, bảng biến thiên, đồ thị)',
  integrals: 'Nguyên hàm, Tích phân & Ứng dụng tích phân',
  geometry_oxyz: 'Hình học không gian tọa độ Oxyz (vectơ, mặt phẳng, đường thẳng, mặt cầu)',
  geometry_space: 'Hình học không gian cổ điển (quan hệ song song, vuông góc, góc, khoảng cách, thể tích chóp/lăng trụ)',
  probability_stats: 'Xác suất & Thống kê (mẫu số liệu ghép nhóm, biến cố, xác suất có điều kiện, Bayes)',
  trig: 'Hàm số & Phương trình lượng giác',
  sequences: 'Dãy số, Cấp số cộng & Cấp số nhân',
  limits: 'Giới hạn & Hàm số liên tục',
  exp_log: 'Hàm số Mũ & Logarit',
  sets_logic: 'Mệnh đề, Tập hợp & Bất phương trình bậc nhất hai ẩn',
  quad_functions: 'Hàm số bậc hai, Parabol & Tam thức bậc hai',
  oxy_vectors: 'Hệ thức lượng, Vectơ & Tọa độ mặt phẳng Oxy',
};

const GENERIC_DEFAULT_TOPICS = [
  'khảo sát hàm số, cực trị & tích phân',
  'khảo sát hàm số, nguyên hàm - tích phân & tọa độ oxyz',
  'lượng giác, dãy số - cấp số cộng/nhân, giới hạn & hình học không gian',
  'hàm số lượng giác, cấp số cộng/nhân, giới hạn & quan hệ song song',
  'hàm số bậc hai, tam thức & bất phương trình bậc hai',
  'mệnh đề - tập hợp, bất phương trình, hàm số bậc 2 & vectơ',
];

function isGenericDefaultTopic(topic: string): boolean {
  const clean = (topic || '').trim().toLowerCase();
  if (!clean) return true;
  if (clean.startsWith('ma trận đề thi') || clean.startsWith('ma trận bóc tách') || clean.startsWith('ôn tập tổng hợp')) {
    return true;
  }
  return GENERIC_DEFAULT_TOPICS.some((g) => clean === g);
}

function scanModulesInText(rawText: string, grade: '10' | '11' | '12'): Set<MathModuleKey> {
  const text = (rawText || '').toLowerCase();
  const found = new Set<MathModuleKey>();
  if (!text.trim()) return found;

  // Grade 12 / general calculus function topics
  const hasQuadOnly = /hàm số bậc hai|ham so bac hai|parabol/.test(text);
  const hasTrigOnly = /hàm số lượng giác|ham so luong giac|phương trình lượng giác|lượng giác|luong giac/.test(text);
  const hasExpLogWord = /hàm số mũ|hàm số logarit|phương trình mũ|phương trình logarit|bất phương trình mũ|bất phương trình logarit|mũ và logarit|mũ & logarit|lũy thừa/.test(text);

  const hasFunctions12 =
    /khảo sát hàm số|khao sat ham so|ứng dụng đạo hàm|ung dung dao ham|tính đơn điệu|tinh don dieu|đồng biến|dong bien|nghịch biến|nghich bien|cực trị|cuc tri|cực đại|cuc dai|cực tiểu|cuc tieu|tiệm cận|tiem can|bảng biến thiên|bang bien thien|đồ thị hàm số|do thi ham so|gtln|gtnn|giá trị lớn nhất|giá trị nhỏ nhất|tương giao/.test(
      text
    ) ||
    (grade === '12' && /hàm số|ham so|đạo hàm|dao ham/.test(text) && !hasQuadOnly && !hasTrigOnly);

  if (hasFunctions12 && grade !== '10') {
    found.add('functions');
  }

  if (/nguyên hàm|nguyen ham|tích phân|tich phan|diện tích hình phẳng|thể tích khối tròn xoay/.test(text)) {
    found.add('integrals');
  }

  if (
    /oxyz|tọa độ trong không gian|toa do trong khong gian|tọa độ không gian|toa do khong gian|hình học oxyz|hinh hoc oxyz|tích có hướng|mặt cầu/.test(
      text
    ) ||
    (/mặt phẳng/.test(text) && /vectơ pháp tuyến|phương trình mặt phẳng/.test(text))
  ) {
    found.add('geometry_oxyz');
  }

  if (
    /hình chóp|hinh chop|lăng trụ|lang tru|tứ diện|tu dien|quan hệ song song|quan he song song|quan hệ vuông góc|quan he vuong goc|thể tích khối|khoảng cách giữa hai đường thẳng chéo nhau/.test(
      text
    ) ||
    (grade === '11' && /hình học không gian|hinh hoc khong gian|hình không gian/.test(text))
  ) {
    found.add('geometry_space');
  }

  if (
    /xác suất|xac suat|biến cố|bien co|bayes|toàn phần|mẫu số liệu|mau so lieu|tần số ghép nhóm|tan so ghep nhom|tứ phân vị|tu phan vi|phương sai|phuong sai|độ lệch chuẩn|do lech chuan|khoảng biến thiên|thống kê|thong ke|tổ hợp|to hop|chỉnh hợp|hoán vị/.test(
      text
    )
  ) {
    found.add('probability_stats');
  }

  if (hasTrigOnly) found.add('trig');
  if (/cấp số cộng|cap so cong|cấp số nhân|cap so nhan|dãy số|day so/.test(text)) found.add('sequences');
  if (/giới hạn|gioi han|hàm số liên tục|ham so lien tuc/.test(text)) found.add('limits');
  if (hasExpLogWord) found.add('exp_log');

  if (grade === '10') {
    if (/mệnh đề|menh de|tập hợp|tap hop|bất phương trình bậc nhất/.test(text)) found.add('sets_logic');
    if (hasQuadOnly || /tam thức bậc hai|tam thuc bac hai|bất phương trình bậc hai/.test(text)) found.add('quad_functions');
    if (/vectơ|vector|hệ thức lượng|\boxy\b|tọa độ trong mặt phẳng|đường tròn trong mặt phẳng/.test(text)) {
      found.add('oxy_vectors');
    }
  }

  return found;
}

export function detectQuestionModule(text: string, visualType?: string): MathModuleKey | null {
  const v = (visualType || '').toLowerCase();
  if (v === 'geometry_oxyz') return 'geometry_oxyz';
  if (v === 'geometry_pyramid') return 'geometry_space';
  if (v === 'statistics_table') return 'probability_stats';
  if (
    v === 'variation_table_cubic' ||
    v === 'variation_table_rational' ||
    v === 'variation_table_quartic' ||
    v === 'plot_cubic' ||
    v === 'plot_rational' ||
    v === 'plot_quartic' ||
    v === 'sign_table'
  ) {
    return 'functions';
  }

  const clean = (text || '').toLowerCase();
  if (!clean.trim()) return null;

  // 1. Integrals / Antiderivatives (very distinct markers)
  if (
    /nguyên hàm|tích phân|\\int(?:_|\\limits|\s|\()|diện tích hình phẳng|thể tích khối tròn xoay|họ tất cả các nguyên hàm|f'\(x\)\s*=\s*f\(x\)|\\mathrm\{d\}x|\\,\s*dx\b/.test(
      clean
    )
  ) {
    return 'integrals';
  }

  // 2. Oxyz 3D Coordinate Geometry
  if (
    /oxyz|không gian với hệ tọa độ|trong không gian\s*\$?o?x?y?z?\$?.*?(?:vectơ|mặt phẳng|mặt cầu|đường thẳng|tọa độ)|vectơ pháp tuyến|vectơ chỉ phương|tích có hướng|phương trình mặt cầu|mặt cầu\s*\(s\)|tọa độ trọng tâm.*?;.*?;|phương trình theo đoạn chắn|hình chiếu vuông góc.*?;.*?;/.test(
      clean
    )
  ) {
    return 'geometry_oxyz';
  }

  // 3. Classical 3D Geometry (chóp, lăng trụ, tứ diện)
  if (
    /hình chóp|khối chóp|hình lăng trụ|lăng trụ đứng|lăng trụ tam giác|khối lăng trụ|tứ diện đều|tứ diện\s*[a-z]{4}|đáy là hình vuông|đáy là tam giác đều|vuông góc với mặt phẳng đáy|góc giữa đường thẳng và mặt phẳng|hai mặt phẳng vuông góc|khoảng cách từ .* đến mặt phẳng\s*\(/i.test(
      clean
    )
  ) {
    return 'geometry_space';
  }

  // 4. Probability & Statistics
  if (
    /xác suất|biến cố|công thức bayes|xác suất toàn phần|độc lập nhau|p\(a\)|p\(ab\)|p\(b\|a\)|con xúc xắc|tung đồng xu|viên bi|rút ngẫu nhiên|chọn ngẫu nhiên|xạ thủ|bắn trúng bia|mẫu số liệu|tần số ghép nhóm|nhóm điểm|giá trị đại diện|tứ phân vị|khoảng biến thiên|khoảng tứ phân vị|phương sai|độ lệch chuẩn/.test(
      clean
    )
  ) {
    return 'probability_stats';
  }

  // 5. Exponential / Logarithmic equations & expressions (only if NOT primarily about rational/polynomial hàm số)
  if (
    /\\log_|\\ln\s*\(|phương trình mũ|bất phương trình mũ|phương trình logarit|bất phương trình logarit|lãi suất kép/.test(
      clean
    )
  ) {
    return 'exp_log';
  }

  // 6. Sequences
  if (/cấp số cộng|cấp số nhân|công sai|công bội|dãy số\s*\(u_n\)|số hạng tổng quát của dãy/.test(clean)) {
    return 'sequences';
  }

  // 7. Trigonometry (when not derivative/monotonicity analysis)
  const hasCalculusTerms = /đạo hàm|đơn điệu|đồng biến|nghịch biến|cực trị|cực đại|cực tiểu|tiệm cận|bảng biến thiên|gtln|gtnn|giá trị lớn nhất|giá trị nhỏ nhất/.test(
    clean
  );
  if (!hasCalculusTerms && /phương trình lượng giác|hàm số lượng giác|\\sin\s*\d*x|\\cos\s*\d*x|\\tan\s*\d*x|\\cot\s*\d*x/.test(clean)) {
    return 'trig';
  }

  // 8. Limits (excluding asymptote limits)
  if (!clean.includes('tiệm cận') && !hasCalculusTerms && /tính giới hạn|\\lim_\{?n\s*\\to|hàm số liên tục tại/.test(clean)) {
    return 'limits';
  }

  // 9. Grade 12 Functions & Derivatives
  if (hasCalculusTerms || /khảo sát|tương giao|tiếp tuyến của đồ thị|đồ thị hàm số|bảng biến thiên/.test(clean)) {
    return 'functions';
  }

  // 10. Grade 10 specific
  if (/mệnh đề phủ định|giao của hai tập hợp|bất phương trình bậc nhất hai ẩn/.test(clean)) {
    return 'sets_logic';
  }
  if (/parabol|tam thức bậc hai|hàm số bậc hai|đỉnh của parabol/.test(clean)) {
    return 'quad_functions';
  }
  if (/trong mặt phẳng\s*\$?oxy\$?|vectơ.*?\(\s*-?\d+\s*;\s*-?\d+\s*\)/.test(clean)) {
    return 'oxy_vectors';
  }

  return null;
}

export function analyzeTopicScope(input: TopicScopeInput): TopicScopeAnalysis {
  const rawGrade = String(input.grade || '12').trim();
  const grade: '10' | '11' | '12' = rawGrade === '10' ? '10' : rawGrade === '11' ? '11' : '12';

  const groundText = [
    input.promptCustom || '',
    input.detailedTopics || '',
    input.extractedText || '',
    input.rawMatrixText || '',
    input.fileName || '',
  ]
    .filter(Boolean)
    .join(' ');

  const groundModules = scanModulesInText(groundText, grade);
  const explicitTopic = (input.topic || '').trim();
  const topicModules = isGenericDefaultTopic(explicitTopic)
    ? new Set<MathModuleKey>()
    : scanModulesInText(explicitTopic, grade);

  // Merge: If ground document/prompt explicitly mentions a narrow scope while topic was generic default, rely ONLY on groundModules!
  const allowedSet = new Set<MathModuleKey>(
    groundModules.size > 0
      ? [...groundModules, ...(topicModules.size > 0 && groundModules.size === 0 ? topicModules : [])]
      : topicModules
  );

  // If both ground and topic detected modules (e.g. user typed topic manually + uploaded outline),
  // prefer the ground outline when prompt/file exists and topic looks broader, otherwise union them if topic is non-generic.
  if (groundModules.size === 0 && topicModules.size > 0) {
    topicModules.forEach((m) => allowedSet.add(m));
  } else if (groundModules.size > 0 && topicModules.size > 0 && !input.extractedText && !input.rawMatrixText) {
    topicModules.forEach((m) => allowedSet.add(m));
  }

  const allGradeModules: MathModuleKey[] =
    grade === '12'
      ? ['functions', 'integrals', 'geometry_oxyz', 'geometry_space', 'probability_stats', 'exp_log', 'sequences', 'trig', 'limits']
      : grade === '11'
      ? ['trig', 'sequences', 'limits', 'exp_log', 'geometry_space', 'probability_stats', 'functions', 'integrals', 'geometry_oxyz']
      : ['sets_logic', 'quad_functions', 'oxy_vectors', 'probability_stats', 'functions', 'integrals', 'geometry_oxyz', 'geometry_space'];

  const allowedModules = Array.from(allowedSet);
  const isSingleOrRestrictedScope =
    allowedModules.length > 0 &&
    allowedModules.filter((m) =>
      grade === '12'
        ? ['functions', 'integrals', 'geometry_oxyz', 'probability_stats'].includes(m)
        : grade === '11'
        ? ['trig', 'sequences', 'limits', 'exp_log', 'geometry_space', 'probability_stats'].includes(m)
        : ['sets_logic', 'quad_functions', 'oxy_vectors', 'probability_stats'].includes(m)
    ).length < 4;

  const forbiddenModules = isSingleOrRestrictedScope
    ? allGradeModules.filter((m) => !allowedSet.has(m))
    : [];

  const allowedTopicLabel =
    allowedModules.length > 0
      ? allowedModules.map((m) => MODULE_LABELS[m]).join('; ')
      : explicitTopic || `Toán lớp ${grade}`;

  const forbiddenLabel = forbiddenModules
    .filter((m) =>
      grade === '12'
        ? ['functions', 'integrals', 'geometry_oxyz', 'geometry_space', 'probability_stats'].includes(m)
        : true
    )
    .map((m) => MODULE_LABELS[m])
    .join('; ');

  const strictPromptDirective = isSingleOrRestrictedScope
    ? `
=== RÀNG BUỘC PHẠM VI CHUYÊN ĐỀ TUYỆT ĐỐI (KHÔNG ĐƯỢC VI PHẠM) ===
1. CHỈ ĐƯỢC PHÉP RA ĐỀ 100% TRONG PHẠM VI: ${allowedTopicLabel}.
2. CẤM TUYỆT ĐỐI (0 CÂU ĐƯỢC PHÉP XUẤT HIỆN) các chuyên đề không có trong đề cương/ma trận: ${forbiddenLabel || 'Mọi chuyên đề ngoài phạm vi nêu trên'}.
   - Nếu không có Hình học / Oxyz trong đề cương: KHÔNG ra bất kỳ câu nào về tọa độ Oxyz, mặt phẳng (P), mặt cầu, hình chóp, lăng trụ, tứ diện, thể tích khối chóp/lăng trụ.
   - Nếu không có Nguyên hàm / Tích phân trong đề cương: KHÔNG ra bất kỳ câu nào có nguyên hàm, tích phân $\\int$, diện tích hình phẳng, thể tích khối tròn xoay.
   - Nếu không có Xác suất / Thống kê trong đề cương: KHÔNG ra bất kỳ câu nào về xác suất, biến cố, mẫu số liệu ghép nhóm, phương sai, độ lệch chuẩn, tứ phân vị.
3. Toàn bộ câu hỏi ở TẤT CẢ các phần (Phần I, Phần II, Phần III, Phần IV) đều PHẢI bám sát 100% phạm vi "${allowedTopicLabel}".`
    : '';

  const isQuestionAllowed = (text: string, visualType?: string): boolean => {
    if (!isSingleOrRestrictedScope) return true;
    const mod = detectQuestionModule(text, visualType);
    if (!mod) return true;
    return !forbiddenModules.includes(mod);
  };

  return {
    grade,
    isSingleOrRestrictedScope,
    allowedModules,
    forbiddenModules,
    allowedTopicLabel,
    strictPromptDirective,
    detectQuestionModule,
    isQuestionAllowed,
  };
}
