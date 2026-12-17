import { GoogleGenAI } from '@google/genai';
import mammoth from 'mammoth';
import * as XLSX from 'xlsx';

function parseSafeJson(raw: string): any {
  const cleaned = raw.replace(/```json/gi, '').replace(/```/g, '').trim();
  const match = cleaned.match(/\{[\s\S]*\}/);
  const candidate = match ? match[0] : cleaned;
  try {
    return JSON.parse(candidate);
  } catch {
    // Repair unescaped LaTeX backslashes inside JSON string literals
    const repaired = candidate.replace(/\\(?![\\"\/bfnrtu])/g, '\\\\');
    return JSON.parse(repaired);
  }
}

const GENERIC_TOPICS_SL = [
  'khảo sát hàm số, cực trị & tích phân',
  'khảo sát hàm số, nguyên hàm - tích phân & tọa độ oxyz',
  'lượng giác, dãy số - cấp số cộng/nhân, giới hạn & hình không gian',
  'lượng giác, dãy số - cấp số cộng/nhân, giới hạn & hình học không gian',
  'hàm số lượng giác, cấp số cộng/nhân, giới hạn & quan hệ song song',
  'hàm số bậc hai, tam thức & bất phương trình bậc hai',
  'mệnh đề - tập hợp, bất phương trình, hàm số bậc 2 & vectơ',
];

function analyzeScopeServerless(params: {
  grade: string;
  topic: string;
  promptCustom?: string;
  fileName?: string;
  extractedText?: string;
  detailedTopics?: string;
  rawMatrixText?: string;
}) {
  const groundText = [
    params.promptCustom || '',
    params.detailedTopics || '',
    params.extractedText || '',
    params.rawMatrixText || '',
    params.fileName || '',
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
  const cleanTopic = (params.topic || '').trim().toLowerCase();
  const isGeneric = !cleanTopic || GENERIC_TOPICS_SL.includes(cleanTopic) || cleanTopic.startsWith('ma trận');

  const scan = (txt: string): Set<string> => {
    const s = new Set<string>();
    if (!txt.trim()) return s;
    const hasQuad = /hàm số bậc hai|parabol/.test(txt);
    const hasTrig = /hàm số lượng giác|phương trình lượng giác|lượng giác/.test(txt);
    const hasExpLog = /hàm số mũ|hàm số logarit|phương trình mũ|phương trình logarit|bất phương trình mũ|bất phương trình logarit|mũ và logarit|mũ & logarit|lũy thừa/.test(txt);
    if (
      params.grade !== '10' &&
      (/khảo sát hàm số|ứng dụng đạo hàm|tính đơn điệu|đồng biến|nghịch biến|cực trị|cực đại|cực tiểu|tiệm cận|bảng biến thiên|gtln|gtnn|giá trị lớn nhất|giá trị nhỏ nhất|tương giao/.test(txt) ||
        (params.grade === '12' && /hàm số|đạo hàm/.test(txt) && !hasQuad && !hasTrig && !hasExpLog))
    ) {
      s.add('functions');
    }
    if (/nguyên hàm|tích phân|diện tích hình phẳng|thể tích khối tròn xoay/.test(txt)) s.add('integrals');
    if (/oxyz|tọa độ trong không gian|tọa độ không gian|hình học oxyz|mặt cầu|tích có hướng|vectơ pháp tuyến|vectơ chỉ phương|phương trình mặt phẳng|phương trình đường thẳng/.test(txt)) s.add('geometry_oxyz');
    if (/hình chóp|lăng trụ|tứ diện|quan hệ song song|quan hệ vuông góc/.test(txt) || (params.grade === '11' && /hình học không gian|hình không gian/.test(txt))) s.add('geometry_space');
    if (/mẫu số liệu|tần số ghép nhóm|tứ phân vị|phương sai|độ lệch chuẩn|khoảng biến thiên|khoảng tứ phân vị|số trung bình|trung vị|nhóm chứa mốt|thống kê/.test(txt)) s.add('statistics');
    if (/xác suất|biến cố|bayes|xác suất toàn phần|xác suất có điều kiện|tổ hợp|chỉnh hợp|hoán vị|nhị thức newton/.test(txt)) s.add('probability');
    if (hasTrig) s.add('trig');
    if (/cấp số|dãy số/.test(txt)) s.add('sequences');
    if (/giới hạn|liên tục/.test(txt)) s.add('limits');
    if (hasExpLog) s.add('exp_log');
    if (params.grade === '10') {
      if (/mệnh đề|tập hợp|bất phương trình bậc nhất/.test(txt)) s.add('sets_logic');
      if (hasQuad || /tam thức bậc hai|bất phương trình bậc hai/.test(txt)) s.add('quad_functions');
      if (/vectơ|vector|hệ thức lượng|\boxy\b|tọa độ trong mặt phẳng|đường tròn trong mặt phẳng/.test(txt)) s.add('oxy_vectors');
    }
    return s;
  };

  const groundSet = scan(groundText);
  const topicSet = isGeneric ? new Set<string>() : scan(cleanTopic);
  const allowed = groundSet.size > 0 ? groundSet : topicSet;

  const coreModules =
    params.grade === '12'
      ? ['functions', 'integrals', 'geometry_oxyz', 'statistics', 'probability']
      : params.grade === '11'
      ? ['trig', 'sequences', 'limits', 'exp_log', 'geometry_space', 'statistics', 'probability']
      : ['sets_logic', 'quad_functions', 'oxy_vectors', 'statistics', 'probability'];

  const isRestricted = allowed.size > 0 && coreModules.some((m) => !allowed.has(m));
  const labels: Record<string, string> = {
    functions: 'Hàm số & Ứng dụng đạo hàm (đơn điệu, cực trị, GTLN/GTNN, tiệm cận, bảng biến thiên, đồ thị)',
    integrals: 'Nguyên hàm, Tích phân & Ứng dụng tích phân',
    geometry_oxyz: 'Hình học không gian tọa độ Oxyz',
    geometry_space: 'Hình học không gian cổ điển',
    statistics: 'Thống kê & Mẫu số liệu ghép nhóm',
    probability: 'Xác suất & Tổ hợp',
    trig: 'Hàm số & Phương trình lượng giác',
    sequences: 'Dãy số, Cấp số cộng & Cấp số nhân',
    limits: 'Giới hạn & Hàm số liên tục',
    exp_log: 'Hàm số Mũ & Logarit',
    sets_logic: 'Mệnh đề, Tập hợp & Bất phương trình',
    quad_functions: 'Hàm số bậc hai, Parabol & Tam thức bậc hai',
    oxy_vectors: 'Hệ thức lượng, Vectơ & Tọa độ Oxy',
  };
  const allowedLabel = Array.from(allowed).map((k) => labels[k] || k).join('; ');

  const focusLines: string[] = [];
  const seenFocus = new Set<string>();
  for (const src of [params.detailedTopics, params.rawMatrixText, params.extractedText, params.promptCustom]) {
    if (!src || !src.trim()) continue;
    for (const rawLine of src.split(/\r?\n/)) {
      const line = rawLine.trim().replace(/\s+/g, ' ');
      if (line.length < 4 || line.length > 240) continue;
      const key = line.toLowerCase();
      if (!seenFocus.has(key)) {
        seenFocus.add(key);
        focusLines.push(line);
      }
      if (focusLines.length >= 28) break;
    }
    if (focusLines.length >= 28) break;
  }
  const lessonFocusSummary = focusLines.join('\n').slice(0, 1800);

  const directive = isRestricted
    ? `\n=== RÀNG BUỘC PHẠM VI CHUYÊN ĐỀ TUYỆT ĐỐI (0 CÂU LẠC ĐỀ) ===\n1. CHỈ ĐƯỢC PHÉP RA ĐỀ 100% TRONG PHẠM VI: ${allowedLabel}.\n2. TUYỆT ĐỐI CẤM (0 câu trong cả Phần I, II, III, IV) các chuyên đề không có trong đề cương: ${!allowed.has('geometry_oxyz') ? 'Hình học Oxyz; ' : ''}${!allowed.has('geometry_space') ? 'Hình chóp / Lăng trụ / Tứ diện; ' : ''}${!allowed.has('integrals') ? 'Nguyên hàm / Tích phân; ' : ''}${!allowed.has('statistics') ? 'Thống kê / Mẫu số liệu ghép nhóm; ' : ''}${!allowed.has('probability') ? 'Xác suất / Biến cố / Bayes; ' : ''}${!allowed.has('functions') ? 'Khảo sát hàm số / Cực trị / Tiệm cận; ' : ''}.${lessonFocusSummary ? `\n=== NỘI DUNG CHI TIẾT CÁC BÀI HỌC TRONG ĐỀ CƯƠNG CẦN BÁM SÁT ===\n${lessonFocusSummary}` : ''}`
    : lessonFocusSummary
    ? `\n=== NỘI DUNG CHI TIẾT TỪ ĐỀ CƯƠNG / YÊU CẦU ===\n${lessonFocusSummary}`
    : '';

  const isAllowedQuestion = (text: string, visualType?: string): boolean => {
    if (!isRestricted) return true;
    const v = (visualType || '').toLowerCase();
    if (v === 'geometry_oxyz' && !allowed.has('geometry_oxyz')) return false;
    if (v === 'geometry_pyramid' && !allowed.has('geometry_space')) return false;
    if (v === 'statistics_table' && !allowed.has('statistics')) return false;
    if (['variation_table_cubic', 'variation_table_rational', 'variation_table_quartic', 'plot_cubic', 'plot_rational', 'plot_quartic', 'sign_table'].includes(v) && !allowed.has('functions')) {
      return false;
    }
    const t = (text || '').toLowerCase();
    if (!allowed.has('integrals') && /nguyên hàm|tích phân|\\int(?:_|\\limits|\s|\()|diện tích hình phẳng|thể tích khối tròn xoay/.test(t)) return false;
    if (!allowed.has('geometry_oxyz') && /oxyz|không gian với hệ tọa độ|vectơ pháp tuyến|vectơ chỉ phương|phương trình mặt cầu/.test(t)) return false;
    if (!allowed.has('geometry_space') && /hình chóp|khối chóp|hình lăng trụ|khối lăng trụ|tứ diện đều/.test(t)) return false;
    if (!allowed.has('statistics') && /mẫu số liệu|tần số ghép nhóm|bảng tần số|tứ phân vị|khoảng biến thiên|khoảng tứ phân vị|phương sai|độ lệch chuẩn|nhóm chứa mốt/.test(t)) return false;
    if (!allowed.has('probability') && /xác suất|biến cố|công thức bayes|xác suất toàn phần|xác suất có điều kiện|con xúc xắc|tung đồng xu|viên bi|xạ thủ/.test(t)) return false;
    if (!allowed.has('functions') && /tiệm cận đứng|tiệm cận ngang|tiệm cận xiên|bảng biến thiên|điểm cực trị|đồng biến trên khoảng|nghịch biến trên khoảng/.test(t)) return false;
    if (!allowed.has('exp_log') && /\\log_|phương trình mũ|bất phương trình mũ|phương trình logarit|bất phương trình logarit/.test(t)) return false;
    if (!allowed.has('sequences') && /cấp số cộng|cấp số nhân|công sai|công bội/.test(t)) return false;
    if (!allowed.has('trig') && !allowed.has('functions') && /phương trình lượng giác|hàm số lượng giác/.test(t)) return false;
    if (!allowed.has('limits') && !allowed.has('functions') && /tính giới hạn|\\lim_\{?n\s*\\to|hàm số liên tục tại/.test(t)) return false;
    return true;
  };

  return { isRestricted, allowedLabel, directive, isAllowedQuestion };
}

export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method Not Allowed' });
  }

  try {
    const {
      mode = 'prompt',
      grade = '11',
      subject = 'Toán học',
      topic = 'Lượng giác, Cấp số cộng/nhân, Giới hạn & Hình không gian',
      textbook = 'Kết Nối Tri Thức Với Cuộc Sống',
      part3Type = 'short_answer',
      partsStructure = '3_parts',
      promptCustom = '',
      matrix,
      matrixFileName = '',
      matrixFileBase64 = '',
      matrixMimeType = '',
      examFileName = '',
      examFileBase64 = '',
      examFileMimeType = '',
      originalExam,
      extractedText = '',
    } = req.body || {};

    const effectiveSubject = String(subject || 'Toán học').trim() || 'Toán học';
    const isMathSubject = /^to[aá]n(\s*h[oọ]c)?$/i.test(effectiveSubject);
    const subjectCodePrefix = isMathSubject
      ? 'TOAN'
      : effectiveSubject
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .replace(/đ/gi, 'd')
          .replace(/[^a-zA-Z0-9]/g, '')
          .toUpperCase()
          .slice(0, 6) || 'ONTAP';

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      return res.status(200).json({
        fallback: true,
        message: 'No Gemini API key on Vercel server, client will render standard exam',
      });
    }

    let fullExtractedText = extractedText || matrix?.rawMatrixText || '';
    const activeBase64 = matrixFileBase64 || examFileBase64 || '';
    const activeName = (matrixFileName || examFileName || '').toLowerCase();
    const activeMime = (matrixMimeType || examFileMimeType || '').toLowerCase();

    if (!fullExtractedText && activeBase64) {
      try {
        const buffer = Buffer.from(activeBase64.replace(/^data:.*?;base64,/, ''), 'base64');
        if (activeName.endsWith('.docx') || activeMime.includes('word')) {
          const docxRes = await mammoth.extractRawText({ buffer });
          fullExtractedText = docxRes.value || '';
        } else if (activeName.endsWith('.xlsx') || activeName.endsWith('.xls') || activeName.endsWith('.csv') || activeMime.includes('sheet') || activeMime.includes('excel')) {
          const wb = XLSX.read(buffer, { type: 'buffer' });
          fullExtractedText = wb.SheetNames.map((n) => `=== ${n} ===\n${XLSX.utils.sheet_to_csv(wb.Sheets[n])}`).join('\n\n');
        }
      } catch (err: any) {
        console.warn('[Vercel /api/generate-exam] Extract note:', err?.message);
      }
    }

    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: { 'User-Agent': 'aistudio-build' },
      },
    });

    const numOr = (v: any, fb: number) => (v !== undefined && v !== null && !Number.isNaN(Number(v)) ? Number(v) : fb);

    let effectiveStructure = partsStructure;
    if (!effectiveStructure || effectiveStructure === 'auto') {
      effectiveStructure = matrix?.partsStructure || '3_parts';
    }

    let mcTarget = numOr(matrix?.part1?.totalQuestions, 12);
    let tfTarget = numOr(matrix?.part2?.totalQuestions, 4);
    let p3Target = numOr(matrix?.part3?.totalQuestions, part3Type === 'short_answer' ? 6 : 2);
    let p4Target = numOr(matrix?.part4?.totalQuestions, 0);

    if (effectiveStructure === '1_part') {
      mcTarget = numOr(matrix?.part1?.totalQuestions, 20);
      tfTarget = 0;
      p3Target = 0;
      p4Target = 0;
    } else if (effectiveStructure === '2_parts') {
      mcTarget = numOr(matrix?.part1?.totalQuestions, 12);
      if (tfTarget > 0 && p3Target === 0) {
        p3Target = 0;
      } else {
        tfTarget = 0;
        p3Target = numOr(matrix?.part3?.totalQuestions, part3Type === 'short_answer' ? 6 : 3);
      }
      p4Target = 0;
    } else if (effectiveStructure === '4_parts') {
      mcTarget = numOr(matrix?.part1?.totalQuestions, 12);
      tfTarget = numOr(matrix?.part2?.totalQuestions, 4);
      p3Target = numOr(matrix?.part3?.totalQuestions, 4);
      p4Target = numOr(matrix?.part4?.totalQuestions, 2);
    }

    const scope = isMathSubject
      ? analyzeScopeServerless({
          grade: String(grade || '12'),
          topic: String(topic || ''),
          promptCustom: String(promptCustom || ''),
          fileName: matrixFileName || examFileName,
          extractedText: fullExtractedText,
          detailedTopics: matrix?.detailedTopics,
          rawMatrixText: matrix?.rawMatrixText,
        })
      : { isRestricted: false, allowedLabel: topic, directive: '', isAllowedQuestion: () => true };

    const effectiveTopic = scope.isRestricted && scope.allowedLabel ? scope.allowedLabel : topic;

    const systemInstruction = `Bạn là chuyên gia khảo thí và ra đề thi môn ${effectiveSubject} theo chuẩn GDPT 2018 của Bộ GD&ĐT Việt Nam.
${isMathSubject ? 'CÔNG THỨC TOÁN HỌC: Bắt buộc viết bằng LaTeX chuẩn và bọc trong dấu đô la đơn $...$ (ví dụ: $f(x) = x^2 - 4x + 3$, phân số phải viết $\\dfrac{3n}{4}$, $\\dfrac{a+b}{2}$, tuyệt đối KHÔNG viết gạch chéo n/4 hay (a+b)/2). BẢNG THỐNG KÊ: (1) TUYỆT ĐỐI KHÔNG gắn visualType: "statistics_table" cho các câu hỏi lý thuyết, hỏi công thức ("được tính bằng công thức nào", "tính bằng:"), ký hiệu, hoặc câu chỉ cho tổng n. (2) Đối với các câu có bảng số liệu ghép nhóm, PHẢI tự viết bảng Markdown 2 cột (Nhóm | Tần số) với BỘ SỐ LIỆU KHÁC NHAU (ví dụ chiều cao, cân nặng, thời gian, thu nhập, tuổi thọ, điểm thi — KHÔNG dùng 1 bảng lặp lại cho nhiều câu), và CHỈ hiển thị đúng 2 cột Nhóm và Tần số (KHÔNG thêm cột Giá trị đại diện, Tần số tích lũy, Nhóm Mốt hay đáp số).' : 'Nếu có công thức khoa học/toán học, hãy viết bằng LaTeX chuẩn $...$ (phân số dùng \\dfrac{a}{b}).'}
${scope.directive}
CHỈ TRẢ VỀ DUY NHẤT 1 CHUỖI JSON HỢP LỆ THEO SCHEMA YÊU CẦU. Không dùng markdown \`\`\`json.`;

    let userPrompt = '';

    if (mode === 'matrix') {
      const p1NB = numOr(matrix?.part1?.nhanBiet, Math.round(mcTarget * 0.5));
      const p1TH = numOr(matrix?.part1?.thongHieu, Math.round(mcTarget * 0.35));
      const p1VD = numOr(matrix?.part1?.vanDung, Math.max(0, mcTarget - p1NB - p1TH));
      const p1VDC = numOr(matrix?.part1?.vanDungCao, 0);

      const p2NB = numOr(matrix?.part2?.nhanBiet, Math.round(tfTarget * 0.4));
      const p2TH = numOr(matrix?.part2?.thongHieu, Math.round(tfTarget * 0.35));
      const p2VD = numOr(matrix?.part2?.vanDung, Math.max(0, tfTarget - p2NB - p2TH));
      const p2VDC = numOr(matrix?.part2?.vanDungCao, 0);

      const p3NB = numOr(matrix?.part3?.nhanBiet, 0);
      const p3TH = numOr(matrix?.part3?.thongHieu, Math.floor(p3Target / 2));
      const p3VD = numOr(matrix?.part3?.vanDung, Math.max(0, p3Target - p3NB - p3TH));
      const p3VDC = numOr(matrix?.part3?.vanDungCao, 0);

      const p4NB = numOr(matrix?.part4?.nhanBiet, 0);
      const p4TH = numOr(matrix?.part4?.thongHieu, 0);
      const p4VD = numOr(matrix?.part4?.vanDung, p4Target);
      const p4VDC = numOr(matrix?.part4?.vanDungCao, 0);

      userPrompt = `NHIỆM VỤ: Đọc kỹ toàn bộ nội dung file "${matrixFileName || 'Ma trận / Đề cương'}" và chủ đề "${effectiveTopic}" để tạo đề thi môn ${effectiveSubject} Lớp ${grade}.
CHÚ Ý ĐẶC BIỆT: Nếu file tải lên là ĐỀ CƯƠNG ÔN TẬP của một chuyên đề riêng (ví dụ: chỉ có Hàm số hoặc chỉ có Hình học Oxyz hoặc chỉ có Thống kê), 100% CÂU HỎI PHẢI BÁM SÁT ĐÚNG NỘI DUNG, BÀI HỌC VÀ DẠNG TOÁN TRONG ĐỀ CƯƠNG ĐÓ — TUYỆT ĐỐI KHÔNG ra câu hỏi của chuyên đề khác không có trong đề cương!
${scope.directive}
${matrix?.rawSummary ? `\nTóm tắt cấu trúc từ file: ${matrix.rawSummary}` : ''}
${matrix?.detailedTopics ? `\nChi tiết nội dung từ file:\n${matrix.detailedTopics}` : ''}
Cấu trúc & mức độ nhận thức bắt buộc (${effectiveStructure}):
- Phần I (multipleChoice): Đúng ${mcTarget} câu TN 4 lựa chọn (NB: ${p1NB}, TH: ${p1TH}, VD: ${p1VD}, VDC: ${p1VDC}).
- Phần II (trueFalseQuestions): Đúng ${tfTarget} câu Đúng/Sai 4 ý a,b,c,d (NB: ${p2NB}, TH: ${p2TH}, VD: ${p2VD}, VDC: ${p2VDC}).
- Phần III (part3): Đúng ${p3Target} câu ${part3Type === 'short_answer' ? 'trả lời ngắn' : 'tự luận kèm rubric'} (NB: ${p3NB}, TH: ${p3TH}, VD: ${p3VD}, VDC: ${p3VDC}).
- Phần IV (part4): Đúng ${p4Target} câu tự luận giải chi tiết kèm rubric (NB: ${p4NB}, TH: ${p4TH}, VD: ${p4VD}, VDC: ${p4VDC}).
${fullExtractedText ? `\n=== NỘI DUNG TỪ FILE ===\n${fullExtractedText.slice(0, 24000)}` : ''}`;
    } else if (mode === 'recreate') {
      userPrompt = `NHIỆM VỤ: Đọc kỹ tài liệu "${examFileName || 'Tài liệu gốc'}" (Môn ${effectiveSubject}, Chủ đề: "${effectiveTopic}"):
- Nếu tài liệu là ĐỀ THI CÓ SẴN các câu hỏi A, B, C, D: Trích xuất đúng 100% các câu hỏi, công thức và đáp án của đề gốc.
- Nếu tài liệu là ĐỀ CƯƠNG ÔN TẬP / DANH SÁCH KIẾN THỨC & DẠNG BÀI: Hãy SOẠN MỚI một bộ đề thi chuẩn GDPT 2018 BÁM SÁT 100% NỘI DUNG VÀ CHỦ ĐỀ TRONG ĐỀ CƯƠNG ĐÓ. Tuyệt đối không đưa chuyên đề ngoài đề cương vào đề!
${scope.directive}
${fullExtractedText ? `\n=== NỘI DUNG FILE ===\n${fullExtractedText.slice(0, 24000)}` : ''}
${originalExam ? `\n=== ĐỀ GỐC TRƯỚC ĐÓ ===\n${JSON.stringify(originalExam, null, 2)}` : ''}`;
    } else {
      userPrompt = `NHIỆM VỤ: Tạo đề thi / ôn tập môn ${effectiveSubject} Lớp ${grade}.
Chủ đề: "${effectiveTopic}".
Bộ sách giáo khoa: "${textbook}".
Yêu cầu cụ thể của giáo viên: "${promptCustom || 'Chuẩn cấu trúc kỳ thi tốt nghiệp THPT theo chương trình GDPT 2018'}".
${scope.directive}
Cấu trúc (${effectiveStructure}): Phần I (${mcTarget} câu TN 4 lựa chọn), Phần II (${tfTarget} câu Đúng/Sai), Phần III (${p3Target} câu ${part3Type === 'short_answer' ? 'Trả lời ngắn' : 'Tự luận'}), Phần IV (${p4Target} câu Tự luận).`;
    }

    userPrompt += `\n
ĐỊNH DẠNG JSON ĐẦU RA BẮT BUỘC:
{
  "title": "${mode === 'recreate' ? 'ĐỀ KIỂM TRA TỪ TÀI LIỆU' : `ĐỀ ÔN TẬP MÔN ${effectiveSubject.toUpperCase()}`} LỚP ${grade} - ${(effectiveTopic || 'GDPT 2018').toUpperCase()}",
  "examCode": "${mode === 'recreate' ? 'TAITAO' : subjectCodePrefix}${grade}-${Math.floor(100 + Math.random() * 900)}",
  "grade": "${grade}",
  "subject": "${effectiveSubject}",
  "durationMinutes": ${numOr(matrix?.durationMinutes, 45)},
  "totalPoints": ${numOr(matrix?.totalPoints, 10)},
  "textbook": "${textbook}",
  "topic": "${effectiveTopic}",
  "part3Type": "${part3Type}",
  "partsStructure": "${effectiveStructure}",
  "multipleChoice": [
    {
      "id": "mc_1",
      "question": "Nội dung bài toán...",
      "options": ["A. ...", "B. ...", "C. ...", "D. ..."],
      "correctAnswer": "A",
      "explanation": "Lời giải chi tiết...",
      "points": 0.25
    }
  ],
  "trueFalseQuestions": [
    {
      "id": "tf_1",
      "prompt": "Giả thiết bài toán...",
      "items": [
        {"key": "a", "statement": "...", "isCorrect": true},
        {"key": "b", "statement": "...", "isCorrect": false},
        {"key": "c", "statement": "...", "isCorrect": true},
        {"key": "d", "statement": "...", "isCorrect": false}
      ]
    }
  ],
  "part3": [
    {
      "id": "sa_1",
      "type": "${part3Type}",
      "question": "Nội dung bài...",
      "maxPoints": 0.5,
      "shortAnswerKey": "4",
      "rubric": [{"step": "Bước 1", "description": "...", "points": 0.5}]
    }
  ],
  "part4": []
}`;

    let contents: any = userPrompt;
    const isPdfOrImage =
      activeName.endsWith('.pdf') ||
      activeName.endsWith('.png') ||
      activeName.endsWith('.jpg') ||
      activeName.endsWith('.jpeg') ||
      activeMime.includes('pdf') ||
      activeMime.startsWith('image/');

    if (activeBase64 && isPdfOrImage) {
      const cleanBase64 = activeBase64.replace(/^data:.*?;base64,/, '');
      const mimeType = activeName.endsWith('.pdf') || activeMime.includes('pdf') ? 'application/pdf' : (activeMime || 'image/jpeg');
      contents = [
        { inlineData: { data: cleanBase64, mimeType } },
        { text: userPrompt },
      ];
    }

    const candidateModels = ['gemini-4-hydrogen', 'gemini-3.1-flash-lite'];
    let lastGenError: any = null;
    let parsed: any = null;

    for (const model of candidateModels) {
      try {
        const config: any = {
          systemInstruction,
          responseMimeType: 'application/json',
          maxOutputTokens: 16384,
        };
        if (!model.startsWith('gemini-4')) {
          config.temperature = 0.2;
        }
        const response = await ai.models.generateContent({
          model,
          contents,
          config,
        });

        const text = response.text || '{}';
        parsed = parseSafeJson(text);
        if (parsed && (parsed.part1 || parsed.multipleChoice || parsed.trueFalseQuestions || parsed.part3 || parsed.essays)) {
          if (Array.isArray(parsed.part1) && (!Array.isArray(parsed.multipleChoice) || parsed.multipleChoice.length === 0)) {
            parsed.multipleChoice = parsed.part1;
          }
          if (Array.isArray(parsed.part2) && (!Array.isArray(parsed.trueFalseQuestions) || parsed.trueFalseQuestions.length === 0)) {
            parsed.trueFalseQuestions = parsed.part2;
          }
          if (Array.isArray(parsed.part3) && (!Array.isArray(parsed.essays) || parsed.essays.length === 0)) {
            parsed.essays = [...parsed.part3, ...(Array.isArray(parsed.part4) ? parsed.part4 : [])];
          }
          break;
        }
      } catch (err: any) {
        lastGenError = err;
        console.warn(`[Vercel API /api/generate-exam] ${model} note:`, err.message);
      }
    }

    if (!parsed) {
      throw lastGenError || new Error('Không thể tạo đề từ AI Gemini');
    }

    if (scope.isRestricted) {
      if (Array.isArray(parsed.multipleChoice)) {
        parsed.multipleChoice = parsed.multipleChoice.filter((mc: any) =>
          scope.isAllowedQuestion(`${mc.question || ''} ${(mc.options || []).join(' ')}`, mc.visualType)
        );
        parsed.part1 = parsed.multipleChoice;
      }
      if (Array.isArray(parsed.trueFalseQuestions)) {
        parsed.trueFalseQuestions = parsed.trueFalseQuestions.filter((tf: any) =>
          scope.isAllowedQuestion(`${tf.prompt || ''} ${(tf.items || []).map((it: any) => it.statement || '').join(' ')}`, tf.visualType)
        );
        parsed.part2 = parsed.trueFalseQuestions;
      }
      if (Array.isArray(parsed.part3)) {
        parsed.part3 = parsed.part3.filter((q: any) => scope.isAllowedQuestion(q.question || '', q.visualType));
      }
      if (Array.isArray(parsed.part4)) {
        parsed.part4 = parsed.part4.filter((q: any) => scope.isAllowedQuestion(q.question || '', q.visualType));
      }
      if (Array.isArray(parsed.essays)) {
        parsed.essays = parsed.essays.filter((q: any) => scope.isAllowedQuestion(q.question || '', q.visualType));
      }
      parsed.topic = effectiveTopic;
    }

    return res.status(200).json({ success: true, exam: parsed });
  } catch (error: any) {
    console.error('[Vercel API /api/generate-exam] Error:', error);
    return res.status(200).json({
      fallback: true,
      error: error?.message || 'Server error, falling back to local engine',
    });
  }
}
