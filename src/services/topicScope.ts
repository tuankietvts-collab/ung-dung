export type MathModuleKey =
  | 'functions'
  | 'integrals'
  | 'geometry_oxyz'
  | 'geometry_space'
  | 'statistics'
  | 'probability'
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
  lessonFocusSummary: string;
  strictPromptDirective: string;
  detectQuestionModule: (text: string, visualType?: string) => MathModuleKey | null;
  isQuestionAllowed: (text: string, visualType?: string) => boolean;
}

const MODULE_LABELS: Record<MathModuleKey, string> = {
  functions: 'Hàm số & Ứng dụng đạo hàm (đơn điệu, cực trị, GTLN/GTNN, tiệm cận, bảng biến thiên, đồ thị)',
  integrals: 'Nguyên hàm, Tích phân & Ứng dụng tích phân',
  geometry_oxyz: 'Hình học không gian tọa độ Oxyz (vectơ, mặt phẳng, đường thẳng, mặt cầu)',
  geometry_space: 'Hình học không gian cổ điển (quan hệ song song, vuông góc, góc, khoảng cách, thể tích chóp/lăng trụ)',
  statistics: 'Thống kê & Mẫu số liệu ghép nhóm (số trung bình, trung vị, mốt, tứ phân vị, phương sai, độ lệch chuẩn)',
  probability: 'Xác suất & Tổ hợp (biến cố, xác suất có điều kiện, công thức xác suất toàn phần, Bayes)',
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
  'lượng giác, dãy số - cấp số cộng/nhân, giới hạn & hình không gian',
  'lượng giác, dãy số - cấp số cộng/nhân, giới hạn & hình học không gian',
  'hàm số lượng giác, cấp số cộng/nhân, giới hạn & quan hệ song song',
  'hàm số bậc hai, tam thức & bất phương trình bậc hai',
  'mệnh đề - tập hợp, bất phương trình, hàm số bậc 2 & vectơ',
];

function isGenericDefaultTopic(topic: string): boolean {
  const clean = (topic || '').trim().toLowerCase();
  if (!clean) return true;
  if (
    clean.startsWith('ma trận đề thi') ||
    clean.startsWith('ma trận bóc tách') ||
    clean.startsWith('ôn tập tổng hợp') ||
    clean.startsWith('tái tạo tương đương') ||
    clean.startsWith('tạo đề')
  ) {
    return true;
  }
  return GENERIC_DEFAULT_TOPICS.some((g) => clean === g);
}

function scanModulesInText(rawText: string, grade: '10' | '11' | '12'): Set<MathModuleKey> {
  const text = (rawText || '').toLowerCase();
  const found = new Set<MathModuleKey>();
  if (!text.trim()) return found;

  const hasQuadOnly = /hàm số bậc hai|ham so bac hai|parabol/.test(text);
  const hasTrigOnly = /hàm số lượng giác|ham so luong giac|phương trình lượng giác|lượng giác|luong giac/.test(text);
  const hasExpLogWord = /hàm số mũ|hàm số logarit|phương trình mũ|phương trình logarit|bất phương trình mũ|bất phương trình logarit|mũ và logarit|mũ & logarit|lũy thừa/.test(text);

  const hasFunctions12 =
    /khảo sát hàm số|khao sat ham so|ứng dụng đạo hàm|ung dung dao ham|tính đơn điệu|tinh don dieu|đồng biến|dong bien|nghịch biến|nghich bien|cực trị|cuc tri|cực đại|cuc dai|cực tiểu|cuc tieu|tiệm cận|tiem can|bảng biến thiên|bang bien thien|đồ thị hàm số|do thi ham so|gtln|gtnn|giá trị lớn nhất|giá trị nhỏ nhất|tương giao/.test(
      text
    ) ||
    (grade === '12' && /hàm số|ham so|đạo hàm|dao ham/.test(text) && !hasQuadOnly && !hasTrigOnly && !hasExpLogWord);

  if (hasFunctions12 && grade !== '10') {
    found.add('functions');
  }

  if (/nguyên hàm|nguyen ham|tích phân|tich phan|diện tích hình phẳng|thể tích khối tròn xoay/.test(text)) {
    found.add('integrals');
  }

  if (
    /oxyz|tọa độ trong không gian|toa do trong khong gian|tọa độ không gian|toa do khong gian|hình học oxyz|hinh hoc oxyz|tích có hướng|mặt cầu|mat cau|vectơ pháp tuyến|vectơ chỉ phương|phương trình mặt phẳng|phuong trinh mat phang|phương trình đường thẳng/.test(
      text
    )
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
    /mẫu số liệu|mau so lieu|tần số ghép nhóm|tan so ghep nhom|tứ phân vị|tu phan vi|phương sai|phuong sai|độ lệch chuẩn|do lech chuan|khoảng biến thiên|khoảng tứ phân vị|số trung bình|trung vị|nhóm chứa mốt|thống kê|thong ke/.test(
      text
    )
  ) {
    found.add('statistics');
  }

  if (
    /xác suất|xac suat|biến cố|bien co|bayes|xác suất toàn phần|xác suất có điều kiện|tổ hợp|to hop|chỉnh hợp|hoán vị|nhị thức newton/.test(
      text
    )
  ) {
    found.add('probability');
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
  if (v === 'statistics_table') return 'statistics';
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

  // 1. Integrals / Antiderivatives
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

  // 3. Classical 3D Geometry
  if (
    /hình chóp|khối chóp|hình lăng trụ|lăng trụ đứng|lăng trụ tam giác|khối lăng trụ|tứ diện đều|tứ diện\s*[a-z]{4}|đáy là hình vuông|đáy là tam giác đều|vuông góc với mặt phẳng đáy|góc giữa đường thẳng và mặt phẳng|hai mặt phẳng vuông góc|khoảng cách từ .* đến mặt phẳng\s*\(/i.test(
      clean
    )
  ) {
    return 'geometry_space';
  }

  // 4. Statistics (separate from Probability)
  if (
    /mẫu số liệu|tần số ghép nhóm|bảng tần số|bảng số liệu|bảng thống kê|nhóm điểm|giá trị đại diện|tứ phân vị|khoảng biến thiên|khoảng tứ phân vị|phương sai|độ lệch chuẩn|nhóm chứa mốt|trung vị của mẫu số liệu|số trung bình của mẫu số liệu/.test(
      clean
    )
  ) {
    return 'statistics';
  }

  // 5. Probability
  if (
    /xác suất|biến cố|công thức bayes|xác suất toàn phần|độc lập nhau|p\(a\)|p\(ab\)|p\(b\|a\)|con xúc xắc|tung đồng xu|viên bi|rút ngẫu nhiên|chọn ngẫu nhiên|xạ thủ|bắn trúng bia|phế phẩm/.test(
      clean
    )
  ) {
    return 'probability';
  }

  // 6. Exponential / Logarithmic
  if (
    /\\log_|\\ln\s*\(|phương trình mũ|bất phương trình mũ|phương trình logarit|bất phương trình logarit|lãi suất kép/.test(
      clean
    )
  ) {
    return 'exp_log';
  }

  // 7. Sequences
  if (/cấp số cộng|cấp số nhân|công sai|công bội|dãy số\s*\(u_n\)|số hạng tổng quát của dãy/.test(clean)) {
    return 'sequences';
  }

  // 8. Trigonometry
  const hasCalculusTerms = /đạo hàm|đơn điệu|đồng biến|nghịch biến|cực trị|cực đại|cực tiểu|tiệm cận|bảng biến thiên|gtln|gtnn|giá trị lớn nhất|giá trị nhỏ nhất/.test(
    clean
  );
  if (!hasCalculusTerms && /phương trình lượng giác|hàm số lượng giác|\\sin\s*\d*x|\\cos\s*\d*x|\\tan\s*\d*x|\\cot\s*\d*x/.test(clean)) {
    return 'trig';
  }

  // 9. Limits
  if (!clean.includes('tiệm cận') && !hasCalculusTerms && /tính giới hạn|\\lim_\{?n\s*\\to|hàm số liên tục tại/.test(clean)) {
    return 'limits';
  }

  // 10. Grade 12 Functions & Derivatives
  if (hasCalculusTerms || /khảo sát|tương giao|tiếp tuyến của đồ thị|đồ thị hàm số|bảng biến thiên/.test(clean)) {
    return 'functions';
  }

  // 11. Grade 10 specific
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

function extractLessonFocusSummary(input: TopicScopeInput): string {
  const sources = [input.detailedTopics, input.rawMatrixText, input.extractedText, input.promptCustom]
    .filter((s): s is string => typeof s === 'string' && s.trim().length > 0);
  if (sources.length === 0) return '';

  const lines: string[] = [];
  const seen = new Set<string>();
  for (const src of sources) {
    for (const rawLine of src.split(/\r?\n/)) {
      const line = rawLine.trim().replace(/\s+/g, ' ');
      if (line.length < 4 || line.length > 240) continue;
      if (/^(trang|page)\s*\d+$/i.test(line)) continue;
      const key = line.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        lines.push(line);
      }
      if (lines.length >= 28) break;
    }
    if (lines.length >= 28) break;
  }
  return lines.join('\n').slice(0, 1800);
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

  const allowedSet = new Set<MathModuleKey>(
    groundModules.size > 0
      ? [...groundModules]
      : topicModules
  );

  if (groundModules.size === 0 && topicModules.size > 0) {
    topicModules.forEach((m) => allowedSet.add(m));
  } else if (groundModules.size > 0 && topicModules.size > 0 && !input.extractedText && !input.rawMatrixText && !input.detailedTopics) {
    topicModules.forEach((m) => allowedSet.add(m));
  }

  const allGradeModules: MathModuleKey[] =
    grade === '12'
      ? ['functions', 'integrals', 'geometry_oxyz', 'geometry_space', 'statistics', 'probability', 'exp_log', 'sequences', 'trig', 'limits']
      : grade === '11'
      ? ['trig', 'sequences', 'limits', 'exp_log', 'geometry_space', 'statistics', 'probability', 'functions', 'integrals', 'geometry_oxyz']
      : ['sets_logic', 'quad_functions', 'oxy_vectors', 'statistics', 'probability', 'functions', 'integrals', 'geometry_oxyz', 'geometry_space'];

  const coreGradeModules: MathModuleKey[] =
    grade === '12'
      ? ['functions', 'integrals', 'geometry_oxyz', 'statistics', 'probability']
      : grade === '11'
      ? ['trig', 'sequences', 'limits', 'exp_log', 'geometry_space', 'statistics', 'probability']
      : ['sets_logic', 'quad_functions', 'oxy_vectors', 'statistics', 'probability'];

  const allowedModules = Array.from(allowedSet);
  const hasOmittedCoreModule = coreGradeModules.some((m) => !allowedSet.has(m));
  const isSingleOrRestrictedScope = allowedModules.length > 0 && hasOmittedCoreModule;

  const forbiddenModules = isSingleOrRestrictedScope
    ? allGradeModules.filter((m) => !allowedSet.has(m))
    : [];

  const allowedTopicLabel =
    allowedModules.length > 0
      ? allowedModules.map((m) => MODULE_LABELS[m]).join('; ')
      : explicitTopic || `Toán lớp ${grade}`;

  const lessonFocusSummary = extractLessonFocusSummary(input);

  const forbiddenLabel = forbiddenModules
    .filter((m) => coreGradeModules.includes(m) || ['functions', 'integrals', 'geometry_oxyz', 'geometry_space'].includes(m))
    .map((m) => MODULE_LABELS[m])
    .join('; ');

  const strictPromptDirective = isSingleOrRestrictedScope
    ? `
=== RÀNG BUỘC PHẠM VI CHUYÊN ĐỀ & BÀI HỌC TUYỆT ĐỐI (KHÔNG ĐƯỢC VI PHẠM) ===
1. CHỈ ĐƯỢC PHÉP RA ĐỀ 100% TRONG PHẠM VI: ${allowedTopicLabel}.
2. CẤM TUYỆT ĐỐI (0 CÂU ĐƯỢC PHÉP XUẤT HIỆN) các chuyên đề không có trong đề cương/ma trận: ${forbiddenLabel || 'Mọi chuyên đề ngoài phạm vi nêu trên'}.
   - Nếu không có Hình học / Oxyz trong đề cương: KHÔNG ra bất kỳ câu nào về tọa độ Oxyz, mặt phẳng (P), mặt cầu, hình chóp, lăng trụ, tứ diện, thể tích khối chóp/lăng trụ.
   - Nếu không có Nguyên hàm / Tích phân trong đề cương: KHÔNG ra bất kỳ câu nào có nguyên hàm, tích phân $\\int$, diện tích hình phẳng, thể tích khối tròn xoay.
   - Nếu không có Thống kê trong đề cương: KHÔNG ra bất kỳ câu nào về mẫu số liệu ghép nhóm, bảng tần số, phương sai, độ lệch chuẩn, tứ phân vị.
   - Nếu không có Xác suất trong đề cương: KHÔNG ra bất kỳ câu nào về xác suất, biến cố, công thức Bayes, xác suất có điều kiện, tổ hợp.
3. Toàn bộ câu hỏi ở TẤT CẢ các phần (Phần I, Phần II, Phần III, Phần IV) đều PHẢI bám sát 100% các bài học, dạng toán cụ thể trong đề cương/yêu cầu.${
        lessonFocusSummary
          ? `\n=== NỘI DUNG CHI TIẾT CÁC BÀI HỌC / DẠNG TOÁN TRONG ĐỀ CƯƠNG CẦN BÁM SÁT ===\n${lessonFocusSummary}`
          : ''
      }`
    : lessonFocusSummary
    ? `\n=== NỘI DUNG CHI TIẾT TỪ ĐỀ CƯƠNG / YÊU CẦU ===\n${lessonFocusSummary}`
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
    lessonFocusSummary,
    strictPromptDirective,
    detectQuestionModule,
    isQuestionAllowed,
  };
}
